import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import type {
  ChatMessage,
  JarvisSettings,
  MemoryCategory,
  MemoryItem,
  NoteItem,
  PendingAction,
  ReminderItem,
  Session,
  TaskItem,
  ToolCallTrace,
  ToolLogItem,
} from '../../shared/types.ts';
import { DEFAULT_SETTINGS } from '../config/llmConfig.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'jarvis.db');
export const WORKSPACE_DIR = path.resolve(process.cwd(), 'jarvis_workspace');

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });

  // Seed initial helpful workspace documents if empty
  seedWorkspaceIfEmpty();

  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      tool_calls_json TEXT,
      status TEXT NOT NULL DEFAULT 'complete',
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 3,
      source_session_id TEXT,
      embedding_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      priority TEXT NOT NULL DEFAULT 'medium',
      due_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      message TEXT NOT NULL,
      remind_at TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tool_logs (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      tool_name TEXT NOT NULL,
      arguments_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      status TEXT NOT NULL,
      requires_confirmation INTEGER NOT NULL DEFAULT 0,
      approved INTEGER,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_actions (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      arguments_json TEXT NOT NULL,
      reason TEXT NOT NULL,
      conversation_state_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tool_logs_created ON tool_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
  `);

  dbInstance = db;
  return db;
}

function seedWorkspaceIfEmpty(): void {
  const existing = fs.readdirSync(WORKSPACE_DIR);
  if (existing.length === 0) {
    fs.writeFileSync(
      path.join(WORKSPACE_DIR, 'welcome_brief.md'),
      `# JARVIS Workspace Brief

Welcome to the sandboxed JARVIS file workspace.
All file reading, writing, searching, and code analysis tools operate safely inside this directory.

## Suggested Commands
- "Summarize welcome_brief.md"
- "Create a task to review my Q1 engineering roadmap"
- "Check system CPU and memory usage"
- "What is the weather in Karachi right now?"
`,
      'utf-8'
    );
    fs.writeFileSync(
      path.join(WORKSPACE_DIR, 'sample_architecture.ts'),
      `export interface AgentStep {
  step: number;
  intent: string;
  toolsRequired: string[];
  requiresApproval: boolean;
}

export function estimateComplexity(tasks: AgentStep[]): 'simple' | 'multi_step' {
  return tasks.length > 1 ? 'multi_step' : 'simple';
}
`,
      'utf-8'
    );
  }
}

export function getSettings(): JarvisSettings {
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('jarvis_config') as
    | { value_json: string }
    | undefined;
  if (!row) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const parsed = JSON.parse(row.value_json) as Partial<JarvisSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function updateSettings(partial: Partial<JarvisSettings>): JarvisSettings {
  const db = getDb();
  const current = getSettings();
  const next: JarvisSettings = { ...current, ...partial };
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run('jarvis_config', JSON.stringify(next), now);
  return next;
}

// Sessions
export function listSessions(includeArchived = true, search = ''): Session[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (!includeArchived) {
    conditions.push('s.archived = 0');
  }
  if (search.trim()) {
    conditions.push(
      '(s.title LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.session_id = s.id AND m.content LIKE ?))'
    );
    const pattern = `%${search.trim()}%`;
    params.push(pattern, pattern);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) as message_count,
        (SELECT content FROM messages m WHERE m.session_id = s.id ORDER BY m.created_at DESC LIMIT 1) as last_preview
       FROM sessions s
       ${where}
       ORDER BY s.pinned DESC, s.updated_at DESC`
    )
    .all(...params) as Array<{
    id: string;
    title: string;
    pinned: number;
    archived: number;
    created_at: string;
    updated_at: string;
    message_count: number;
    last_preview: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    pinned: Boolean(r.pinned),
    archived: Boolean(r.archived),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    messageCount: r.message_count,
    lastMessagePreview: r.last_preview ? r.last_preview.slice(0, 90) : undefined,
  }));
}

export function getSession(id: string): Session | null {
  const db = getDb();
  const r = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
    | {
        id: string;
        title: string;
        pinned: number;
        archived: number;
        created_at: string;
        updated_at: string;
      }
    | undefined;
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    pinned: Boolean(r.pinned),
    archived: Boolean(r.archived),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function createSession(title = 'New Session'): Session {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO sessions (id, title, pinned, archived, created_at, updated_at) VALUES (?, ?, 0, 0, ?, ?)'
  ).run(id, title, now, now);
  return {
    id,
    title,
    pinned: false,
    archived: false,
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
  };
}

