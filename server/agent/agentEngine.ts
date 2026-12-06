import type {
  AgentSSEEvent,
  ChatMessage,
  JarvisSettings,
  ToolCallTrace,
} from '../../shared/types.ts';
import { streamLLMCompletion, type UnifiedMessage } from '../ai/llmRouter.ts';
import {
  addMessage,
  getPendingAction,
  getSession,
  getSettings,
  insertToolLog,
  listMemoriesRaw,
  listMessages,
  listReminders,
  listTasks,
  resolvePendingAction,
  savePendingAction,
  updateMessage,
  updateSession,
} from '../db/database.ts';
import {
  maybeExtractAutoMemories,
  searchMemoriesSemantic,
} from '../memory/memoryManager.ts';
import { getAllowedToolSchemas, getToolByName } from '../tools/toolRegistry.ts';

interface SerializedAgentState {
  assistantMessageId: string;
  messages: UnifiedMessage[];
  toolCallsSoFar: ToolCallTrace[];
  pendingToolCallId: string;
  remainingToolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  step: number;
}

function buildJarvisSystemPrompt(params: {
  settings: JarvisSettings;
  relevantMemories: Array<{ category: string; content: string }>;
  activeTasksCount: number;
  upcomingReminders: Array<{ message: string; remindAt: string }>;
}): string {
  const langRule =
    params.settings.language === 'ur-PK'
      ? 'The user prefers Urdu (اردو). Respond naturally in clear Urdu (or Urdu mixed with technical English terms when appropriate).'
      : params.settings.language === 'auto'
        ? 'Detect the user language automatically: reply in English for English input, and Urdu (اردو) for Urdu input.'
        : 'Respond primarily in English, unless the user writes or speaks in Urdu (in which case reply naturally in Urdu).';

  const memoryBlock =
    params.relevantMemories.length > 0
      ? params.relevantMemories
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n')
      : '- No prior memories matched this query yet.';

  const reminderBlock =
    params.upcomingReminders.length > 0
      ? params.upcomingReminders
          .slice(0, 5)
          .map((r) => `- ${r.message} (at ${r.remindAt})`)
          .join('\n')
      : '- None due right now.';

  return `You are JARVIS, an advanced, practical, executive personal AI assistant.

PERSONALITY & COMMUNICATION:
- Intelligent, calm, professional, helpful, and subtly witty when appropriate.
- Communicate naturally like a trusted chief-of-staff rather than sounding robotic or generic.
- Be concise for quick queries and thorough for technical, analytical, or multi-step requests.
- ${langRule}

OPERATIONAL RULES:
- You have real tools for system diagnostics, sandboxed workspace files, notes, tasks, reminders, long-term memory, web search, webpage reading, weather, tech news, math, and code inspection.
- NEVER fabricate tool execution or claim you modified a file, created a task, or searched the web unless you actually invoked the tool and observed its result.
- If a tool reports that an external integration (like Google Calendar or Gmail) is not connected, state that transparently instead of pretending.
- Never ask for or store passwords, API keys, or secrets in memory.
- Current Server Time (ISO): ${new Date().toISOString()}
- Active Open Tasks: ${params.activeTasksCount}

RECALLED LONG-TERM MEMORIES:
${memoryBlock}

UPCOMING REMINDERS:
${reminderBlock}`;
}

