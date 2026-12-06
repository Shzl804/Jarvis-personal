import {
  AlertTriangle,
  Check,
  Edit3,
  Menu,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { JarvisSettings, MemoryCategory, MemoryItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface MemoryViewProps {
  settings: JarvisSettings;
  onUpdateSettings: (partial: Partial<JarvisSettings>) => void;
  onOpenMobileNav: () => void;
}

const CATEGORIES: MemoryCategory[] = [
  'preference',
  'project',
  'workflow',
  'instruction',
  'fact',
  'command',
];

export function MemoryView({
  settings,
  onUpdateSettings,
  onOpenMobileNav,
}: MemoryViewProps) {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemoryCategory>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add form
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [newContent, setNewContent] = useState('');
  const [newImportance, setNewImportance] = useState(4);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [editImportance, setEditImportance] = useState(3);

  // Clear-all confirm
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const loadMemories = useCallback(async (query = '') => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listMemories(query);
      setMemories(res.memories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memories.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadMemories(search);
    }, 220);
    return () => clearTimeout(timer);
  }, [search, loadMemories]);

  const handleAddMemory = async () => {
    if (!newContent.trim()) return;
    setError(null);
    try {
      await api.createMemory({
        category: newCategory,
        content: newContent.trim(),
        importance: newImportance,
      });
      setNewContent('');
      await loadMemories(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save memory.');
    }
  };

  const handleSaveEdit = async (id: string) => {
    setError(null);
    try {
      await api.updateMemory(id, {
        category: editCategory,
        content: editContent,
        importance: editImportance,
      });
      setEditingId(null);
      await loadMemories(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update memory.');
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteMemory(id);
    await loadMemories(search);
  };

  const handleClearAll = async () => {
    await api.clearAllMemories();
    setConfirmClearAll(false);
    await loadMemories('');
  };

  const visible = memories.filter(
    (m) => categoryFilter === 'all' || m.category === categoryFilter
  );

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
              Long-Term & Semantic Memory
            </h1>
            <p className="text-xs text-slate-400">
              Persistent SQLite + vector memory shared across sessions. Passwords and API keys are automatically blocked.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ autoMemoryEnabled: !settings.autoMemoryEnabled })
            }
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              settings.autoMemoryEnabled
                ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200'
                : 'bg-[#0D131F] border-slate-800 text-slate-400'
            }`}
          >
            Auto-Memory: {settings.autoMemoryEnabled ? 'Enabled' : 'Paused'}
          </button>

          {confirmClearAll ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleClearAll}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"
              >
                Confirm Clear All
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              disabled={memories.length === 0}
              className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-950/30 text-rose-300 text-xs font-medium hover:bg-rose-950/50 disabled:opacity-40"
            >
              Clear All
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 lg:p-8 space-y-6">
        <div className="max-w-5xl mx-auto space-y-6">
          {error && (
            <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-500/30 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Add Memory Form */}
          <div className="p-4 rounded-xl bg-[#0D131F] border border-slate-800 space-y-3">
            <h2 className="text-sm font-semibold text-slate-200">Add Long-Term Memory</h2>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                className="px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-400/50"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddMemory()}
                placeholder="e.g., I prefer concise TypeScript examples with strict error handling..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
              />

              <select
                value={newImportance}
                onChange={(e) => setNewImportance(Number(e.target.value))}
                className="px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-200 focus:outline-none"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    Priority {n}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleAddMemory}
                disabled={!newContent.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-40 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save Memory</span>
              </button>
            </div>
          </div>

          {/* Search & Category Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0D131F] border border-slate-800">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All
              </button>
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                    categoryFilter === cat
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Semantic search memories..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0D131F] border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
              />
            </div>
          </div>

          {/* Memory List */}
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-[#0D131F] border border-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="p-8 rounded-xl border border-slate-800 bg-[#0D131F] text-center text-sm text-slate-400">
              No memories stored yet. Chat with JARVIS or add preferences above.
            </div>
          ) : (
            <div className="space-y-2.5">
              {visible.map((mem) => (
                <div
                  key={mem.id}
                  className="p-4 rounded-xl bg-[#0D131F] border border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  {editingId === mem.id ? (
                    <div className="flex-1 flex flex-col sm:flex-row gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                        className="px-2.5 py-1.5 rounded bg-[#070A10] border border-slate-700 text-xs text-slate-200"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded bg-[#070A10] border border-cyan-400/50 text-xs text-slate-100"
                      />
                      <select
                        value={editImportance}
                        onChange={(e) => setEditImportance(Number(e.target.value))}
                        className="px-2.5 py-1.5 rounded bg-[#070A10] border border-slate-700 text-xs text-slate-200"
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            P{n}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(mem.id)}
                        className="p-2 rounded bg-cyan-500 text-slate-950"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-2 rounded bg-slate-800 text-slate-300"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1 min-w-0 flex-1">
                        <p className="text-sm text-slate-100 leading-relaxed">{mem.content}</p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="capitalize text-cyan-300">{mem.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">Importance {mem.importance}/5</span>
                          {mem.similarityScore !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-emerald-400">
                                Match {(mem.similarityScore * 100).toFixed(0)}%
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {new Date(mem.updatedAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(mem.id);
                            setEditContent(mem.content);
                            setEditCategory(mem.category);
                            setEditImportance(mem.importance);
                          }}
                          className="p-2 rounded-lg border border-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(mem.id)}
                          className="p-2 rounded-lg border border-slate-800 text-slate-400 hover:text-rose-400 hover:bg-slate-800/60"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
