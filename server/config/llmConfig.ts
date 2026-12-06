import type { JarvisSettings, LLMProviderId, ProviderCapabilities } from '../../shared/types.ts';

const hasGroqKey = Boolean(process.env.GROQ_API_KEY);

export const DEFAULT_SETTINGS: JarvisSettings = {
  llmProvider: hasGroqKey ? 'groq' : 'gemini',
  llmModel: hasGroqKey ? 'openai/gpt-oss-120b' : 'gemini-4-hydrogen',
  llmBaseUrl: hasGroqKey ? 'https://api.groq.com/openai/v1' : '',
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

export function getProviderCatalog(): ProviderCapabilities[] {
  return [
    {
      id: 'groq',
      label: 'Groq (Default)',
      defaultModel: 'openai/gpt-oss-120b',
      defaultBaseUrl: 'https://api.groq.com/openai/v1',
      envKeyName: 'GROQ_API_KEY',
      hasEnvKey: Boolean(process.env.GROQ_API_KEY),
      requiresKey: true,
      description: 'Ultra-fast Groq inference (default: openai/gpt-oss-120b).',
      models: [
        { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (Default)' },
        { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B' },
        { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
        { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
        { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B' },
        { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B' },
      ],
    },
    {
      id: 'gemini',
      label: 'Google Gemini (Built-in)',
      defaultModel: 'gemini-4-hydrogen',
      defaultBaseUrl: '',
      envKeyName: 'GEMINI_API_KEY',
      hasEnvKey: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      requiresKey: true,
      description: 'Server-side @google/genai SDK with streaming & function calling.',
      models: [
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Fast & Balanced)' },
        { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
        { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Complex Reasoning)' },
      ],
    },
    {
      id: 'openai',
      label: 'OpenAI',
      defaultModel: 'gpt-4o',
      defaultBaseUrl: 'https://api.openai.com/v1',
      envKeyName: 'OPENAI_API_KEY',
      hasEnvKey: Boolean(process.env.OPENAI_API_KEY),
      requiresKey: true,
      description: 'Official OpenAI API via server-side OPENAI_API_KEY.',
      models: [
        { id: 'gpt-4o', label: 'GPT-4o' },
        { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
        { id: 'gpt-4.1', label: 'GPT-4.1' },
        { id: 'o3-mini', label: 'o3-mini' },
      ],
    },
    {
      id: 'openrouter',
      label: 'OpenRouter',
      defaultModel: 'openai/gpt-oss-120b',
      defaultBaseUrl: 'https://openrouter.ai/api/v1',
      envKeyName: 'OPENROUTER_API_KEY',
      hasEnvKey: Boolean(process.env.OPENROUTER_API_KEY),
      requiresKey: true,
      description: 'Unified multi-model router (Claude, Llama, DeepSeek, GPT, free models).',
      models: [
        { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' },
        { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (Free)' },
        { id: 'deepseek/deepseek-r1', label: 'DeepSeek R1' },
        { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
      ],
    },
    {
      id: 'xai',
      label: 'xAI Grok',
      defaultModel: 'grok-3',
      defaultBaseUrl: 'https://api.x.ai/v1',
      envKeyName: 'XAI_API_KEY',
      hasEnvKey: Boolean(process.env.XAI_API_KEY),
      requiresKey: true,
      description: 'xAI Grok API endpoint via server-side XAI_API_KEY.',
      models: [
        { id: 'grok-3', label: 'Grok 3' },
        { id: 'grok-3-mini', label: 'Grok 3 Mini' },
        { id: 'grok-2-latest', label: 'Grok 2 Latest' },
      ],
    },
    {
      id: 'together',
      label: 'Together AI',
      defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      defaultBaseUrl: 'https://api.together.xyz/v1',
      envKeyName: 'TOGETHER_API_KEY',
      hasEnvKey: Boolean(process.env.TOGETHER_API_KEY),
      requiresKey: true,
      description: 'Open-source model hosting via server-side TOGETHER_API_KEY.',
      models: [
        { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', label: 'Llama 3.3 70B Turbo' },
        { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', label: 'Qwen 2.5 72B Turbo' },
        { id: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3' },
      ],
    },
    {
      id: 'ollama',
      label: 'Ollama (Local)',
      defaultModel: 'llama3.1:8b',
      defaultBaseUrl: 'http://localhost:11434/v1',
      envKeyName: null,
      hasEnvKey: true,
      requiresKey: false,
      description: 'Local open-source models served via Ollama without an API key.',
      models: [
        { id: 'llama3.1:8b', label: 'Llama 3.1 8B' },
        { id: 'qwen2.5:14b', label: 'Qwen 2.5 14B' },
        { id: 'deepseek-r1:8b', label: 'DeepSeek R1 8B' },
        { id: 'mistral:7b', label: 'Mistral 7B' },
      ],
    },
    {
      id: 'custom',
      label: 'Custom OpenAI-Compatible',
      defaultModel: 'openai/gpt-oss-120b',
      defaultBaseUrl: 'https://api.groq.com/openai/v1',
      envKeyName: 'CUSTOM_LLM_API_KEY',
      hasEnvKey: Boolean(process.env.CUSTOM_LLM_API_KEY),
      requiresKey: false,
      description: 'Any OpenAI-compatible chat completions endpoint (vLLM, LM Studio, LiteLLM).',
      models: [
        { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' },
        { id: 'custom-model', label: 'Custom Model ID' },
      ],
    },
  ];
}

export function resolveProviderApiKey(provider: LLMProviderId): string | undefined {
  switch (provider) {
    case 'gemini':
      return process.env.GEMINI_API_KEY;
    case 'groq':
      return process.env.GROQ_API_KEY;
    case 'openai':
      return process.env.OPENAI_API_KEY;
    case 'openrouter':
      return process.env.OPENROUTER_API_KEY;
    case 'xai':
      return process.env.XAI_API_KEY;
    case 'together':
      return process.env.TOGETHER_API_KEY;
    case 'custom':
      return process.env.CUSTOM_LLM_API_KEY;
    case 'ollama':
      return 'ollama';
  }
}