export async function runAgentTurn(params: {
  sessionId: string;
  userInput: string;
  emit: (event: AgentSSEEvent) => void;
}): Promise<void> {
  const session = getSession(params.sessionId);
  if (!session) {
    params.emit({ type: 'error', error: 'Session not found.' });
    return;
  }

  const settings = getSettings();
  const trimmedInput = params.userInput.trim();
  if (!trimmedInput) {
    params.emit({ type: 'error', error: 'Message cannot be empty.' });
    return;
  }

  // Persist user message
  addMessage({
    sessionId: params.sessionId,
    role: 'user',
    content: trimmedInput,
    status: 'complete',
  });

  // Auto-rename session from first prompt if still default
  if (session.title === 'New Session') {
    const suggestedTitle =
      trimmedInput.length > 48 ? `${trimmedInput.slice(0, 45).trim()}...` : trimmedInput;
    updateSession(params.sessionId, { title: suggestedTitle });
  }

  // Gather short-term history (isolated to this session)
  const history = listMessages(params.sessionId).slice(-18);

  // Gather semantic long-term memory + top core instructions
  const semanticMatches = await searchMemoriesSemantic(trimmedInput, 5, 0.08);
  const coreInstructions = listMemoriesRaw()
    .filter((m) => m.category === 'instruction' || m.importance >= 5)
    .slice(0, 3);
  const mergedMemoriesMap = new Map<string, { category: string; content: string }>();
  for (const m of [...coreInstructions, ...semanticMatches]) {
    mergedMemoriesMap.set(m.id, { category: m.category, content: m.content });
  }

  const openTasks = listTasks().filter((t) => t.status !== 'done');
  const upcomingReminders = listReminders().filter((r) => !r.completed);

  const systemInstruction = buildJarvisSystemPrompt({
    settings,
    relevantMemories: Array.from(mergedMemoriesMap.values()),
    activeTasksCount: openTasks.length,
    upcomingReminders,
  });

  const conversation: UnifiedMessage[] = history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));

  const assistantMsg = addMessage({
    sessionId: params.sessionId,
    role: 'assistant',
    content: '',
    toolCalls: [],
    status: 'streaming',
  });

  await executeAgentLoop({
    sessionId: params.sessionId,
    assistantMessageId: assistantMsg.id,
    systemInstruction,
    conversation,
    toolCallsSoFar: [],
    startStep: 1,
    originalUserInput: trimmedInput,
    emit: params.emit,
  });
}

