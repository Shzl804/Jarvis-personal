import { GoogleGenAI } from '@google/genai';
import type { MemoryCategory, MemoryItem } from '../../shared/types.ts';
import {
  clearAllMemories,
  deleteMemoryRow,
  getSettings,
  insertMemoryRow,
  listMemoriesRaw,
  updateMemoryRow,
} from '../db/database.ts';

const SENSITIVE_PATTERNS = [
  /\b(sk-[a-zA-Z0-9_-]{16,})\b/,
  /\b(AIza[0-9A-Za-z_-]{25,})\b/,
  /\b(ghp_[a-zA-Z0-9]{20,})\b/,
  /\b(xai-[a-zA-Z0-9]{20,})\b/,
  /\b(gsk_[a-zA-Z0-9]{20,})\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(password|passcode|secret\s*key|api\s*key|access\s*token|bearer\s+token)\s*[:=is]+\s*\S+/i,
];

export function containsSensitiveCredentials(text: string): boolean {
  return SENSITIVE_PATTERNS.some((rx) => rx.test(text));
}

/**
 * Deterministic local hashed n-gram vector (256-dim, L2 normalized)
 * Ensures local semantic recall works even offline or on non-Gemini providers.
 */
function buildLocalVector(text: string, dims = 256): number[] {
  const vec = new Array<number>(dims).fill(0);
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
  const tokens = normalized.split(/\s+/).filter(Boolean);

  for (const token of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vec[idx] += 1;

    // Character trigrams for morphological & bilingual resilience
    if (token.length >= 3) {
      for (let i = 0; i <= token.length - 3; i++) {
        const tri = token.slice(i, i + 3);
        let h2 = 2166136261;
        for (let j = 0; j < tri.length; j++) {
          h2 ^= tri.charCodeAt(j);
          h2 = Math.imul(h2, 16777619);
        }
        vec[Math.abs(h2) % dims] += 0.35;
      }
    }
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (norm > 0) {
    for (let i = 0; i < dims; i++) vec[i] /= norm;
  }
  return vec;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const res = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: text,
      });
      const values = res.embeddings?.[0]?.values;
      if (values && values.length > 0) {
        return values;
      }
    } catch {
      // Fallback to local vector if embedding API unavailable or offline
    }
  }
  return buildLocalVector(text);
}

export async function createMemory(input: {
  category: MemoryCategory;
  content: string;
  importance?: number;
  sourceSessionId?: string | null;
}): Promise<MemoryItem> {
  const clean = input.content.trim();
  if (!clean) {
    throw new Error('Memory content cannot be empty.');
  }
  if (containsSensitiveCredentials(clean)) {
    throw new Error(
      'Security policy blocked saving sensitive credentials, passwords, or API keys into memory.'
    );
  }

  // Deduplicate near-identical memories
  const existing = listMemoriesRaw();
  const duplicate = existing.find(
    (m) => m.content.toLowerCase() === clean.toLowerCase()
  );
  if (duplicate) {
    return {
      id: duplicate.id,
      category: duplicate.category,
      content: duplicate.content,
      importance: duplicate.importance,
      sourceSessionId: duplicate.sourceSessionId,
      createdAt: duplicate.createdAt,
      updatedAt: duplicate.updatedAt,
    };
  }

  const embedding = await generateEmbedding(clean);
  return insertMemoryRow({
    category: input.category,
    content: clean,
    importance: Math.min(5, Math.max(1, input.importance ?? 3)),
    sourceSessionId: input.sourceSessionId ?? null,
    embedding,
  });
}

export async function editMemory(
  id: string,
  updates: { category?: MemoryCategory; content?: string; importance?: number }
): Promise<MemoryItem | null> {
  if (updates.content !== undefined && containsSensitiveCredentials(updates.content)) {
    throw new Error(
      'Security policy blocked saving sensitive credentials, passwords, or API keys into memory.'
    );
  }
  let embedding: number[] | undefined;
  if (updates.content !== undefined) {
    embedding = await generateEmbedding(updates.content.trim());
  }
  return updateMemoryRow(id, {
    category: updates.category,
    content: updates.content?.trim(),
    importance: updates.importance,
    embedding,
  });
}

export function removeMemory(id: string): boolean {
  return deleteMemoryRow(id);
}

export function wipeAllMemories(): number {
  return clearAllMemories();
}

export function getAllMemories(): MemoryItem[] {
  return listMemoriesRaw().map(({ embedding: _emb, ...rest }) => rest);
}

export async function searchMemoriesSemantic(
  query: string,
  limit = 6,
  minScore = 0.12
): Promise<MemoryItem[]> {
  const all = listMemoriesRaw();
  if (all.length === 0) return [];
  if (!query.trim()) {
    return all.slice(0, limit).map(({ embedding: _e, ...rest }) => rest);
  }

  const queryLower = query.toLowerCase();
  const queryTerms = queryLower.split(/\s+/).filter((t) => t.length > 2);
  const queryEmbedding = await generateEmbedding(query);
  const localQueryVec = buildLocalVector(query);

  const scored = all.map((m) => {
    let sim = 0;
    if (m.embedding && m.embedding.length === queryEmbedding.length) {
      sim = cosineSimilarity(queryEmbedding, m.embedding);
    } else {
      sim = cosineSimilarity(localQueryVec, buildLocalVector(m.content));
    }
    const contentLower = m.content.toLowerCase();
    const keywordHits = queryTerms.filter((t) => contentLower.includes(t)).length;
    const keywordBonus = queryTerms.length > 0 ? (keywordHits / queryTerms.length) * 0.35 : 0;
    const importanceBoost = (m.importance - 1) * 0.03;
    const totalScore = sim + keywordBonus + importanceBoost;
    const { embedding: _e, ...rest } = m;
    return { ...rest, similarityScore: Number(totalScore.toFixed(3)) };
  });

  return scored
    .filter((m) => (m.similarityScore ?? 0) >= minScore)
    .sort((a, b) => (b.similarityScore ?? 0) - (a.similarityScore ?? 0))
    .slice(0, limit);
}

/**
 * Lightweight automatic memory extraction after user turns when enabled.
 */
export async function maybeExtractAutoMemories(
  userMessage: string,
  sessionId: string
): Promise<MemoryItem[]> {
  const settings = getSettings();
  if (!settings.autoMemoryEnabled) return [];
  if (userMessage.trim().length < 14 || containsSensitiveCredentials(userMessage)) {
    return [];
  }

  const saved: MemoryItem[] = [];
  const patterns: Array<{ rx: RegExp; category: MemoryCategory; importance: number }> = [
    { rx: /\b(?:my name is|call me|i am|i'm)\s+([a-zA-Z0-9\s'-]{2,32})/i, category: 'fact', importance: 5 },
    { rx: /\b(?:i prefer|i like|always use|never use|please remember)\b/i, category: 'preference', importance: 4 },
    { rx: /\b(?:i am working on|my project|our project|we are building)\b/i, category: 'project', importance: 4 },
    { rx: /\b(?:my workflow|every morning|daily routine|respond in)\b/i, category: 'workflow', importance: 4 },
  ];

  for (const rule of patterns) {
    if (rule.rx.test(userMessage)) {
      try {
        const snippet = userMessage.trim().slice(0, 240);
        const item = await createMemory({
          category: rule.category,
          content: snippet,
          importance: rule.importance,
          sourceSessionId: sessionId,
        });
        saved.push(item);
        break;
      } catch {
        // Ignore duplicate/blocked memory
      }
    }
  }
  return saved;
}
