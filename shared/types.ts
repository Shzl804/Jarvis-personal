export type LLMProviderId =
  | 'groq'
  | 'gemini'
  | 'openai'
  | 'openrouter'
  | 'xai'
  | 'together'
  | 'ollama'
  | 'custom';

export type ConversationMode = 'text' | 'voice' | 'hands-free';

export type VoiceState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'executing'
  | 'error';

export type LanguagePreference = 'en-US' | 'ur-PK' | 'auto';

export type MemoryCategory =
  | 'preference'
  | 'project'
  | 'workflow'
  | 'instruction'
  | 'fact'
  | 'command';

export interface Session {
  id: string;
  title: string;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
  lastMessagePreview?: string;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'completed' | 'failed' | 'awaiting_confirmation' | 'denied';
  result?: unknown;
  durationMs?: number;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolCalls?: ToolCallTrace[];
  status: 'complete' | 'streaming' | 'error' | 'awaiting_confirmation';
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  importance: number;
  sourceSessionId: string | null;
  createdAt: string;
  updatedAt: string;
  similarityScore?: number;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  status: 'todo' | 'in_progress' | 'done';
  priority: 'low' | 'medium' | 'high';
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderItem {
  id: string;
  message: string;
  remindAt: string;
  completed: boolean;
  createdAt: string;
}

export interface ToolLogItem {
  id: string;
  sessionId: string | null;
  toolName: string;
  argumentsJson: string;
  resultJson: string;
  status: 'success' | 'error' | 'denied' | 'pending';
  requiresConfirmation: boolean;
  approved: boolean | null;
  durationMs: number;
  createdAt: string;
}

export interface PendingAction {
  id: string;
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  status: 'pending' | 'approved' | 'denied';
  createdAt: string;
}

export interface ProviderCapabilities {
  id: LLMProviderId;
  label: string;
  defaultModel: string;
  defaultBaseUrl: string;
  envKeyName: string | null;
  hasEnvKey: boolean;
  requiresKey: boolean;
  description: string;
  models: Array<{ id: string; label: string }>;
}

export interface JarvisSettings {
  llmProvider: LLMProviderId;
  llmModel: string;
  llmBaseUrl: string;
  llmTemperature: number;
  autoMemoryEnabled: boolean;
  voiceModeDefault: ConversationMode;
  language: LanguagePreference;
  wakeWord: string;
  ttsEnabled: boolean;
  ttsSpeed: number;
  ttsVoiceName: string;
  micEnabled: boolean;
  sttEngine: 'browser' | 'custom';
  customSttUrl: string;
  ttsEngine: 'browser' | 'custom';
  customTtsUrl: string;
  hudAccent: 'cyan' | 'azure' | 'emerald';
  reducedMotion: boolean;
  allowWebTools: boolean;
  allowFileTools: boolean;
  allowSystemCommands: boolean;
}

export interface ToolDefinitionMeta {
  name: string;
  category: 'system' | 'productivity' | 'web' | 'file' | 'developer' | 'math' | 'integrations';
  description: string;
  requiresConfirmation: boolean;
  availability: 'free_local' | 'free_internet' | 'api_key_optional' | 'requires_external_credentials';
}

export interface WorkspaceFileInfo {
  name: string;
  relativePath: string;
  sizeBytes: number;
  extension: string;
  modifiedAt: string;
}

export interface AgentSSEEvent {
  type:
    | 'thinking'
    | 'token'
    | 'tool_start'
    | 'tool_result'
    | 'confirmation_required'
    | 'memory_saved'
    | 'done'
    | 'error';
  text?: string;
  step?: number;
  toolCallId?: string;
  toolName?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  durationMs?: number;
  pendingAction?: PendingAction;
  memory?: MemoryItem;
  message?: ChatMessage;
  error?: string;
}
