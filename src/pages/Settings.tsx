import { useEffect, useState } from 'react';
import { Save, Plus, Trash2, Loader2, Settings2 } from 'lucide-react';
import { toast } from 'sonner';
import { useSettingsStore, type StatusDef } from '@/stores/settings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const COLOR_OPTIONS = [
  { value: 'gray', label: 'Gray' },
  { value: 'blue', label: 'Blue' },
  { value: 'green', label: 'Green' },
  { value: 'yellow', label: 'Yellow' },
  { value: 'orange', label: 'Orange' },
  { value: 'emerald', label: 'Emerald' },
  { value: 'cyan', label: 'Cyan' },
  { value: 'violet', label: 'Violet' },
  { value: 'rose', label: 'Rose' },
  { value: 'red', label: 'Red' },
  { value: 'purple', label: 'Purple' },
  { value: 'amber', label: 'Amber' },
  { value: 'lime', label: 'Lime' },
  { value: 'teal', label: 'Teal' },
  { value: 'indigo', label: 'Indigo' },
  { value: 'pink', label: 'Pink' },
];

export default function Settings() {
  const { settings, loading, fetch, save } = useSettingsStore();

  const [taskTypes, setTaskTypes] = useState<string[]>([]);
  const [taskTypeInput, setTaskTypeInput] = useState('');
  const [laborRate, setLaborRate] = useState(125);
  const [statuses, setStatuses] = useState<StatusDef[]>([]);
  const [proDemandUrl, setProDemandUrl] = useState('');
  const [partsListPrompt, setPartsListPrompt] = useState('');
  const [serviceInstructionsPrompt, setServiceInstructionsPrompt] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch();
  }, [fetch]);

  useEffect(() => {
    if (settings) {
      setTaskTypes([...settings.taskTypes]);
      setLaborRate(settings.defaultLaborRate);
      setStatuses(settings.statuses.map((s) => ({ ...s })));
      setProDemandUrl(settings.proDemandUrl ?? '');
      setPartsListPrompt(settings.partsListPrompt ?? '');
      setServiceInstructionsPrompt(settings.serviceInstructionsPrompt ?? '');
    }
  }, [settings]);

  const addTaskType = () => {
    const t = taskTypeInput.trim();
    if (!t) return;
    if (taskTypes.includes(t)) {
      setTaskTypeInput('');
      return;
    }
    setTaskTypes([...taskTypes, t]);
    setTaskTypeInput('');
  };

  const removeTaskType = (i: number) => {
    setTaskTypes(taskTypes.filter((_, idx) => idx !== i));
  };

  const addStatus = () => {
    const next: StatusDef = { key: '', label: '', color: 'gray' };
    setStatuses([...statuses, next]);
  };

  const updateStatus = (i: number, patch: Partial<StatusDef>) => {
    const next = [...statuses];
    next[i] = { ...next[i], ...patch };
    if (patch.label && !patch.key) {
      next[i].key = patch.label.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
    }
    setStatuses(next);
  };

  const removeStatus = (i: number) => {
    setStatuses(statuses.filter((_, idx) => idx !== i));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await save({
        taskTypes,
        defaultLaborRate: laborRate,
        statuses,
        proDemandUrl: proDemandUrl.trim(),
        partsListPrompt,
        serviceInstructionsPrompt,
      });
      toast.success('Settings saved');
    } catch {
      toast.error('Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="flex items-center gap-3">
        <Settings2 className="h-6 w-6 text-primary" />
        <div>
          <h1 className="text-xl font-semibold">Settings</h1>
          <p className="text-sm text-muted-foreground">Configure statuses, task types, and defaults</p>
        </div>
      </div>

      <Separator />

      {/* Task Types */}
      <section className="space-y-3">
        <h2 className="font-medium">Task Types</h2>
        <p className="text-sm text-muted-foreground">
          These appear in the dropdown on each work order row for generating Google Tasks.
        </p>
        <div className="flex gap-2">
          <Input
            value={taskTypeInput}
            onChange={(e) => setTaskTypeInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTaskType(); } }}
            placeholder="Add a task type..."
            className="max-w-xs"
          />
          <Button variant="outline" size="sm" onClick={addTaskType}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add
          </Button>
        </div>
        {taskTypes.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {taskTypes.map((t, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1 text-sm"
              >
                {t}
                <button
                  onClick={() => removeTaskType(i)}
                  className="rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                  aria-label={`Remove ${t}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">No task types defined.</p>
        )}
      </section>

      <Separator />

      {/* Default Labor Rate */}
      <section className="space-y-3">
        <h2 className="font-medium">Default Labor Rate</h2>
        <p className="text-sm text-muted-foreground">
          Hourly rate used as the default when adding labor to a work order.
        </p>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">$</span>
          <Input
            type="number"
            min={0}
            step={1}
            value={laborRate}
            onChange={(e) => setLaborRate(Number(e.target.value) || 0)}
            className="max-w-[120px]"
          />
          <span className="text-sm text-muted-foreground">/hr</span>
        </div>
      </section>

      <Separator />

      {/* Statuses */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-medium">Statuses</h2>
            <p className="text-sm text-muted-foreground">
              Work order status labels and their colors. Existing orders retain their current status values.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={addStatus}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add Status
          </Button>
        </div>

        {statuses.length > 0 ? (
          <div className="space-y-2">
            {statuses.map((s, i) => (
              <div key={i} className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 p-3">
                <div className="grid flex-1 gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Key</label>
                    <Input
                      value={s.key}
                      onChange={(e) => updateStatus(i, { key: e.target.value })}
                      placeholder="ready"
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Label</label>
                    <Input
                      value={s.label}
                      onChange={(e) => updateStatus(i, { label: e.target.value })}
                      placeholder="Ready"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Color</label>
                    <Select value={s.color} onValueChange={(v) => updateStatus(i, { color: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {COLOR_OPTIONS.map((c) => (
                          <SelectItem key={c.value} value={c.value}>
                            <span className="flex items-center gap-2">
                              <span
                                className={cn('inline-block h-2.5 w-2.5 rounded-full', {
                                  'bg-gray-400': c.value === 'gray',
                                  'bg-blue-500': c.value === 'blue',
                                  'bg-green-500': c.value === 'green',
                                  'bg-yellow-500': c.value === 'yellow',
                                  'bg-orange-500': c.value === 'orange',
                                  'bg-emerald-500': c.value === 'emerald',
                                  'bg-cyan-500': c.value === 'cyan',
                                  'bg-violet-500': c.value === 'violet',
                                  'bg-rose-500': c.value === 'rose',
                                  'bg-red-500': c.value === 'red',
                                  'bg-purple-500': c.value === 'purple',
                                  'bg-amber-500': c.value === 'amber',
                                  'bg-lime-500': c.value === 'lime',
                                  'bg-teal-500': c.value === 'teal',
                                  'bg-indigo-500': c.value === 'indigo',
                                  'bg-pink-500': c.value === 'pink',
                                })}
                              />
                              {c.label}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <button
                  onClick={() => removeStatus(i)}
                  className="mt-4 rounded p-1 text-muted-foreground hover:text-destructive sm:mt-0"
                  aria-label={`Remove ${s.label || 'status'}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">No statuses defined.</p>
        )}
      </section>

      <Separator />

      {/* ProDemand Integration */}
      <section className="space-y-3">
        <h2 className="font-medium">ProDemand Integration</h2>
        <p className="text-sm text-muted-foreground">
          Your Mitchell1 ProDemand launcher URL. Use <code className="rounded bg-muted px-1 text-xs">{'{{vin}}'}</code>, <code className="rounded bg-muted px-1 text-xs">{'{{year}}'}</code>, <code className="rounded bg-muted px-1 text-xs">{'{{make}}'}</code>, and <code className="rounded bg-muted px-1 text-xs">{'{{model}}'}</code> placeholders to pass vehicle info from work orders.
        </p>
        <Input
          value={proDemandUrl}
          onChange={(e) => setProDemandUrl(e.target.value)}
          placeholder="https://www.prodemand.com/..."
          className="max-w-lg"
        />
      </section>

      <Separator />

      <section className="space-y-5">
        <div>
          <h2 className="font-medium">Work Order Analysis Prompts</h2>
          <p className="text-sm text-muted-foreground">
            Add your own instructions for either analysis. Each one is combined with the matching work order's details and emailed when you choose it.
          </p>
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="parts-list-prompt">Parts List Prompt</label>
          <Textarea
            id="parts-list-prompt"
            aria-label="Parts List Prompt"
            value={partsListPrompt}
            onChange={(event) => setPartsListPrompt(event.target.value)}
            rows={5}
            placeholder="Add instructions for generating a parts list..."
            className="min-h-32 resize-y"
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="service-instructions-prompt">Service Instructions Prompt</label>
          <Textarea
            id="service-instructions-prompt"
            aria-label="Service Instructions Prompt"
            value={serviceInstructionsPrompt}
            onChange={(event) => setServiceInstructionsPrompt(event.target.value)}
            rows={5}
            placeholder="Add instructions for generating service instructions..."
            className="min-h-32 resize-y"
          />
        </div>
      </section>

      <Separator />

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Save className="mr-2 h-4 w-4" />
              Save Settings
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
