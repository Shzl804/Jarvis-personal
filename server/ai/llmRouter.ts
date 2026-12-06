import { GoogleGenAI, Type, type Content, type FunctionDeclaration, type Part } from '@google/genai';
import type { JarvisSettings, LLMProviderId } from '../../shared/types.ts';
import { getProviderCatalog, resolveProviderApiKey } from '../config/llmConfig.ts';

export interface UnifiedToolSchema {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<
      string,
      {
        type: 'string' | 'number' | 'integer' | 'boolean' | 'array';
        description: string;
        enum?: string[];
        items?: { type: 'string' };
      }
    >;
    required?: string[];
  };
}

export interface UnifiedMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  rawGeminiParts?: Part[];
}

export interface UnifiedLLMResult {
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  rawGeminiContent?: Content;
  groundingSources?: Array<{ title: string; uri: string }>;
}

const GEMINI_NO_TEMP_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

function mapJsonTypeToGemini(t: string): Type {
  switch (t) {
    case 'number':
      return Type.NUMBER;
    case 'integer':
      return Type.INTEGER;
    case 'boolean':
      return Type.BOOLEAN;
    case 'array':
      return Type.ARRAY;
    case 'object':
      return Type.OBJECT;
    default:
      return Type.STRING;
  }
}

function toGeminiFunctionDeclarations(schemas: UnifiedToolSchema[]): FunctionDeclaration[] {
  return schemas.map((s) => {
    const props: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(s.parameters.properties)) {
      const propObj: Record<string, unknown> = {
        type: mapJsonTypeToGemini(v.type),
        description: v.description,
      };
      if (v.enum) propObj.enum = v.enum;
      if (v.items) propObj.items = { type: mapJsonTypeToGemini(v.items.type) };
      props[k] = propObj;
    }
    return {
      name: s.name,
      description: s.description,
      parameters: {
        type: Type.OBJECT,
        properties: props,
        required: s.parameters.required ?? [],
      },
    };
  });
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

export function validateProviderConfiguration(settings: JarvisSettings): {
  ok: boolean;
  error?: string;
  baseUrl?: string;
  apiKey?: string;
} {
  const catalog = getProviderCatalog();
  const meta = catalog.find((p) => p.id === settings.llmProvider);
  const apiKey = resolveProviderApiKey(settings.llmProvider);

  if (settings.llmProvider === 'gemini') {
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return {
        ok: false,
        error:
          'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets or choose another configured provider.',
      };
    }
    return { ok: true, apiKey };
  }

  const baseUrl = (settings.llmBaseUrl || meta?.defaultBaseUrl || '').replace(/\/+$/, '');
  if (!baseUrl) {
    return {
      ok: false,
      error: `Endpoint base URL is missing for provider "${settings.llmProvider}". Please configure the endpoint URL in Settings.`,
    };
  }

  if (meta?.requiresKey && !apiKey) {
    return {
      ok: false,
      error: `Provider "${meta.label}" requires server-side environment variable ${meta.envKeyName}. Please set ${meta.envKeyName} in Secrets, or switch back to the built-in Gemini provider in Settings.`,
    };
  }

  if (!settings.llmModel.trim()) {
    return {
      ok: false,
      error: 'Model identifier cannot be empty. Please specify a valid model ID in Settings.',
    };
  }

  return { ok: true, baseUrl, apiKey };
}

export async function streamLLMCompletion(options: {
  settings: JarvisSettings;
  systemInstruction: string;
  messages: UnifiedMessage[];
  tools: UnifiedToolSchema[];
  onToken: (delta: string) => void;
}): Promise<UnifiedLLMResult> {
  const validation = validateProviderConfiguration(options.settings);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  if (options.settings.llmProvider === 'gemini') {
    return streamWithGemini({
      apiKey: validation.apiKey!,
      model: options.settings.llmModel || 'gemini-4-hydrogen',
      systemInstruction: options.systemInstruction,
      messages: options.messages,
      tools: options.tools,
      temperature: options.settings.llmTemperature,
      onToken: options.onToken,
    });
  }

  return streamWithOpenAICompatible({
    provider: options.settings.llmProvider,
    baseUrl: validation.baseUrl!,
    apiKey: validation.apiKey,
    model: options.settings.llmModel,
    systemInstruction: options.systemInstruction,
    messages: options.messages,
    tools: options.tools,
    temperature: options.settings.llmTemperature,
    onToken: options.onToken,
  });
}

