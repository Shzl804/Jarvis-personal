import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type { AgentSSEEvent, JarvisSettings, LLMProviderId, MemoryCategory } from './shared/types.ts';
import { confirmPendingAction, runAgentTurn } from './server/agent/agentEngine.ts';
import { streamLLMCompletion } from './server/ai/llmRouter.ts';
import { getProviderCatalog, resolveProviderApiKey } from './server/config/llmConfig.ts';
import {
  WORKSPACE_DIR,
  clearToolLogs,
  createNote,
  createReminder,
  createSession,
  createTask,
  deleteNote,
  deleteReminder,
  deleteSession,
  deleteTask,
  getDb,
  getSession,
  getSettings,
  listMessages,
  listNotes,
  listReminders,
  listSessions,
  listTasks,
  listToolLogs,
  toggleReminder,
  updateNote,
  updateSession,
  updateSettings,
  updateTask,
} from './server/db/database.ts';
import {
  createMemory,
  editMemory,
  getAllMemories,
  removeMemory,
  searchMemoriesSemantic,
  wipeAllMemories,
} from './server/memory/memoryManager.ts';
import {
  getToolCatalogMeta,
  resolveSafeWorkspacePath,
} from './server/tools/toolRegistry.ts';

const PORT = Number(process.env.PORT) || 3000;

function writeSSE(res: Response, event: AgentSSEEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function validateCustomVoiceUrl(raw: string): URL {
  const parsed = new URL(raw);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Custom voice endpoint must use HTTP or HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    throw new Error('Blocked metadata host address.');
  }
  return parsed;
}

