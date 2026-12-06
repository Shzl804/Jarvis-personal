import type {
  AgentSSEEvent,
  ChatMessage,
  JarvisSettings,
  MemoryCategory,
  MemoryItem,
  NoteItem,
  ProviderCapabilities,
  ReminderItem,
  Session,
  TaskItem,
  ToolDefinitionMeta,
  ToolLogItem,
  WorkspaceFileInfo,
} from '../../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Providers & Settings
  getProviders: () => requestJson<{ providers: ProviderCapabilities[] }>('/api/providers'),
  fetchProviderModels: (provider: string, baseUrl?: string) =>
    requestJson<{ models: Array<{ id: string; label: string }>; source: string }>(
      '/api/providers/models',
      {
        method: 'POST',
        body: JSON.stringify({ provider, baseUrl }),
      }
    ),
  testProviderConnection: (partial: Partial<JarvisSettings>) =>
    requestJson<{ ok: boolean; provider: string; model: string; reply: string; latencyMs: number }>(
      '/api/providers/test',
      {
        method: 'POST',
        body: JSON.stringify(partial),
      }
    ),
  getSettings: () => requestJson<{ settings: JarvisSettings }>('/api/settings'),
  updateSettings: (partial: Partial<JarvisSettings>) =>
    requestJson<{ settings: JarvisSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(partial),
    }),

  // Sessions
  listSessions: (includeArchived = true, search = '') =>
    requestJson<{ sessions: Session[] }>(
      `/api/sessions?includeArchived=${includeArchived}&search=${encodeURIComponent(search)}`
    ),
  createSession: (title?: string) =>
    requestJson<{ session: Session }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  updateSession: (id: string, updates: { title?: string; pinned?: boolean; archived?: boolean }) =>
    requestJson<{ session: Session }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteSession: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getSessionMessages: (id: string) =>
    requestJson<{ messages: ChatMessage[] }>(`/api/sessions/${encodeURIComponent(id)}/messages`),
  exportSessionUrl: (id: string, format: 'txt' | 'json' | 'md') =>
    `/api/sessions/${encodeURIComponent(id)}/export?format=${format}`,

  // Memories
  listMemories: (query = '') =>
    requestJson<{ memories: MemoryItem[] }>(`/api/memories?q=${encodeURIComponent(query)}`),
  createMemory: (input: { category: MemoryCategory; content: string; importance: number }) =>
    requestJson<{ memory: MemoryItem }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMemory: (
    id: string,
    updates: { category?: MemoryCategory; content?: string; importance?: number }
  ) =>
    requestJson<{ memory: MemoryItem }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteMemory: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  clearAllMemories: () =>
    requestJson<{ clearedCount: number }>('/api/memories', { method: 'DELETE' }),

  // Notes
  listNotes: (q = '') => requestJson<{ notes: NoteItem[] }>(`/api/notes?q=${encodeURIComponent(q)}`),
  createNote: (input: { title: string; content: string; tags?: string[] }) =>
    requestJson<{ note: NoteItem }>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateNote: (id: string, updates: { title?: string; content?: string; tags?: string[] }) =>
    requestJson<{ note: NoteItem }>(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteNote: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Tasks
  listTasks: () => requestJson<{ tasks: TaskItem[] }>('/api/tasks'),
  createTask: (input: {
    title: string;
    description?: string;
    priority?: 'low' | 'medium' | 'high';
    dueAt?: string | null;
  }) =>
    requestJson<{ task: TaskItem }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTask: (id: string, updates: Partial<TaskItem>) =>
    requestJson<{ task: TaskItem }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteTask: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Reminders
  listReminders: () => requestJson<{ reminders: ReminderItem[] }>('/api/reminders'),
  createReminder: (input: { message: string; remindAt: string }) =>
    requestJson<{ reminder: ReminderItem }>('/api/reminders', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  toggleReminder: (id: string, completed: boolean) =>
    requestJson<{ reminder: ReminderItem }>(`/api/reminders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    }),
  deleteReminder: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/reminders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Tools & Workspace
  listTools: () => requestJson<{ tools: ToolDefinitionMeta[] }>('/api/tools'),
  listToolLogs: (limit = 100) =>
    requestJson<{ logs: ToolLogItem[] }>(`/api/tool-logs?limit=${limit}`),
  clearToolLogs: () =>
    requestJson<{ clearedCount: number }>('/api/tool-logs', { method: 'DELETE' }),
  listWorkspaceFiles: () => requestJson<{ files: WorkspaceFileInfo[] }>('/api/workspace/files'),
  uploadWorkspaceFile: (fileName: string, content: string) =>
    requestJson<{ saved: boolean; fileName: string }>('/api/workspace/upload', {
      method: 'POST',
      body: JSON.stringify({ fileName, content }),
    }),
  readWorkspaceFile: (relPath: string) =>
    requestJson<{ path: string; content: string }>(
      `/api/workspace/file?path=${encodeURIComponent(relPath)}`
    ),
};

export async function streamAgentRequest(
  endpoint: '/api/agent/chat' | '/api/agent/confirm',
  payload: Record<string, unknown>,
  onEvent: (event: AgentSSEEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `Agent stream failed (${res.status})`);
  }
  if (!res.body) {
    throw new Error('No stream body received.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const line = frame
        .split('\n')
        .find((l) => l.startsWith('data:'));
      if (!line) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;
      try {
        const parsed = JSON.parse(jsonStr) as AgentSSEEvent;
        onEvent(parsed);
      } catch {
        // Ignore malformed frame
      }
    }
  }
}
