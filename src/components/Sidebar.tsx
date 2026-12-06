import {
  Brain,
  CheckSquare,
  Cpu,
  History,
  MessageSquarePlus,
  Pin,
  Search,
  Settings,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import type { JarvisSettings, Session } from '../../shared/types.ts';

export type NavTab = 'hud' | 'sessions' | 'memory' | 'tools' | 'tasks' | 'settings';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  sessions: Session[];
  activeSessionId: string | null;
  sessionSearch: string;
  onSessionSearchChange: (val: string) => void;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  settings: JarvisSettings;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Terminal }> = [
  { id: 'hud', label: 'Command HUD', icon: Terminal },
  { id: 'sessions', label: 'Sessions', icon: History },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'tools', label: 'Tools & Files', icon: Wrench },
  { id: 'tasks', label: 'Tasks & Notes', icon: CheckSquare },
  { id: 'settings', label: 'Settings & Privacy', icon: Settings },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  sessions,
  activeSessionId,
  sessionSearch,
  onSessionSearchChange,
  onSelectSession,
  onNewChat,
  settings,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const visibleSessions = sessions.filter((s) => !s.archived).slice(0, 14);

  const content = (
    <aside className="w-[272px] h-full flex flex-col bg-[#0B101B] border-r border-cyan-500/15 select-none">
      {/* Brand + New Chat */}
      <div className="p-4 border-b border-cyan-500/12 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4 text-cyan-300" />
          </div>
          <span className="font-display text-lg font-semibold tracking-wide text-slate-100 whitespace-nowrap">
            JARVIS
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 hover:bg-cyan-500/25 transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Primary Navigation */}
      <nav className="p-3 space-y-1 border-b border-cyan-500/12">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/25'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Session Search & History */}
      <div className="p-3 flex-1 flex flex-col min-h-0">
        <div className="relative mb-2.5">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={sessionSearch}
            onChange={(e) => onSessionSearchChange(e.target.value)}
            placeholder="Search sessions..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
          />
        </div>

        <div className="text-[11px] font-medium text-slate-500 px-1 mb-1.5">
          Recent Conversations
        </div>

        <div className="flex-1 overflow-y-auto space-y-1 pr-1">
          {visibleSessions.length === 0 ? (
            <p className="text-xs text-slate-500 px-2 py-4">No matching conversations.</p>
          ) : (
            visibleSessions.map((session) => {
              const isSelected = session.id === activeSessionId;
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => {
                    onSelectSession(session.id);
                    onSelectTab('hud');
                    onCloseMobile();
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-slate-800/80 text-slate-100 border border-cyan-500/20'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
                  }`}
                >
                  <span className="text-xs font-medium truncate">{session.title}</span>
                  {session.pinned && (
                    <Pin className="w-3 h-3 text-cyan-400 shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Real Active Configuration Footer */}
      <div className="p-3 border-t border-cyan-500/12 text-xs text-slate-400 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-mono text-[11px] text-slate-300">
            {settings.llmProvider} · {settings.llmModel}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <span>{settings.language === 'ur-PK' ? 'Urdu' : settings.language === 'auto' ? 'Auto Lang' : 'English'}</span>
          <span aria-hidden="true">·</span>
          <span>{settings.autoMemoryEnabled ? 'Auto-Memory On' : 'Auto-Memory Off'}</span>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block h-full shrink-0">{content}</div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