async function startServer() {
  // Initialize SQLite & seed workspace
  getDb();

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Health & Capabilities
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'JARVIS Personal AI Assistant',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/providers', (_req: Request, res: Response) => {
    res.json({ providers: getProviderCatalog() });
  });

  app.post('/api/providers/models', async (req: Request, res: Response) => {
    const providerId = String(req.body?.provider || 'groq') as LLMProviderId;
    const catalog = getProviderCatalog();
    const meta = catalog.find((p) => p.id === providerId);
    if (!meta) {
      res.status(400).json({ error: `Unknown provider "${providerId}".` });
      return;
    }

    if (providerId === 'gemini') {
      res.json({ models: meta.models, source: 'catalog' });
      return;
    }

    const baseUrl = String(req.body?.baseUrl || meta.defaultBaseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) {
      res.json({ models: meta.models, source: 'catalog' });
      return;
    }

    try {
      const parsed = validateCustomVoiceUrl(baseUrl);
      const apiKey = resolveProviderApiKey(providerId);
      if (meta.requiresKey && !apiKey) {
        res.status(400).json({
          error: `Set ${meta.envKeyName} in Settings > Secrets to fetch live models from ${meta.label}.`,
          models: meta.models,
        });
        return;
      }

      const headers: Record<string, string> = {};
      if (apiKey && apiKey !== 'ollama') {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      const upstream = await fetch(`${parsed.toString().replace(/\/+$/, '')}/models`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        const text = await upstream.text();
        res.status(upstream.status).json({
          error: `Failed to fetch models (${upstream.status}): ${text.slice(0, 180)}`,
          models: meta.models,
        });
        return;
      }
      const data = (await upstream.json()) as { data?: Array<{ id: string }> };
      const fetched = (data.data ?? [])
        .map((m) => m.id)
        .filter(Boolean)
        .sort()
        .map((id) => ({ id, label: id }));

      const merged = [...meta.models];
      for (const item of fetched) {
        if (!merged.some((m) => m.id === item.id)) {
          merged.push(item);
        }
      }
      res.json({ models: merged, source: 'live' });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach provider models endpoint.',
        models: meta.models,
      });
    }
  });

  app.post('/api/providers/test', async (req: Request, res: Response) => {
    const current = getSettings();
    const testSettings: JarvisSettings = {
      ...current,
      llmProvider: (req.body?.llmProvider as LLMProviderId) || current.llmProvider,
      llmModel: typeof req.body?.llmModel === 'string' ? req.body.llmModel : current.llmModel,
      llmBaseUrl:
        typeof req.body?.llmBaseUrl === 'string' ? req.body.llmBaseUrl : current.llmBaseUrl,
    };

    const startedAt = Date.now();
    try {
      let reply = '';
      const result = await streamLLMCompletion({
        settings: testSettings,
        systemInstruction: 'Respond concisely with "OK".',
        messages: [{ role: 'user', content: 'Connection check: reply with OK.' }],
        tools: [],
        onToken: (t) => {
          reply += t;
        },
      });
      res.json({
        ok: true,
        provider: testSettings.llmProvider,
        model: testSettings.llmModel,
        reply: (reply || result.text).trim().slice(0, 120),
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json({ settings: getSettings() });
  });

  app.patch('/api/settings', (req: Request, res: Response) => {
    const body = req.body as Partial<JarvisSettings>;
    const updated = updateSettings(body);
    res.json({ settings: updated });
  });

  // Sessions
  app.get('/api/sessions', (req: Request, res: Response) => {
    const includeArchived = req.query.includeArchived !== 'false';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const sessions = listSessions(includeArchived, search);
    res.json({ sessions });
  });

  app.post('/api/sessions', (req: Request, res: Response) => {
    const title = typeof req.body?.title === 'string' ? req.body.title : 'New Session';
    const session = createSession(title);
    res.status(201).json({ session });
  });

  app.patch('/api/sessions/:id', (req: Request, res: Response) => {
    const updated = updateSession(String(req.params.id), {
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      pinned: typeof req.body?.pinned === 'boolean' ? req.body.pinned : undefined,
      archived: typeof req.body?.archived === 'boolean' ? req.body.archived : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ session: updated });
  });

  app.delete('/api/sessions/:id', (req: Request, res: Response) => {
    const ok = deleteSession(String(req.params.id));
    res.json({ deleted: ok });
  });

  app.get('/api/sessions/:id/messages', (req: Request, res: Response) => {
    const session = getSession(String(req.params.id));
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ messages: listMessages(session.id) });
  });

  app.get('/api/sessions/:id/export', (req: Request, res: Response) => {
    const session = getSession(String(req.params.id));
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const messages = listMessages(session.id);
    const format = String(req.query.format || 'md').toLowerCase();
    const safeSlug = session.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'session';

    if (format === 'json') {
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.json"`);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(JSON.stringify({ session, messages }, null, 2));
      return;
    }
    if (format === 'txt') {
      const txt = [
        `JARVIS Session: ${session.title}`,
        `Exported: ${new Date().toISOString()}`,
        '='.repeat(50),
        '',
        ...messages.map(
          (m) => `[${m.createdAt}] ${m.role.toUpperCase()}:\n${m.content}\n`
        ),
      ].join('\n');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.txt"`);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(txt);
      return;
    }

    const md = [
      `# ${session.title}`,
      `*Exported ${new Date().toISOString()}*`,
      '',
      ...messages.map(
        (m) => `### ${m.role === 'user' ? 'User' : 'JARVIS'} (${m.createdAt})\n\n${m.content}\n`
      ),
    ].join('\n');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.md"`);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.send(md);
  });

  // Agent SSE Chat & Confirmation
  app.post('/api/agent/chat', async (req: Request, res: Response) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const message = typeof req.body?.message === 'string' ? req.body.message : '';
    if (!sessionId || !message.trim()) {
      res.status(400).json({ error: 'sessionId and message are required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    await runAgentTurn({
      sessionId,
      userInput: message,
      emit: (ev) => writeSSE(res, ev),
    });
    res.end();
  });

  app.post('/api/agent/confirm', async (req: Request, res: Response) => {
    const actionId = typeof req.body?.actionId === 'string' ? req.body.actionId : '';
    const approved = Boolean(req.body?.approved);
    if (!actionId) {
      res.status(400).json({ error: 'actionId is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    await confirmPendingAction({
      actionId,
      approved,
      emit: (ev) => writeSSE(res, ev),
    });
    res.end();
  });

  // Memories
  app.get('/api/memories', async (req: Request, res: Response) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    if (query.trim()) {
      const matches = await searchMemoriesSemantic(query, 30, 0.05);
      res.json({ memories: matches });
      return;
    }
    res.json({ memories: getAllMemories() });
  });

  app.post('/api/memories', async (req: Request, res: Response) => {
    try {
      const memory = await createMemory({
        category: (req.body?.category as MemoryCategory) || 'fact',
        content: String(req.body?.content || ''),
        importance: Number(req.body?.importance) || 3,
      });
      res.status(201).json({ memory });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch('/api/memories/:id', async (req: Request, res: Response) => {
    try {
      const updated = await editMemory(String(req.params.id), {
        category: req.body?.category as MemoryCategory | undefined,
        content: typeof req.body?.content === 'string' ? req.body.content : undefined,
        importance: typeof req.body?.importance === 'number' ? req.body.importance : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Memory not found' });
        return;
      }
      res.json({ memory: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/memories/:id', (req: Request, res: Response) => {
    res.json({ deleted: removeMemory(String(req.params.id)) });
  });

  app.delete('/api/memories', (_req: Request, res: Response) => {
    res.json({ clearedCount: wipeAllMemories() });
  });

  // Notes
  app.get('/api/notes', (req: Request, res: Response) => {
    const search = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ notes: listNotes(search) });
  });

  app.post('/api/notes', (req: Request, res: Response) => {
    const note = createNote(
      String(req.body?.title || 'Untitled Note'),
      String(req.body?.content || ''),
      Array.isArray(req.body?.tags) ? req.body.tags.map(String) : []
    );
    res.status(201).json({ note });
  });

  app.patch('/api/notes/:id', (req: Request, res: Response) => {
    const updated = updateNote(String(req.params.id), {
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      content: typeof req.body?.content === 'string' ? req.body.content : undefined,
      tags: Array.isArray(req.body?.tags) ? req.body.tags.map(String) : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Note not found' });
      return;
    }
    res.json({ note: updated });
  });

  app.delete('/api/notes/:id', (req: Request, res: Response) => {
    res.json({ deleted: deleteNote(String(req.params.id)) });
  });

  // Tasks
  app.get('/api/tasks', (_req: Request, res: Response) => {
    res.json({ tasks: listTasks() });
  });

  app.post('/api/tasks', (req: Request, res: Response) => {
    const task = createTask({
      title: String(req.body?.title || 'Untitled Task'),
      description: typeof req.body?.description === 'string' ? req.body.description : '',
      priority:
        req.body?.priority === 'low' || req.body?.priority === 'high'
          ? req.body.priority
          : 'medium',
      dueAt: typeof req.body?.dueAt === 'string' ? req.body.dueAt : null,
    });
    res.status(201).json({ task });
  });

  app.patch('/api/tasks/:id', (req: Request, res: Response) => {
    const updated = updateTask(String(req.params.id), {
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      status: req.body?.status,
      priority: req.body?.priority,
      dueAt: req.body?.dueAt,
    });
    if (!updated) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json({ task: updated });
  });

  app.delete('/api/tasks/:id', (req: Request, res: Response) => {
    res.json({ deleted: deleteTask(String(req.params.id)) });
  });

  // Reminders
  app.get('/api/reminders', (_req: Request, res: Response) => {
    res.json({ reminders: listReminders() });
  });

  app.post('/api/reminders', (req: Request, res: Response) => {
    const reminder = createReminder(
      String(req.body?.message || 'Reminder'),
      String(req.body?.remindAt || new Date().toISOString())
    );
    res.status(201).json({ reminder });
  });

  app.patch('/api/reminders/:id', (req: Request, res: Response) => {
    const updated = toggleReminder(String(req.params.id), Boolean(req.body?.completed));
    if (!updated) {
      res.status(404).json({ error: 'Reminder not found' });
      return;
    }
    res.json({ reminder: updated });
  });

  app.delete('/api/reminders/:id', (req: Request, res: Response) => {
    res.json({ deleted: deleteReminder(String(req.params.id)) });
  });

  // Tools & Audit Logs
  app.get('/api/tools', (_req: Request, res: Response) => {
    res.json({ tools: getToolCatalogMeta() });
  });

  app.get('/api/tool-logs', (req: Request, res: Response) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
    res.json({ logs: listToolLogs(limit) });
  });

  app.delete('/api/tool-logs', (_req: Request, res: Response) => {
    res.json({ clearedCount: clearToolLogs() });
  });

  // Workspace Files
  app.get('/api/workspace/files', (_req: Request, res: Response) => {
    const entries = fs.readdirSync(WORKSPACE_DIR, { withFileTypes: true });
    const files = entries
      .filter((e) => !e.isDirectory())
      .map((e) => {
        const full = path.join(WORKSPACE_DIR, e.name);
        const stat = fs.statSync(full);
        return {
          name: e.name,
          relativePath: e.name,
          sizeBytes: stat.size,
          extension: path.extname(e.name).toLowerCase(),
          modifiedAt: stat.mtime.toISOString(),
        };
      });
    res.json({ files });
  });

  app.post('/api/workspace/upload', (req: Request, res: Response) => {
    try {
      const fileName = path.basename(String(req.body?.fileName || 'uploaded.txt'));
      const content = String(req.body?.content || '');
      const target = resolveSafeWorkspacePath(fileName);
      fs.writeFileSync(target, content, 'utf-8');
      res.status(201).json({ saved: true, fileName });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/workspace/file', (req: Request, res: Response) => {
    try {
      const rel = String(req.query.path || '');
      const target = resolveSafeWorkspacePath(rel);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      const content = fs.readFileSync(target, 'utf-8');
      res.json({ path: rel, content });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Optional Custom STT/TTS Proxy (for Whisper.cpp / Groq Whisper / Piper TTS endpoints)
  app.post('/api/voice/stt', async (req: Request, res: Response) => {
    const settings = getSettings();
    if (!settings.customSttUrl.trim()) {
      res.status(400).json({ error: 'Custom STT endpoint URL is not configured in Settings.' });
      return;
    }
    try {
      const targetUrl = validateCustomVoiceUrl(settings.customSttUrl.trim());
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (process.env.CUSTOM_STT_API_KEY) {
        headers.Authorization = `Bearer ${process.env.CUSTOM_STT_API_KEY}`;
      }
      const upstream = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(15000),
      });
      const data = await upstream.json();
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/voice/tts', async (req: Request, res: Response) => {
    const settings = getSettings();
    if (!settings.customTtsUrl.trim()) {
      res.status(400).json({ error: 'Custom TTS endpoint URL is not configured in Settings.' });
      return;
    }
    try {
      const targetUrl = validateCustomVoiceUrl(settings.customTtsUrl.trim());
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (process.env.CUSTOM_TTS_API_KEY) {
        headers.Authorization = `Bearer ${process.env.CUSTOM_TTS_API_KEY}`;
      }
      const upstream = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(15000),
      });
      const arrayBuf = await upstream.arrayBuffer();
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/wav');
      res.status(upstream.status).send(Buffer.from(arrayBuf));
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  const httpServer = http.createServer(app);

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});
