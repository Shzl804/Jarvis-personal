import {
  FileText,
  FolderOpen,
  History,
  Menu,
  ShieldCheck,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { ToolDefinitionMeta, ToolLogItem, WorkspaceFileInfo } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

export function ToolsView({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const [subTab, setSubTab] = useState<'catalog' | 'files' | 'logs'>('catalog');
  const [tools, setTools] = useState<ToolDefinitionMeta[]>([]);
  const [files, setFiles] = useState<WorkspaceFileInfo[]>([]);
  const [logs, setLogs] = useState<ToolLogItem[]>([]);
  const [selectedFileContent, setSelectedFileContent] = useState<{
    path: string;
    content: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    const [tRes, fRes, lRes] = await Promise.all([
      api.listTools(),
      api.listWorkspaceFiles(),
      api.listToolLogs(100),
    ]);
    setTools(tRes.tools);
    setFiles(fRes.files);
    setLogs(lRes.logs);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    await api.uploadWorkspaceFile(file.name, text);
    await refresh();
  };

  const handlePreviewFile = async (relPath: string) => {
    const res = await api.readWorkspaceFile(relPath);
    setSelectedFileContent(res);
  };

  const handleClearLogs = async () => {
    await api.clearToolLogs();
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
              Tools, Sandboxed Workspace & Execution Logs
            </h1>
            <p className="text-xs text-slate-400">
              Inspect registered agent tools, browse workspace documents, and audit tool execution history.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D131F] border border-slate-800">
          {(
            [
              { id: 'catalog', label: 'Tool Registry', icon: Wrench },
              { id: 'files', label: 'Workspace Files', icon: FolderOpen },
              { id: 'logs', label: 'Execution Audit', icon: History },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  subTab === t.id
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/25'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 lg:p-8">
        <div className="max-w-6xl mx-auto">
          {subTab === 'catalog' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tools.map((tool) => (
                <div
                  key={tool.name}
                  className="p-4 rounded-xl bg-[#0D131F] border border-slate-800/90 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-cyan-300">
                      {tool.name}
                    </span>
                    {tool.requiresConfirmation && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Approval Required</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{tool.description}</p>
                  <div className="flex items-center gap-2 pt-1 text-[11px] text-slate-500">
                    <span className="capitalize">{tool.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {tool.availability === 'free_local'
                        ? 'Free & Local'
                        : tool.availability === 'free_internet'
                          ? 'Free · Internet'
                          : 'Requires External Credentials'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'files' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-slate-400">
                  Files live strictly inside <span className="font-mono text-slate-300">jarvis_workspace/</span>.
                </p>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.md,.json,.ts,.tsx,.js,.py,.csv"
                    onChange={handleUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload File</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2">
                  {files.map((f) => (
                    <button
                      key={f.name}
                      type="button"
                      onClick={() => handlePreviewFile(f.relativePath)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                        selectedFileContent?.path === f.relativePath
                          ? 'bg-[#11192B] border-cyan-500/35'
                          : 'bg-[#0D131F] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                        <span className="font-mono text-xs text-slate-200 truncate">{f.name}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {(f.sizeBytes / 1024).toFixed(1)} KB
                      </span>
                    </button>
                  ))}
                </div>

                <div className="rounded-xl bg-[#0D131F] border border-slate-800 p-4 min-h-[280px]">
                  {selectedFileContent ? (
                    <div className="space-y-2">
                      <div className="font-mono text-xs text-cyan-300 border-b border-slate-800 pb-2">
                        {selectedFileContent.path}
                      </div>
                      <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap overflow-auto max-h-[420px]">
                        {selectedFileContent.content}
                      </pre>
                    </div>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-slate-500">
                      Select a workspace file to inspect its contents.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {subTab === 'logs' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400 font-mono">
                  {logs.length} recorded tool invocations
                </span>
                <button
                  type="button"
                  onClick={handleClearLogs}
                  disabled={logs.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 text-xs text-slate-300 hover:text-rose-300 disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear History</span>
                </button>
              </div>

              {logs.length === 0 ? (
                <div className="p-8 rounded-xl border border-slate-800 bg-[#0D131F] text-center text-sm text-slate-400">
                  No tool executions recorded yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {logs.map((log) => (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-xl bg-[#0D131F] border border-slate-800 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-cyan-300">
                            {log.toolName}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span
                            className={
                              log.status === 'success'
                                ? 'text-emerald-400'
                                : log.status === 'denied'
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                            }
                          >
                            {log.status}
                          </span>
                          {log.requiresConfirmation && (
                            <>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="text-slate-400">
                                {log.approved ? 'User Approved' : 'User Denied'}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {log.durationMs} ms · {new Date(log.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <pre className="p-2 rounded bg-[#070A10] text-[11px] font-mono text-slate-400 overflow-x-auto">
                        Args: {log.argumentsJson}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
