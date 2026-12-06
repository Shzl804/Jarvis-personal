import {
  Archive,
  ArchiveRestore,
  Check,
  Download,
  Edit3,
  Menu,
  MessageSquarePlus,
  Pin,
  PinOff,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface SessionsViewProps {
  sessions: Session[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onRefreshSessions: () => Promise<void>;
  onOpenMobileNav: () => void;
}

export function SessionsView({
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onRefreshSessions,
  onOpenMobileNav,
}: SessionsViewProps) {
  const [filter, setFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = sessions.filter((s) => {
    if (filter === 'active' && s.archived) return false;
    if (filter === 'archived' && !s.archived) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        s.title.toLowerCase().includes(q) ||
        (s.lastMessagePreview?.toLowerCase().includes(q) ?? false)
      );
    }
    return true;
  });

  const handleSaveRename = async (id: string) => {
    if (draftTitle.trim()) {
      await api.updateSession(id, { title: draftTitle.trim() });
      await onRefreshSessions();
    }
    setEditingId(null);
  };

  const handleTogglePin = async (s: Session) => {
    await api.updateSession(s.id, { pinned: !s.pinned });
    await onRefreshSessions();
  };

  const handleToggleArchive = async (s: Session) => {
    await api.updateSession(s.id, { archived: !s.archived });
    await onRefreshSessions();
  };

  const handleDelete = async (id: string) => {
    await api.deleteSession(id);
    setConfirmDeleteId(null);
    await onRefreshSessions();
  };

  return (
    <div className="flex-1 h-full flex flex-col bg-[#070A10] overflow-hidden">
      <header className="px-4 lg:px-8 py-4 border-b border-cyan-500/12 flex flex-wrap items-center justify-between gap-3 bg-[#070A10]">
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
              Conversation Sessions
            </h1>
            <p className="text-xs text-slate-400">
              Manage isolated session contexts, pin priorities, archive, or export transcripts.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onNewSession}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 transition-colors"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          <span>New Session</span>
        </button>
      </header>

      <div className="p-4 lg:px-8 border-b border-cyan-500/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D131F] border border-slate-800">
          {(['active', 'archived', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                filter === tab
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/25'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter conversations..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0D131F] border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 lg:p-8">
        <div className="max-w-5xl mx-auto space-y-2.5">
          {filtered.length === 0 ? (
            <div className="p-8 rounded-xl border border-slate-800 bg-[#0D131F] text-center space-y-2">
              <p className="text-sm text-slate-300">No sessions match this view.</p>
              <button
                type="button"
                onClick={onNewSession}
                className="px-4 py-2 rounded-lg bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 text-xs font-medium hover:bg-cyan-500/25"
              >
                Create Conversation
              </button>
            </div>
          ) : (
            filtered.map((session) => (
              <div
                key={session.id}
                className={`p-4 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  session.id === activeSessionId
                    ? 'bg-[#11192B] border-cyan-500/35'
                    : 'bg-[#0D131F] border-slate-800/90 hover:border-slate-700'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  {editingId === session.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSaveRename(session.id)}
                        autoFocus
                        className="px-2.5 py-1 rounded bg-[#070A10] border border-cyan-400/50 text-sm text-slate-100 focus:outline-none w-full max-w-sm"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveRename(session.id)}
                        className="p-1.5 rounded bg-cyan-500 text-slate-950"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1.5 rounded bg-slate-800 text-slate-300"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectSession(session.id)}
                      className="text-left block w-full group"
                    >
                      <h2 className="text-sm font-semibold text-slate-100 group-hover:text-cyan-300 transition-colors truncate">
                        {session.title}
                      </h2>
                    </button>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono">
                      {new Date(session.updatedAt).toLocaleString()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{session.messageCount ?? 0} messages</span>
                    {session.pinned && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-cyan-400">Pinned</span>
                      </>
                    )}
                    {session.archived && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-400">Archived</span>
                      </>
                    )}
                  </div>

                  {session.lastMessagePreview && (
                    <p className="text-xs text-slate-400 truncate pt-0.5">
                      {session.lastMessagePreview}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectSession(session.id)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-200 border border-cyan-400/25 text-xs font-medium hover:bg-cyan-500/25"
                  >
                    Open
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(session.id);
                      setDraftTitle(session.title);
                    }}
                    title="Rename session"
                    className="p-2 rounded-lg border border-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleTogglePin(session)}
                    title={session.pinned ? 'Unpin' : 'Pin'}
                    className="p-2 rounded-lg border border-slate-800 text-slate-400 hover:text-cyan-300 hover:bg-slate-800/60"
                  >
                    {session.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleArchive(session)}
                    title={session.archived ? 'Restore' : 'Archive'}
                    className="p-2 rounded-lg border border-slate-800 text-slate-400 hover:text-amber-300 hover:bg-slate-800/60"
                  >
                    {session.archived ? (
                      <ArchiveRestore className="w-3.5 h-3.5" />
                    ) : (
                      <Archive className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {/* Export dropdown links */}
                  <div className="inline-flex items-center rounded-lg border border-slate-800 overflow-hidden">
                    {(['md', 'txt', 'json'] as const).map((fmt) => (
                      <a
                        key={fmt}
                        href={api.exportSessionUrl(session.id, fmt)}
                        download
                        title={`Export as ${fmt.toUpperCase()}`}
                        className="px-2 py-1.5 text-[11px] font-mono text-slate-400 hover:text-cyan-300 hover:bg-slate-800/70 inline-flex items-center gap-1 border-r last:border-r-0 border-slate-800"
                      >
                        <Download className="w-3 h-3" />
                        <span>{fmt.toUpperCase()}</span>
                      </a>
                    ))}
                  </div>

                  {confirmDeleteId === session.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDelete(session.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(session.id)}
                      title="Delete session"
                      className="p-2 rounded-lg border border-slate-800 text-slate-400 hover:text-rose-400 hover:bg-slate-800/60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