export function updateSession(
  id: string,
  updates: { title?: string; pinned?: boolean; archived?: boolean }
): Session | null {
  const db = getDb();
  const existing = getSession(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const nextTitle = updates.title !== undefined ? updates.title.trim() || existing.title : existing.title;
  const nextPinned = updates.pinned !== undefined ? (updates.pinned ? 1 : 0) : existing.pinned ? 1 : 0;
  const nextArchived =
    updates.archived !== undefined ? (updates.archived ? 1 : 0) : existing.archived ? 1 : 0;
  db.prepare('UPDATE sessions SET title = ?, pinned = ?, archived = ?, updated_at = ? WHERE id = ?').run(
    nextTitle,
    nextPinned,
    nextArchived,
    now,
    id
  );
  return getSession(id);
}

export function deleteSession(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
  return res.changes > 0;
}

export function touchSession(id: string): void {
  const db = getDb();
  db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
}

// Messages
export function listMessages(sessionId: string): ChatMessage[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC')
    .all(sessionId) as Array<{
    id: string;
    session_id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    tool_calls_json: string | null;
    status: 'complete' | 'streaming' | 'error' | 'awaiting_confirmation';
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    role: r.role,
    content: r.content,
    toolCalls: r.tool_calls_json ? (JSON.parse(r.tool_calls_json) as ToolCallTrace[]) : undefined,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export function addMessage(msg: {
  id?: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolCalls?: ToolCallTrace[];
  status?: 'complete' | 'streaming' | 'error' | 'awaiting_confirmation';
}): ChatMessage {
  const db = getDb();
  const id = msg.id ?? crypto.randomUUID();
  const now = new Date().toISOString();
  const status = msg.status ?? 'complete';
  db.prepare(
    'INSERT INTO messages (id, session_id, role, content, tool_calls_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    msg.sessionId,
    msg.role,
    msg.content,
    msg.toolCalls ? JSON.stringify(msg.toolCalls) : null,
    status,
    now
  );
  touchSession(msg.sessionId);
  return {
    id,
    sessionId: msg.sessionId,
    role: msg.role,
    content: msg.content,
    toolCalls: msg.toolCalls,
    status,
    createdAt: now,
  };
}

export function updateMessage(
  id: string,
  updates: {
    content?: string;
    toolCalls?: ToolCallTrace[];
    status?: 'complete' | 'streaming' | 'error' | 'awaiting_confirmation';
  }
): void {
  const db = getDb();
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as
    | { content: string; tool_calls_json: string | null; status: string }
    | undefined;
  if (!row) return;
  const content = updates.content !== undefined ? updates.content : row.content;
  const toolCallsJson =
    updates.toolCalls !== undefined ? JSON.stringify(updates.toolCalls) : row.tool_calls_json;
  const status = updates.status !== undefined ? updates.status : row.status;
  db.prepare('UPDATE messages SET content = ?, tool_calls_json = ?, status = ? WHERE id = ?').run(
    content,
    toolCallsJson,
    status,
    id
  );
}

// Memories
export function listMemoriesRaw(): Array<MemoryItem & { embedding: number[] | null }> {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM memories ORDER BY importance DESC, updated_at DESC').all() as Array<{
    id: string;
    category: MemoryCategory;
    content: string;
    importance: number;
    source_session_id: string | null;
    embedding_json: string | null;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    content: r.content,
    importance: r.importance,
    sourceSessionId: r.source_session_id,
    embedding: r.embedding_json ? (JSON.parse(r.embedding_json) as number[]) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function insertMemoryRow(input: {
  category: MemoryCategory;
  content: string;
  importance: number;
  sourceSessionId: string | null;
  embedding: number[] | null;
}): MemoryItem {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO memories (id, category, content, importance, source_session_id, embedding_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    input.category,
    input.content,
    input.importance,
    input.sourceSessionId,
    input.embedding ? JSON.stringify(input.embedding) : null,
    now,
    now
  );
  return {
    id,
    category: input.category,
    content: input.content,
    importance: input.importance,
    sourceSessionId: input.sourceSessionId,
    createdAt: now,
    updatedAt: now,
  };
}

export function updateMemoryRow(
  id: string,
  updates: { category?: MemoryCategory; content?: string; importance?: number; embedding?: number[] | null }
): MemoryItem | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as
    | {
        id: string;
        category: MemoryCategory;
        content: string;
        importance: number;
        source_session_id: string | null;
        embedding_json: string | null;
        created_at: string;
      }
    | undefined;
  if (!row) return null;
  const now = new Date().toISOString();
  const category = updates.category ?? row.category;
  const content = updates.content ?? row.content;
  const importance = updates.importance ?? row.importance;
  const embeddingJson =
    updates.embedding !== undefined
      ? updates.embedding
        ? JSON.stringify(updates.embedding)
        : null
      : row.embedding_json;

  db.prepare(
    'UPDATE memories SET category = ?, content = ?, importance = ?, embedding_json = ?, updated_at = ? WHERE id = ?'
  ).run(category, content, importance, embeddingJson, now, id);

  return {
    id: row.id,
    category,
    content,
    importance,
    sourceSessionId: row.source_session_id,
    createdAt: row.created_at,
    updatedAt: now,
  };
}

export function deleteMemoryRow(id: string): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM memories WHERE id = ?').run(id).changes > 0;
}

export function clearAllMemories(): number {
  const db = getDb();
  return db.prepare('DELETE FROM memories').run().changes;
}

// Notes
export function listNotes(search = ''): NoteItem[] {
  const db = getDb();
  const rows = search.trim()
    ? (db
        .prepare('SELECT * FROM notes WHERE title LIKE ? OR content LIKE ? ORDER BY updated_at DESC')
        .all(`%${search.trim()}%`, `%${search.trim()}%`) as Array<{
        id: string;
        title: string;
        content: string;
        tags_json: string;
        created_at: string;
        updated_at: string;
      }>)
    : (db.prepare('SELECT * FROM notes ORDER BY updated_at DESC').all() as Array<{
        id: string;
        title: string;
        content: string;
        tags_json: string;
        created_at: string;
        updated_at: string;
      }>);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    content: r.content,
    tags: JSON.parse(r.tags_json) as string[],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function createNote(title: string, content: string, tags: string[] = []): NoteItem {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO notes (id, title, content, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, title, content, JSON.stringify(tags), now, now);
  return { id, title, content, tags, createdAt: now, updatedAt: now };
}

export function updateNote(
  id: string,
  updates: { title?: string; content?: string; tags?: string[] }
): NoteItem | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as
    | { id: string; title: string; content: string; tags_json: string; created_at: string }
    | undefined;
  if (!row) return null;
  const now = new Date().toISOString();
  const title = updates.title ?? row.title;
  const content = updates.content ?? row.content;
  const tags = updates.tags ?? (JSON.parse(row.tags_json) as string[]);
  db.prepare('UPDATE notes SET title = ?, content = ?, tags_json = ?, updated_at = ? WHERE id = ?').run(
    title,
    content,
    JSON.stringify(tags),
    now,
    id
  );
  return { id, title, content, tags, createdAt: row.created_at, updatedAt: now };
}

export function deleteNote(id: string): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM notes WHERE id = ?').run(id).changes > 0;
}

// Tasks
export function listTasks(): TaskItem[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM tasks ORDER BY created_at DESC').all() as Array<{
    id: string;
    title: string;
    description: string;
    status: 'todo' | 'in_progress' | 'done';
    priority: 'low' | 'medium' | 'high';
    due_at: string | null;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    status: r.status,
    priority: r.priority,
    dueAt: r.due_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function createTask(input: {
  title: string;
  description?: string;
  priority?: 'low' | 'medium' | 'high';
  dueAt?: string | null;
}): TaskItem {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const description = input.description ?? '';
  const priority = input.priority ?? 'medium';
  const dueAt = input.dueAt ?? null;
  db.prepare(
    'INSERT INTO tasks (id, title, description, status, priority, due_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, input.title, description, 'todo', priority, dueAt, now, now);
  return {
    id,
    title: input.title,
    description,
    status: 'todo',
    priority,
    dueAt,
    createdAt: now,
    updatedAt: now,
  };
}

export function updateTask(
  id: string,
  updates: {
    title?: string;
    description?: string;
    status?: 'todo' | 'in_progress' | 'done';
    priority?: 'low' | 'medium' | 'high';
    dueAt?: string | null;
  }
): TaskItem | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
    | {
        id: string;
        title: string;
        description: string;
        status: 'todo' | 'in_progress' | 'done';
        priority: 'low' | 'medium' | 'high';
        due_at: string | null;
        created_at: string;
      }
    | undefined;
  if (!row) return null;
  const now = new Date().toISOString();
  const title = updates.title ?? row.title;
  const description = updates.description ?? row.description;
  const status = updates.status ?? row.status;
  const priority = updates.priority ?? row.priority;
  const dueAt = updates.dueAt !== undefined ? updates.dueAt : row.due_at;
  db.prepare(
    'UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, due_at = ?, updated_at = ? WHERE id = ?'
  ).run(title, description, status, priority, dueAt, now, id);
  return {
    id,
    title,
    description,
    status,
    priority,
    dueAt,
    createdAt: row.created_at,
    updatedAt: now,
  };
}

export function deleteTask(id: string): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM tasks WHERE id = ?').run(id).changes > 0;
}

// Reminders
export function listReminders(): ReminderItem[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM reminders ORDER BY remind_at ASC').all() as Array<{
    id: string;
    message: string;
    remind_at: string;
    completed: number;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    message: r.message,
    remindAt: r.remind_at,
    completed: Boolean(r.completed),
    createdAt: r.created_at,
  }));
}

