import { FormEvent, useEffect, useState } from 'react';
import { Plus, Wrench } from 'lucide-react';
import { api } from '../api';
import type { MaintenanceTask, PanelRecord } from '../types';

export default function Maintenance() {
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [panelId, setPanelId] = useState('PANEL-015');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [t, p] = await Promise.all([api.getMaintenanceTasks(), api.getPanels()]);
      setTasks(t.items);
      setPanels(p.items);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load maintenance data.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setError(null);
    await api.createMaintenanceTask({
      panel_id: panelId,
      title: title.trim(),
      description: description.trim(),
      priority,
      source: 'manual',
    });
    setTitle('');
    setDescription('');
    await load();
  };

  const handleStatusChange = async (taskId: string, status: MaintenanceTask['status']) => {
    await api.updateMaintenanceTask(taskId, { status });
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Maintenance Management</h1>
        <p className="text-sm text-[#B8C7D9] mt-1">
          Track recommended maintenance actions and work orders generated from AI fault classifications or manual entry. All AI outputs remain suggestions for human review.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleSubmit}
          className="rounded-xl solar-card border border-[#38536B] p-5 space-y-4 h-fit"
        >
          <h2 className="font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#FFB000]" /> Create Work Order
          </h2>
          <div>
            <label className="block text-xs text-[#B8C7D9] mb-1">Panel ID</label>
            <select
              value={panelId}
              onChange={(e) => setPanelId(e.target.value)}
              className="w-full rounded-lg bg-[#0B2238] border border-[#38536B] px-3 py-2 text-sm text-white"
            >
              {panels.map((p) => (
                <option key={p.panel_id} value={p.panel_id}>
                  {p.panel_id}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#B8C7D9] mb-1">Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Inspect junction box"
              required
              className="w-full rounded-lg bg-[#0B2238] border border-[#38536B] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-[#B8C7D9] mb-1">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as MaintenanceTask['priority'])}
              className="w-full rounded-lg bg-[#0B2238] border border-[#38536B] px-3 py-2 text-sm text-white"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#B8C7D9] mb-1">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full rounded-lg bg-[#0B2238] border border-[#38536B] px-3 py-2 text-sm text-white"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2 rounded-lg solar-btn-primary text-[#071A2B] font-semibold text-sm transition-colors"
          >
            Create Task
          </button>
        </form>

        <div className="lg:col-span-2 rounded-xl solar-card border border-[#38536B] p-5 space-y-4">
          <h2 className="font-semibold text-white flex items-center gap-2">
            <Wrench className="w-4 h-4 text-amber-400" /> Work Orders ({tasks.length})
          </h2>
          {tasks.length === 0 ? (
            <div className="text-sm text-[#B8C7D9] py-8 text-center">
              No maintenance tasks yet. Create one from here or from AI Fault Classification.
            </div>
          ) : (
            <div className="space-y-3">
              {tasks.map((t) => (
                <div
                  key={t.task_id}
                  className="p-4 rounded-xl bg-[#0B2238] border border-[#38536B] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-[#FFB000]">{t.task_id}</span>
                      <span className="font-mono text-[#F4F7FA]">{t.panel_id}</span>
                      <span
                        className={`px-2 py-0.5 rounded uppercase text-[10px] font-semibold ${
                          t.priority === 'critical'
                            ? 'bg-rose-500/20 text-rose-300'
                            : t.priority === 'high'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-[#FFB000]/20 text-[#FFB000]'
                        }`}
                      >
                        {t.priority}
                      </span>
                      <span className="text-[#8296AA]">source: {t.source}</span>
                    </div>
                    <div className="font-medium text-white text-sm">{t.title}</div>
                    {t.description && <div className="text-xs text-[#B8C7D9]">{t.description}</div>}
                    {t.recommended_action && (
                      <div className="text-[11px] text-emerald-300/90">Suggestion: {t.recommended_action}</div>
                    )}
                  </div>
                  <select
                    value={t.status}
                    onChange={(e) =>
                      handleStatusChange(t.task_id, e.target.value as MaintenanceTask['status'])
                    }
                    className="rounded-lg bg-[#0B2238] border border-[#38536B] px-2.5 py-1.5 text-xs text-white shrink-0"
                  >
                    <option value="open">Open</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
