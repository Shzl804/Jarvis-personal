import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChatMessage,
  ConversationMode,
  JarvisSettings,
  PendingAction,
  ProviderCapabilities,
  Session,
  ToolCallTrace,
  VoiceState,
} from '../shared/types.ts';
import { CommandHud } from './components/CommandHud.tsx';
import { MemoryView } from './components/MemoryView.tsx';
import { ProductivityView } from './components/ProductivityView.tsx';
import { SessionsView } from './components/SessionsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { Sidebar, type NavTab } from './components/Sidebar.tsx';
import { ToolsView } from './components/ToolsView.tsx';
import { useVoiceEngine } from './hooks/useVoiceEngine.ts';
import { api, streamAgentRequest } from './lib/api.ts';

const FALLBACK_SETTINGS: JarvisSettings = {
  llmProvider: 'groq',
  llmModel: 'openai/gpt-oss-120b',
  llmBaseUrl: 'https://api.groq.com/openai/v1',
  llmTemperature: 0.7,
  autoMemoryEnabled: true,
  voiceModeDefault: 'text',
  language: 'en-US',
  wakeWord: 'Hey JARVIS',
  ttsEnabled: true,
  ttsSpeed: 1.05,
  ttsVoiceName: '',
  micEnabled: true,
  sttEngine: 'browser',
  customSttUrl: '',
  ttsEngine: 'browser',
  customTtsUrl: '',
  hudAccent: 'cyan',
  reducedMotion: false,
  allowWebTools: true,
  allowFileTools: true,
  allowSystemCommands: true,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('hud');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [settings, setSettings] = useState<JarvisSettings>(FALLBACK_SETTINGS);
  const [providers, setProviders] = useState<ProviderCapabilities[]>([]);
  const [mode, setMode] = useState<ConversationMode>('text');

  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionSearch, setSessionSearch] = useState('');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isExecutingTools, setIsExecutingTools] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingTools, setStreamingTools] = useState<ToolCallTrace[]>([]);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  activeSessionIdRef.current = activeSessionId;
  const modeRef = useRef<ConversationMode>(mode);
  modeRef.current = mode;

  const refreshSessions = useCallback(async (search = '') => {
    const res = await api.listSessions(true, search);
    setSessions(res.sessions);
    return res.sessions;
  }, []);

  const loadSessionMessages = useCallback(async (sessionId: string) => {
    const res = await api.getSessionMessages(sessionId);
    setMessages(res.messages);
  }, []);

  const handleNewChat = useCallback(async () => {
    const { session } = await api.createSession('New Session');
    await refreshSessions(sessionSearch);
    setActiveSessionId(session.id);
    setMessages([]);
    setPendingAction(null);
    setErrorBanner(null);
    setActiveTab('hud');
  }, [refreshSessions, sessionSearch]);

  // Initial bootstrap
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [setRes, provRes, sessList] = await Promise.all([
          api.getSettings(),
          api.getProviders(),
          api.listSessions(true, ''),
        ]);
        if (!mounted) return;
        setSettings(setRes.settings);
        setProviders(provRes.providers);
        setMode(setRes.settings.voiceModeDefault || 'text');

        if (sessList.sessions.length > 0) {
          const firstActive =
            sessList.sessions.find((s) => !s.archived) ?? sessList.sessions[0];
          setSessions(sessList.sessions);
          setActiveSessionId(firstActive.id);
          const msgRes = await api.getSessionMessages(firstActive.id);
          if (mounted) setMessages(msgRes.messages);
        } else {
          const { session } = await api.createSession('New Session');
          if (!mounted) return;
          setSessions([session]);
          setActiveSessionId(session.id);
          setMessages([]);
        }
      } catch (err) {
        if (mounted) {
          setErrorBanner(
            err instanceof Error ? err.message : 'Failed to initialize JARVIS backend.'
          );
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Refresh sessions when search changes
  useEffect(() => {
    const timer = setTimeout(() => {
      refreshSessions(sessionSearch).catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [sessionSearch, refreshSessions]);

  const handleSelectSession = useCallback(
    async (id: string) => {
      setActiveSessionId(id);
      setPendingAction(null);
      setErrorBanner(null);
      await loadSessionMessages(id);
    },
    [loadSessionMessages]
  );

  const handleUpdateSettings = useCallback(async (partial: Partial<JarvisSettings>) => {
    const res = await api.updateSettings(partial);
    setSettings(res.settings);
  }, []);

  // Voice Engine Hook (callback forwards final speech transcript to sendMessage)
  const sendMessageRef = useRef<(text: string) => void>(() => {});
  const voice = useVoiceEngine({
    settings,
    mode,
    onTranscriptFinal: (transcript) => {
      sendMessageRef.current(transcript);
    },
  });

  const handleStreamEventProcessing = useCallback(
    async (
      endpoint: '/api/agent/chat' | '/api/agent/confirm',
      payload: Record<string, unknown>,
      sessionId: string
    ) => {
      setIsProcessing(true);
      setIsExecutingTools(false);
      setStreamingText('');
      setStreamingTools([]);
      setErrorBanner(null);

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      try {
        await streamAgentRequest(
          endpoint,
          payload,
          (ev) => {
            if (ev.type === 'token' && ev.text) {
              setIsExecutingTools(false);
              setStreamingText((prev) => prev + ev.text);
            } else if (ev.type === 'tool_start' && ev.toolName && ev.toolCallId) {
              setIsExecutingTools(true);
              setStreamingTools((prev) => [
                ...prev,
                {
                  id: ev.toolCallId!,
                  name: ev.toolName!,
                  args: ev.args ?? {},
                  status: 'running',
                },
              ]);
            } else if (ev.type === 'tool_result' && ev.toolCallId) {
              setStreamingTools((prev) => {
                const exists = prev.some((t) => t.id === ev.toolCallId);
                if (!exists) {
                  return [
                    ...prev,
                    {
                      id: ev.toolCallId!,
                      name: ev.toolName ?? 'tool',
                      args: {},
                      status: 'completed',
                      result: ev.result,
                      durationMs: ev.durationMs,
                    },
                  ];
                }
                return prev.map((t) =>
                  t.id === ev.toolCallId
                    ? {
                        ...t,
                        status:
                          ev.result &&
                          typeof ev.result === 'object' &&
                          'denied' in ev.result
                            ? 'denied'
                            : 'completed',
                        result: ev.result,
                        durationMs: ev.durationMs,
                      }
                    : t
                );
              });
            } else if (ev.type === 'confirmation_required' && ev.pendingAction) {
              setPendingAction(ev.pendingAction);
              setIsProcessing(false);
              setIsExecutingTools(false);
            } else if (ev.type === 'done' && ev.message) {
              setStreamingText('');
              setStreamingTools([]);
              setIsProcessing(false);
              setIsExecutingTools(false);
              if (modeRef.current !== 'text' && ev.message.content) {
                voice.speakText(ev.message.content);
              }
            } else if (ev.type === 'error') {
              setErrorBanner(ev.error || 'Agent encountered an error.');
              setIsProcessing(false);
              setIsExecutingTools(false);
            }
          },
          ctrl.signal
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setErrorBanner(err instanceof Error ? err.message : 'Streaming connection failed.');
        }
      } finally {
        abortRef.current = null;
        setIsProcessing(false);
        setIsExecutingTools(false);
        await loadSessionMessages(sessionId);
        await refreshSessions(sessionSearch);
      }
    },
    [loadSessionMessages, refreshSessions, sessionSearch, voice]
  );

  const handleSendMessage = useCallback(
    async (text: string) => {
      let sid = activeSessionIdRef.current;
      if (!sid) {
        const { session } = await api.createSession('New Session');
        sid = session.id;
        setActiveSessionId(sid);
      }
      setPendingAction(null);
      setMessages((prev) => [
        ...prev,
        {
          id: `temp-user-${Date.now()}`,
          sessionId: sid!,
          role: 'user',
          content: text,
          status: 'complete',
          createdAt: new Date().toISOString(),
        },
      ]);

      await handleStreamEventProcessing(
        '/api/agent/chat',
        { sessionId: sid, message: text },
        sid
      );
    },
    [handleStreamEventProcessing]
  );

  sendMessageRef.current = handleSendMessage;

  const handleConfirmAction = useCallback(
    async (actionId: string, approved: boolean) => {
      const sid = activeSessionIdRef.current;
      if (!sid) return;
      setPendingAction(null);
      await handleStreamEventProcessing(
        '/api/agent/confirm',
        { actionId, approved },
        sid
      );
    },
    [handleStreamEventProcessing]
  );

  const handleModeChange = useCallback(
    (nextMode: ConversationMode) => {
      setMode(nextMode);
      if (nextMode === 'text') {
        voice.stopListening();
      } else if (nextMode === 'voice') {
        voice.startListening(true);
      } else if (nextMode === 'hands-free') {
        voice.startListening(true);
      }
    },
    [voice]
  );

  const handleToggleListening = useCallback(() => {
    if (voice.isSpeaking) {
      voice.stopSpeaking();
      return;
    }
    if (voice.isListening) {
      voice.stopListening();
    } else {
      voice.startListening(mode !== 'text');
    }
  }, [mode, voice]);

  const voiceState: VoiceState = useMemo(() => {
    if (errorBanner || voice.voiceError) return 'error';
    if (isExecutingTools) return 'executing';
    if (isProcessing) return 'processing';
    if (voice.isSpeaking) return 'speaking';
    if (voice.isListening) return 'listening';
    return 'idle';
  }, [errorBanner, voice.voiceError, isExecutingTools, isProcessing, voice.isSpeaking, voice.isListening]);

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  return (
    <div className="w-full h-screen flex bg-[#070A10] text-slate-100 overflow-hidden">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        sessions={sessions}
        activeSessionId={activeSessionId}
        sessionSearch={sessionSearch}
        onSessionSearchChange={setSessionSearch}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        settings={settings}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <main className="flex-1 h-full flex flex-col min-w-0 overflow-hidden">
        {activeTab === 'hud' && (
          <CommandHud
            sessionTitle={activeSession?.title || 'Command HUD'}
            messages={messages}
            streamingText={streamingText}
            streamingTools={streamingTools}
            isProcessing={isProcessing}
            isExecutingTools={isExecutingTools}
            pendingAction={pendingAction}
            errorBanner={errorBanner}
            mode={mode}
            onModeChange={handleModeChange}
            settings={settings}
            providers={providers}
            onUpdateSettings={handleUpdateSettings}
            voiceState={voiceState}
            audioLevel={voice.audioLevel}
            isListening={voice.isListening}
            isSpeaking={voice.isSpeaking}
            wakeArmed={voice.wakeArmed}
            interimTranscript={voice.interimTranscript}
            micPermission={voice.micPermission}
            voiceError={voice.voiceError}
            onToggleListening={handleToggleListening}
            onStopSpeaking={voice.stopSpeaking}
            onSendMessage={handleSendMessage}
            onStopGeneration={() => abortRef.current?.abort()}
            onConfirmAction={handleConfirmAction}
            onUploadWorkspaceFile={async (fileName, content) => {
              await api.uploadWorkspaceFile(fileName, content);
            }}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            onDismissError={() => {
              setErrorBanner(null);
              voice.clearVoiceError();
            }}
          />
        )}

        {activeTab === 'sessions' && (
          <SessionsView
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSelectSession={async (id) => {
              await handleSelectSession(id);
              setActiveTab('hud');
            }}
            onNewSession={handleNewChat}
            onRefreshSessions={() => refreshSessions(sessionSearch).then(() => {})}
            onOpenMobileNav={() => setMobileNavOpen(true)}
          />
        )}

        {activeTab === 'memory' && (
          <MemoryView
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onOpenMobileNav={() => setMobileNavOpen(true)}
          />
        )}

        {activeTab === 'tools' && (
          <ToolsView onOpenMobileNav={() => setMobileNavOpen(true)} />
        )}

        {activeTab === 'tasks' && (
          <ProductivityView onOpenMobileNav={() => setMobileNavOpen(true)} />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            providers={providers}
            onUpdateSettings={handleUpdateSettings}
            availableVoices={voice.availableVoices}
            onOpenMobileNav={() => setMobileNavOpen(true)}
          />
        )}
      </main>
    </div>
  );
}