export function createReminder(message: string, remindAt: string): ReminderItem {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO reminders (id, message, remind_at, completed, created_at) VALUES (?, ?, ?, 0, ?)'
  ).run(id, message, remindAt, now);
  return { id, message, remindAt, completed: false, createdAt: now };
}

export function toggleReminder(id: string, completed: boolean): ReminderItem | null {
  const db = getDb();
  db.prepare('UPDATE reminders SET completed = ? WHERE id = ?').run(completed ? 1 : 0, id);
  const row = db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as
    | { id: string; message: string; remind_at: string; completed: number; created_at: string }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    message: row.message,
    remindAt: row.remind_at,
    completed: Boolean(row.completed),
    createdAt: row.created_at,
  };
}

export function deleteReminder(id: string): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM reminders WHERE id = ?').run(id).changes > 0;
}

// Tool Logs
export function insertToolLog(entry: {
  sessionId: string | null;
  toolName: string;
  args: unknown;
  result: unknown;
  status: 'success' | 'error' | 'denied' | 'pending';
  requiresConfirmation: boolean;
  approved: boolean | null;
  durationMs: number;
}): ToolLogItem {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const argsJson = JSON.stringify(entry.args ?? {});
  const resultJson = JSON.stringify(entry.result ?? {});
  db.prepare(
    `INSERT INTO tool_logs (id, session_id, tool_name, arguments_json, result_json, status, requires_confirmation, approved, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.sessionId,
    entry.toolName,
    argsJson,
    resultJson,
    entry.status,
    entry.requiresConfirmation ? 1 : 0,
    entry.approved === null ? null : entry.approved ? 1 : 0,
    entry.durationMs,
    now
  );
  return {
    id,
    sessionId: entry.sessionId,
    toolName: entry.toolName,
    argumentsJson: argsJson,
    resultJson,
    status: entry.status,
    requiresConfirmation: entry.requiresConfirmation,
    approved: entry.approved,
    durationMs: entry.durationMs,
    createdAt: now,
  };
}

export function listToolLogs(limit = 100): ToolLogItem[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM tool_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<{
    id: string;
    session_id: string | null;
    tool_name: string;
    arguments_json: string;
    result_json: string;
    status: 'success' | 'error' | 'denied' | 'pending';
    requires_confirmation: number;
    approved: number | null;
    duration_ms: number;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    toolName: r.tool_name,
    argumentsJson: r.arguments_json,
    resultJson: r.result_json,
    status: r.status,
    requiresConfirmation: Boolean(r.requires_confirmation),
    approved: r.approved === null ? null : Boolean(r.approved),
    durationMs: r.duration_ms,
    createdAt: r.created_at,
  }));
}

export function clearToolLogs(): number {
  const db = getDb();
  return db.prepare('DELETE FROM tool_logs').run().changes;
}

// Pending Actions
export function savePendingAction(input: {
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  conversationState: unknown;
}): PendingAction {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO pending_actions (id, session_id, tool_name, arguments_json, reason, conversation_state_json, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(
    id,
    input.sessionId,
    input.toolName,
    JSON.stringify(input.args),
    input.reason,
    JSON.stringify(input.conversationState),
    now
  );
  return {
    id,
    sessionId: input.sessionId,
    toolName: input.toolName,
    args: input.args,
    reason: input.reason,
    status: 'pending',
    createdAt: now,
  };
}

export function getPendingAction(id: string): (PendingAction & { conversationState: unknown }) | null {
  const db = getDb();
  const r = db.prepare('SELECT * FROM pending_actions WHERE id = ?').get(id) as
    | {
        id: string;
        session_id: string;
        tool_name: string;
        arguments_json: string;
        reason: string;
        conversation_state_json: string;
        status: 'pending' | 'approved' | 'denied';
        created_at: string;
      }
    | undefined;
  if (!r) return null;
  return {
    id: r.id,
    sessionId: r.session_id,
    toolName: r.tool_name,
    args: JSON.parse(r.arguments_json) as Record<string, unknown>,
    reason: r.reason,
    status: r.status,
    createdAt: r.created_at,
    conversationState: JSON.parse(r.conversation_state_json),
  };
}

export function resolvePendingAction(id: string, status: 'approved' | 'denied'): void {
  const db = getDb();
  db.prepare('UPDATE pending_actions SET status = ? WHERE id = ?').run(status, id);
}
