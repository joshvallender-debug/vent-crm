import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus, Search, DollarSign, ChevronDown, ChevronUp, Pencil,
  ArrowUpDown, ArrowUp, ArrowDown, X, ListChecks, Loader2, Copy, FileText,
  ExternalLink, Paperclip, PackageSearch, Star, RotateCcw, ClipboardCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { getNodes, getFieldValue, getFieldNumber, createNode, updateNode } from '@/lib/genesis-data';
import { runFlow } from '@/lib/genesis-flows';
import { PROJECTS, FLOWS } from '@/config';
import { safeParseWorkOrderAttachments } from '@/lib/work-order-files';
import {
  getWorkOrderInspectionOverview,
  parseWorkOrderInspections,
  type InspectionStage,
} from '@/lib/work-order-inspections';
import { WorkOrderFileManager } from '@/components/files/WorkOrderFileManager';
import {
  WorkOrderInspectionDialog,
  WorkOrderInspectionStrip,
} from '@/components/inspections/WorkOrderInspectionDialog';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';

import { useWorkOrdersTable } from '@/stores/work-orders';
import { DEFAULT_STATUSES, useSettingsStore, type StatusDef } from '@/stores/settings';

const DEFAULT_LINES = 1;
const MAX_LINES = 50;

function getTargetDateDetails(value: string): { label: string; daysUntil: number } | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const target = new Date(year, month - 1, day);
  if (target.getFullYear() !== year || target.getMonth() !== month - 1 || target.getDate() !== day) return null;
  const today = new Date();
  const daysUntil = Math.round(
    (Date.UTC(year, month - 1, day) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000,
  );
  return {
    label: target.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    daysUntil,
  };
}

interface PartLine {
  desc: string;
  pn: string;
  cost: number | null;
}

interface PartRowForm {
  desc: string;
  pn: string;
  cost: string;
}

function emptyPartsForm(): PartRowForm[] {
  return Array.from({ length: DEFAULT_LINES }, () => ({ desc: '', pn: '', cost: '' }));
}

function serialiseParts(rows: PartRowForm[]): string {
  const items: PartLine[] = [];
  rows.forEach((r) => {
    const cost = parseFloat(r.cost);
    if (r.desc.trim() && (!r.cost.trim() || Number.isFinite(cost))) {
      items.push({ desc: r.desc.trim(), pn: r.pn.trim(), cost: r.cost.trim() ? cost : null });
    }
  });
  return items.length > 0 ? JSON.stringify(items) : '';
}

function toDateTimeLocalValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const dateOnly = trimmed.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnly) return `${dateOnly[1]}T00:00`;
  const d = new Date(trimmed);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toDateInputValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const d = new Date(trimmed);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : '';
}

function deserialiseParts(raw: string): PartRowForm[] {
  if (!raw.trim()) return emptyPartsForm();
  try {
    const items: unknown = JSON.parse(raw);
    if (Array.isArray(items)) {
      if (items.length === 0) return emptyPartsForm();
      return items.map((item) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Partial<PartLine>;
        return {
          desc: String(obj.desc ?? ''),
          pn: String(obj.pn ?? ''),
          cost: obj.cost == null ? '' : String(obj.cost),
        };
      });
    }
    return emptyPartsForm();
  } catch {
    const form = emptyPartsForm();
    const lines = raw.split('\n').filter((l) => l.trim());
    lines.forEach((line, i) => {
      const parts = line.split('|').map((s) => s.trim());
      const cost = parseFloat(parts[2] || '0');
      if (parts[0] && !isNaN(cost)) {
        if (i < form.length) form[i] = { desc: parts[1] || '', pn: parts[0], cost: String(cost) };
        else form.push({ desc: parts[1] || '', pn: parts[0], cost: String(cost) });
      }
    });
    return form;
  }
}

function parseParts(raw: string): PartLine[] {
  if (!raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && typeof item.desc === 'string').map((item) => ({
        desc: String(item.desc),
        pn: typeof item.pn === 'string' ? item.pn : '',
        cost: item.cost == null || item.cost === '' || !Number.isFinite(Number(item.cost)) ? null : Number(item.cost),
      }));
    }
  } catch {
    // Legacy plain-text imports are shown as unpriced part descriptions.
  }
  return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((desc) => ({ desc, pn: '', cost: null }));
}

interface LaborLineForm {
  desc: string;
  hours: string;
}

interface LaborLine {
  desc: string;
  hours: number;
}

function emptyLaborForm(): LaborLineForm[] {
  return Array.from({ length: DEFAULT_LINES }, () => ({ desc: '', hours: '' }));
}

function serialiseLabor(rows: LaborLineForm[]): string {
  const items: LaborLine[] = [];
  rows.forEach((r) => {
    const hours = parseFloat(r.hours);
    if (r.desc.trim() && !isNaN(hours) && hours > 0) {
      items.push({ desc: r.desc.trim(), hours });
    }
  });
  return items.length > 0 ? JSON.stringify(items) : '';
}

function deserialiseLabor(raw: string): LaborLineForm[] {
  if (!raw.trim()) return emptyLaborForm();
  try {
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items) || items.length === 0) return emptyLaborForm();
    return items.map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Partial<LaborLine>;
      return { desc: String(obj.desc ?? ''), hours: obj.hours == null ? '' : String(obj.hours) };
    });
  } catch {
    return emptyLaborForm();
  }
}

function parseLabor(raw: string): LaborLine[] {
  if (!raw.trim()) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function laborTotal(lines: LaborLine[]): number {
  return lines.reduce((s, l) => s + l.hours, 0);
}

// --- Payments ---

interface PaymentLine {
  desc: string;
  amount: number;
}

interface PaymentRowForm {
  desc: string;
  amount: string;
}

function emptyPaymentsForm(): PaymentRowForm[] {
  return [{ desc: '', amount: '' }];
}

function serialisePayments(rows: PaymentRowForm[]): string {
  const items: PaymentLine[] = [];
  rows.forEach((r) => {
    const amount = parseFloat(r.amount);
    if (amount > 0) {
      items.push({ desc: r.desc.trim() || 'Payment', amount });
    }
  });
  return items.length > 0 ? JSON.stringify(items) : '';
}

function deserialisePayments(raw: string): PaymentRowForm[] {
  if (!raw.trim()) return emptyPaymentsForm();
  try {
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items) || items.length === 0) return emptyPaymentsForm();
    return items.map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Partial<PaymentLine>;
      return { desc: String(obj.desc ?? ''), amount: obj.amount == null ? '' : String(obj.amount) };
    });
  } catch { return emptyPaymentsForm(); }
}

function parsePayments(raw: string): PaymentLine[] {
  if (!raw.trim()) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

// --- Adjustments ---

interface AdjustmentLineForm {
  desc: string;
  cost: string;
}

interface AdjustmentLine {
  desc: string;
  cost: number;
}

function emptyAdjustmentsForm(): AdjustmentLineForm[] {
  return Array.from({ length: DEFAULT_LINES }, () => ({ desc: '', cost: '' }));
}

function serialiseAdjustments(rows: AdjustmentLineForm[]): string {
  const items: AdjustmentLine[] = [];
  rows.forEach((r) => {
    const cost = parseFloat(r.cost);
    if (r.desc.trim() && !isNaN(cost)) {
      items.push({ desc: r.desc.trim(), cost });
    }
  });
  return items.length > 0 ? JSON.stringify(items) : '';
}

function deserialiseAdjustments(raw: string): AdjustmentLineForm[] {
  if (!raw.trim()) return emptyAdjustmentsForm();
  try {
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items) || items.length === 0) return emptyAdjustmentsForm();
    return items.map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Partial<AdjustmentLine>;
      return { desc: String(obj.desc ?? ''), cost: obj.cost == null ? '' : String(obj.cost) };
    });
  } catch {
    return emptyAdjustmentsForm();
  }
}

