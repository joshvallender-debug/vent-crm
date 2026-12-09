import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Download, FileText, RefreshCw } from 'lucide-react';
import { getFieldNumber, getFieldValue, getNodes, getTitle, type GenesisNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { DEFAULT_STATUSES, useSettingsStore } from '@/stores/settings';

interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  email: string;
  laborRate: number | null;
  partMarkup: number | null;
}

interface WorkOrderRecord {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  status: string;
  labor: string;
  parts: string;
  adjustments: string;
  payments: string;
  laborRate: number | null;
  partMarkup: number | null;
}

interface CostLine {
  desc?: string;
  pn?: string;
  cost?: number;
  hours?: number;
  amount?: number;
}

const normalize = (value: string) => value.trim().toLowerCase();
const normalizeCustomerName = (value: string) => value
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
  .replace(/\s+\(\s*\+?[\d\s().-]{7,}\s*\)\s*$/, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

function parseLines<T extends CostLine>(raw: string): T[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readWorkOrder(row: GenesisNode): WorkOrderRecord {
  return {
    id: row.id,
    title: getTitle(row, 'Work Order', 'Title') ?? 'Untitled work order',
    customer: getFieldValue(row, 'Customer') ?? '',
    vehicle: getFieldValue(row, 'Vehicle') ?? '',
    status: normalize(getFieldValue(row, '/attributes/@wostatus') ?? getFieldValue(row, 'Status') ?? '').replace(/\s+/g, '_'),
    labor: getFieldValue(row, 'Labor') ?? '',
    parts: getFieldValue(row, 'Parts') ?? '',
    adjustments: getFieldValue(row, 'Adjustments') ?? '',
    payments: getFieldValue(row, 'Payments') ?? '',
    laborRate: getFieldNumber(row, 'Labor Rate'),
    partMarkup: getFieldNumber(row, 'Part Markup'),
  };
}

function calculateOrder(order: WorkOrderRecord, customer: CustomerRecord) {
  const laborRate = order.laborRate ?? customer.laborRate ?? 80;
  const markup = order.partMarkup ?? customer.partMarkup ?? 25;
  const laborLines = parseLines<{ desc?: string; hours?: number }>(order.labor);
  const partLines = parseLines<{ desc?: string; pn?: string; cost?: number }>(order.parts);
  const adjustmentLines = parseLines<{ desc?: string; cost?: number }>(order.adjustments);
  const paymentLines = parseLines<{ desc?: string; amount?: number }>(order.payments);
  const labor = laborLines.reduce((sum, line) => sum + (Number(line.hours) || 0), 0) * laborRate;
  const parts = partLines.reduce((sum, line) => sum + (Number(line.cost) || 0), 0) * (1 + markup / 100);
  const adjustments = adjustmentLines.reduce((sum, line) => sum + (Number(line.cost) || 0), 0);
  const recordedPayments = paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
  const total = labor + parts + adjustments;
  const recordedBalance = Math.max(0, total - recordedPayments);
  const completedCredit = order.status === 'completed' && recordedBalance > 0 ? recordedBalance : 0;
  const paid = recordedPayments + completedCredit;
  return { laborRate, markup, labor, parts, adjustments, recordedPayments, completedCredit, paid, total, balance: Math.max(0, total - paid), laborLines, partLines, adjustmentLines };
}

const money = (value: number) => `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${value}T12:00:00`));

function invoiceStatus(calculation: { total: number; paid: number; balance: number }): string {
  if (calculation.total <= 0) return 'no-charge';
  if (calculation.balance <= 0) return 'paid';
  if (calculation.paid > 0) return 'partially-paid';
  return 'outstanding';
}

const invoiceStatusLabel: Record<string, string> = {
  all: 'All invoice statuses',
  outstanding: 'Outstanding',
  'partially-paid': 'Partially paid',
  paid: 'Paid',
  'no-charge': 'No charge',
};

