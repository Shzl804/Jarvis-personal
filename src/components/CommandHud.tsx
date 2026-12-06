import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Menu,
  Mic,
  MicOff,
  Paperclip,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type {
  ChatMessage,
  ConversationMode,
  JarvisSettings,
  LLMProviderId,
  LanguagePreference,
  PendingAction,
  ProviderCapabilities,
  ToolCallTrace,
  VoiceState,
} from '../../shared/types.ts';
import type { MicPermissionState } from '../hooks/useVoiceEngine.ts';
import { MessageContent } from './MessageContent.tsx';
import { VoiceOrb } from './VoiceOrb.tsx';

interface CommandHudProps {
  sessionTitle: string;
  messages: ChatMessage[];
  streamingText: string;
  streamingTools: ToolCallTrace[];
  isProcessing: boolean;
  isExecutingTools: boolean;
  pendingAction: PendingAction | null;
  errorBanner: string | null;
  mode: ConversationMode;
  onModeChange: (mode: ConversationMode) => void;
  settings: JarvisSettings;
  providers: ProviderCapabilities[];
  onUpdateSettings: (partial: Partial<JarvisSettings>) => void;
  voiceState: VoiceState;
  audioLevel: number;
  isListening: boolean;
  isSpeaking: boolean;
  wakeArmed: boolean;
  interimTranscript: string;
  micPermission: MicPermissionState;
  voiceError: string | null;
  onToggleListening: () => void;
  onStopSpeaking: () => void;
  onSendMessage: (text: string) => void;
  onStopGeneration: () => void;
  onConfirmAction: (actionId: string, approved: boolean) => void;
  onUploadWorkspaceFile: (fileName: string, content: string) => Promise<void>;
  onOpenMobileNav: () => void;
  onDismissError: () => void;
}

const STARTER_PROMPTS = [
  'Check system CPU, RAM, and storage',
  'Summarize welcome_brief.md from my workspace',
  'What is the weather in Karachi and top tech news?',
  'Create a task to finalize my weekly engineering plan',
];

