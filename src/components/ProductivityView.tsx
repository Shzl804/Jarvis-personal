import { Bell, CheckCircle2, Circle, Menu, Plus, StickyNote, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { NoteItem, ReminderItem, TaskItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

export function ProductivityView({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const [tab, setTab] = useState<'tasks' | 'notes' | 'reminders'>('tasks');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);

  // Forms
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [remMessage, setRemMessage] = useState('');
  const [remDate, setRemDate] = useState(() => {
    const d = new Date(Date.now() + 3600000);
    return d.toISOString().slice(0, 16);
  });

  const refresh = useCallback(async () => {
    const [tRes, nRes, rRes] = await Promise.all([
      api.listTasks(),
      api.listNotes(),
      api.listReminders(),
    ]);
    setTasks(tRes.tasks);
    setNotes(nRes.notes);
    setReminders(rRes.reminders);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleAddTask = async () => {
    if (!taskTitle.trim()) return;
    await api.createTask({ title: taskTitle.trim(), priority: taskPriority });
    setTaskTitle('');
    await refresh();
  };

  const handleCycleTaskStatus = async (task: TaskItem) => {
    const next =
      task.status === 'todo'
        ? 'in_progress'
        : task.status === 'in_progress'
          ? 'done'
          : 'todo';
    await api.updateTask(task.id, { status: next });
    await refresh();
  };

  const handleAddNote = async () => {
    if (!noteTitle.trim() && !noteContent.trim()) return;
    await api.createNote({
      title: noteTitle.trim() || 'Untitled Note',
      content: noteContent.trim(),
    });
    setNoteTitle('');
    setNoteContent('');
    await refresh();
  };

  const handleAddReminder = async () => {
    if (!remMessage.trim()) return;
    await api.createReminder({
      message: remMessage.trim(),
      remindAt: new Date(remDate).toISOString(),
    });
    setRemMessage('');
    await refresh();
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
              Tasks, Notes & Reminders
            </h1>
            <p className="text-xs text-slate-400">
              Shared with JARVIS productivity tools—items created by voice or chat appear here automatically.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D131F] border border-slate-800">
          {(
            [
              { id: 'tasks', label: `Tasks (${tasks.length})` },
              { id: 'notes', label: `Notes (${notes.length})` },
              { id: 'reminders', label: `Reminders (${reminders.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                tab === item.id
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/25'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 lg:p-8">
        <div className="max-w-5xl mx-auto space-y-6">
          {tab === 'tasks' && (
            <>
              <div className="p-4 rounded-xl bg-[#0D131F] border border-slate-800 flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddTask()}
                  placeholder="Add a task..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
                />
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
                  className="px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-200"
                >
                  <option value="low">Low Priority</option>
                  <option value="medium">Medium Priority</option>
                  <option value="high">High Priority</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddTask}
                  disabled={!taskTitle.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Task</span>
                </button>
              </div>

              <div className="space-y-2">
                {tasks.length === 0 ? (
                  <div className="p-8 rounded-xl border border-slate-800 bg-[#0D131F] text-center text-sm text-slate-400">
                    No tasks yet. Ask JARVIS to generate a daily plan or add one above.
                  </div>
                ) : (
                  tasks.map((task) => (
                    <div
                      key={task.id}
                      className="p-3.5 rounded-xl bg-[#0D131F] border border-slate-800 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => handleCycleTaskStatus(task)}
                        className="flex items-center gap-3 text-left min-w-0 flex-1"
                      >
                        {task.status === 'done' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <Circle
                            className={`w-4 h-4 shrink-0 ${
                              task.status === 'in_progress' ? 'text-cyan-400' : 'text-slate-500'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div
                            className={`text-sm font-medium ${
                              task.status === 'done'
                                ? 'line-through text-slate-500'
                                : 'text-slate-100'
                            }`}
                          >
                            {task.title}
                          </div>
                          <div className="text-xs text-slate-500 flex items-center gap-2">
                            <span className="capitalize">{task.status.replace('_', ' ')}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                task.priority === 'high'
                                  ? 'text-amber-400'
                                  : task.priority === 'low'
                                    ? 'text-slate-400'
                                    : 'text-cyan-300'
                              }
                            >
                              {task.priority} priority
                            </span>
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteTask(task.id);
                          await refresh();
                        }}
                        className="p-2 rounded-lg text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {tab === 'notes' && (
            <>
              <div className="p-4 rounded-xl bg-[#0D131F] border border-slate-800 space-y-2.5">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title..."
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
                />
                <textarea
                  rows={3}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write note content..."
                  className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddNote}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
                  >
                    <StickyNote className="w-3.5 h-3.5" />
                    <span>Save Note</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {notes.map((n) => (
                  <div
                    key={n.id}
                    className="p-4 rounded-xl bg-[#0D131F] border border-slate-800 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">{n.title}</h3>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteNote(n.id);
                            await refresh();
                          }}
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {n.content}
                      </p>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {new Date(n.updatedAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'reminders' && (
            <>
              <div className="p-4 rounded-xl bg-[#0D131F] border border-slate-800 flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={remMessage}
                  onChange={(e) => setRemMessage(e.target.value)}
                  placeholder="Reminder message..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
                />
                <input
                  type="datetime-local"
                  value={remDate}
                  onChange={(e) => setRemDate(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#070A10] border border-slate-800 text-xs text-slate-200 font-mono"
                />
                <button
                  type="button"
                  onClick={handleAddReminder}
                  disabled={!remMessage.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-40"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Set Reminder</span>
                </button>
              </div>

              <div className="space-y-2">
                {reminders.map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-xl bg-[#0D131F] border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        await api.toggleReminder(r.id, !r.completed);
                        await refresh();
                      }}
                      className="flex items-center gap-3 text-left flex-1"
                    >
                      {r.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <Bell className="w-4 h-4 text-cyan-400 shrink-0" />
                      )}
                      <div>
                        <div
                          className={`text-sm font-medium ${
                            r.completed ? 'line-through text-slate-500' : 'text-slate-100'
                          }`}
                        >
                          {r.message}
                        </div>
                        <div className="text-xs font-mono text-slate-500">
                          {new Date(r.remindAt).toLocaleString()}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteReminder(r.id);
                        await refresh();
                      }}
                      className="p-2 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