export default function CustomerInvoice() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const [dueDate, setDueDate] = useState(today);
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('all');
  const [workOrderStatusFilter, setWorkOrderStatusFilter] = useState<string[]>([]);
  const selectedCustomerId = searchParams.get('customer') ?? '';
  const { settings: appSettings, fetch: fetchSettings } = useSettingsStore();
  const statusDefs = appSettings?.statuses?.length ? appSettings.statuses : DEFAULT_STATUSES;
  const statusMap = useMemo(() => Object.fromEntries(statusDefs.map((status) => [status.key, status.label])), [statusDefs]);
  const statusReverse = useMemo(() => Object.fromEntries(statusDefs.map((status) => [normalize(status.label), status.key])), [statusDefs]);
  const scopedOrderIds = useMemo(() => new Set((searchParams.get('orders') ?? '').split(',').map((id) => id.trim()).filter(Boolean)), [searchParams]);
  const hasScopedOrders = scopedOrderIds.size > 0;

  const loadInvoice = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [customerRows, workOrderRows] = await Promise.all([getNodes(PROJECTS.customers), getNodes(PROJECTS.workOrders)]);
      const nextCustomers = customerRows.map((row) => ({
        id: row.id,
        name: getTitle(row, 'Name', 'Customer', 'Title') ?? 'Unnamed customer',
        phone: getFieldValue(row, 'Phone') ?? '',
        email: getFieldValue(row, 'Email') ?? '',
        laborRate: getFieldNumber(row, 'Labor Rate'),
        partMarkup: getFieldNumber(row, 'Part Markup'),
      }));
      setCustomers(nextCustomers);
      setWorkOrders(workOrderRows.map(readWorkOrder));
      if (!selectedCustomerId && nextCustomers[0]) setSearchParams({ customer: nextCustomers[0].id }, { replace: true });
    } catch {
      setError('We could not load the invoice preview. Try refreshing the page.');
    } finally {
      setLoading(false);
    }
  }, [selectedCustomerId, setSearchParams]);

  useEffect(() => { void loadInvoice(); }, [loadInvoice]);

  const previousStatusMapRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const keys = Object.keys(statusMap);
    const previousKeys = Object.keys(previousStatusMapRef.current);
    const newKeys = keys.filter((key) => !previousKeys.includes(key) && key !== 'completed' && key !== 'cancelled' && key !== 'awaiting_payment');
    if (newKeys.length > 0) {
      setWorkOrderStatusFilter((current) => [...current.filter((key) => keys.includes(key)), ...newKeys]);
    }
    previousStatusMapRef.current = statusMap;
  }, [statusMap]);

  useEffect(() => { fetchSettings(); }, [fetchSettings]);

  const toggleWorkOrderStatus = (status: string) => {
    setWorkOrderStatusFilter((current) => {
      const next = new Set(current);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return [...next];
    });
  };

  const selectedCustomer = customers.find((customer) => customer.id === selectedCustomerId) ?? customers[0];
  const orderCalculations = useMemo(() => {
    const customerForOrder = (order: WorkOrderRecord) => {
      const target = normalizeCustomerName(order.customer);
      return customers.find((customer) => normalizeCustomerName(customer.name) === target) ?? selectedCustomer;
    };
    const sourceOrders = hasScopedOrders
      ? workOrders.filter((order) => scopedOrderIds.has(order.id))
      : selectedCustomer
        ? workOrders.filter((order) => normalizeCustomerName(order.customer) === normalizeCustomerName(selectedCustomer.name))
        : [];
    return sourceOrders
      .filter((order) => workOrderStatusFilter.length === 0 || workOrderStatusFilter.includes(statusReverse[order.status] ?? order.status))
      .map((order) => {
        const customer = customerForOrder(order);
        return customer ? { order, calculation: calculateOrder(order, customer) } : null;
      })
      .filter((item): item is { order: WorkOrderRecord; calculation: ReturnType<typeof calculateOrder> } => item !== null)
      .filter(({ calculation }) => invoiceStatusFilter === 'all' || invoiceStatus(calculation) === invoiceStatusFilter);
  }, [customers, hasScopedOrders, invoiceStatusFilter, scopedOrderIds, selectedCustomer, statusReverse, workOrders, workOrderStatusFilter]);

  const totals = orderCalculations.reduce((sum, item) => ({
    subtotal: sum.subtotal + item.calculation.total,
    paid: sum.paid + item.calculation.paid,
    recordedPayments: sum.recordedPayments + item.calculation.recordedPayments,
    completedCredit: sum.completedCredit + item.calculation.completedCredit,
    balance: sum.balance + item.calculation.balance,
  }), { subtotal: 0, paid: 0, recordedPayments: 0, completedCredit: 0, balance: 0 });
  const invoiceNumber = selectedCustomer ? `INV-${today.replace(/-/g, '')}-${selectedCustomer.id.slice(0, 6).toUpperCase()}` : 'INV-PREVIEW';

  const invoiceGroups = orderCalculations.map(({ order, calculation }) => ({
    order,
    labor: calculation.labor,
    parts: calculation.parts,
    laborRate: calculation.laborRate,
    markup: calculation.markup,
    laborLines: calculation.laborLines,
    partLines: calculation.partLines,
    completedCredit: calculation.completedCredit,
  }));
  const copyText = useMemo(() => {
    const partsTotal = invoiceGroups.reduce((sum, group) => sum + group.parts, 0);
    const laborTotal = invoiceGroups.reduce((sum, group) => sum + group.labor, 0);
    const blocks = [`${selectedCustomer?.name ?? 'Customer'}, ${invoiceNumber}, Due ${dateLabel(dueDate)}`];
    invoiceGroups.forEach(({ order, labor, parts, laborRate, markup, laborLines, partLines }) => {
      const partDetails = partLines.map((line) => `${line.desc || line.pn || 'Part'} ${money((Number(line.cost) || 0) * (1 + markup / 100))}`).join(', ') || money(parts);
      const laborDetails = laborLines.map((line) => `${line.desc || 'Labor'} ${money((Number(line.hours) || 0) * laborRate)}`).join(', ') || money(labor);
      blocks.push(`${order.title}${order.vehicle ? ` (${order.vehicle})` : ''}, P ${partDetails}, L ${laborDetails}, T ${money(parts + labor)}`);
    });
    blocks.push(`TOTAL P ${money(partsTotal)}, L ${money(laborTotal)}, T ${money(totals.subtotal)}, PAID ${money(totals.paid)}${totals.completedCredit > 0 ? ` (incl completed WOs ${money(totals.completedCredit)})` : ''}, DUE ${money(totals.balance)}`);
    return blocks.join(' | ');
  }, [dueDate, invoiceGroups, invoiceNumber, selectedCustomer?.name, totals]);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyInvoiceText = async () => {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopyStatus('copied');
      window.setTimeout(() => setCopyStatus('idle'), 1800);
    } catch {
      setCopyStatus('error');
    }
  };

  if (loading) return <div className="mx-auto max-w-5xl space-y-6"><div className="h-24 animate-pulse rounded-2xl bg-muted" /><div className="h-[680px] animate-pulse rounded-2xl bg-muted" /></div>;

  return <div className="mx-auto max-w-5xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <Link to="/balances" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Back to balances</Link>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void loadInvoice()}><RefreshCw className="mr-2 h-4 w-4" /> Refresh</Button><Button variant="outline" onClick={() => void copyInvoiceText()}>{copyStatus === 'copied' ? 'Copied' : 'Copy text message'}</Button><Button onClick={() => window.print()}><Download className="mr-2 h-4 w-4" /> Print / save PDF</Button></div>
    </div>
    <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row sm:items-end sm:justify-between print:hidden">
      <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Invoice preview</p><h1 className="mt-2 text-2xl font-bold tracking-tight">Outstanding balance invoice</h1><p className="mt-1 text-sm text-muted-foreground">Generated from the selected work orders. Completed work is treated as paid in this invoice; recorded payments remain unchanged.</p></div>
      <div className="grid w-full gap-3 sm:max-w-xl sm:grid-cols-3"><div className={hasScopedOrders ? 'hidden' : ''}><label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-customer">Customer</label><select id="invoice-customer" value={selectedCustomer?.id ?? ''} onChange={(event) => setSearchParams({ customer: event.target.value })} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"><option value="">Choose a customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></div><div><label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-status">Invoice status</label><select id="invoice-status" value={invoiceStatusFilter} onChange={(event) => setInvoiceStatusFilter(event.target.value)} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring">{Object.entries(invoiceStatusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div><div><label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-due">Due date</label><div className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input id="invoice-due" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className="h-11 pl-9" /></div></div></div>
      <div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Work order status</p><div className="flex flex-wrap items-center gap-1.5">{Object.entries(statusMap).map(([key, label]) => { const isActive = workOrderStatusFilter.includes(key); return <button key={key} type="button" onClick={() => toggleWorkOrderStatus(key)} aria-pressed={isActive} className={cn('inline-flex min-h-11 items-center rounded-full px-3 py-1 text-xs font-medium transition-colors', isActive ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80')}>{label}</button>; })}<button type="button" onClick={() => setWorkOrderStatusFilter([])} className="min-h-11 px-2 text-xs text-muted-foreground transition-colors hover:text-foreground">Clear</button></div></div>
    </div>
    {error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive print:hidden">{error}</div>}
    {copyStatus === 'error' && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive print:hidden">Copying was blocked by the browser. Try the copy button again.</div>}
    {!selectedCustomer ? <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-16 text-center"><FileText className="mx-auto h-9 w-9 text-muted-foreground" /><p className="mt-3 font-semibold">No customers yet</p><p className="mt-1 text-sm text-muted-foreground">Add a customer before generating an invoice.</p></div> : <article className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-10 print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <header className="flex flex-col gap-8 border-b-2 border-foreground/10 pb-8 sm:flex-row sm:items-start sm:justify-between"><div><div className="flex items-center gap-3"><div className="rounded-xl bg-primary/10 p-3 text-primary"><FileText className="h-7 w-7" /></div><div><p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">vEnt Auto</p><h2 className="text-3xl font-bold tracking-tight">INVOICE</h2></div></div><p className="mt-5 max-w-md text-sm text-muted-foreground">Completed work orders are shown as paid. Any remaining invoice balance is due by the date shown below. Please reference the invoice number with your payment.</p></div><dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-2 text-right text-sm"><dt className="text-muted-foreground">Invoice #</dt><dd className="font-semibold tabular-nums">{invoiceNumber}</dd><dt className="text-muted-foreground">Issued</dt><dd>{dateLabel(today)}</dd><dt className="text-muted-foreground">Due</dt><dd className="font-semibold">{dateLabel(dueDate)}</dd></dl></header>
      <section className="grid gap-8 border-b border-border py-8 sm:grid-cols-2"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Bill to</p><h3 className="mt-2 text-xl font-semibold">{selectedCustomer.name}</h3><p className="mt-1 text-sm text-muted-foreground">{selectedCustomer.phone || 'Phone not recorded'}</p><p className="text-sm text-muted-foreground">{selectedCustomer.email || 'Email not recorded'}</p></div><div className="sm:text-right"><p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Amount due</p><p className="mt-2 text-4xl font-bold tabular-nums text-amber-600 dark:text-amber-400">{money(totals.balance)}</p><p className="mt-1 text-sm text-muted-foreground">{orderCalculations.length} work order{orderCalculations.length === 1 ? '' : 's'} included</p></div></section>
      {orderCalculations.length === 0 ? <div className="border-b border-border py-12 text-center"><p className="font-semibold">No work orders match this invoice view</p><p className="mt-1 text-sm text-muted-foreground">Try another invoice status or adjust the Work Orders filters.</p></div> : <section className="space-y-6 py-8">{invoiceGroups.map(({ order, completedCredit, laborRate, markup, laborLines, partLines }) => <div key={order.id} className="overflow-hidden rounded-xl border border-border"><div className="flex items-start justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3"><div><p className="font-semibold">{order.title}</p>{order.vehicle && <p className="mt-1 text-xs text-muted-foreground">{order.vehicle}</p>}</div>{completedCredit > 0 && <span className="shrink-0 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">Paid · completed</span>}</div>{(laborLines.length > 0 || partLines.length > 0) && <table className="w-full text-left text-sm"><tbody className="divide-y divide-border">{laborLines.length > 0 && <tr><td colSpan={2} className="bg-muted/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Labor</td></tr>}{laborLines.map((line, index) => <tr key={`labor-${index}`}><td className="px-4 py-3 font-medium">{line.desc || 'Labor'}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money((Number(line.hours) || 0) * laborRate)}</td></tr>)}{partLines.length > 0 && <tr><td colSpan={2} className="bg-muted/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Parts</td></tr>}{partLines.map((line, index) => <tr key={`part-${index}`}><td className="px-4 py-3 font-medium">{line.desc || line.pn || 'Part'}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money((Number(line.cost) || 0) * (1 + markup / 100))}</td></tr>)}</tbody></table>}</div>)}</section>}
      <section className="ml-auto max-w-sm border-t border-border pt-5"><div className="flex justify-between py-1 text-sm"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums">{money(totals.subtotal)}</span></div><div className="flex justify-between py-1 text-sm"><span className="text-muted-foreground">Payments recorded</span><span className="tabular-nums text-emerald-600 dark:text-emerald-400">− {money(totals.paid)}</span></div><div className="mt-3 flex justify-between border-t-2 border-foreground/10 pt-3 text-lg font-bold"><span>Balance due</span><span className="tabular-nums text-amber-600 dark:text-amber-400">{money(totals.balance)}</span></div></section>
      <footer className="mt-12 border-t border-border pt-5 text-xs leading-5 text-muted-foreground"><p>Thank you for choosing vEnt Auto. Completed work orders are treated as paid in this invoice; recorded payment entries remain unchanged. This preview reflects live work-order data at the time it was generated.</p><p className="mt-2 print:hidden">Use your browser's print dialog to save this invoice as a PDF or send it to a printer.</p></footer>
    </article>}
  </div>;
}