function ToolTraceCard({ trace }: { trace: ToolCallTrace }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-lg border border-cyan-500/15 bg-[#0B101B] text-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-3 hover:bg-slate-800/40 transition-colors text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="font-mono font-medium text-slate-200 truncate">{trace.name}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span
            className={
              trace.status === 'completed'
                ? 'text-emerald-400'
                : trace.status === 'failed' || trace.status === 'denied'
                  ? 'text-rose-400'
                  : trace.status === 'awaiting_confirmation'
                    ? 'text-amber-400'
                    : 'text-cyan-300'
            }
          >
            {trace.status === 'running'
              ? 'Running'
              : trace.status === 'completed'
                ? 'Completed'
                : trace.status === 'awaiting_confirmation'
                  ? 'Awaiting Approval'
                  : trace.status === 'denied'
                    ? 'Denied'
                    : 'Failed'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-slate-500 font-mono">
          {trace.durationMs !== undefined && <span>{trace.durationMs} ms</span>}
          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </div>
      </button>

      {expanded && (
        <div className="px-3 pb-2.5 pt-1 border-t border-cyan-500/10 space-y-2 font-mono text-[11px] text-slate-300">
          <div>
            <div className="text-slate-500 mb-0.5">Arguments</div>
            <pre className="p-2 rounded bg-[#070A10] overflow-x-auto">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          {trace.result !== undefined && (
            <div>
              <div className="text-slate-500 mb-0.5">Output</div>
              <pre className="p-2 rounded bg-[#070A10] overflow-x-auto max-h-48">
                {JSON.stringify(trace.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CommandHud({
  sessionTitle,
  messages,
  streamingText,
  streamingTools,
  isProcessing,
  isExecutingTools,
  pendingAction,
  errorBanner,
  mode,
  onModeChange,
  settings,
  providers,
  onUpdateSettings,
  voiceState,
  audioLevel,
  isListening,
  isSpeaking,
  wakeArmed,
  interimTranscript,
  micPermission,
  voiceError,
  onToggleListening,
  onStopSpeaking,
  onSendMessage,
  onStopGeneration,
  onConfirmAction,
  onUploadWorkspaceFile,
  onOpenMobileNav,
  onDismissError,
}: CommandHudProps) {
  const [input, setInput] = useState('');
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, streamingText, streamingTools.length, pendingAction]);

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || isProcessing) return;
    setInput('');
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    await onUploadWorkspaceFile(file.name, text);
    setUploadNotice(`Saved "${file.name}" to workspace`);
    setTimeout(() => setUploadNotice(null), 3000);
  };

  const hasConversation = messages.length > 0 || Boolean(streamingText) || streamingTools.length > 0;

  return (
    <div className="flex-1 h-full flex flex-col bg-[#070A10] relative overflow-hidden">
      {/* Subtle radial atmospheric backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(34,211,238,0.07),transparent_55%)]"
      />

      {/* Top Control Header */}
      <header className="relative z-10 px-4 lg:px-6 py-3 border-b border-cyan-500/12 flex flex-wrap items-center justify-between gap-3 bg-[#070A10]/90 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation"
            className="lg:hidden p-2 rounded-lg border border-slate-800 text-slate-300 hover:text-white"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-semibold text-slate-100 truncate">
              {sessionTitle}
            </h1>
          </div>
        </div>

        {/* Mode, Provider/LLM Quick Switch, Language, and Audio Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Provider + Model Quick Switcher */}
          {providers.length > 0 && (
            <div className="hidden md:flex items-center gap-1 p-0.5 rounded-lg bg-[#0D131F] border border-slate-800">
              <select
                aria-label="Select AI Provider"
                value={settings.llmProvider}
                onChange={(e) => {
                  const nextId = e.target.value as LLMProviderId;
                  const meta = providers.find((p) => p.id === nextId);
                  onUpdateSettings({
                    llmProvider: nextId,
                    llmModel: meta?.defaultModel || settings.llmModel,
                    llmBaseUrl: meta?.defaultBaseUrl || '',
                  });
                }}
                className="bg-transparent text-xs text-cyan-200 font-medium px-2 py-1 focus:outline-none cursor-pointer"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#0D131F] text-slate-100">
                    {p.label}
                  </option>
                ))}
              </select>
              <span className="text-slate-700">|</span>
              <select
                aria-label="Select LLM Model"
                value={settings.llmModel}
                onChange={(e) => onUpdateSettings({ llmModel: e.target.value })}
                className="bg-transparent text-xs font-mono text-slate-300 px-2 py-1 max-w-[170px] focus:outline-none cursor-pointer"
              >
                {(
                  providers.find((p) => p.id === settings.llmProvider)?.models ?? []
                ).map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#0D131F] text-slate-100">
                    {m.label}
                  </option>
                ))}
                {!(
                  providers.find((p) => p.id === settings.llmProvider)?.models ?? []
                ).some((m) => m.id === settings.llmModel) && (
                  <option value={settings.llmModel} className="bg-[#0D131F] text-slate-100">
                    {settings.llmModel}
                  </option>
                )}
              </select>
            </div>
          )}

          {/* Conversation Mode */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#0D131F] border border-slate-800">
            {(['text', 'voice', 'hands-free'] as ConversationMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onModeChange(m)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === m
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {m === 'text' ? 'Text' : m === 'voice' ? 'Voice' : 'Hands-Free'}
              </button>
            ))}
          </div>

          {/* Language Switch */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#0D131F] border border-slate-800">
            {(
              [
                { id: 'en-US', label: 'EN' },
                { id: 'ur-PK', label: 'اردو' },
                { id: 'auto', label: 'Auto' },
              ] as Array<{ id: LanguagePreference; label: string }>
            ).map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => onUpdateSettings({ language: lang.id })}
                className={`px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  settings.language === lang.id
                    ? 'bg-slate-700/80 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>

          {/* TTS Toggle & Stop Speaking */}
          <button
            type="button"
            onClick={() => onUpdateSettings({ ttsEnabled: !settings.ttsEnabled })}
            title={settings.ttsEnabled ? 'Mute voice output' : 'Enable voice output'}
            className={`p-2 rounded-lg border text-xs transition-colors ${
              settings.ttsEnabled
                ? 'bg-[#0D131F] border-slate-800 text-cyan-300 hover:border-cyan-500/40'
                : 'bg-[#0D131F] border-slate-800 text-slate-500 hover:text-slate-300'
            }`}
          >
            {settings.ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {isSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-200 text-xs font-medium hover:bg-amber-500/25 transition-colors whitespace-nowrap"
            >
              <Square className="w-3 h-3" />
              <span>Stop Voice</span>
            </button>
          )}
        </div>
      </header>

      {/* Error & Permission Notices */}
      {(errorBanner || voiceError || uploadNotice) && (
        <div className="relative z-10 px-4 lg:px-6 pt-3 space-y-2">
          {(errorBanner || voiceError) && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-rose-950/50 border border-rose-500/30 text-xs text-rose-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorBanner || voiceError}</span>
              </div>
              <button
                type="button"
                onClick={onDismissError}
                className="text-rose-300 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {uploadNotice && (
            <div className="px-3.5 py-2 rounded-lg bg-emerald-950/50 border border-emerald-500/30 text-xs text-emerald-200">
              {uploadNotice}
            </div>
          )}
        </div>
      )}

      {/* Main Centered Holographic Core & Conversation Stream */}
      <div ref={scrollRef} className="relative z-10 flex-1 overflow-y-auto px-4 lg:px-8 py-4">
        <div className="max-w-4xl mx-auto flex flex-col items-center">
          {/* Central Voice Visualizer Core */}
          <div
            className={`w-full flex flex-col items-center justify-center transition-all duration-200 ${
              hasConversation ? 'py-2' : 'py-8 sm:py-12'
            }`}
          >
            <VoiceOrb
              state={voiceState}
              audioLevel={audioLevel}
              accent={settings.hudAccent}
              reducedMotion={settings.reducedMotion}
              onClick={onToggleListening}
            />

            <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-400">
              <span>
                {!settings.micEnabled
                  ? 'Microphone Disabled (Privacy)'
                  : micPermission === 'denied'
                    ? 'Microphone Blocked'
                    : isListening
                      ? wakeArmed
                        ? `Wake Word Armed ("${settings.wakeWord}")`
                        : 'Microphone Active'
                      : 'Tap core or mic to speak'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{mode === 'hands-free' ? 'Hands-Free' : mode === 'voice' ? 'Voice Mode' : 'Text Mode'}</span>
              {isExecutingTools && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">Running Agent Tools</span>
                </>
              )}
            </div>

            {interimTranscript && (
              <div className="mt-3 max-w-xl px-4 py-2 rounded-lg bg-[#0D131F] border border-cyan-500/25 text-xs text-cyan-200 text-center">
                {interimTranscript}
              </div>
            )}
          </div>

          {/* Starter Prompts on Empty Session */}
          {!hasConversation && (
            <div className="w-full max-w-2xl mt-2 space-y-4">
              <div className="text-center space-y-1">
                <h2 className="font-display text-xl font-semibold text-slate-100">
                  How can I assist you today?
                </h2>
                <p className="text-sm text-slate-400">
                  Speak in English or Urdu, manage tasks and memory, inspect files, or search the web.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSendMessage(prompt)}
                    className="text-left p-3.5 rounded-lg bg-[#0D131F] border border-slate-800 hover:border-cyan-400/40 hover:bg-[#11192A] transition-colors text-xs text-slate-300 leading-relaxed"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Conversation Transcript */}
          {hasConversation && (
            <div className="w-full space-y-5 pt-4 pb-6">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-400">
                      {msg.role === 'user' ? 'You' : 'JARVIS'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] rounded-xl px-4 py-3 bg-[#131D30] border border-cyan-500/20 text-slate-100 text-[15px] leading-relaxed whitespace-pre-wrap">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full max-w-[92%] space-y-2.5">
                      {msg.toolCalls && msg.toolCalls.length > 0 && (
                        <div className="space-y-1.5">
                          {msg.toolCalls.map((tc) => (
                            <ToolTraceCard key={tc.id} trace={tc} />
                          ))}
                        </div>
                      )}
                      {msg.content && (
                        <div className="rounded-xl px-4 py-3.5 bg-[#0D131F] border border-slate-800/90">
                          <MessageContent content={msg.content} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* Active Streaming Turn */}
              {(streamingTools.length > 0 || streamingText || isProcessing) && (
                <div className="flex flex-col items-start">
                  <div className="flex items-center gap-2 mb-1 text-[11px] text-cyan-400">
                    <span className="font-medium">JARVIS</span>
                    <span aria-hidden="true">·</span>
                    <span>{isExecutingTools ? 'Executing tools' : 'Responding'}</span>
                  </div>
                  <div className="w-full max-w-[92%] space-y-2.5">
                    {streamingTools.map((tc) => (
                      <ToolTraceCard key={tc.id} trace={tc} />
                    ))}
                    {streamingText && (
                      <div className="rounded-xl px-4 py-3.5 bg-[#0D131F] border border-cyan-500/20">
                        <MessageContent content={streamingText} />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Confirmation Gate Card */}
              {pendingAction && (
                <div className="w-full rounded-xl p-4 bg-amber-950/30 border border-amber-500/35 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="text-sm font-semibold text-amber-200">
                        Confirmation Required: {pendingAction.toolName}
                      </div>
                      <p className="text-xs text-slate-300">{pendingAction.reason}</p>
                      <pre className="mt-2 p-2.5 rounded bg-[#070A10] border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto">
                        {JSON.stringify(pendingAction.args, null, 2)}
                      </pre>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onConfirmAction(pendingAction.id, false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Deny</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onConfirmAction(pendingAction.id, true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve Action</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Command Input Bar */}
      <div className="relative z-10 px-4 lg:px-8 py-3.5 border-t border-cyan-500/12 bg-[#070A10]/95 backdrop-blur-md">
        <div className="max-w-4xl mx-auto">
          <div className="flex items-end gap-2 p-2 rounded-xl bg-[#0D131F] border border-slate-800 focus-within:border-cyan-400/50 transition-colors">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.json,.ts,.tsx,.js,.py,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload text/code file to JARVIS workspace"
              className="p-2.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800/60 transition-colors shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleListening}
              disabled={!settings.micEnabled}
              title={isListening ? 'Stop listening' : 'Speak to JARVIS'}
              className={`p-2.5 rounded-lg transition-colors shrink-0 ${
                !settings.micEnabled
                  ? 'text-slate-600 cursor-not-allowed'
                  : isListening
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-cyan-300 hover:bg-slate-800/60'
              }`}
            >
              {isListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            </button>

            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                settings.language === 'ur-PK'
                  ? 'JARVIS کو اردو یا انگریزی میں پیغام لکھیں...'
                  : 'Ask JARVIS anything, run a tool, or give a multi-step instruction...'
              }
              className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 resize-none py-2 px-1 max-h-36 focus:outline-none"
            />

            {isProcessing ? (
              <button
                type="button"
                onClick={onStopGeneration}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/20 border border-rose-500/30 text-rose-200 text-xs font-medium hover:bg-rose-500/30 transition-colors shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
