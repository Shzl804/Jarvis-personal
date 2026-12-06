import * as cheerio from 'cheerio';
import { execFile } from 'child_process';
import fs from 'fs';
import mammoth from 'mammoth';
import * as math from 'mathjs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import type { ToolDefinitionMeta } from '../../shared/types.ts';
import type { UnifiedToolSchema } from '../ai/llmRouter.ts';
import {
  WORKSPACE_DIR,
  createNote,
  createReminder,
  createTask,
  deleteNote,
  deleteTask,
  getSettings,
  listNotes,
  listReminders,
  listTasks,
  updateNote,
  updateTask,
} from '../db/database.ts';
import {
  createMemory,
  removeMemory,
  searchMemoriesSemantic,
} from '../memory/memoryManager.ts';

const execFileAsync = promisify(execFile);

export interface RegisteredTool {
  meta: ToolDefinitionMeta;
  schema: UnifiedToolSchema;
  execute: (
    args: Record<string, unknown>,
    context: { sessionId: string }
  ) => Promise<Record<string, unknown>>;
}

export function resolveSafeWorkspacePath(relativePath: string): string {
  const cleaned = (relativePath || '').replace(/^\/+/, '');
  const resolved = path.resolve(WORKSPACE_DIR, cleaned);
  if (resolved !== WORKSPACE_DIR && !resolved.startsWith(WORKSPACE_DIR + path.sep)) {
    throw new Error('Access denied: Path escapes the sandboxed JARVIS workspace.');
  }
  return resolved;
}

export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are permitted.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Blocked private, loopback, or link-local network address.');
  }
  return parsed;
}

async function readWorkspaceFileText(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') {
    const pdfParseModule = await import('pdf-parse');
    const pdfParse = (pdfParseModule.default || pdfParseModule) as unknown as (
      buf: Buffer
    ) => Promise<{ text: string }>;
    const buffer = fs.readFileSync(filePath);
    const parsed = await pdfParse(buffer);
    return parsed.text;
  }
  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }
  return fs.readFileSync(filePath, 'utf-8');
}

const SAFE_WORKSPACE_COMMANDS = new Map<string, { bin: string; args: string[] }>([
  ['pwd', { bin: 'pwd', args: [] }],
  ['ls', { bin: 'ls', args: ['-la'] }],
  ['node_version', { bin: 'node', args: ['-v'] }],
  ['npm_version', { bin: 'npm', args: ['-v'] }],
  ['git_status', { bin: 'git', args: ['status', '--short'] }],
  ['git_log', { bin: 'git', args: ['log', '-n', '5', '--oneline'] }],
]);