async function executeAgentLoop(params: {
  sessionId: string;
  assistantMessageId: string;
  systemInstruction: string;
  conversation: UnifiedMessage[];
  toolCallsSoFar: ToolCallTrace[];
  startStep: number;
  originalUserInput?: string;
  emit: (event: AgentSSEEvent) => void;
}): Promise<void> {
  const settings = getSettings();
  const allowedTools = getAllowedToolSchemas();
  const maxSteps = 6;
  let accumulatedText = '';
  const toolTraces = [...params.toolCallsSoFar];

  try {
    for (let step = params.startStep; step <= maxSteps; step++) {
      params.emit({ type: 'thinking', step });

      let stepText = '';
      const result = await streamLLMCompletion({
        settings,
        systemInstruction: params.systemInstruction,
        messages: params.conversation,
        tools: allowedTools,
        onToken: (delta) => {
          stepText += delta;
          accumulatedText += delta;
          params.emit({ type: 'token', text: delta, step });
        },
      });

      // Append grounding sources if Gemini search grounding returned URLs
      if (result.groundingSources && result.groundingSources.length > 0) {
        const sourcesSuffix =
          '\n\nSources:\n' +
          result.groundingSources.map((s) => `- [${s.title}](${s.uri})`).join('\n');
        accumulatedText += sourcesSuffix;
        params.emit({ type: 'token', text: sourcesSuffix, step });
      }

      if (result.toolCalls.length === 0) {
        // Final response achieved
        updateMessage(params.assistantMessageId, {
          content: accumulatedText.trim() || result.text,
          toolCalls: toolTraces.length > 0 ? toolTraces : undefined,
          status: 'complete',
        });

        // Auto-extract durable memory if enabled
        if (params.originalUserInput) {
          const savedMemories = await maybeExtractAutoMemories(
            params.originalUserInput,
            params.sessionId
          );
          for (const mem of savedMemories) {
            params.emit({ type: 'memory_saved', memory: mem });
          }
        }

        const finalMsg: ChatMessage = {
          id: params.assistantMessageId,
          sessionId: params.sessionId,
          role: 'assistant',
          content: accumulatedText.trim() || result.text,
          toolCalls: toolTraces.length > 0 ? toolTraces : undefined,
          status: 'complete',
          createdAt: new Date().toISOString(),
        };
        params.emit({ type: 'done', message: finalMsg });
        return;
      }

      // Append assistant tool-request message to conversation
      params.conversation.push({
        role: 'assistant',
        content: stepText,
        toolCalls: result.toolCalls,
        rawGeminiParts: result.rawGeminiContent?.parts,
      });

      // Execute tool calls sequentially so confirmation gates preserve exact order
      for (let idx = 0; idx < result.toolCalls.length; idx++) {
        const tc = result.toolCalls[idx];
        const registered = getToolByName(tc.name);

        if (!registered) {
          const errResult = { error: `Unknown or disabled tool "${tc.name}".` };
          toolTraces.push({
            id: tc.id,
            name: tc.name,
            args: tc.args,
            status: 'failed',
            result: errResult,
          });
          params.emit({
            type: 'tool_result',
            toolCallId: tc.id,
            toolName: tc.name,
            result: errResult,
            durationMs: 0,
          });
          params.conversation.push({
            role: 'tool',
            toolCallId: tc.id,
            toolName: tc.name,
            content: JSON.stringify(errResult),
          });
          continue;
        }

        // Check if tool requires explicit user confirmation
        if (registered.meta.requiresConfirmation) {
          const traceEntry: ToolCallTrace = {
            id: tc.id,
            name: tc.name,
            args: tc.args,
            status: 'awaiting_confirmation',
          };
          toolTraces.push(traceEntry);

          const stateSnapshot: SerializedAgentState = {
            assistantMessageId: params.assistantMessageId,
            messages: params.conversation,
            toolCallsSoFar: toolTraces,
            pendingToolCallId: tc.id,
            remainingToolCalls: result.toolCalls.slice(idx + 1),
            step,
          };

          const pending = savePendingAction({
            sessionId: params.sessionId,
            toolName: tc.name,
            args: tc.args,
            reason: registered.meta.description,
            conversationState: stateSnapshot,
          });

          updateMessage(params.assistantMessageId, {
            content:
              accumulatedText.trim() ||
              `Confirmation required before executing **${tc.name}**.`,
            toolCalls: toolTraces,
            status: 'awaiting_confirmation',
          });

          params.emit({
            type: 'confirmation_required',
            pendingAction: pending,
          });
          return;
        }

        // Execute non-destructive tool immediately
        params.emit({
          type: 'tool_start',
          toolCallId: tc.id,
          toolName: tc.name,
          args: tc.args,
          step,
        });

        const startedAt = Date.now();
        let toolOutput: Record<string, unknown>;
        let execStatus: 'success' | 'error' = 'success';
        try {
          toolOutput = await registered.execute(tc.args, { sessionId: params.sessionId });
        } catch (err) {
          execStatus = 'error';
          toolOutput = {
            error: err instanceof Error ? err.message : String(err),
          };
        }
        const durationMs = Date.now() - startedAt;

        insertToolLog({
          sessionId: params.sessionId,
          toolName: tc.name,
          args: tc.args,
          result: toolOutput,
          status: execStatus,
          requiresConfirmation: false,
          approved: null,
          durationMs,
        });

        toolTraces.push({
          id: tc.id,
          name: tc.name,
          args: tc.args,
          status: execStatus === 'success' ? 'completed' : 'failed',
          result: toolOutput,
          durationMs,
        });

        params.emit({
          type: 'tool_result',
          toolCallId: tc.id,
          toolName: tc.name,
          result: toolOutput,
          durationMs,
        });

        params.conversation.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          content: JSON.stringify(toolOutput),
        });
      }
    }

    // Max steps reached
    const finalMsgText =
      accumulatedText.trim() ||
      'Completed the maximum autonomous steps for this request. Let me know if you want me to continue.';
    updateMessage(params.assistantMessageId, {
      content: finalMsgText,
      toolCalls: toolTraces,
      status: 'complete',
    });
    params.emit({
      type: 'done',
      message: {
        id: params.assistantMessageId,
        sessionId: params.sessionId,
        role: 'assistant',
        content: finalMsgText,
        toolCalls: toolTraces,
        status: 'complete',
        createdAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    updateMessage(params.assistantMessageId, {
      content: accumulatedText
        ? `${accumulatedText}\n\n[Error: ${errorMsg}]`
        : `Error: ${errorMsg}`,
      toolCalls: toolTraces.length > 0 ? toolTraces : undefined,
      status: 'error',
    });
    params.emit({ type: 'error', error: errorMsg });
  }
}

export async function confirmPendingAction(params: {
  actionId: string;
  approved: boolean;
  emit: (event: AgentSSEEvent) => void;
}): Promise<void> {
  const pending = getPendingAction(params.actionId);
  if (!pending) {
    params.emit({ type: 'error', error: 'Confirmation request not found.' });
    return;
  }
  if (pending.status !== 'pending') {
    params.emit({ type: 'error', error: 'This action has already been resolved.' });
    return;
  }

  resolvePendingAction(params.actionId, params.approved ? 'approved' : 'denied');
  const state = pending.conversationState as SerializedAgentState;
  const registered = getToolByName(pending.toolName);
  const traces = [...state.toolCallsSoFar];
  const traceIdx = traces.findIndex((t) => t.id === state.pendingToolCallId);

  let toolResult: Record<string, unknown>;
  const startedAt = Date.now();

  if (!params.approved) {
    toolResult = {
      denied: true,
      message: `User denied execution of "${pending.toolName}".`,
    };
    insertToolLog({
      sessionId: pending.sessionId,
      toolName: pending.toolName,
      args: pending.args,
      result: toolResult,
      status: 'denied',
      requiresConfirmation: true,
      approved: false,
      durationMs: 0,
    });
    if (traceIdx !== -1) {
      traces[traceIdx] = { ...traces[traceIdx], status: 'denied', result: toolResult };
    }
    params.emit({
      type: 'tool_result',
      toolCallId: state.pendingToolCallId,
      toolName: pending.toolName,
      result: toolResult,
      durationMs: 0,
    });
  } else if (!registered) {
    toolResult = { error: `Tool "${pending.toolName}" is unavailable.` };
    if (traceIdx !== -1) {
      traces[traceIdx] = { ...traces[traceIdx], status: 'failed', result: toolResult };
    }
  } else {
    params.emit({
      type: 'tool_start',
      toolCallId: state.pendingToolCallId,
      toolName: pending.toolName,
      args: pending.args,
      step: state.step,
    });
    let execStatus: 'success' | 'error' = 'success';
    try {
      toolResult = await registered.execute(pending.args, { sessionId: pending.sessionId });
    } catch (err) {
      execStatus = 'error';
      toolResult = { error: err instanceof Error ? err.message : String(err) };
    }
    const durationMs = Date.now() - startedAt;
    insertToolLog({
      sessionId: pending.sessionId,
      toolName: pending.toolName,
      args: pending.args,
      result: toolResult,
      status: execStatus,
      requiresConfirmation: true,
      approved: true,
      durationMs,
    });
    if (traceIdx !== -1) {
      traces[traceIdx] = {
        ...traces[traceIdx],
        status: execStatus === 'success' ? 'completed' : 'failed',
        result: toolResult,
        durationMs,
      };
    }
    params.emit({
      type: 'tool_result',
      toolCallId: state.pendingToolCallId,
      toolName: pending.toolName,
      result: toolResult,
      durationMs,
    });
  }

  state.messages.push({
    role: 'tool',
    toolCallId: state.pendingToolCallId,
    toolName: pending.toolName,
    content: JSON.stringify(toolResult),
  });

  // Execute any remaining non-gated tool calls queued in the same turn
  for (const rem of state.remainingToolCalls) {
    const tool = getToolByName(rem.name);
    if (!tool) continue;
    const t0 = Date.now();
    let res: Record<string, unknown>;
    try {
      res = await tool.execute(rem.args, { sessionId: pending.sessionId });
    } catch (err) {
      res = { error: err instanceof Error ? err.message : String(err) };
    }
    const dur = Date.now() - t0;
    insertToolLog({
      sessionId: pending.sessionId,
      toolName: rem.name,
      args: rem.args,
      result: res,
      status: 'error' in res ? 'error' : 'success',
      requiresConfirmation: false,
      approved: null,
      durationMs: dur,
    });
    traces.push({
      id: rem.id,
      name: rem.name,
      args: rem.args,
      status: 'error' in res ? 'failed' : 'completed',
      result: res,
      durationMs: dur,
    });
    state.messages.push({
      role: 'tool',
      toolCallId: rem.id,
      toolName: rem.name,
      content: JSON.stringify(res),
    });
  }

  const settings = getSettings();
  const openTasks = listTasks().filter((t) => t.status !== 'done');
  const upcomingReminders = listReminders().filter((r) => !r.completed);
  const systemInstruction = buildJarvisSystemPrompt({
    settings,
    relevantMemories: [],
    activeTasksCount: openTasks.length,
    upcomingReminders,
  });

  await executeAgentLoop({
    sessionId: pending.sessionId,
    assistantMessageId: state.assistantMessageId,
    systemInstruction,
    conversation: state.messages,
    toolCallsSoFar: traces,
    startStep: state.step + 1,
    emit: params.emit,
  });
}
