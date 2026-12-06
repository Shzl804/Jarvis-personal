import { CheckCircle2, Lock, Menu, RefreshCw, Shield, Sliders, Volume2, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  ConversationMode,
  JarvisSettings,
  LLMProviderId,
  LanguagePreference,
  ProviderCapabilities,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface SettingsViewProps {
  settings: JarvisSettings;
  providers: ProviderCapabilities[];
  onUpdateSettings: (partial: Partial<JarvisSettings>) => Promise<void>;
  availableVoices: SpeechSynthesisVoice[];
  onOpenMobileNav: () => void;
}

export function SettingsView({
  settings,
  providers,
  onUpdateSettings,
  availableVoices,
  onOpenMobileNav,
}: SettingsViewProps) {
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmWipeMemories, setConfirmWipeMemories] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<
    Record<string, Array<{ id: string; label: string }>>
  >({});
  const [loadingModels, setLoadingModels] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [useCustomModelInput, setUseCustomModelInput] = useState(false);

  const flashSaved = (msg = 'Configuration saved') => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 2200);
  };

  const activeProviderMeta = providers.find((p) => p.id === settings.llmProvider);
  const modelOptions =
    fetchedModels[settings.llmProvider] ?? activeProviderMeta?.models ?? [];

  useEffect(() => {
    const inList = modelOptions.some((m) => m.id === settings.llmModel);
    if (!inList && settings.llmModel) {
      setUseCustomModelInput(true);
    } else {
      setUseCustomModelInput(false);
    }
  }, [settings.llmProvider, settings.llmModel, modelOptions]);

  const handleProviderSelect = async (providerId: LLMProviderId) => {
    const meta = providers.find((p) => p.id === providerId);
    setTestResult(null);
    setUseCustomModelInput(false);
    await onUpdateSettings({
      llmProvider: providerId,
      llmModel: meta?.defaultModel || settings.llmModel,
      llmBaseUrl: meta?.defaultBaseUrl || '',
    });
    flashSaved(`Switched provider to ${meta?.label || providerId}`);
  };

  const handleRefreshModels = async () => {
    setLoadingModels(true);
    setTestResult(null);
    try {
      const res = await api.fetchProviderModels(settings.llmProvider, settings.llmBaseUrl);
      setFetchedModels((prev) => ({ ...prev, [settings.llmProvider]: res.models }));
      flashSaved(`Loaded ${res.models.length} models`);
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to load provider models.',
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await api.testProviderConnection({
        llmProvider: settings.llmProvider,
        llmModel: settings.llmModel,
        llmBaseUrl: settings.llmBaseUrl,
      });
      setTestResult({
        ok: true,
        text: `Connected to ${res.provider} (${res.model}) in ${res.latencyMs} ms`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleResetDefaultGroq = async () => {
    setTestResult(null);
    setUseCustomModelInput(false);
    await onUpdateSettings({
      llmProvider: 'groq',
      llmModel: 'openai/gpt-oss-120b',
      llmBaseUrl: 'https://api.groq.com/openai/v1',
    });
    flashSaved('Reset to default Groq (openai/gpt-oss-120b)');
  };

  return (
    <div className="flex-1 h-full flex flex-col bg-[#070A10] overflow-hidden">
      <header className="px-4 lg:px-8 py-4 border-b border-cyan-500/12 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation"
            className="lg:hidden p-2 rounded-lg border border-slate-800 text-slate-300"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div>
            <h1 className="font-display text-lg font-semibold text-slate-100">
              Settings & Privacy Governance
            </h1>
            <p className="text-xs text-slate-400">
              Select an AI provider, choose or refresh available LLMs, and manage voice & privacy controls.
            </p>
          </div>
        </div>

        {savedNotice && (
          <div className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
            <CheckCircle2 className="w-4 h-4" />
            <span>{savedNotice}</span>
          </div>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-4 lg:p-8">
        <div className="max-w-4xl mx-auto space-y-6 pb-10">
          {/* 1. Centralized LLM Configuration */}
          <section className="p-5 rounded-xl bg-[#0D131F] border border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  AI Provider & LLM Selection
                </h2>
              </div>
              <button
                type="button"
                onClick={handleResetDefaultGroq}
                className="px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40 transition-colors"
              >
                Use Default (Groq 120B)
              </button>
            </div>

            {/* Provider Selector Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {providers.map((p) => {
                const selected = settings.llmProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleProviderSelect(p.id)}
                    className={`text-left p-3 rounded-lg border transition-colors space-y-1 ${
                      selected
                        ? 'bg-[#111B2E] border-cyan-400/50'
                        : 'bg-[#070A10] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {p.label}
                      </span>
                    </div>
                    <div
                      className={`text-[11px] font-mono ${
                        p.hasEnvKey ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {p.hasEnvKey ? 'Key Ready' : `Set ${p.envKeyName}`}
                    </div>
                  </button>
                );
              })}
            </div>

            {activeProviderMeta && (
              <p className="text-xs text-slate-400">{activeProviderMeta.description}</p>
            )}

            {/* Model Selection + Refresh + Custom ID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">Select LLM Model</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setUseCustomModelInput((v) => !v)}
                      className="text-[11px] text-cyan-300 hover:underline"
                    >
                      {useCustomModelInput ? 'Use Model List' : 'Enter Custom ID'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshModels}
                      disabled={loadingModels}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-cyan-300 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingModels ? 'animate-spin' : ''}`} />
                      <span>Fetch Models</span>
                    </button>
                  </div>
                </div>

                {useCustomModelInput ? (
                  <input
                    type="text"
                    value={settings.llmModel}
                    onChange={(e) => onUpdateSettings({ llmModel: e.target.value })}
                    onBlur={() => flashSaved()}
                    placeholder="e.g. openai/gpt-oss-120b"
                    className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400/50"
                  />
                ) : (
                  <select
                    value={settings.llmModel}
                    onChange={(e) => {
                      onUpdateSettings({ llmModel: e.target.value });
                      flashSaved(`Model set to ${e.target.value}`);
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400/50"
                  >
                    {modelOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.id})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {settings.llmProvider !== 'gemini' && (
                <label className="space-y-1.5">
                  <span className="text-xs text-slate-400 block">OpenAI-Compatible Base URL</span>
                  <input
                    type="text"
                    value={settings.llmBaseUrl}
                    onChange={(e) => onUpdateSettings({ llmBaseUrl: e.target.value })}
                    onBlur={() => flashSaved()}
                    placeholder="https://api.groq.com/openai/v1"
                    className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400/50"
                  />
                </label>
              )}

              <label className="space-y-1.5">
                <span className="text-xs text-slate-400 block">
                  Temperature ({settings.llmTemperature.toFixed(1)})
                </span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={settings.llmTemperature}
                  onChange={(e) => {
                    onUpdateSettings({ llmTemperature: Number(e.target.value) });
                    flashSaved();
                  }}
                  className="w-full accent-cyan-400"
                />
              </label>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testingConn}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 transition-colors"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{testingConn ? 'Testing...' : 'Test Connection'}</span>
                </button>
              </div>
            </div>

            {testResult && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  testResult.ok
                    ? 'bg-emerald-950/35 border-emerald-500/30 text-emerald-200'
                    : 'bg-rose-950/40 border-rose-500/30 text-rose-200'
                }`}
              >
                {testResult.text}
              </div>
            )}

            {activeProviderMeta && (
              <div className="p-3 rounded-lg bg-[#070A10] border border-slate-800 flex items-center gap-2 text-xs text-slate-400">
                <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>
                  API credentials are managed server-side in <strong className="text-slate-200">Settings &gt; Secrets</strong>
                  {activeProviderMeta.envKeyName
                    ? ` via ${activeProviderMeta.envKeyName}`
                    : ' (no key required for local Ollama)'}
                  .
                </span>
              </div>
            )}
          </section>

          {/* 2. Voice & Language Configuration */}
          <section className="p-5 rounded-xl bg-[#0D131F] border border-slate-800 space-y-4">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Voice, Speech Synthesis & Bilingual Settings
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-xs text-slate-400 block">Primary Language</span>
                <select
                  value={settings.language}
                  onChange={(e) => {
                    onUpdateSettings({ language: e.target.value as LanguagePreference });
                    flashSaved();
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100"
                >
                  <option value="en-US">English (en-US)</option>
                  <option value="ur-PK">Urdu (ur-PK)</option>
                  <option value="auto">Auto Bilingual (English & Urdu)</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-slate-400 block">Default Conversation Mode</span>
                <select
                  value={settings.voiceModeDefault}
                  onChange={(e) => {
                    onUpdateSettings({ voiceModeDefault: e.target.value as ConversationMode });
                    flashSaved();
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100"
                >
                  <option value="text">Text Mode</option>
                  <option value="voice">Voice Mode</option>
                  <option value="hands-free">Hands-Free Mode</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-slate-400 block">Wake Word (Hands-Free)</span>
                <input
                  type="text"
                  value={settings.wakeWord}
                  onChange={(e) => onUpdateSettings({ wakeWord: e.target.value })}
                  onBlur={() => flashSaved()}
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-slate-400 block">
                  Speech Speed ({settings.ttsSpeed.toFixed(2)}x)
                </span>
                <input
                  type="range"
                  min={0.7}
                  max={1.6}
                  step={0.05}
                  value={settings.ttsSpeed}
                  onChange={(e) => {
                    onUpdateSettings({ ttsSpeed: Number(e.target.value) });
                    flashSaved();
                  }}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="text-xs text-slate-400 block">Browser TTS Voice Selection</span>
                <select
                  value={settings.ttsVoiceName}
                  onChange={(e) => {
                    onUpdateSettings({ ttsVoiceName: e.target.value });
                    flashSaved();
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100"
                >
                  <option value="">System Default Voice (Auto English / Urdu)</option>
                  {availableVoices.map((v) => (
                    <option key={`${v.name}-${v.lang}`} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-slate-400 block">STT Engine</span>
                <select
                  value={settings.sttEngine}
                  onChange={(e) => {
                    onUpdateSettings({ sttEngine: e.target.value as 'browser' | 'custom' });
                    flashSaved();
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100"
                >
                  <option value="browser">Browser Web Speech API (Free)</option>
                  <option value="custom">Custom Whisper / STT Endpoint URL</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-slate-400 block">TTS Engine</span>
                <select
                  value={settings.ttsEngine}
                  onChange={(e) => {
                    onUpdateSettings({ ttsEngine: e.target.value as 'browser' | 'custom' });
                    flashSaved();
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100"
                >
                  <option value="browser">Browser SpeechSynthesis API (Free)</option>
                  <option value="custom">Custom Piper / TTS Endpoint URL</option>
                </select>
              </label>

              {settings.sttEngine === 'custom' && (
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-xs text-slate-400 block">Custom STT Endpoint URL</span>
                  <input
                    type="url"
                    value={settings.customSttUrl}
                    onChange={(e) => onUpdateSettings({ customSttUrl: e.target.value })}
                    onBlur={() => flashSaved()}
                    placeholder="https://your-whisper-server/v1/audio/transcriptions"
                    className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs font-mono text-slate-100"
                  />
                </label>
              )}

              {settings.ttsEngine === 'custom' && (
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-xs text-slate-400 block">Custom TTS Endpoint URL</span>
                  <input
                    type="url"
                    value={settings.customTtsUrl}
                    onChange={(e) => onUpdateSettings({ customTtsUrl: e.target.value })}
                    onBlur={() => flashSaved()}
                    placeholder="https://your-piper-server/api/tts"
                    className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs font-mono text-slate-100"
                  />
                </label>
              )}
            </div>
          </section>

          {/* 3. Theme & Visual Accessibility */}
          <section className="p-5 rounded-xl bg-[#0D131F] border border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">HUD Appearance</h2>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                {(['cyan', 'azure', 'emerald'] as const).map((accent) => (
                  <button
                    key={accent}
                    type="button"
                    onClick={() => {
                      onUpdateSettings({ hudAccent: accent });
                      flashSaved();
                    }}
                    className={`px-3 py-1.5 rounded-lg border text-xs capitalize ${
                      settings.hudAccent === accent
                        ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                        : 'bg-[#070A10] border-slate-800 text-slate-400'
                    }`}
                  >
                    {accent} Core
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.reducedMotion}
                  onChange={(e) => {
                    onUpdateSettings({ reducedMotion: e.target.checked });
                    flashSaved();
                  }}
                  className="accent-cyan-400"
                />
                <span>Reduce visualizer motion</span>
              </label>
            </div>
          </section>

          {/* 4. Privacy & Security Dashboard */}
          <section className="p-5 rounded-xl bg-[#0D131F] border border-slate-800 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Privacy & Tool Permissions Dashboard
              </h2>
            </div>

            <div className="space-y-3 text-xs">
              {(
                [
                  {
                    key: 'micEnabled',
                    label: 'Allow Microphone Access',
                    desc: 'Master kill-switch for speech recognition and audio level capture.',
                  },
                  {
                    key: 'autoMemoryEnabled',
                    label: 'Automatic Long-Term Memory Creation',
                    desc: 'Extract preferences and project facts automatically (credentials are always blocked).',
                  },
                  {
                    key: 'allowWebTools',
                    label: 'Allow Internet & Web Search Tools',
                    desc: 'Permit DuckDuckGo search, Open-Meteo weather, Hacker News, and SSRF-guarded URL reads.',
                  },
                  {
                    key: 'allowFileTools',
                    label: 'Allow Sandboxed Workspace File Tools',
                    desc: 'Read, write, and search documents strictly inside jarvis_workspace/.',
                  },
                  {
                    key: 'allowSystemCommands',
                    label: 'Allow Diagnostic Commands (Confirmation Required)',
                    desc: 'Allow allowlisted read-only diagnostic presets after explicit UI approval.',
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-start justify-between gap-4 p-3 rounded-lg bg-[#070A10] border border-slate-800/80 cursor-pointer"
                >
                  <div>
                    <div className="font-medium text-slate-200">{item.label}</div>
                    <div className="text-slate-400 text-[11px] mt-0.5">{item.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings[item.key])}
                    onChange={(e) => {
                      onUpdateSettings({ [item.key]: e.target.checked });
                      flashSaved();
                    }}
                    className="mt-1 accent-cyan-400 w-4 h-4 shrink-0"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={async () => {
                  await api.clearToolLogs();
                  flashSaved('Execution audit history cleared');
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
              >
                Clear Tool Execution Logs
              </button>

              {confirmWipeMemories ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await api.clearAllMemories();
                      setConfirmWipeMemories(false);
                      flashSaved('All stored memories deleted');
                    }}
                    className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                  >
                    Confirm Wipe All Memories
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmWipeMemories(false)}
                    className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmWipeMemories(true)}
                  className="px-3.5 py-2 rounded-lg border border-rose-500/30 bg-rose-950/30 text-rose-300 text-xs hover:bg-rose-950/50"
                >
                  Delete All Stored Memories
                </button>
              )}
            </div>
          </section>

          {/* 5. Free vs API-Key Capability Transparency Matrix */}
          <section className="p-5 rounded-xl bg-[#0D131F] border border-slate-800 space-y-3">
            <h2 className="text-sm font-semibold text-slate-100">
              Free, Local & External API Breakdown
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-4 font-medium">Capability</th>
                    <th className="py-2 pr-4 font-medium">Cost / Tier</th>
                    <th className="py-2 font-medium">Runtime & Requirements</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-300">
                  <tr>
                    <td className="py-2.5 pr-4">SQLite Sessions, Notes, Tasks, Reminders</td>
                    <td className="py-2.5 pr-4 text-emerald-400">100% Free</td>
                    <td className="py-2.5">Local server database, works offline</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Browser Web Speech STT & TTS (EN/UR)</td>
                    <td className="py-2.5 pr-4 text-emerald-400">100% Free</td>
                    <td className="py-2.5">Runs in browser (Chrome/Edge SpeechRecognition)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Math, Date, System & Workspace File Tools</td>
                    <td className="py-2.5 pr-4 text-emerald-400">100% Free</td>
                    <td className="py-2.5">Runs locally on Express server</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Weather (Open-Meteo) & Tech News (HN)</td>
                    <td className="py-2.5 pr-4 text-emerald-400">Free · No Key</td>
                    <td className="py-2.5">Requires internet access</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Built-in Gemini LLM & Embeddings</td>
                    <td className="py-2.5 pr-4 text-cyan-300">API Key (Free-tier / Quota)</td>
                    <td className="py-2.5">Server-side GEMINI_API_KEY + internet</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Groq 120B / xAI Grok / Ollama / Custom STT-TTS</td>
                    <td className="py-2.5 pr-4 text-amber-300">Provider-Dependent</td>
                    <td className="py-2.5">Server env keys or local Ollama/Whisper/Piper URL</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
