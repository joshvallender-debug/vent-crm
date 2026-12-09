import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Car, Download, FileText, RefreshCw } from 'lucide-react';
import { getFieldNumber, getFieldValue, getNodes, getTitle, type GenesisNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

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
  cost?: number;
  hours?: number;
  amount?: number;
}

const normalize = (value: string) => value.trim().toLowerCase();
const normalizeCustomerName = (value: string) => value
  .replace(/\s+\(\s*\+?[\d\s().-]{7,}\s*\)\s*$/, '')
  .replace(/\s+/g, ' ')
  .trim();

function parseLines<T extends CostLine>(raw: string): T[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function calcOrder(order: WorkOrderRecord, customer?: CustomerRecord) {
  const laborRate = order.laborRate ?? customer?.laborRate ?? 80;
  const markup = order.partMarkup ?? customer?.partMarkup ?? 25;
  const labor = parseLines<{ hours?: number }>(order.labor).reduce((sum, line) => sum + (Number(line.hours) || 0), 0) * laborRate;
  const parts = parseLines<{ cost?: number }>(order.parts).reduce((sum, line) => sum + (Number(line.cost) || 0), 0) * (1 + markup / 100);
  const adjustments = parseLines<{ cost?: number }>(order.adjustments).reduce((sum, line) => sum + (Number(line.cost) || 0), 0);
  const paid = parseLines<{ amount?: number }>(order.payments).reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
  return { labor, parts, adjustments, paid, total: labor + parts + adjustments, balance: Math.max(0, labor + parts + adjustments - paid), laborRate, markup };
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

const money = (value: number) => `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CustomerBalanceReport() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const selectedCustomerId = searchParams.get('customer') ?? '';

  const loadReport = useCallback(async () => {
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
      setError('We could not load the balance report. Try refreshing the report.');
    } finally {
      setLoading(false);
    }
  }, [selectedCustomerId, setSearchParams]);

  useEffect(() => { void loadReport(); }, [loadReport]);

  const selectedCustomer = customers.find((customer) => customer.id === selectedCustomerId) ?? customers[0];
  const customerOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    const target = normalizeCustomerName(selectedCustomer.name);
    return workOrders
      .filter((order) => normalizeCustomerName(order.customer) === target)
      .filter((order) => order.status !== 'cancelled')
      .map((order) => ({ order, calculation: calcOrder(order, selectedCustomer) }));
  }, [selectedCustomer, workOrders]);
  const totals = customerOrders.reduce((summary, item) => ({
    labor: summary.labor + item.calculation.labor,
    parts: summary.parts + item.calculation.parts,
    adjustments: summary.adjustments + item.calculation.adjustments,
    paid: summary.paid + item.calculation.paid,
    total: summary.total + item.calculation.total,
    balance: summary.balance + item.calculation.balance,
  }), { labor: 0, parts: 0, adjustments: 0, paid: 0, total: 0, balance: 0 });
  const reportDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date());

  if (loading) return <div className="space-y-6"><div className="h-28 animate-pulse rounded-2xl bg-muted" /><div className="grid gap-4 sm:grid-cols-3"><div className="h-28 animate-pulse rounded-xl bg-muted" /><div className="h-28 animate-pulse rounded-xl bg-muted" /><div className="h-28 animate-pulse rounded-xl bg-muted" /></div><div className="h-80 animate-pulse rounded-xl bg-muted" /></div>;

  return <div className="mx-auto max-w-6xl space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link to="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Back to dashboard</Link>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void loadReport()}><RefreshCw className="mr-2 h-4 w-4" /> Refresh</Button>{selectedCustomer && <Button variant="outline" asChild><Link to={`/invoices?customer=${selectedCustomer.id}`}><FileText className="mr-2 h-4 w-4" /> Create invoice</Link></Button>}<Button variant="outline" onClick={() => window.print()}><Download className="mr-2 h-4 w-4" /> Print / save PDF</Button></div>
    </div>
    <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8 print:border-0 print:shadow-none">
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between"><div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">Customer balance report</p><h1 className="text-3xl font-bold tracking-tight">Balance owed</h1><p className="mt-2 text-sm text-muted-foreground">A live statement using the same labor, parts, adjustments, and payment formula as Work Orders.</p></div><div className="w-full md:max-w-xs print:hidden"><label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="customer-report">Customer</label><Select value={selectedCustomer?.id ?? ''} onValueChange={(value) => setSearchParams({ customer: value })}><SelectTrigger id="customer-report" className="h-11"><SelectValue placeholder="Choose a customer" /></SelectTrigger><SelectContent>{customers.map((customer) => <SelectItem key={customer.id} value={customer.id}>{customer.name}</SelectItem>)}</SelectContent></Select></div></div>
      {error && <div className="mt-5 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}
      {!selectedCustomer ? <div className="mt-8 rounded-xl border border-dashed border-border px-5 py-14 text-center"><FileText className="mx-auto h-8 w-8 text-muted-foreground" /><p className="mt-3 font-semibold">No customers yet</p><p className="mt-1 text-sm text-muted-foreground">Add a customer before creating a balance report.</p></div> : <>
        <div className="mt-8 flex flex-col gap-2 border-t border-border pt-5 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-xl font-semibold">{selectedCustomer.name}</h2><p className="text-sm text-muted-foreground">{selectedCustomer.phone || selectedCustomer.email || 'Customer contact details not recorded'}</p></div><p className="text-xs text-muted-foreground">Prepared {reportDate}</p></div>
        <div className="mt-6 grid gap-4 sm:grid-cols-3"><SummaryCard label="Total billed" value={money(totals.total)} tone="neutral" /><SummaryCard label="Payments received" value={money(totals.paid)} tone="positive" /><SummaryCard label="Balance owed" value={money(totals.balance)} tone="warning" /></div>
      </>}
    </section>
    {selectedCustomer && <section className="rounded-xl border border-border bg-card"><div className="flex items-center justify-between border-b border-border p-5"><div><h2 className="font-semibold">Work order detail</h2><p className="mt-1 text-xs text-muted-foreground">{customerOrders.length} work order{customerOrders.length === 1 ? '' : 's'} included, cancelled orders excluded.</p></div><span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{money(totals.balance)} owed</span></div>{customerOrders.length === 0 ? <div className="px-5 py-14 text-center"><FileText className="mx-auto h-8 w-8 text-muted-foreground" /><p className="mt-3 font-semibold">No work orders for this customer</p><p className="mt-1 text-sm text-muted-foreground">New work orders will appear here automatically.</p></div> : <div className="divide-y divide-border">{customerOrders.map(({ order, calculation }) => <article key={order.id} className="p-5"><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0"><h3 className="truncate font-semibold">{order.title}</h3><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Car className="h-3 w-3" />{order.vehicle || 'Vehicle not recorded'}</span><span>{statusLabel(order.status || 'open')}</span></div></div><p className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">{money(calculation.balance)}</p></div><div className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5"><Detail label="Labor" value={money(calculation.labor)} /><Detail label="Parts" value={money(calculation.parts)} /><Detail label="Adjustments" value={money(calculation.adjustments)} /><Detail label="Paid" value={money(calculation.paid)} /><Detail label="Pricing" value={`${money(calculation.laborRate)}/hr · ${calculation.markup}% markup`} /></div></article>)}</div>}</section>}
  </div>;
}

function SummaryCard({ label, value, tone }: { label: string; value: string; tone: 'neutral' | 'positive' | 'warning' }) { const toneClass = tone === 'positive' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'; return <div className="rounded-xl border border-border bg-background p-5"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className={`mt-3 text-2xl font-bold tabular-nums ${toneClass}`}>{value}</p></div>; }
function Detail({ label, value }: { label: string; value: string }) { return <div className="rounded-lg bg-muted/40 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 truncate font-semibold tabular-nums">{value}</p></div>; }
