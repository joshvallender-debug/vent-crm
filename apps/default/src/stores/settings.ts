import { create } from 'zustand';
import { getNodes, getFieldValue, getFieldNumber, updateNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';

export interface StatusDef {
  key: string;
  label: string;
  color: string;
}

export interface AppSettings {
  taskTypes: string[];
  defaultLaborRate: number;
  statuses: StatusDef[];
  proDemandUrl: string;
  partsListPrompt: string;
  serviceInstructionsPrompt: string;
}

interface SettingsState {
  settings: AppSettings | null;
  settingsNodeId: string | null;
  loading: boolean;
  error: string | null;
  fetch: () => Promise<void>;
  save: (updates: Partial<AppSettings>) => Promise<void>;
}

export const DEFAULT_STATUSES: StatusDef[] = [
  { key: 'quote_requested', label: 'Quote Requested', color: 'gray' },
  { key: 'diagnose', label: 'Diagnose', color: 'purple' },
  { key: 'quote_sent', label: 'Quote Sent', color: 'blue' },
  { key: 'quote_accepted', label: 'Quote Accepted', color: 'green' },
  { key: 'waiting_parts', label: 'Waiting Parts', color: 'yellow' },
  { key: 'waiting_cust', label: 'Waiting on Cust', color: 'orange' },
  { key: 'ready', label: 'Ready', color: 'emerald' },
  { key: 'in_progress', label: 'In Progress', color: 'cyan' },
  { key: 'completed', label: 'Completed', color: 'violet' },
  { key: 'cancelled', label: 'Cancelled', color: 'rose' },
  { key: 'awaiting_payment', label: 'Awaiting Payment', color: 'gray' },
];

const DEFAULT_TASK_TYPES = ['Complete Work', 'Order Parts', 'Quote', 'Reach Out', 'Pack'];

function parseTaskTypes(raw: string | null | undefined): string[] {
  const parsed = raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...DEFAULT_TASK_TYPES];
}

function parseStatuses(raw: string | null | undefined): StatusDef[] {
  if (!raw || !raw.trim()) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export const useSettingsStore = create<SettingsState>()(
  (set, get) => ({
    settings: null,
    settingsNodeId: null,
    loading: false,
    error: null,

    fetch: async () => {
      set({ loading: true, error: null });
      try {
        const nodes = await getNodes(PROJECTS.settings);
        if (nodes.length === 0) {
          set({ loading: false, settings: null, settingsNodeId: null });
          return;
        }
        const node = nodes[0];
        const taskTypes = parseTaskTypes(getFieldValue(node, 'Task Types'));
        const defaultLaborRate = getFieldNumber(node, 'Default Labor Rate') ?? 125;
        const statuses = parseStatuses(getFieldValue(node, 'Statuses'));
        const proDemandUrl = getFieldValue(node, 'ProDemand URL') ?? '';
        const partsListPrompt = getFieldValue(node, 'Parts List Prompt') ?? '';
        const serviceInstructionsPrompt = getFieldValue(node, 'Service Instructions Prompt') ?? '';

        set({
          settings: { taskTypes, defaultLaborRate, statuses, proDemandUrl, partsListPrompt, serviceInstructionsPrompt },
          settingsNodeId: node.id,
          loading: false,
        });
      } catch (err) {
        set({ loading: false, error: (err as Error).message });
      }
    },

    save: async (updates) => {
      const { settingsNodeId, settings } = get();
      if (!settingsNodeId) return;

      const next: Record<string, string | number> = {};
      const merged = { ...settings, ...updates } as AppSettings;

      if (updates.taskTypes !== undefined) {
        next['Task Types'] = merged.taskTypes.join(', ');
      }
      if (updates.defaultLaborRate !== undefined) {
        next['Default Labor Rate'] = merged.defaultLaborRate;
      }
      if (updates.statuses !== undefined) {
        next['Statuses'] = JSON.stringify(merged.statuses);
      }
      if (updates.proDemandUrl !== undefined) {
        next['ProDemand URL'] = merged.proDemandUrl;
      }
      if (updates.partsListPrompt !== undefined) {
        next['Parts List Prompt'] = merged.partsListPrompt;
      }
      if (updates.serviceInstructionsPrompt !== undefined) {
        next['Service Instructions Prompt'] = merged.serviceInstructionsPrompt;
      }

      await updateNode(PROJECTS.settings, settingsNodeId, next);
      set({ settings: merged, error: null });
    },
  }),
);