function parseAdjustments(raw: string): AdjustmentLine[] {
  if (!raw.trim()) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

interface WorkOrder {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  vin: string;
  status: string;
  description: string;
  labor: string;
  parts: string;
  adjustments: string;
  laborRate: number | null;
  partMarkup: number | null;
  payments: string;
  dateCreated: string;
  targetDate: string;
  procedure: string;
  attachments: string;
  inspections: string;
  starred: boolean;
}

interface CustomerInfo {
  laborRate: number;
  partMarkup: number;
  phone: string;
}

interface VehicleInfo {
  customer: string;
  phone: string;
  vin: string;
  year: string;
  make: string;
  model: string;
  color: string;
  licensePlate: string;
}

function normalizeCustomerName(value: string): string {
  return value
    .replace(/\s+\(\s*\+?[\d\s().-]{7,}\s*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function ComboBox({ options, secondaryMap, value, onChange, placeholder }: { options: string[]; secondaryMap?: Record<string, string>; value: string; onChange: (v: string) => void; placeholder: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    if (open) document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const uniqueOptions = Array.from(new Set(options));
  const filtered = uniqueOptions.filter((o) => {
    const label = `${o} ${secondaryMap?.[o] ?? ''}`.toLowerCase();
    return label.includes(q.toLowerCase());
  });

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => { setOpen(!open); setQ(''); }}
        className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <span className={cn(!value && 'text-muted-foreground', 'truncate')}>
          {value || placeholder}
          {value && secondaryMap?.[value] && (
            <span className="text-muted-foreground"> — {secondaryMap[value]}</span>
          )}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-md border border-border bg-popover shadow-md">
          <Input
            autoFocus
            className="border-0 border-b border-border rounded-b-none shadow-none focus-visible:ring-0"
            placeholder="Search..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="max-h-40 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">No matches</p>
            ) : (
              filtered.map((o) => (
                <button
                  key={o}
                  type="button"
                  className={cn(
                    'w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent',
                    o === value && 'bg-accent font-medium',
                  )}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { onChange(o); setOpen(false); }}
                >
                  <span>{o}</span>
                  {secondaryMap?.[o] && (
                    <span className="text-muted-foreground"> — {secondaryMap[o]}</span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const COLOR_CLASSES: Record<string, string> = {
  gray: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  blue: 'bg-blue-50 text-blue-500 dark:bg-blue-950/40 dark:text-blue-400',
  green: 'bg-green-100 text-green-600 dark:bg-green-950/60 dark:text-green-400',
  yellow: 'bg-yellow-100 text-yellow-600 dark:bg-yellow-950/60 dark:text-yellow-400',
  orange: 'bg-orange-100 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400',
  emerald: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
  cyan: 'bg-cyan-100 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-400',
  violet: 'bg-violet-100 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400',
  rose: 'bg-rose-100 text-rose-500 dark:bg-rose-950/60 dark:text-rose-400',
  red: 'bg-red-100 text-red-500 dark:bg-red-950/60 dark:text-red-400',
  purple: 'bg-purple-100 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400',
  amber: 'bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
  lime: 'bg-lime-100 text-lime-600 dark:bg-lime-950/60 dark:text-lime-400',
  teal: 'bg-teal-100 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400',
  indigo: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
  pink: 'bg-pink-100 text-pink-600 dark:bg-pink-950/60 dark:text-pink-400',
};

function buildStatusMap(statuses: StatusDef[]): Record<string, string> {
  return Object.fromEntries(statuses.map((s) => [s.key, s.label]));
}

function buildStatusReverseMap(statuses: StatusDef[]): Record<string, string> {
  return Object.fromEntries(statuses.map((s) => [s.label.toLowerCase(), s.key]));
}

function buildStatusColors(statuses: StatusDef[]): Record<string, string> {
  return Object.fromEntries(
    statuses.map((s) => [s.key, COLOR_CLASSES[s.color] ?? COLOR_CLASSES.gray]),
  );
}

function normalizeStatusKey(value: string, statuses: StatusDef[]): string {
  const normalized = value.trim().toLowerCase();
  const match = statuses.find((status) =>
    status.key.toLowerCase() === normalized || status.label.toLowerCase() === normalized,
  );
  return match?.key ?? value;
}

function formatAge(dateStr: string): string {
  if (!dateStr) return '—';
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  const diffWeeks = Math.floor(diffDays / 7);
  const diffMonths = Math.floor(diffDays / 30);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHrs < 24) return `${diffHrs}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffWeeks < 4) return `${diffWeeks}w ago`;
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  return `${Math.floor(diffDays / 365)}y ago`;
}

function calcTotal(order: WorkOrder, custInfo: CustomerInfo | undefined): number {
  const rate = order.laborRate ?? custInfo?.laborRate ?? 80;
  const markup = order.partMarkup ?? custInfo?.partMarkup ?? 25;
  const laborLines = parseLabor(order.labor);
  const laborHours = laborTotal(laborLines);
  const labor = laborHours * rate;
  const partLines = parseParts(order.parts);
  const partsCost = partLines.reduce((s, p) => s + (p.cost ?? 0), 0);
  const partsMarkedUp = partsCost * (1 + markup / 100);
  const adjLines = parseAdjustments(order.adjustments);
  const adjustments = adjLines.reduce((s, a) => s + a.cost, 0);
  return labor + partsMarkedUp + adjustments;
}

function calcPayments(order: WorkOrder): number {
  return parsePayments(order.payments).reduce((s, p) => s + p.amount, 0);
}

function SortButton({ col, label, sortColumn, sortDirection, setSort }: {
  col: string; label: string;
  sortColumn: string | null; sortDirection: 'asc' | 'desc';
  setSort: (c: string) => void;
}) {
  const isActive = sortColumn === col;
  return (
    <button
      type="button"
      onClick={() => setSort(col)}
      className="group inline-flex items-center gap-1 text-left hover:text-foreground"
    >
      {label}
      {isActive ? (
        sortDirection === 'asc'
          ? <ArrowUp className="h-3 w-3 text-foreground" />
          : <ArrowDown className="h-3 w-3 text-foreground" />
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-40" />
      )}
    </button>
  );
}

function SortHeader({ col, label, align, ...rest }: {
  col: string; label: string; align?: 'left' | 'right';
  sortColumn: string | null; sortDirection: 'asc' | 'desc';
  setSort: (c: string) => void;
}) {
  return (
    <th className={cn('px-4 py-3', align === 'right' && 'text-right')}>
      <SortButton col={col} label={label} {...rest} />
    </th>
  );
}

function PaymentsTable({ rows, onChange }: { rows: PaymentRowForm[]; onChange: (i: number, r: PaymentRowForm) => void }) {
  const hasAny = rows.some((r) => r.desc.trim() || r.amount.trim());
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/50 text-muted-foreground">
            <th className="px-2 py-1.5 text-left font-normal">Description</th>
            <th className="w-20 px-2 py-1.5 text-right font-normal">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i} className={cn(!hasAny || (r.desc.trim() || r.amount.trim()) ? '' : 'opacity-40')}>
              <td className="p-0.5">
                <Input className="h-7 border-0 bg-transparent px-2 text-xs shadow-none focus-visible:ring-0" value={r.desc} onChange={(e) => onChange(i, { ...r, desc: e.target.value })} placeholder="Payment method / note" />
              </td>
              <td className="p-0.5">
                <Input className="h-7 border-0 bg-transparent px-2 text-right text-xs tabular-nums shadow-none focus-visible:ring-0" type="number" value={r.amount} onChange={(e) => onChange(i, { ...r, amount: e.target.value })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PartsTable({ rows, onChange }: { rows: PartRowForm[]; onChange: (i: number, r: PartRowForm) => void }) {
  const hasAny = rows.some((r) => r.desc.trim() || r.pn.trim() || r.cost.trim());
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/50 text-muted-foreground">
            <th className="px-2 py-1.5 text-left font-normal">Desc</th>
            <th className="px-2 py-1.5 text-left font-normal">PN</th>
            <th className="w-16 px-2 py-1.5 text-right font-normal">Cost</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i} className={cn(!hasAny || (r.desc.trim() || r.pn.trim() || r.cost.trim()) ? '' : 'opacity-40')}>
              <td className="p-0.5">
                <Input
                  className="h-7 border-0 bg-transparent px-2 text-xs shadow-none focus-visible:ring-0"
                  value={r.desc}
                  onChange={(e) => onChange(i, { ...r, desc: e.target.value })}
                />
              </td>
              <td className="p-0.5">
                <Input
                  className="h-7 border-0 bg-transparent px-2 text-xs font-mono shadow-none focus-visible:ring-0"
                  value={r.pn}
                  onChange={(e) => onChange(i, { ...r, pn: e.target.value })}
                />
              </td>
              <td className="p-0.5">
                <Input
                  className="h-7 border-0 bg-transparent px-2 text-right text-xs tabular-nums shadow-none focus-visible:ring-0"
                  type="number"
                  value={r.cost}
                  onChange={(e) => onChange(i, { ...r, cost: e.target.value })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LaborTable({ rows, onChange }: { rows: LaborLineForm[]; onChange: (i: number, r: LaborLineForm) => void }) {
  const total = rows.reduce((s, r) => s + (parseFloat(r.hours) || 0), 0);
  const hasAny = rows.some((r) => r.desc.trim() || r.hours.trim());
  return (
    <div>
      <div className="overflow-hidden rounded-md border border-border">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-muted-foreground">
              <th className="px-2 py-1.5 text-left font-normal">Description</th>
              <th className="w-16 px-2 py-1.5 text-right font-normal">Hours</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r, i) => (
              <tr key={i} className={cn(!hasAny || (r.desc.trim() || r.hours.trim()) ? '' : 'opacity-40')}>
                <td className="p-0.5">
                  <Input
                    className="h-7 border-0 bg-transparent px-2 text-xs shadow-none focus-visible:ring-0"
                    value={r.desc}
                    onChange={(e) => onChange(i, { ...r, desc: e.target.value })}
                  />
                </td>
                <td className="p-0.5">
                  <Input
                    className="h-7 border-0 bg-transparent px-2 text-right text-xs tabular-nums shadow-none focus-visible:ring-0"
                    type="number"
                    value={r.hours}
                    onChange={(e) => onChange(i, { ...r, hours: e.target.value })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>Total hours</span>
        <span className="font-medium tabular-nums text-foreground">{total.toFixed(1)}</span>
      </div>
    </div>
  );
}

function AdjustmentsTable({ rows, onChange }: { rows: AdjustmentLineForm[]; onChange: (i: number, r: AdjustmentLineForm) => void }) {
  const hasAny = rows.some((r) => r.desc.trim() || r.cost.trim());
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/50 text-muted-foreground">
            <th className="px-2 py-1.5 text-left font-normal">Description</th>
            <th className="w-20 px-2 py-1.5 text-right font-normal">Cost</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i} className={cn(!hasAny || (r.desc.trim() || r.cost.trim()) ? '' : 'opacity-40')}>
              <td className="p-0.5">
                <Input
                  className="h-7 border-0 bg-transparent px-2 text-xs shadow-none focus-visible:ring-0"
                  value={r.desc}
                  onChange={(e) => onChange(i, { ...r, desc: e.target.value })}
                />
              </td>
              <td className="p-0.5">
                <Input
                  className="h-7 border-0 bg-transparent px-2 text-right text-xs tabular-nums shadow-none focus-visible:ring-0"
                  type="number"
                  value={r.cost}
                  onChange={(e) => onChange(i, { ...r, cost: e.target.value })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface InventoryItem { id: string; name: string; partNumber: string; category: string; supplier: string; cost: number | null; stock: number; }

function InventoryPartsSection({ onAdd }: { onAdd: (item: InventoryItem) => void }) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getNodes(PROJECTS.parts).then((rows) => setItems(rows.map((row) => ({ id: row.id, name: getFieldValue(row, 'Part Name') ?? getFieldValue(row, '/text') ?? 'Unnamed part', partNumber: getFieldValue(row, 'Part Number') ?? '', category: getFieldValue(row, 'Category') ?? '', supplier: getFieldValue(row, 'Supplier') ?? '', cost: getFieldNumber(row, 'Cost'), stock: getFieldNumber(row, 'Stock Qty') ?? 0 })))).catch(() => setItems([])).finally(() => setLoading(false));
  }, []);

  const filtered = items.filter((item) => `${item.name} ${item.partNumber} ${item.category} ${item.supplier}`.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
  return <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3"><div className="flex items-center gap-2"><PackageSearch className="h-4 w-4 text-primary" /><div><p className="text-sm font-medium">Add from inventory</p><p className="text-[11px] text-muted-foreground">Search parts and add them to this work order.</p></div></div><div className="relative"><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, part number, supplier..." className="h-8 pl-8 text-xs" /></div>{loading ? <p className="text-xs text-muted-foreground">Loading inventory...</p> : filtered.length === 0 ? <p className="text-xs text-muted-foreground">{query ? 'No inventory items match.' : 'No inventory items yet.'}</p> : <div className="max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border bg-background">{filtered.map((item) => <button type="button" key={item.id} onClick={() => onAdd(item)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-muted"><span className="min-w-0"><span className="block truncate font-medium">{item.name}</span><span className="block truncate text-muted-foreground">{item.partNumber || item.category || 'Inventory item'}{item.supplier ? ` · ${item.supplier}` : ''}</span></span><span className="shrink-0 text-right"><span className="block font-medium tabular-nums">{item.cost != null ? `$${item.cost.toFixed(2)}` : 'No cost'}</span><span className="block text-muted-foreground">{item.stock} in stock</span></span></button>)}</div>}</div>;
}

function EditOrderDialog({ order, open, onOpenChange, vehicleList, vehicleCustomerMap, vehicleInfoMap, customerInfoFor, onSaved, statusMap }: {
  statusMap: Record<string, string>;
} & {
  order: WorkOrder;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  vehicleList: string[];
  vehicleCustomerMap: Record<string, string>;
  vehicleInfoMap: Record<string, VehicleInfo>;
  customerInfoFor: (customerName: string) => CustomerInfo | undefined;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({ title: '', vehicle: '', description: '', status: '', dateCreated: '', targetDate: '' });
  const [customer, setCustomer] = useState('');
  const [vin, setVin] = useState('');
  const [laborRate, setLaborRate] = useState<number | null>(null);
  const [partMarkup, setPartMarkup] = useState<number | null>(null);
  const [parts, setParts] = useState<PartRowForm[]>(emptyPartsForm());
  const [labor, setLabor] = useState<LaborLineForm[]>(emptyLaborForm());
  const [adjustments, setAdjustments] = useState<AdjustmentLineForm[]>(emptyAdjustmentsForm());
  const [payments, setPayments] = useState<PaymentRowForm[]>(emptyPaymentsForm());
  const [submitting, setSubmitting] = useState(false);
  const initializedOrderIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (open && initializedOrderIdRef.current !== order.id) {
      setForm({
        title: order.title || '',
        vehicle: order.vehicle,
        description: order.description,
        status: order.status,
        dateCreated: toDateTimeLocalValue(order.dateCreated),
        targetDate: toDateInputValue(order.targetDate),
      });
      setCustomer(order.customer);
      setVin(order.vin);
      setLaborRate(order.laborRate);
      setPartMarkup(order.partMarkup);
      setParts(deserialiseParts(order.parts));
      setLabor(deserialiseLabor(order.labor));
      setAdjustments(deserialiseAdjustments(order.adjustments));
      setPayments(deserialisePayments(order.payments));
      initializedOrderIdRef.current = order.id;
    }
    if (!open) initializedOrderIdRef.current = null;
  }, [open, order]);

  const addLaborLine = () => {
    if (labor.length >= MAX_LINES) return;
    setLabor([...labor, { desc: '', hours: '' }]);
  };
  const addPartLine = () => {
    if (parts.length >= MAX_LINES) return;
    setParts([...parts, { desc: '', pn: '', cost: '' }]);
  };
  const addInventoryItem = (item: InventoryItem) => {
    if (parts.length >= MAX_LINES) return;
    setParts((current) => [...current.filter((line) => line.desc.trim() || line.pn.trim() || line.cost.trim()), { desc: item.name, pn: item.partNumber, cost: item.cost != null ? String(item.cost) : '' }]);
    toast.success(`${item.name} added to parts`);
  };
  const addAdjustmentLine = () => {
    if (adjustments.length >= MAX_LINES) return;
    setAdjustments([...adjustments, { desc: '', cost: '' }]);
  };
  const addPaymentLine = () => {
    if (payments.length >= MAX_LINES) return;
    setPayments([...payments, { desc: '', amount: '' }]);
  };

  const handleSave = async () => {
    const vehicleValue = form.vehicle.trim();
    if (!vehicleValue) {
      toast.error('Please select a vehicle');
      return;
    }
    setSubmitting(true);
    try {
      const customerValue = customer.trim();
      const displayTitle = form.title.trim() || `${vehicleValue} - ${customerValue}`;
      const updates: Record<string, string | number | null> = {
        '/text': displayTitle,
        Customer: customerValue,
        Vehicle: vehicleValue,
        VIN: vin.trim(),
        Status: form.status,
        Description: form.description.trim(),
        Labor: serialiseLabor(labor),
        Parts: serialiseParts(parts),
        Adjustments: serialiseAdjustments(adjustments),
        Payments: serialisePayments(payments),
        'Labor Rate': laborRate,
        'Part Markup': partMarkup,
        'Target Date': form.targetDate.trim(),
      };
      if (form.dateCreated.trim()) {
        const parsedCreated = new Date(form.dateCreated);
        if (Number.isFinite(parsedCreated.getTime())) {
          updates['/attributes/@wocrea'] = parsedCreated.toISOString();
        }
      }
      await updateNode(PROJECTS.workOrders, order.id, updates);
      toast.success('Work order updated');
      onOpenChange(false);
      onSaved();
    } catch (err) {
      console.error('Failed to save work order:', err);
      toast.error(err instanceof Error ? `Failed to save: ${err.message}` : 'Failed to save work order');
    } finally {
      setSubmitting(false);
    }
  };

  const laborHours = labor.reduce((s, r) => s + (parseFloat(r.hours) || 0), 0);
  const partsCost = parts.reduce((s, r) => s + (parseFloat(r.cost) || 0), 0);
  const adjCost = adjustments.reduce((s, r) => s + (parseFloat(r.cost) || 0), 0);
  const customerPricing = customerInfoFor(customer);
  const markup = partMarkup ?? customerPricing?.partMarkup ?? 25;
  const rate = laborRate ?? customerPricing?.laborRate ?? 80;
  const subtotal = (laborHours * rate) + (partsCost * (1 + markup / 100)) + adjCost;
  const paymentTotal = payments.reduce((sum, payment) => sum + (parseFloat(payment.amount) || 0), 0);
  const amountOwed = Math.max(0, subtotal - paymentTotal);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Edit Order</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 pt-2">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Title</label>
            <Input
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              placeholder={`${form.vehicle || 'Vehicle'} - Customer`}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Vehicle *</label>
            <ComboBox
              options={vehicleList}
              secondaryMap={vehicleCustomerMap}
              value={form.vehicle}
              placeholder="Select vehicle"
              onChange={(v) => {
                const info = vehicleInfoMap[v];
                setForm((p) => ({ ...p, vehicle: v }));
                setCustomer(info?.customer ?? '');
                setVin(info?.vin ?? '');
              }}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Customer</label>
            <Input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Auto-filled from vehicle" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">VIN</label>
            <Input value={vin} onChange={(e) => setVin(e.target.value)} className="font-mono text-sm" placeholder="Auto-filled from vehicle" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Description</label>
            <Textarea rows={2} value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Labor Rate ($/hr)</label>
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted-foreground">$</span>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={laborRate ?? customerPricing?.laborRate ?? ''}
                  onChange={(e) => setLaborRate(e.target.value ? Number(e.target.value) : null)}
                  placeholder="80"
                  className="flex-1"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Part Markup (%)</label>
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={partMarkup ?? customerPricing?.partMarkup ?? ''}
                  onChange={(e) => setPartMarkup(e.target.value ? Number(e.target.value) : null)}
                  placeholder="25"
                  className="flex-1"
                />
                <span className="text-xs text-muted-foreground">%</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Date Created</label>
              <Input type="datetime-local" value={form.dateCreated} onChange={(e) => setForm((p) => ({ ...p, dateCreated: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Target Date</label>
              <Input type="date" value={form.targetDate} onChange={(e) => setForm((p) => ({ ...p, targetDate: e.target.value }))} />
            </div>
          </div>
          <Separator />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Labor ({laborHours.toFixed(1)} hrs)</label>
              <Button variant="ghost" size="sm" onClick={addLaborLine} disabled={labor.length >= MAX_LINES} className="h-7 text-xs">
                <Plus className="mr-1 h-3 w-3" /> Add Line
              </Button>
            </div>
            <div className="max-h-64 overflow-y-auto">
              <LaborTable rows={labor} onChange={(i, r) => setLabor((p) => { const n = [...p]; n[i] = r; return n; })} />
            </div>
          </div>

          <InventoryPartsSection onAdd={addInventoryItem} />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Parts (${partsCost.toFixed(2)} cost)</label>
              <Button variant="ghost" size="sm" onClick={addPartLine} disabled={parts.length >= MAX_LINES} className="h-7 text-xs">
                <Plus className="mr-1 h-3 w-3" /> Add Line
              </Button>
            </div>
            <div className="max-h-64 overflow-y-auto">
              <PartsTable rows={parts} onChange={(i, r) => setParts((p) => { const n = [...p]; n[i] = r; return n; })} />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Adjustments (no markup, ${adjCost.toFixed(2)})</label>
              <Button variant="ghost" size="sm" onClick={addAdjustmentLine} disabled={adjustments.length >= MAX_LINES} className="h-7 text-xs">
                <Plus className="mr-1 h-3 w-3" /> Add Line
              </Button>
            </div>
            <div className="max-h-48 overflow-y-auto">
              <AdjustmentsTable rows={adjustments} onChange={(i, r) => setAdjustments((p) => { const n = [...p]; n[i] = r; return n; })} />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Payments Received</label>
              <Button variant="ghost" size="sm" onClick={addPaymentLine} disabled={payments.length >= MAX_LINES} className="h-7 text-xs">
                <Plus className="mr-1 h-3 w-3" /> Add Line
              </Button>
            </div>
            <div className="max-h-48 overflow-y-auto">
              <PaymentsTable rows={payments} onChange={(i, r) => setPayments((p) => { const n = [...p]; n[i] = r; return n; })} />
            </div>
          </div>

          <div className="space-y-1 rounded-md bg-muted/50 px-3 py-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Work Order total</span>
              <span className="tabular-nums">${subtotal.toFixed(2)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Payments received</span>
              <span className="tabular-nums">${paymentTotal.toFixed(2)}</span>
            </div>
            <div className="flex items-center justify-between border-t border-border pt-1 text-sm font-semibold">
              <span>Amount owed</span>
              <span className="tabular-nums">${amountOwed.toFixed(2)}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Status</label>
            <Select value={form.status} onValueChange={(v) => setForm((p) => ({ ...p, status: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(statusMap).map(([k, v]) => (<SelectItem key={k} value={k}>{v}</SelectItem>))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" onClick={handleSave} disabled={!form.vehicle.trim() || submitting} className="w-full">
            {submitting ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}



function NewOrderDialog({ open, onOpenChange, vehicleList, vehicleCustomerMap, vehicleInfoMap, onSaved }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  vehicleList: string[];
  vehicleCustomerMap: Record<string, string>;
  vehicleInfoMap: Record<string, VehicleInfo>;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({ title: '', vehicle: '', description: '' });
  const [customer, setCustomer] = useState('');
  const [vin, setVin] = useState('');
  const [parts, setParts] = useState<PartRowForm[]>(emptyPartsForm());
  const [labor, setLabor] = useState<LaborLineForm[]>(emptyLaborForm());
  const [payments, setPayments] = useState<PaymentRowForm[]>(emptyPaymentsForm());
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setForm({ title: '', vehicle: '', description: '' });
    setCustomer('');
    setVin('');
    setParts(emptyPartsForm());
    setLabor(emptyLaborForm());
    setPayments(emptyPaymentsForm());
  };

  const handleCreate = async () => {
    if (!form.vehicle.trim()) return;
    const info = vehicleInfoMap[form.vehicle.trim()];
    const custName = info?.customer ?? customer;
    const custPhone = info?.phone ?? '';
    const custDisplay = custPhone ? `${custName} (${custPhone})` : custName;
    setSubmitting(true);
    try {
      const displayTitle = form.title.trim() || `${form.vehicle.trim()} - ${custName}`;
      const fields: Record<string, string> = {
        '/text': displayTitle,
        Customer: custDisplay,
        Vehicle: form.vehicle.trim(),
        '/attributes/@wocrea': new Date().toISOString(),
        Status: 'quote_requested',
        Description: form.description.trim(),
        Labor: serialiseLabor(labor),
        Parts: serialiseParts(parts),
        Payments: serialisePayments(payments),
      };
      if (info?.vin) fields.VIN = info.vin;
      await createNode(PROJECTS.workOrders, fields);
      reset();
      onOpenChange(false);
      onSaved();
    } catch (err) {
      console.error('Failed to create work order:', err);
      toast.error(err instanceof Error ? `Failed to create: ${err.message}` : 'Failed to create work order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button><Plus className="mr-2 h-4 w-4" />New Order</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle>New Work Order</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 pt-2">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Title</label>
            <Input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} placeholder={`${form.vehicle || 'Vehicle'} - Customer`} />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Vehicle *</label>
            <ComboBox
              options={vehicleList}
              secondaryMap={vehicleCustomerMap}
              value={form.vehicle}
              placeholder="Select vehicle"
              onChange={(v) => {
                const info = vehicleInfoMap[v];
                setForm((p) => ({ ...p, vehicle: v }));
                setCustomer(info?.customer ?? '');
                setVin(info?.vin ?? '');
              }}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Customer</label>
            <Input value={customer} onChange={(e) => setCustomer(e.target.value)} className="bg-muted/50 text-muted-foreground" placeholder="Auto-filled from vehicle" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">VIN</label>
            <Input value={vin} onChange={(e) => setVin(e.target.value)} className="bg-muted/50 font-mono text-sm text-muted-foreground" placeholder="Auto-filled from vehicle" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Description</label>
            <Textarea rows={2} value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Labor</label>
            <div className="max-h-64 overflow-y-auto">
              <LaborTable rows={labor} onChange={(i, r) => setLabor((p) => { const n = [...p]; n[i] = r; return n; })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Parts</label>
            <div className="max-h-64 overflow-y-auto">
              <PartsTable rows={parts} onChange={(i, r) => setParts((p) => { const n = [...p]; n[i] = r; return n; })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Payments Received</label>
            <div className="max-h-48 overflow-y-auto">
              <PaymentsTable rows={payments} onChange={(i, r) => setPayments((p) => { const n = [...p]; n[i] = r; return n; })} />
            </div>
          </div>
          <Button onClick={handleCreate} disabled={!form.vehicle.trim() || submitting} className="w-full">
            {submitting ? 'Creating...' : 'Create Order'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function WorkOrders() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [customers, setCustomers] = useState<Record<string, CustomerInfo>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [customerFilter, setCustomerFilter] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<WorkOrder | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [filesDialogOrderId, setFilesDialogOrderId] = useState<string | null>(null);
  const [inspectionDialog, setInspectionDialog] = useState<{ orderId: string; stage: InspectionStage } | null>(null);
  const [vehicleList, setVehicleList] = useState<string[]>([]);
  const [vehicleInfoMap, setVehicleInfoMap] = useState<Record<string, VehicleInfo>>({});
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editTitleValue, setEditTitleValue] = useState('');
  const [showStarredOnly, setShowStarredOnly] = useState(false);

  const { sortColumn, sortDirection, setSort, resetSort } = useWorkOrdersTable();
  const { settings: appSettings, fetch: fetchSettings } = useSettingsStore();

  const statusDefs = appSettings?.statuses?.length ? appSettings.statuses : DEFAULT_STATUSES;
  const taskTypeOptions = appSettings?.taskTypes?.length ? appSettings.taskTypes : ['Complete Work', 'Order Parts', 'Quote', 'Reach Out', 'Pack'];
  const proDemandUrl = appSettings?.proDemandUrl ?? '';
  const STATUS_MAP = buildStatusMap(statusDefs);
  const STATUS_REVERSE = buildStatusReverseMap(statusDefs);
  const statusColors = buildStatusColors(statusDefs);
  const customerInfoFor = (customerName: string): CustomerInfo | undefined => {
    const rawKey = customerName.trim().toLowerCase();
    const normalizedKey = normalizeCustomerName(customerName).toLowerCase();
    return customers[rawKey] ?? customers[normalizedKey];
  };

  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const prevStatusMapRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const keys = Object.keys(STATUS_MAP);
    const prevKeys = Object.keys(prevStatusMapRef.current);
    const newKeys = keys.filter((k) => !prevKeys.includes(k) && k !== 'completed' && k !== 'cancelled' && k !== 'awaiting_payment');
    if (newKeys.length > 0) {
      setStatusFilter((prev) => [...prev.filter((k) => keys.includes(k)), ...newKeys]);
    }
    prevStatusMapRef.current = STATUS_MAP;
  }, [STATUS_MAP]);
  const defaultStatusFilter = Object.keys(STATUS_MAP).filter(
    (k) => k !== 'completed' && k !== 'cancelled' && k !== 'awaiting_payment',
  );
  const activeFilters = statusFilter.length + (customerFilter !== 'all' ? 1 : 0);
  const isDefaultSort = !sortColumn || (sortColumn === 'target' && sortDirection === 'asc');
  const isDefaultFilters =
    search.trim() === '' &&
    customerFilter === 'all' &&
    !showStarredOnly &&
    isDefaultSort &&
    statusFilter.length === defaultStatusFilter.length &&
    defaultStatusFilter.every((k) => statusFilter.includes(k));

  const toggleStatusFilter = (status: string) => {
    setStatusFilter((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return [...next];
    });
  };
  const clearFilters = () => { setStatusFilter([]); setCustomerFilter('all'); };
  const resetFilters = () => {
    setSearch('');
    setCustomerFilter('all');
    setShowStarredOnly(false);
    setStatusFilter(defaultStatusFilter);
    resetSort();
  };

  useEffect(() => { fetchSettings(); }, [fetchSettings]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [woRows, custRows, vehRows, quoteRows] = await Promise.all([
        getNodes(PROJECTS.workOrders),
        getNodes(PROJECTS.customers),
        getNodes(PROJECTS.vehicles),
        getNodes(PROJECTS.quotes),
      ]);

      const acceptedWorkOrderIds = new Set(
        quoteRows
          .filter((row) => {
            const rawStatus = getFieldValue(row, '/attributes/@qstatus') ?? getFieldValue(row, 'Status') ?? '';
            return rawStatus.trim().toLowerCase() === 'accepted';
          })
          .map((row) => (getFieldValue(row, '/attributes/@qwo') ?? getFieldValue(row, 'Work Order') ?? '').trim())
          .filter(Boolean),
      );

      const custMap: Record<string, CustomerInfo> = {};
      custRows.forEach((r) => {
        const name = getFieldValue(r, '/text');
        const rate = getFieldNumber(r, 'Labor Rate') ?? 80;
        const markup = getFieldNumber(r, 'Part Markup') ?? 25;
        const phone = getFieldValue(r, 'Phone') ?? '';
        if (name) {
          const info = { laborRate: rate, partMarkup: markup, phone };
          custMap[name.trim().toLowerCase()] = info;
          custMap[normalizeCustomerName(name).toLowerCase()] = info;
        }
      });
      setCustomers(custMap);

      const vList: string[] = [];
      const vMap: Record<string, VehicleInfo> = {};
      vehRows.forEach((r) => {
        const title = getFieldValue(r, '/text');
        const cust = getFieldValue(r, 'Customer') ?? '';
        const vin = getFieldValue(r, 'VIN') ?? '';
        const year = getFieldValue(r, 'Year') ?? '';
        const make = getFieldValue(r, 'Make') ?? '';
        const model = getFieldValue(r, 'Model') ?? '';
        const color = getFieldValue(r, 'Color') ?? '';
        const licensePlate = getFieldValue(r, 'License Plate') ?? '';
        if (title) {
          vList.push(title);
          const phone = custMap[cust.toLowerCase()]?.phone ?? '';
          vMap[title] = { customer: cust, phone, vin, year, make, model, color, licensePlate };
        }
      });
      setVehicleList(vList);
      setVehicleInfoMap(vMap);

      setOrders(
        woRows.map((r) => {
          const storedStatusKey = getFieldValue(r, '/attributes/@wostatus') ?? '';
          const storedStatusLabel = getFieldValue(r, 'Status') ?? '';
          const status = storedStatusKey || STATUS_REVERSE[storedStatusLabel.trim().toLowerCase()] || normalizeStatusKey(storedStatusLabel, statusDefs);
          const linkedQuoteAccepted = acceptedWorkOrderIds.has(r.id)
            && status !== 'completed'
            && status !== 'cancelled';
          return {
            id: r.id,
            title: getFieldValue(r, '/text') ?? '',
            customer: getFieldValue(r, 'Customer') ?? '',
            vehicle: getFieldValue(r, 'Vehicle') ?? '',
            vin: getFieldValue(r, 'VIN') ?? '',
            starred: (getFieldValue(r, '/attributes/@wostar', 'Starred') ?? '').trim().toLowerCase() === 'starred',
            status: linkedQuoteAccepted ? 'quote_accepted' : status,
            description: getFieldValue(r, 'Description') ?? '',
            labor: getFieldValue(r, 'Labor') ?? '',
            parts: getFieldValue(r, 'Parts') ?? '',
            adjustments: getFieldValue(r, 'Adjustments') ?? '',
            payments: getFieldValue(r, 'Payments') ?? '',
            laborRate: getFieldNumber(r, 'Labor Rate'),
            partMarkup: getFieldNumber(r, 'Part Markup'),
            dateCreated: (getFieldValue(r, 'Date Created', '/attributes/@wocrea') || r.createdAt || '').trim(),
            targetDate: (getFieldValue(r, 'Target Date', '/attributes/@tgtdt') ?? '').trim(),
            procedure: getFieldValue(r, 'Service Procedures') ?? '',
            attachments: getFieldValue(r, 'Attachments') ?? '',
            inspections: getFieldValue(r, '/attributes/@woinsp') ?? getFieldValue(r, 'Inspections') ?? '',
          };
        }),
      );
    } catch {
      // empty
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const openEdit = (o: WorkOrder) => {
    setEditing(o);
    setEditOpen(true);
  };

  const handleStatusChange = async (orderId: string, newStatus: string) => {
    const existingOrder = orders.find((item) => item.id === orderId);
    try {
      await updateNode(PROJECTS.workOrders, orderId, { Status: newStatus });
      await fetchData();
      if (existingOrder) {
        const overview = getWorkOrderInspectionOverview(parseWorkOrderInspections(existingOrder.inspections));
        if (newStatus === 'in_progress' && !overview.startDone) {
          toast.info('Start inspection not signed off yet', {
            description: existingOrder.title || existingOrder.vehicle || 'Complete the pre-work check before wrenching.',
            action: {
              label: 'Start Inspection',
              onClick: () => setInspectionDialog({ orderId, stage: 'start' }),
            },
          });
        } else if ((newStatus === 'completed' || newStatus === 'awaiting_payment') && !overview.endDone) {
          toast.info('End inspection not signed off yet', {
            description: existingOrder.title || existingOrder.vehicle || 'Run the post-work quality check before release.',
            action: {
              label: 'End Inspection',
              onClick: () => setInspectionDialog({ orderId, stage: 'end' }),
            },
          });
        }
      }
    } catch {
      // ignore
    }
  };

  const handleInspectionsUpdated = (orderId: string, nextRaw: string) => {
    setOrders((current) =>
      current.map((item) => (item.id === orderId ? { ...item, inspections: nextRaw } : item)),
    );
  };

  const handleStarToggle = async (order: WorkOrder) => {
    const nextStarred = !order.starred;
    setOrders((current) => current.map((item) => item.id === order.id ? { ...item, starred: nextStarred } : item));
    try {
      await updateNode(PROJECTS.workOrders, order.id, { Starred: nextStarred ? 'starred' : 'unstarred' });
    } catch {
      setOrders((current) => current.map((item) => item.id === order.id ? { ...item, starred: order.starred } : item));
      toast.error('Could not update starred work order');
    }
  };

  const handleAttachmentsUpdated = (orderId: string, nextRaw: string) => {
    setOrders((current) =>
      current.map((item) => (item.id === orderId ? { ...item, attachments: nextRaw } : item)),
    );
  };

  const isMediaReferencedElsewhere = (url: string, currentWorkOrderId: string): boolean =>
    orders.some((item) => {
      if (item.id === currentWorkOrderId) return false;
      const list = safeParseWorkOrderAttachments(item.attachments);
      return Boolean(list?.some((att) => att.url === url));
    });

  const handleTitleSave = async (orderId: string) => {
    const trimmed = editTitleValue.trim();
    if (!trimmed || trimmed === orders.find((o) => o.id === orderId)?.title) {
      setEditingTitleId(null);
      return;
    }
    try {
      await updateNode(PROJECTS.workOrders, orderId, { '/text': trimmed });
      await fetchData();
    } catch {
      // ignore
    } finally {
      setEditingTitleId(null);
    }
  };

  const handleTargetDateChange = async (orderId: string, newDate: string) => {
    try {
      await updateNode(PROJECTS.workOrders, orderId, { 'Target Date': newDate || '' });
      await fetchData();
    } catch {
      // ignore
    }
  };

  const [taskLoading, setTaskLoading] = useState<string | null>(null);
  const [copiedVinId, setCopiedVinId] = useState<string | null>(null);

  const handleCopyVin = async (orderId: string, vin: string | undefined) => {
    const trimmedVin = vin?.trim();
    if (!trimmedVin) {
      toast.error('This work order has no VIN to copy');
      return;
    }
    try {
      await navigator.clipboard.writeText(trimmedVin);
      setCopiedVinId(orderId);
      window.setTimeout(() => setCopiedVinId((current) => (current === orderId ? null : current)), 1800);
    } catch {
      toast.error('Could not copy VIN');
    }
  };

  const handleGenerateTask = async (order: WorkOrder, taskType: string) => {
    const taskKey = `${order.id}::${taskType}`;
    setTaskLoading(taskKey);
    try {
      const cleanCustomer = normalizeCustomerName(order.customer);
      const vehicle = order.vehicle.trim();
      const rawTitle = order.title.trim();
      const summaryParts = [
        cleanCustomer && !rawTitle.toLowerCase().includes(cleanCustomer.toLowerCase()) ? cleanCustomer : '',
        vehicle && !rawTitle.toLowerCase().includes(vehicle.toLowerCase()) ? vehicle : '',
        rawTitle,
      ].filter(Boolean);
      const label = summaryParts.join(' · ') || 'Work Order';
      await runFlow(FLOWS.createGoogleTask, {
        workOrderId: order.id,
        woTitle: rawTitle || label,
        customer: cleanCustomer,
        vehicle,
        taskType,
      });
      toast.success(`Task created: ${taskType} — ${label}`);
    } catch {
      toast.error('Failed to create Google Task. Check your connection.');
    } finally {
      setTaskLoading(null);
    }
  };

  const handleDuplicate = async (order: WorkOrder) => {
    const updates: Record<string, string | number> = {
      '/text': `${order.title} (copy)`,
      Customer: order.customer,
      Vehicle: order.vehicle,
      '/attributes/@wocrea': new Date().toISOString(),
      'Status': 'quote_requested',
      Description: order.description,
      Labor: order.labor,
      Parts: order.parts,
      Adjustments: order.adjustments,
      Payments: order.payments,
    };
    if (order.vin) updates['VIN'] = order.vin;
    if (order.laborRate !== null) updates['Labor Rate'] = order.laborRate;
    if (order.partMarkup !== null) updates['Part Markup'] = order.partMarkup;
    try {
      await createNode(PROJECTS.workOrders, updates);
      toast.success('Work order duplicated');
      fetchData();
    } catch {
      toast.error('Failed to duplicate work order');
    }
  };

  const buildProDemandUrl = (order: WorkOrder): string => {
    if (!proDemandUrl) return '';
    const vin = order.vin || '';
    const vehicle = order.vehicle || '';
    const [year, make, model] = vehicle.split(' ').length >= 3
      ? [vehicle.split(' ')[0], vehicle.split(' ')[1], vehicle.split(' ').slice(2).join(' ')]
      : ['', '', vehicle];
    return proDemandUrl
      .replace(/{{vin}}/gi, encodeURIComponent(vin))
      .replace(/{{vehicle}}/gi, encodeURIComponent(vehicle))
      .replace(/{{year}}/gi, encodeURIComponent(year))
      .replace(/{{make}}/gi, encodeURIComponent(make))
      .replace(/{{model}}/gi, encodeURIComponent(model));
  };

  const handleGenerateQuote = async (order: WorkOrder) => {
    const ci = customerInfoFor(order.customer);
    const rate = order.laborRate ?? ci?.laborRate ?? 80;
    const markup = order.partMarkup ?? ci?.partMarkup ?? 25;
    const laborLines = parseLabor(order.labor);
    const partLines = parseParts(order.parts);
    const adjLines = parseAdjustments(order.adjustments);
    const laborHours = laborTotal(laborLines);
    const laborDollars = laborHours * rate;
    const partsSubtotal = partLines.reduce((s, p) => s + (p.cost ?? 0), 0);
    const partsWithMarkup = partsSubtotal * (1 + markup / 100);
    const adjustmentsTotal = adjLines.reduce((s, a) => s + a.cost, 0);
    const grandTotal = laborDollars + partsWithMarkup + adjustmentsTotal;

    const lineItems = JSON.stringify({ labor: laborLines, parts: partLines, adjustments: adjLines });

    const fields: Record<string, string> = {
      '/text': order.title || order.vehicle,
      Customer: order.customer,
      Vehicle: order.vehicle,
      Status: 'draft',
      Total: grandTotal.toString(),
      Labor: laborDollars.toString(),
      Parts: partsWithMarkup.toString(),
      'Labor Rate': rate.toString(),
      'Part Markup': markup.toString(),
      'Labor Hours': laborHours.toString(),
      'Line Items': lineItems,
      'Work Order': order.id,
      Date: new Date().toISOString(),
    };

    try {
      await createNode(PROJECTS.quotes, fields);
      const nodes = await getNodes(PROJECTS.quotes);
      const created = nodes.find((n) => getFieldValue(n, 'Work Order') === order.id);
      if (created) {
        toast.success('Quote generated');
        window.location.href = `/quote/${created.id}`;
      } else {
        toast.success('Quote created — find it in Quotes');
      }
    } catch (err) {
      toast.error(`Failed: ${(err as Error).message || 'unknown'}`);
    }
  };

  const sortValue = (o: WorkOrder, col: string): string | number => {
    switch (col) {
      case 'title': return (o.title || o.vehicle || '').toLowerCase();
      case 'customer': return (o.customer || '').toLowerCase();
      case 'vehicle': return (o.vehicle || '').toLowerCase();
      case 'age': {
        return o.dateCreated ? new Date(o.dateCreated).getTime() : 0;
      }
      case 'status': {
        const order = Object.keys(STATUS_MAP);
        return order.indexOf(o.status);
      }
      case 'target': {
        if (o.targetDate) return new Date(o.targetDate).getTime();
        return o.dateCreated ? 1e15 + new Date(o.dateCreated).getTime() : Number.MAX_SAFE_INTEGER;
      }
      case 'labor': return laborTotal(parseLabor(o.labor));
      case 'total': {
        const ci = customerInfoFor(o.customer);
        return Math.max(0, calcTotal(o, ci) - calcPayments(o));
      }
      default: return 0;
    }
  };

  const compareValues = (a: string | number, b: string | number): number => {
    if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b);
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  };

  const parseTargetTimestamp = (value: string): number | null => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const ts = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      return Number.isFinite(ts) ? ts : null;
    }
    const ts = new Date(trimmed).getTime();
    return Number.isFinite(ts) ? ts : null;
  };

  const parseCreatedTimestamp = (value: string): number => {
    const trimmed = value.trim();
    if (!trimmed) return Number.MAX_SAFE_INTEGER;
    const ts = new Date(trimmed).getTime();
    return Number.isFinite(ts) ? ts : Number.MAX_SAFE_INTEGER;
  };

  const compareTargetPriority = (a: WorkOrder, b: WorkOrder, direction: 'asc' | 'desc' = 'asc'): number => {
    const targetA = parseTargetTimestamp(a.targetDate);
    const targetB = parseTargetTimestamp(b.targetDate);
    const hasTargetA = targetA !== null;
    const hasTargetB = targetB !== null;

    // 1. Orders with a target date always come first, sorted by target date.
    if (hasTargetA !== hasTargetB) return hasTargetA ? -1 : 1;
    if (hasTargetA && hasTargetB && targetA !== targetB) {
      return direction === 'asc' ? targetA - targetB : targetB - targetA;
    }

    // 2. Then starred orders before non-starred orders (also breaks same-day target ties).
    if (a.starred !== b.starred) return a.starred ? -1 : 1;

    // 3. Within each group (stars, then non-stars), sort by creation date.
    const createdA = parseCreatedTimestamp(a.dateCreated);
    const createdB = parseCreatedTimestamp(b.dateCreated);
    if (createdA !== createdB) {
      return direction === 'asc' ? createdA - createdB : createdB - createdA;
    }

    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  };

  const searchQuery = search.toLowerCase();
  const screenOrders = orders.filter((o) => {
    if (showStarredOnly && !o.starred) return false;
    if (statusFilter.length > 0 && !statusFilter.includes(o.status)) return false;
    return (
      o.title.toLowerCase().includes(searchQuery) ||
      o.customer.toLowerCase().includes(searchQuery) ||
      o.vehicle.toLowerCase().includes(searchQuery)
    );
  });
  const customerOptions = Array.from(
    new Map(
      screenOrders
        .map((order) => normalizeCustomerName(order.customer))
        .filter(Boolean)
        .map((customer) => [customer.toLowerCase(), customer]),
    ).values(),
  ).sort((a, b) => a.localeCompare(b));

  const filtered = screenOrders
    .filter((o) => {
      if (customerFilter !== 'all' && normalizeCustomerName(o.customer).toLowerCase() !== customerFilter.toLowerCase()) return false;
      return true;
    })
    .sort((a, b) => {
      const col = sortColumn;
      if (!col || col === 'target') return compareTargetPriority(a, b, col ? sortDirection : 'asc');
      const va = sortValue(a, col);
      const vb = sortValue(b, col);
      const cmp = compareValues(va, vb);
      return sortDirection === 'asc' ? cmp : -cmp;
    });

  const quoteTotal = orders
    .filter((o) => o.status === 'quote_accepted')
    .reduce((sum, o) => {
      const cust = customerInfoFor(o.customer);
      return sum + calcTotal(o, cust);
    }, 0);

  const filteredTotalOwed = filtered.reduce((sum, o) => {
    const custInfo = customerInfoFor(o.customer);
    return sum + Math.max(0, calcTotal(o, custInfo) - calcPayments(o));
  }, 0);

  const filteredLaborHours = filtered.reduce((sum, o) => sum + laborTotal(parseLabor(o.labor)), 0);
  const openFilteredInvoice = () => {
    if (filtered.length === 0) {
      toast.error('No work orders match the current filters');
      return;
    }
    const params = new URLSearchParams({ orders: filtered.map((order) => order.id).join(',') });
    navigate(`/invoices?${params.toString()}`);
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight">Work Orders</h1>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-48 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Work Orders</h1>
          <p className="text-sm text-muted-foreground">
            {orders.length} order{orders.length !== 1 ? 's' : ''}
            {quoteTotal > 0 && (
              <span className="text-green-600"> &middot; ${quoteTotal.toLocaleString()} accepted</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <NewOrderDialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            vehicleList={vehicleList}
            vehicleCustomerMap={Object.fromEntries(Object.entries(vehicleInfoMap).map(([k, v]) => [k, v.customer]).filter(([, c]) => c))}
            vehicleInfoMap={vehicleInfoMap}
            onSaved={fetchData}
          />
          <Button variant="outline" onClick={openFilteredInvoice} disabled={filtered.length === 0}>
            <FileText className="mr-2 h-4 w-4" /> Invoice shown
          </Button>
        </div>

        {editing && (
          <EditOrderDialog
            order={editing}
            open={editOpen}
            onOpenChange={setEditOpen}
            vehicleList={vehicleList}
            vehicleCustomerMap={Object.fromEntries(Object.entries(vehicleInfoMap).map(([k, v]) => [k, v.customer]).filter(([, c]) => c))}
            vehicleInfoMap={vehicleInfoMap}
            customerInfoFor={customerInfoFor}
            onSaved={fetchData}
            statusMap={STATUS_MAP}
          />
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search work orders..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={resetFilters}
          disabled={isDefaultFilters}
          className="shrink-0"
        >
          <RotateCcw className="mr-2 h-4 w-4" />
          Filter Reset
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <select value={customerFilter} onChange={(event) => setCustomerFilter(event.target.value)} aria-label="Filter by customer" className="h-11 w-full rounded-full border-0 bg-muted px-3 text-xs shadow-sm focus:outline-none focus:ring-2 focus:ring-ring sm:w-56">
          <option value="all">All customers</option>
          {customerOptions.map((customer) => <option key={customer} value={customer}>{customer}</option>)}
        </select>
        <button
          type="button"
          onClick={() => setShowStarredOnly((current) => !current)}
          className={cn(
            'inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
            showStarredOnly ? 'bg-amber-500 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80',
          )}
          aria-pressed={showStarredOnly}
        >
          <Star className={cn('h-3.5 w-3.5', showStarredOnly && 'fill-current')} />
          {showStarredOnly ? 'Starred only' : 'All work orders'}
        </button>
        {Object.entries(STATUS_MAP).map(([k, v]) => {
          const isActive = statusFilter.includes(k);
          return (
            <button
              key={k}
              type="button"
              onClick={() => toggleStatusFilter(k)}
              className={cn(
                'inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80',
              )}
            >
              {v}
            </button>
          );
        })}
        {activeFilters > 0 && (
          <button
            type="button"
            onClick={clearFilters}
            className="ml-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            Clear
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Orders shown</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{filtered.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total owed</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">
            <DollarSign className="inline h-5 w-5" />{filteredTotalOwed.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total labor hrs</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{filteredLaborHours.toFixed(1)}</p>
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border border-border">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left text-xs font-medium text-muted-foreground">
                <SortHeader col="title" label="Title" {...{ sortColumn, sortDirection, setSort }} />
                <SortHeader col="customer" label="Vehicle / Customer" {...{ sortColumn, sortDirection, setSort }} />
                <SortHeader col="age" label="Age" {...{ sortColumn, sortDirection, setSort }} />
                <SortHeader col="status" label="Status" {...{ sortColumn, sortDirection, setSort }} />
                <SortHeader col="target" label="Target" {...{ sortColumn, sortDirection, setSort }} />
                <SortHeader col="labor" label="Labor Hrs" align="right" {...{ sortColumn, sortDirection, setSort }} />
                <SortHeader col="total" label="Owed" align="right" {...{ sortColumn, sortDirection, setSort }} />
                <th className="w-16 px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">
                    No work orders match your search
                  </td>
                </tr>
              ) : (
                filtered.map((o) => {
                  const custInfo = customerInfoFor(o.customer);
                  const total = calcTotal(o, custInfo);
                  const isExpanded = expandedIds.has(o.id);
                  const partLines = parseParts(o.parts);
                  const laborLines = parseLabor(o.labor);
                  const adjLinesDisplay = parseAdjustments(o.adjustments);
                  const totalLaborHrs = laborTotal(laborLines);
                  const rate = o.laborRate ?? custInfo?.laborRate ?? 80;
                  const laborCost = totalLaborHrs * rate;
                  const partsSum = partLines.reduce((s, p) => s + (p.cost ?? 0), 0);
                  const markup = o.partMarkup ?? custInfo?.partMarkup ?? 25;
                  const partsMarkedUp = partsSum * (1 + markup / 100);
                  const adjSum = adjLinesDisplay.reduce((s, a) => s + a.cost, 0);
                  const paymentsTotal = calcPayments(o);
                  const amountOwed = Math.max(0, total - paymentsTotal);
                  const ageStr = formatAge(o.dateCreated);
                  const displayVin = o.vin || vehicleInfoMap[o.vehicle]?.vin;
                  const displayPhone = custInfo?.phone;
                  const displayTitle = o.title || o.vehicle || '—';
                  const savedAttachments = safeParseWorkOrderAttachments(o.attachments);
                  const attachmentCount = savedAttachments?.length ?? 0;
                  const inspectionOverview = getWorkOrderInspectionOverview(parseWorkOrderInspections(o.inspections));
                  const completedInspections = (inspectionOverview.startDone ? 1 : 0) + (inspectionOverview.endDone ? 1 : 0);
                  const nextInspectionStage: InspectionStage =
                    inspectionOverview.startDone && !inspectionOverview.endDone ? 'end' : 'start';
                  return (
                    <>
                      <tr
                        key={o.id}
                        className="cursor-pointer bg-card hover:bg-muted/30 transition-colors"
                        onClick={() => toggleExpand(o.id)}
                      >
                        <td className="px-4 py-3 font-medium" onDoubleClick={(e) => { e.stopPropagation(); setEditingTitleId(o.id); setEditTitleValue(o.title || ''); }}>
                          {editingTitleId === o.id ? (
                            <Input
                              autoFocus
                              className="h-7 -mx-1.5 px-1.5 text-sm font-medium shadow-none focus-visible:ring-1"
                              value={editTitleValue}
                              onChange={(e) => setEditTitleValue(e.target.value)}
                              onBlur={() => handleTitleSave(o.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleTitleSave(o.id);
                                if (e.key === 'Escape') setEditingTitleId(null);
                              }}
                              onClick={(e) => e.stopPropagation()}
                            />
                          ) : (
                            displayTitle
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            to="/vehicles"
                            onClick={(e) => e.stopPropagation()}
                            className="font-medium text-primary hover:underline"
                          >
                            {o.vehicle || '—'}
                          </Link>
                          <div className="text-[11px] leading-tight text-muted-foreground">
                            {o.customer && <span>{o.customer}{displayPhone ? ` (${displayPhone})` : ''}</span>}
                            {displayVin && <span className="ml-1 font-mono">{displayVin}</span>}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{ageStr}</td>
                        <td className="px-4 py-3">
                          <Select
                            value={o.status}
                            onValueChange={(v) => {
                              handleStatusChange(o.id, v);
                            }}
                          >
                            <SelectTrigger
                              className={cn(
                                'h-7 gap-0 border-0 px-2.5 text-xs font-semibold shadow-none rounded-md',
                                statusColors[o.status] ?? 'bg-gray-100 text-gray-600',
                              )}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <SelectValue>{STATUS_MAP[o.status as keyof typeof STATUS_MAP] || o.status}</SelectValue>
                            </SelectTrigger>
                            <SelectContent onClick={(e) => e.stopPropagation()}>
                              {Object.entries(STATUS_MAP).map(([k, v]) => (
                                <SelectItem key={k} value={k}>{v}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-4 py-3">
                          <div className="min-w-[132px]">
                            <input
                              type="date"
                              value={o.targetDate ? new Date(o.targetDate).toISOString().slice(0, 10) : ''}
                              onChange={(e) => { e.stopPropagation(); handleTargetDateChange(o.id, e.target.value); }}
                              onClick={(e) => e.stopPropagation()}
                              className="h-7 w-full rounded border border-border bg-transparent px-2 text-xs tabular-nums shadow-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            />
                            {o.targetDate && (() => {
                              const target = getTargetDateDetails(o.targetDate);
                              if (!target) return null;
                              const remaining = target.daysUntil < 0
                                ? `${Math.abs(target.daysUntil)} ${Math.abs(target.daysUntil) === 1 ? 'day' : 'days'} overdue`
                                : `${target.daysUntil} ${target.daysUntil === 1 ? 'day' : 'days'} away`;
                              return <p className="mt-1 whitespace-nowrap text-[11px] font-medium text-muted-foreground">{target.label} · {remaining}</p>;
                            })()}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {(() => { const lt = laborTotal(parseLabor(o.labor)); return lt > 0 ? lt : '—'; })()}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {total > 0 ? (
                            <span className={cn('tabular-nums', amountOwed > 0 ? 'font-semibold' : 'text-muted-foreground')}>
                              <DollarSign className="inline h-3 w-3" />{amountOwed.toLocaleString()}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleStarToggle(o); }}
                              className={cn(
                                'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-amber-500',
                                o.starred && 'text-amber-500',
                              )}
                              aria-label={o.starred ? `Unstar ${displayTitle}` : `Star ${displayTitle}`}
                              title={o.starred ? 'Remove star' : 'Star work order'}
                            >
                              <Star className={cn('h-3.5 w-3.5', o.starred && 'fill-current')} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleCopyVin(o.id, displayVin); }}
                              className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                              aria-label={`Copy VIN for ${displayTitle}`}
                              title={displayVin ? 'Copy VIN' : 'No VIN available'}
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span>{copiedVinId === o.id ? 'Copied' : 'Copy VIN'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectionDialog({ orderId: o.id, stage: nextInspectionStage });
                              }}
                              className={cn(
                                'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] transition-colors',
                                inspectionOverview.totalFails > 0
                                  ? 'bg-rose-500/15 text-rose-700 hover:bg-rose-500/25 dark:text-rose-300'
                                  : completedInspections === 2
                                    ? 'bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
                                    : completedInspections === 1 || inspectionOverview.startStarted || inspectionOverview.endStarted
                                      ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
                                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                              )}
                              aria-label={`Start and end inspections for ${o.title}`}
                              title={
                                completedInspections === 2
                                  ? 'Start & End inspections signed off'
                                  : inspectionOverview.startDone
                                    ? 'Start signed off · End inspection pending'
                                    : inspectionOverview.endDone
                                      ? 'End signed off · Start inspection pending'
                                      : 'Open Start / End inspection forms'
                              }
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              <span className="tabular-nums font-medium">{completedInspections}/2</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFilesDialogOrderId(o.id);
                              }}
                              className={cn(
                                'inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] transition-colors',
                                attachmentCount > 0
                                  ? 'bg-primary/10 text-primary hover:bg-primary/20'
                                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                              )}
                              aria-label={`Manage files for ${o.title}`}
                              title={attachmentCount > 0 ? `${attachmentCount} file${attachmentCount === 1 ? '' : 's'} attached` : 'Upload or manage files'}
                            >
                              <Paperclip className="h-3.5 w-3.5" />
                              {attachmentCount > 0 && <span className="tabular-nums font-medium">{attachmentCount}</span>}
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleGenerateQuote(o).catch((err) => {
                                  console.error('handleGenerateQuote failed:', err);
                                  toast.error('Quote generation failed — check console');
                                });
                              }}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground active:scale-95"
                              aria-label="Generate quote"
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </button>
                            {proDemandUrl && (
                              <a
                                href={buildProDemandUrl(o)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-accent transition-colors"
                                aria-label="Open in ProDemand"
                                title="Open in ProDemand"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                                <button
                                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                  aria-label="Generate task"
                                >
                                  {taskLoading?.startsWith(o.id) ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <ListChecks className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()} className="w-44">
                                {taskTypeOptions.map((tt) => (
                                  <DropdownMenuItem key={tt} onClick={() => handleGenerateTask(o, tt)}>
                                    {tt}
                                  </DropdownMenuItem>
                                ))}
                                <Separator />
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); navigate(`/invoices?orders=${encodeURIComponent(o.id)}`); }}>
                                  <FileText className="mr-2 h-3.5 w-3.5" />
                                  Create invoice
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setInspectionDialog({ orderId: o.id, stage: nextInspectionStage }); }}>
                                  <ClipboardCheck className="mr-2 h-3.5 w-3.5" />
                                  Start / End Inspections
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setFilesDialogOrderId(o.id); }}>
                                  <Paperclip className="mr-2 h-3.5 w-3.5" />
                                  Manage files
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleDuplicate(o); }}>
                                  <Copy className="mr-2 h-3.5 w-3.5" />
                                  Duplicate
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                            <button
                              onClick={(e) => { e.stopPropagation(); openEdit(o); }}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              aria-label={`Edit ${o.title}`}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={8} className="border-t border-border bg-muted/20 px-4 py-3">
                            <div className="text-xs space-y-3">
                              {o.description && (
                                <p className="whitespace-pre-wrap text-muted-foreground">
                                  <span className="font-medium text-foreground">Description:</span> {o.description}
                                </p>
                              )}
                              <WorkOrderInspectionStrip
                                order={{
                                  id: o.id,
                                  title: o.title,
                                  customer: o.customer,
                                  vehicle: o.vehicle,
                                  vin: displayVin ?? '',
                                  inspectionsRaw: o.inspections,
                                  attachmentsRaw: o.attachments,
                                }}
                                onOpenStage={(stage) => setInspectionDialog({ orderId: o.id, stage })}
                              />
                              <WorkOrderFileManager
                                workOrderId={o.id}
                                workOrderLabel={[o.title, o.customer, o.vehicle].filter(Boolean).join(' · ')}
                                attachmentsRaw={o.attachments}
                                onAttachmentsUpdated={(nextRaw) => handleAttachmentsUpdated(o.id, nextRaw)}
                                isMediaReferencedElsewhere={isMediaReferencedElsewhere}
                              />
                              {(o.laborRate !== null || o.partMarkup !== null) && (
                                <div className="flex flex-wrap gap-2 text-xs">
                                  {o.laborRate !== null && (
                                    <span className="rounded bg-accent/10 px-2 py-0.5 text-accent">${o.laborRate}/hr</span>
                                  )}
                                  {o.partMarkup !== null && (
                                    <span className="rounded bg-accent/10 px-2 py-0.5 text-accent">+{o.partMarkup}% markup</span>
                                  )}
                                </div>
                              )}
                              {laborLines.length > 0 && (
                                <div>
                                  <p className="mb-1.5 font-medium text-foreground">Labor</p>
                                  <div className="overflow-hidden rounded-md border border-border">
                                    <table className="w-full text-left text-xs">
                                      <thead>
                                        <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                                          <th className="px-3 py-1.5 font-normal">Description</th>
                                          <th className="w-16 px-3 py-1.5 text-right font-normal tabular-nums">Hours</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border">
                                        {laborLines.map((l, i) => (
                                          <tr key={i}>
                                            <td className="px-3 py-1.5 text-muted-foreground">{l.desc}</td>
                                            <td className="px-3 py-1.5 text-right tabular-nums">{l.hours}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                  <div className="mt-1.5 flex justify-between text-xs">
                                    <span>Total hours</span>
                                    <span className="tabular-nums">{totalLaborHrs}</span>
                                  </div>
                                  {rate > 0 && laborCost > 0 && (
                                    <div className="flex justify-between text-xs mt-0.5">
                                      <span>Labor cost</span>
                                      <span className="tabular-nums font-semibold">${laborCost.toLocaleString()}</span>
                                    </div>
                                  )}
                                </div>
                              )}
                              {partLines.length > 0 && (
                                <div>
                                  <p className="mb-1.5 font-medium text-foreground">Parts</p>
                                  <div className="overflow-hidden rounded-md border border-border">
                                    <table className="w-full text-left text-xs">
                                      <thead>
                                        <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                                          <th className="px-3 py-1.5 font-normal">Desc</th>
                                          <th className="px-3 py-1.5 font-normal">PN</th>
                                          <th className="w-16 px-3 py-1.5 text-right font-normal tabular-nums">Cost</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border">
                                        {partLines.map((p, i) => (
                                          <tr key={i}>
                                            <td className="px-3 py-1.5 text-muted-foreground">{p.desc}</td>
                                            <td className="px-3 py-1.5 font-mono">{p.pn}</td>
                                            <td className="px-3 py-1.5 text-right tabular-nums">{p.cost == null ? 'Not set' : `$${p.cost.toFixed(2)}`}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                  <div className="mt-1.5 flex justify-between text-xs">
                                    <span>Parts subtotal</span>
                                    <span className="tabular-nums">${partsSum.toFixed(2)}</span>
                                  </div>
                                  {markup > 0 && (
                                    <div className="flex justify-between text-xs text-muted-foreground">
                                      <span>Markup (+{markup}%)</span>
                                      <span className="tabular-nums">${partsMarkedUp.toFixed(2)}</span>
                                    </div>
                                  )}
                                </div>
                              )}
                              {adjLinesDisplay.length > 0 && (
                                <div>
                                  <p className="mb-1.5 font-medium text-foreground">Adjustments</p>
                                  <div className="overflow-hidden rounded-md border border-border">
                                    <table className="w-full text-left text-xs">
                                      <thead>
                                        <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                                          <th className="px-3 py-1.5 font-normal">Description</th>
                                          <th className="w-20 px-3 py-1.5 text-right font-normal tabular-nums">Cost</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border">
                                        {adjLinesDisplay.map((a, i) => (
                                          <tr key={i}>
                                            <td className="px-3 py-1.5 text-muted-foreground">{a.desc}</td>
                                            <td className="px-3 py-1.5 text-right tabular-nums">${a.cost.toFixed(2)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                  <div className="mt-1.5 flex justify-between text-xs">
                                    <span>Adjustments subtotal</span>
                                    <span className="tabular-nums">${adjSum.toFixed(2)}</span>
                                  </div>
                                </div>
                              )}
                              {paymentsTotal > 0 && (
                                <div>
                                  <p className="mb-1.5 font-medium text-foreground">Payments</p>
                                  <div className="overflow-hidden rounded-md border border-border">
                                    <table className="w-full text-left text-xs">
                                      <thead>
                                        <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                                          <th className="px-3 py-1.5 font-normal">Description</th>
                                          <th className="w-20 px-3 py-1.5 text-right font-normal tabular-nums">Amount</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border">
                                        {parsePayments(o.payments).map((p, i) => (
                                          <tr key={i}>
                                            <td className="px-3 py-1.5 text-muted-foreground">{p.desc}</td>
                                            <td className="px-3 py-1.5 text-right tabular-nums">${p.amount.toFixed(2)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                  <div className="mt-1.5 flex justify-between text-xs">
                                    <span>Payments received</span>
                                    <span className="tabular-nums">${paymentsTotal.toFixed(2)}</span>
                                  </div>
                                </div>
                              )}
                              {total > 0 && (
                                <div className="flex justify-between border-t border-border pt-1.5 font-semibold text-foreground">
                                  <span>Amount Owed</span>
                                  <span className="tabular-nums">${amountOwed.toLocaleString()}</span>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {(() => {
        const activeInspectionOrder = inspectionDialog
          ? orders.find((item) => item.id === inspectionDialog.orderId) ?? null
          : null;
        return (
          <WorkOrderInspectionDialog
            order={
              activeInspectionOrder
                ? {
                    id: activeInspectionOrder.id,
                    title: activeInspectionOrder.title,
                    customer: activeInspectionOrder.customer,
                    vehicle: activeInspectionOrder.vehicle,
                    vin: activeInspectionOrder.vin || vehicleInfoMap[activeInspectionOrder.vehicle]?.vin || '',
                    inspectionsRaw: activeInspectionOrder.inspections,
                    attachmentsRaw: activeInspectionOrder.attachments,
                  }
                : null
            }
            initialStage={inspectionDialog?.stage ?? 'start'}
            open={Boolean(activeInspectionOrder)}
            onOpenChange={(open) => {
              if (!open) setInspectionDialog(null);
            }}
            onInspectionsSaved={handleInspectionsUpdated}
            onAttachmentsSaved={handleAttachmentsUpdated}
          />
        );
      })()}
      {(() => {
        const activeFilesOrder = filesDialogOrderId
          ? orders.find((item) => item.id === filesDialogOrderId) ?? null
          : null;
        return (
          <Dialog
            open={Boolean(activeFilesOrder)}
            onOpenChange={(open) => {
              if (!open) setFilesDialogOrderId(null);
            }}
          >
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>
                  Work Order Files — {activeFilesOrder?.title || activeFilesOrder?.vehicle || 'Work Order'}
                </DialogTitle>
              </DialogHeader>
              {activeFilesOrder && (
                <WorkOrderFileManager
                  workOrderId={activeFilesOrder.id}
                  workOrderLabel={[activeFilesOrder.title, activeFilesOrder.customer, activeFilesOrder.vehicle].filter(Boolean).join(' · ')}
                  attachmentsRaw={activeFilesOrder.attachments}
                  onAttachmentsUpdated={(nextRaw) => handleAttachmentsUpdated(activeFilesOrder.id, nextRaw)}
                  isMediaReferencedElsewhere={isMediaReferencedElsewhere}
                />
              )}
            </DialogContent>
          </Dialog>
        );
      })()}
    </div>
  );
}