async function streamWithGemini(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  messages: UnifiedMessage[];
  tools: UnifiedToolSchema[];
  temperature: number;
  onToken: (delta: string) => void;
}): Promise<UnifiedLLMResult> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const contents: Content[] = [];
  for (const msg of params.messages) {
    if (msg.role === 'system') continue;
    if (msg.rawGeminiParts && msg.rawGeminiParts.length > 0) {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: msg.rawGeminiParts,
      });
      continue;
    }
    if (msg.role === 'tool') {
      let parsedResp: Record<string, unknown>;
      try {
        parsedResp = JSON.parse(msg.content) as Record<string, unknown>;
      } catch {
        parsedResp = { output: msg.content };
      }
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              id: msg.toolCallId,
              name: msg.toolName ?? 'tool',
              response: parsedResp,
            },
          },
        ],
      });
      continue;
    }
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    });
  }

  const declarations = toGeminiFunctionDeclarations(params.tools);
  const config: Record<string, unknown> = {
    systemInstruction: params.systemInstruction,
    tools: declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined,
  };
  if (!GEMINI_NO_TEMP_MODELS.has(params.model)) {
    config.temperature = params.temperature;
  }

  let attempt = 0;
  const maxAttempts = 3;

  while (attempt < maxAttempts) {
    try {
      const stream = await ai.models.generateContentStream({
        model: params.model,
        contents,
        config,
      });

      let fullText = '';
      const collectedParts: Part[] = [];
      const collectedToolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
      const groundingSources: Array<{ title: string; uri: string }> = [];

      for await (const chunk of stream) {
        if (chunk.text) {
          fullText += chunk.text;
          params.onToken(chunk.text);
        }
        const candParts = chunk.candidates?.[0]?.content?.parts;
        if (candParts) {
          for (const p of candParts) {
            collectedParts.push(p);
            if (p.functionCall?.name) {
              collectedToolCalls.push({
                id: p.functionCall.id ?? crypto.randomUUID(),
                name: p.functionCall.name,
                args: (p.functionCall.args as Record<string, unknown>) ?? {},
              });
            }
          }
        }
        const gChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (gChunks) {
          for (const gc of gChunks) {
            if (gc.web?.uri) {
              groundingSources.push({
                title: gc.web.title || gc.web.uri,
                uri: gc.web.uri,
              });
            }
          }
        }
      }

      return {
        text: fullText,
        toolCalls: collectedToolCalls,
        rawGeminiContent:
          collectedParts.length > 0
            ? { role: 'model', parts: collectedParts }
            : fullText
              ? { role: 'model', parts: [{ text: fullText }] }
              : undefined,
        groundingSources: groundingSources.length > 0 ? groundingSources : undefined,
      };
    } catch (err) {
      attempt++;
      const message = err instanceof Error ? err.message : String(err);
      const isTransient = /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE/i.test(message);
      if (isTransient && attempt < maxAttempts) {
        await sleep(700 * Math.pow(2, attempt - 1));
        continue;
      }
      if (/NOT_FOUND|404/i.test(message)) {
        throw new Error(
          `Model "${params.model}" was not found on Gemini. Check the model identifier in Settings (default: gemini-4-hydrogen).`
        );
      }
      if (/PERMISSION_DENIED|API_KEY_INVALID|403|400/i.test(message)) {
        throw new Error(
          'Gemini API authentication failed. Please verify your GEMINI_API_KEY in Settings > Secrets.'
        );
      }
      throw new Error(`Gemini error: ${message}`);
    }
  }
  throw new Error('Gemini request exceeded maximum retries.');
}

async function streamWithOpenAICompatible(params: {
  provider: LLMProviderId;
  baseUrl: string;
  apiKey?: string;
  model: string;
  systemInstruction: string;
  messages: UnifiedMessage[];
  tools: UnifiedToolSchema[];
  temperature: number;
  onToken: (delta: string) => void;
}): Promise<UnifiedLLMResult> {
  const endpoint = `${params.baseUrl}/chat/completions`;
  const openAiMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: params.systemInstruction },
  ];

  for (const m of params.messages) {
    if (m.role === 'tool') {
      openAiMessages.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content,
      });
    } else if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
      openAiMessages.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args),
          },
        })),
      });
    } else {
      openAiMessages.push({
        role: m.role,
        content: m.content,
      });
    }
  }

  const openAiTools = params.tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  let attempt = 0;
  const maxAttempts = 3;

  while (attempt < maxAttempts) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.apiKey) {
      headers.Authorization = `Bearer ${params.apiKey}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: params.model,
        messages: openAiMessages,
        tools: openAiTools.length > 0 ? openAiTools : undefined,
        tool_choice: openAiTools.length > 0 ? 'auto' : undefined,
        temperature: params.temperature,
        stream: true,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      if (isRetryableStatus(res.status) && attempt < maxAttempts - 1) {
        const retryAfter = Number(res.headers.get('retry-after')) || 1;
        await sleep(Math.min(5000, retryAfter * 1000 * Math.pow(2, attempt)));
        attempt++;
        continue;
      }
      throw new Error(
        `${params.provider.toUpperCase()} API error (${res.status}) for model "${params.model}": ${errBody.slice(0, 300)}`
      );
    }

    if (!res.body) {
      throw new Error(`No stream body returned from ${params.provider} endpoint.`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    const toolCallMap = new Map<number, { id: string; name: string; argsRaw: string }>();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;

        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{
              delta?: {
                content?: string;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
          };
          const delta = parsed.choices?.[0]?.delta;
          if (!delta) continue;
          if (delta.content) {
            fullText += delta.content;
            params.onToken(delta.content);
          }
          if (delta.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const existing = toolCallMap.get(idx) ?? {
                id: tc.id ?? crypto.randomUUID(),
                name: '',
                argsRaw: '',
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name += tc.function.name;
              if (tc.function?.arguments) existing.argsRaw += tc.function.arguments;
              toolCallMap.set(idx, existing);
            }
          }
        } catch {
          // Ignore partial/malformed SSE chunk
        }
      }
    }

    const toolCalls = Array.from(toolCallMap.values())
      .filter((t) => t.name)
      .map((t) => {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(t.argsRaw || '{}') as Record<string, unknown>;
        } catch {
          parsedArgs = { raw: t.argsRaw };
        }
        return {
          id: t.id,
          name: t.name,
          args: parsedArgs,
        };
      });

    return {
      text: fullText,
      toolCalls,
    };
  }

  throw new Error(`${params.provider} request failed after retries.`);
}