export const TOOL_REGISTRY: RegisteredTool[] = [
  // === SYSTEM TOOLS ===
  {
    meta: {
      name: 'get_current_datetime',
      category: 'system',
      description: 'Get current date, time, timezone, and Unix timestamp.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'get_current_datetime',
      description: 'Returns the current server date, local time, ISO timestamp, and timezone.',
      parameters: {
        type: 'object',
        properties: {
          timezone: {
            type: 'string',
            description: 'Optional IANA timezone name like Asia/Karachi or America/New_York.',
          },
        },
      },
    },
    execute: async (args) => {
      const now = new Date();
      const tz = typeof args.timezone === 'string' && args.timezone.trim() ? args.timezone.trim() : undefined;
      let formatted = now.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'long' });
      if (tz) {
        try {
          formatted = now.toLocaleString('en-US', {
            timeZone: tz,
            dateStyle: 'full',
            timeStyle: 'long',
          });
        } catch {
          formatted = `${now.toISOString()} (invalid timezone "${tz}", using UTC)`;
        }
      }
      return {
        iso: now.toISOString(),
        formatted,
        unixSeconds: Math.floor(now.getTime() / 1000),
      };
    },
  },
  {
    meta: {
      name: 'get_system_info',
      category: 'system',
      description: 'Check OS, CPU cores/load, RAM usage, uptime, and disk storage.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'get_system_info',
      description: 'Retrieves real host OS, CPU load, memory usage, and workspace storage availability.',
      parameters: { type: 'object', properties: {} },
    },
    execute: async () => {
      const totalMemGb = os.totalmem() / 1024 ** 3;
      const freeMemGb = os.freemem() / 1024 ** 3;
      const usedMemGb = totalMemGb - freeMemGb;
      let diskInfo: Record<string, unknown> = { available: 'unknown' };
      try {
        const stats = fs.statfsSync(WORKSPACE_DIR);
        const totalDiskGb = (stats.blocks * stats.bsize) / 1024 ** 3;
        const availDiskGb = (stats.bavail * stats.bsize) / 1024 ** 3;
        diskInfo = {
          totalGb: Number(totalDiskGb.toFixed(2)),
          availableGb: Number(availDiskGb.toFixed(2)),
        };
      } catch {
        // Ignore statfs unavailability
      }
      return {
        platform: os.platform(),
        release: os.release(),
        arch: os.arch(),
        cpus: os.cpus().length,
        cpuModel: os.cpus()[0]?.model ?? 'unknown',
        loadAvg1m5m15m: os.loadavg().map((n) => Number(n.toFixed(2))),
        memory: {
          totalGb: Number(totalMemGb.toFixed(2)),
          usedGb: Number(usedMemGb.toFixed(2)),
          freeGb: Number(freeMemGb.toFixed(2)),
          usagePercent: Number(((usedMemGb / totalMemGb) * 100).toFixed(1)),
        },
        storage: diskInfo,
        uptimeHours: Number((os.uptime() / 3600).toFixed(2)),
      };
    },
  },
  {
    meta: {
      name: 'run_approved_command',
      category: 'system',
      description: 'Run an allowlisted diagnostic command inside the sandboxed workspace (requires confirmation).',
      requiresConfirmation: true,
      availability: 'free_local',
    },
    schema: {
      name: 'run_approved_command',
      description:
        'Executes a strictly allowlisted diagnostic command (pwd, ls, node_version, npm_version, git_status, git_log) inside the sandboxed workspace after user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          commandKey: {
            type: 'string',
            description: 'The allowlisted command preset to run.',
            enum: ['pwd', 'ls', 'node_version', 'npm_version', 'git_status', 'git_log'],
          },
        },
        required: ['commandKey'],
      },
    },
    execute: async (args) => {
      const key = String(args.commandKey || '');
      const cmd = SAFE_WORKSPACE_COMMANDS.get(key);
      if (!cmd) {
        return {
          error: `Command "${key}" is not in the approved safe command allowlist.`,
          allowedCommands: Array.from(SAFE_WORKSPACE_COMMANDS.keys()),
        };
      }
      const { stdout, stderr } = await execFileAsync(cmd.bin, cmd.args, {
        cwd: WORKSPACE_DIR,
        timeout: 5000,
      });
      return {
        command: `${cmd.bin} ${cmd.args.join(' ')}`.trim(),
        stdout: stdout.trim(),
        stderr: stderr.trim(),
      };
    },
  },

  // === FILE TOOLS (WORKSPACE SANDBOXED) ===
  {
    meta: {
      name: 'list_workspace_files',
      category: 'file',
      description: 'List all files inside the sandboxed JARVIS workspace.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'list_workspace_files',
      description: 'Lists files in the sandboxed JARVIS workspace directory.',
      parameters: {
        type: 'object',
        properties: {
          subpath: { type: 'string', description: 'Optional relative subfolder path.' },
        },
      },
    },
    execute: async (args) => {
      const target = resolveSafeWorkspacePath(String(args.subpath || ''));
      if (!fs.existsSync(target)) {
        return { files: [] };
      }
      const entries = fs.readdirSync(target, { withFileTypes: true });
      const files = entries.map((e) => {
        const full = path.join(target, e.name);
        const stat = fs.statSync(full);
        return {
          name: e.name,
          isDirectory: e.isDirectory(),
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        };
      });
      return { workspaceRoot: 'jarvis_workspace', files };
    },
  },
  {
    meta: {
      name: 'read_workspace_file',
      category: 'file',
      description: 'Read TXT, Markdown, JSON, code, PDF, or DOCX files from the workspace.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'read_workspace_file',
      description: 'Reads text content from TXT, MD, JSON, code, PDF, or DOCX files inside the JARVIS workspace.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Relative path inside jarvis_workspace.' },
        },
        required: ['filePath'],
      },
    },
    execute: async (args) => {
      const filePath = resolveSafeWorkspacePath(String(args.filePath || ''));
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        return { error: `File not found: ${args.filePath}` };
      }
      const text = await readWorkspaceFileText(filePath);
      return {
        filePath: String(args.filePath),
        length: text.length,
        content: text.slice(0, 16000),
        truncated: text.length > 16000,
      };
    },
  },
  {
    meta: {
      name: 'write_workspace_file',
      category: 'file',
      description: 'Create or update a TXT, Markdown, JSON, or code file in the workspace.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'write_workspace_file',
      description: 'Creates or updates a text/Markdown/code file inside jarvis_workspace.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Relative file path inside jarvis_workspace.' },
          content: { type: 'string', description: 'Full file content to write.' },
        },
        required: ['filePath', 'content'],
      },
    },
    execute: async (args) => {
      const target = resolveSafeWorkspacePath(String(args.filePath || ''));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const content = String(args.content ?? '');
      fs.writeFileSync(target, content, 'utf-8');
      return {
        saved: true,
        filePath: String(args.filePath),
        bytesWritten: Buffer.byteLength(content, 'utf-8'),
      };
    },
  },
  {
    meta: {
      name: 'search_workspace_files',
      category: 'file',
      description: 'Search text across all readable documents in the workspace.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'search_workspace_files',
      description: 'Searches for a keyword or phrase across documents inside jarvis_workspace.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keyword or phrase.' },
        },
        required: ['query'],
      },
    },
    execute: async (args) => {
      const query = String(args.query || '').toLowerCase();
      if (!query) return { matches: [] };
      const entries = fs.readdirSync(WORKSPACE_DIR, { withFileTypes: true });
      const matches: Array<{ file: string; snippet: string }> = [];
      for (const e of entries) {
        if (e.isDirectory()) continue;
        const full = path.join(WORKSPACE_DIR, e.name);
        try {
          const text = await readWorkspaceFileText(full);
          const idx = text.toLowerCase().indexOf(query);
          if (idx !== -1) {
            const start = Math.max(0, idx - 60);
            const end = Math.min(text.length, idx + 140);
            matches.push({ file: e.name, snippet: text.slice(start, end) });
          }
        } catch {
          // Skip unreadable files
        }
      }
      return { query, matches };
    },
  },
  {
    meta: {
      name: 'delete_workspace_file',
      category: 'file',
      description: 'Delete a file from the sandboxed workspace (requires confirmation).',
      requiresConfirmation: true,
      availability: 'free_local',
    },
    schema: {
      name: 'delete_workspace_file',
      description: 'Deletes a file from jarvis_workspace after explicit user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Relative path inside jarvis_workspace.' },
        },
        required: ['filePath'],
      },
    },
    execute: async (args) => {
      const target = resolveSafeWorkspacePath(String(args.filePath || ''));
      if (!fs.existsSync(target)) {
        return { deleted: false, reason: 'File does not exist.' };
      }
      fs.unlinkSync(target);
      return { deleted: true, filePath: String(args.filePath) };
    },
  },

  // === PRODUCTIVITY TOOLS ===
  {
    meta: {
      name: 'create_note',
      category: 'productivity',
      description: 'Create and persist a structured note in SQLite.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'create_note',
      description: 'Creates a persistent note with title, content, and optional tags.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Note title.' },
          content: { type: 'string', description: 'Markdown or plain-text note body.' },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional tags.',
          },
        },
        required: ['title', 'content'],
      },
    },
    execute: async (args) => {
      const note = createNote(
        String(args.title || 'Untitled Note'),
        String(args.content || ''),
        Array.isArray(args.tags) ? args.tags.map(String) : []
      );
      return { created: true, note };
    },
  },
  {
    meta: {
      name: 'list_notes',
      category: 'productivity',
      description: 'List or search saved notes.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'list_notes',
      description: 'Lists saved notes or filters them by search query.',
      parameters: {
        type: 'object',
        properties: {
          search: { type: 'string', description: 'Optional search filter.' },
        },
      },
    },
    execute: async (args) => {
      const notes = listNotes(typeof args.search === 'string' ? args.search : '');
      return { count: notes.length, notes };
    },
  },
  {
    meta: {
      name: 'update_note',
      category: 'productivity',
      description: 'Update an existing note by ID.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'update_note',
      description: 'Updates title, content, or tags of an existing note.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Note ID.' },
          title: { type: 'string', description: 'Updated title.' },
          content: { type: 'string', description: 'Updated content.' },
        },
        required: ['id'],
      },
    },
    execute: async (args) => {
      const updated = updateNote(String(args.id), {
        title: typeof args.title === 'string' ? args.title : undefined,
        content: typeof args.content === 'string' ? args.content : undefined,
      });
      return updated ? { updated: true, note: updated } : { error: 'Note not found.' };
    },
  },
  {
    meta: {
      name: 'delete_note',
      category: 'productivity',
      description: 'Delete a saved note (requires confirmation).',
      requiresConfirmation: true,
      availability: 'free_local',
    },
    schema: {
      name: 'delete_note',
      description: 'Deletes a note permanently after user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Note ID.' },
        },
        required: ['id'],
      },
    },
    execute: async (args) => {
      const ok = deleteNote(String(args.id));
      return { deleted: ok, id: args.id };
    },
  },
  {
    meta: {
      name: 'create_task',
      category: 'productivity',
      description: 'Create a task or to-do item with priority and optional due date.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'create_task',
      description: 'Creates a task item in the persistent task manager.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Task title.' },
          description: { type: 'string', description: 'Task details.' },
          priority: {
            type: 'string',
            enum: ['low', 'medium', 'high'],
            description: 'Task priority level.',
          },
          dueAt: { type: 'string', description: 'Optional ISO due date/time.' },
        },
        required: ['title'],
      },
    },
    execute: async (args) => {
      const task = createTask({
        title: String(args.title),
        description: typeof args.description === 'string' ? args.description : '',
        priority:
          args.priority === 'low' || args.priority === 'high' ? args.priority : 'medium',
        dueAt: typeof args.dueAt === 'string' ? args.dueAt : null,
      });
      return { created: true, task };
    },
  },
  {
    meta: {
      name: 'list_tasks',
      category: 'productivity',
      description: 'Retrieve current tasks and to-do items.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'list_tasks',
      description: 'Lists all tasks from the persistent task board.',
      parameters: { type: 'object', properties: {} },
    },
    execute: async () => {
      const tasks = listTasks();
      return { count: tasks.length, tasks };
    },
  },
  {
    meta: {
      name: 'update_task_status',
      category: 'productivity',
      description: 'Update task status (todo, in_progress, done).',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'update_task_status',
      description: 'Updates a task status or priority.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Task ID.' },
          status: {
            type: 'string',
            enum: ['todo', 'in_progress', 'done'],
            description: 'New task status.',
          },
        },
        required: ['id', 'status'],
      },
    },
    execute: async (args) => {
      const status =
        args.status === 'in_progress' || args.status === 'done' ? args.status : 'todo';
      const updated = updateTask(String(args.id), { status });
      return updated ? { updated: true, task: updated } : { error: 'Task not found.' };
    },
  },
  {
    meta: {
      name: 'delete_task',
      category: 'productivity',
      description: 'Delete a task permanently (requires confirmation).',
      requiresConfirmation: true,
      availability: 'free_local',
    },
    schema: {
      name: 'delete_task',
      description: 'Deletes a task permanently after user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Task ID.' },
        },
        required: ['id'],
      },
    },
    execute: async (args) => {
      const ok = deleteTask(String(args.id));
      return { deleted: ok, id: args.id };
    },
  },
  {
    meta: {
      name: 'create_reminder',
      category: 'productivity',
      description: 'Create a timed reminder.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'create_reminder',
      description: 'Creates a reminder for a future date/time (ISO string).',
      parameters: {
        type: 'object',
        properties: {
          message: { type: 'string', description: 'Reminder text.' },
          remindAt: { type: 'string', description: 'ISO 8601 date-time for the reminder.' },
        },
        required: ['message', 'remindAt'],
      },
    },
    execute: async (args) => {
      const reminder = createReminder(String(args.message), String(args.remindAt));
      return { created: true, reminder };
    },
  },
  {
    meta: {
      name: 'list_reminders',
      category: 'productivity',
      description: 'List active and completed reminders.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'list_reminders',
      description: 'Lists all reminders.',
      parameters: { type: 'object', properties: {} },
    },
    execute: async () => {
      const reminders = listReminders();
      return { count: reminders.length, reminders };
    },
  },

  // === MEMORY TOOLS ===
  {
    meta: {
      name: 'save_long_term_memory',
      category: 'productivity',
      description: 'Explicitly save a durable preference, project, or instruction to long-term memory.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'save_long_term_memory',
      description:
        'Stores a durable long-term memory (preference, project, workflow, instruction, or fact). Never store passwords or API keys.',
      parameters: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['preference', 'project', 'workflow', 'instruction', 'fact', 'command'],
            description: 'Memory category.',
          },
          content: { type: 'string', description: 'Concise factual statement to remember.' },
          importance: { type: 'integer', description: 'Importance 1 (low) to 5 (critical).' },
        },
        required: ['category', 'content'],
      },
    },
    execute: async (args, ctx) => {
      const mem = await createMemory({
        category: (args.category as 'preference') || 'fact',
        content: String(args.content || ''),
        importance: typeof args.importance === 'number' ? args.importance : 4,
        sourceSessionId: ctx.sessionId,
      });
      return { saved: true, memory: mem };
    },
  },
  {
    meta: {
      name: 'search_memories',
      category: 'productivity',
      description: 'Search semantic long-term memory for past context or preferences.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'search_memories',
      description: 'Searches long-term semantic memory for relevant stored facts or preferences.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Semantic search query.' },
        },
        required: ['query'],
      },
    },
    execute: async (args) => {
      const matches = await searchMemoriesSemantic(String(args.query || ''), 6, 0.05);
      return { count: matches.length, matches };
    },
  },
  {
    meta: {
      name: 'forget_memory',
      category: 'productivity',
      description: 'Delete a specific long-term memory by ID (requires confirmation).',
      requiresConfirmation: true,
      availability: 'free_local',
    },
    schema: {
      name: 'forget_memory',
      description: 'Deletes a stored memory entry by ID after user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Memory ID.' },
        },
        required: ['id'],
      },
    },
    execute: async (args) => {
      const ok = removeMemory(String(args.id));
      return { deleted: ok, id: args.id };
    },
  },

  // === WEB TOOLS ===
  {
    meta: {
      name: 'web_search',
      category: 'web',
      description: 'Search the internet using free DuckDuckGo Instant Answer & HTML search.',
      requiresConfirmation: false,
      availability: 'free_internet',
    },
    schema: {
      name: 'web_search',
      description: 'Searches the public web for current information and returns structured results.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Web search query.' },
        },
        required: ['query'],
      },
    },
    execute: async (args) => {
      const query = String(args.query || '').trim();
      if (!query) return { error: 'Query is empty.' };

      const results: Array<{ title: string; url: string; snippet: string }> = [];

      try {
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const resp = await fetch(ddgUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
          },
        });
        const html = await resp.text();
        const $ = cheerio.load(html);
        $('.result').each((_, el) => {
          if (results.length >= 6) return;
          const titleEl = $(el).find('.result__a');
          const snippetEl = $(el).find('.result__snippet');
          const title = titleEl.text().trim();
          const href = titleEl.attr('href') || '';
          const snippet = snippetEl.text().trim();
          if (title && href) {
            results.push({ title, url: href, snippet });
          }
        });
      } catch {
        // Fallback to DuckDuckGo JSON API
      }

      if (results.length === 0) {
        try {
          const apiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
          const resp = await fetch(apiUrl);
          const data = (await resp.json()) as {
            AbstractText?: string;
            AbstractURL?: string;
            Heading?: string;
            RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
          };
          if (data.AbstractText && data.AbstractURL) {
            results.push({
              title: data.Heading || query,
              url: data.AbstractURL,
              snippet: data.AbstractText,
            });
          }
          for (const topic of data.RelatedTopics ?? []) {
            if (results.length >= 6) break;
            if (topic.Text && topic.FirstURL) {
              results.push({
                title: topic.Text.slice(0, 70),
                url: topic.FirstURL,
                snippet: topic.Text,
              });
            }
          }
        } catch (err) {
          return {
            error: `Web search unavailable: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }

      return { query, resultCount: results.length, results };
    },
  },
  {
    meta: {
      name: 'fetch_webpage',
      category: 'web',
      description: 'Retrieve and extract readable text from a public HTTP/HTTPS URL (SSRF-safe).',
      requiresConfirmation: false,
      availability: 'free_internet',
    },
    schema: {
      name: 'fetch_webpage',
      description: 'Fetches and extracts readable title and body text from a public web URL.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Public http:// or https:// URL.' },
        },
        required: ['url'],
      },
    },
    execute: async (args) => {
      const parsed = assertSafeExternalUrl(String(args.url || ''));
      const resp = await fetch(parsed.toString(), {
        headers: { 'User-Agent': 'JARVIS-Assistant/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return { error: `HTTP ${resp.status} while fetching ${parsed.toString()}` };
      }
      const html = await resp.text();
      const $ = cheerio.load(html);
      $('script, style, nav, footer, noscript').remove();
      const title = $('title').text().trim();
      const text = $('body').text().replace(/\s+/g, ' ').trim();
      return {
        url: parsed.toString(),
        title,
        content: text.slice(0, 12000),
        truncated: text.length > 12000,
      };
    },
  },
  {
    meta: {
      name: 'get_weather',
      category: 'integrations',
      description: 'Get live current weather and 3-day forecast using free Open-Meteo API.',
      requiresConfirmation: false,
      availability: 'free_internet',
    },
    schema: {
      name: 'get_weather',
      description: 'Retrieves real-time weather conditions and 3-day forecast for any city using Open-Meteo.',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'City name, e.g. Karachi, London, Tokyo.' },
        },
        required: ['city'],
      },
    },
    execute: async (args) => {
      const city = String(args.city || '').trim();
      if (!city) return { error: 'City name is required.' };
      const geoResp = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
        { signal: AbortSignal.timeout(6000) }
      );
      const geoData = (await geoResp.json()) as {
        results?: Array<{
          name: string;
          country: string;
          latitude: number;
          longitude: number;
          timezone: string;
        }>;
      };
      const place = geoData.results?.[0];
      if (!place) {
        return { error: `Location "${city}" not found.` };
      }
      const wxResp = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto`,
        { signal: AbortSignal.timeout(6000) }
      );
      const wx = await wxResp.json();
      return {
        location: `${place.name}, ${place.country}`,
        timezone: place.timezone,
        current: wx.current,
        daily: wx.daily,
        source: 'Open-Meteo (free, no API key)',
      };
    },
  },
  {
    meta: {
      name: 'get_tech_news',
      category: 'integrations',
      description: 'Retrieve current top technology stories via free Hacker News Firebase API.',
      requiresConfirmation: false,
      availability: 'free_internet',
    },
    schema: {
      name: 'get_tech_news',
      description: 'Fetches top live technology headlines from Hacker News.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', description: 'Number of headlines (1-10).' },
        },
      },
    },
    execute: async (args) => {
      const count = Math.min(10, Math.max(1, Number(args.limit) || 5));
      const idsResp = await fetch('https://hacker-news.firebaseio.com/v0/topstories.json', {
        signal: AbortSignal.timeout(6000),
      });
      const ids = ((await idsResp.json()) as number[]).slice(0, count);
      const stories = await Promise.all(
        ids.map(async (id) => {
          const r = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
          const item = (await r.json()) as { title?: string; url?: string; score?: number };
          return {
            title: item.title,
            url: item.url || `https://news.ycombinator.com/item?id=${id}`,
            score: item.score,
          };
        })
      );
      return { source: 'Hacker News API (free)', stories };
    },
  },

  // === MATH & DEVELOPER TOOLS ===
  {
    meta: {
      name: 'calculate_math',
      category: 'math',
      description: 'Evaluate expressions, percentages, and unit conversions safely via mathjs.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'calculate_math',
      description:
        'Safely evaluates mathematical expressions, percentages, algebra, and unit conversions (e.g., "15% of 2400", "12 km to miles", "sqrt(144) + 5^2").',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'Math or unit conversion expression.' },
        },
        required: ['expression'],
      },
    },
    execute: async (args) => {
      const expr = String(args.expression || '').trim();
      if (!expr) return { error: 'Expression is required.' };
      try {
        const result = math.evaluate(expr);
        return { expression: expr, result: String(result) };
      } catch (err) {
        return {
          expression: expr,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  },
  {
    meta: {
      name: 'date_calculator',
      category: 'math',
      description: 'Calculate date differences or add/subtract days from a date.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'date_calculator',
      description: 'Calculates days between two ISO dates or shifts a date by a number of days.',
      parameters: {
        type: 'object',
        properties: {
          baseDate: { type: 'string', description: 'ISO start date (defaults to today).' },
          targetDate: { type: 'string', description: 'Optional ISO end date for difference.' },
          addDays: { type: 'integer', description: 'Optional days to add or subtract.' },
        },
      },
    },
    execute: async (args) => {
      const start = args.baseDate ? new Date(String(args.baseDate)) : new Date();
      if (Number.isNaN(start.getTime())) return { error: 'Invalid baseDate.' };
      if (args.targetDate) {
        const end = new Date(String(args.targetDate));
        if (Number.isNaN(end.getTime())) return { error: 'Invalid targetDate.' };
        const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        return { baseDate: start.toISOString(), targetDate: end.toISOString(), diffDays };
      }
      const delta = Number(args.addDays) || 0;
      const result = new Date(start.getTime() + delta * 86400000);
      return {
        baseDate: start.toISOString(),
        addDays: delta,
        resultIso: result.toISOString(),
        formatted: result.toDateString(),
      };
    },
  },
  {
    meta: {
      name: 'analyze_workspace_code',
      category: 'developer',
      description: 'Inspect code files inside jarvis_workspace for debugging and architectural review.',
      requiresConfirmation: false,
      availability: 'free_local',
    },
    schema: {
      name: 'analyze_workspace_code',
      description: 'Reads and returns line-numbered code files from jarvis_workspace for debugging or explanation.',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Relative path to code file in jarvis_workspace.' },
        },
        required: ['filePath'],
      },
    },
    execute: async (args) => {
      const target = resolveSafeWorkspacePath(String(args.filePath || ''));
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return { error: `Code file "${args.filePath}" not found in workspace.` };
      }
      const raw = fs.readFileSync(target, 'utf-8');
      const lines = raw.split('\n');
      const numbered = lines
        .slice(0, 250)
        .map((l, idx) => `${idx + 1}: ${l}`)
        .join('\n');
      return {
        filePath: String(args.filePath),
        lineCount: lines.length,
        preview: numbered,
      };
    },
  },
  {
    meta: {
      name: 'get_integration_status',
      category: 'integrations',
      description: 'Report which external integrations (Calendar, Email, YouTube) require credentials.',
      requiresConfirmation: false,
      availability: 'requires_external_credentials',
    },
    schema: {
      name: 'get_integration_status',
      description:
        'Checks availability of optional integrations (Calendar, Gmail, YouTube) and clearly reports required credentials.',
      parameters: { type: 'object', properties: {} },
    },
    execute: async () => {
      return {
        integrations: [
          { name: 'Weather (Open-Meteo)', status: 'active_free', requiresCredentials: false },
          { name: 'Tech News (Hacker News)', status: 'active_free', requiresCredentials: false },
          {
            name: 'Google Calendar',
            status: 'not_connected',
            requiresCredentials: true,
            note: 'Requires Google Workspace OAuth scopes (calendar.events).',
          },
          {
            name: 'Gmail / Email',
            status: 'not_connected',
            requiresCredentials: true,
            note: 'Requires Google Workspace OAuth scopes (gmail.readonly / gmail.send).',
          },
          {
            name: 'YouTube Data API',
            status: 'not_connected',
            requiresCredentials: true,
            note: 'Requires YouTube Data API v3 key or public oEmbed URL via fetch_webpage.',
          },
        ],
      };
    },
  },
];

export function getToolByName(name: string): RegisteredTool | undefined {
  return TOOL_REGISTRY.find((t) => t.meta.name === name);
}

export function getAllowedToolSchemas(): UnifiedToolSchema[] {
  const settings = getSettings();
  return TOOL_REGISTRY.filter((tool) => {
    if (!settings.allowWebTools && (tool.meta.category === 'web' || tool.meta.name === 'get_weather' || tool.meta.name === 'get_tech_news')) {
      return false;
    }
    if (!settings.allowFileTools && tool.meta.category === 'file') {
      return false;
    }
    if (!settings.allowSystemCommands && tool.meta.name === 'run_approved_command') {
      return false;
    }
    return true;
  }).map((t) => t.schema);
}

export function getToolCatalogMeta(): ToolDefinitionMeta[] {
  return TOOL_REGISTRY.map((t) => t.meta);
}
