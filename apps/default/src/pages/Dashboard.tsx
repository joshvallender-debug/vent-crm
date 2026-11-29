import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Car, CheckCircle2, Clock3, DollarSign, Mail, Phone, Search, Users } from 'lucide-react';
import { getFieldNumber, getFieldValue, getNodes, getTitle } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { cn } from '@/lib/utils';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Cell, Pie, PieChart } from 'recharts';

interface CustomerRecord { id: string; name: string; phone: string; email: string; status: string; laborRate: number | null; partMarkup: number | null; }
interface VehicleRecord { id: string; name: string; customer: string; year: number | null; make: string; model: string; vin: string; }
interface WorkOrderRecord { id: string; title: string; customer: string; vehicle: string; status: string; labor: string; parts: string; adjustments: string; payments: string; laborRate: number | null; partMarkup: number | null; }

interface PaymentClientRecord { name: string; outstanding: number; orders: number; orderIds: string[]; }

const statusStyles: Record<string, string> = {
  Active: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  Lead: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  Inactive: 'bg-muted text-muted-foreground',
};

const normalize = (value: string) => value.trim().toLowerCase();
const normalizeCustomerName = (value: string) => value
  .replace(/\s+\(\s*\+?[\d\s().-]{7,}\s*\)\s*$/, '')
  .replace(/\s+/g, ' ')
  .trim();

interface CostLine { cost?: number; hours?: number; amount?: number; }

function parseLines<T extends CostLine>(raw: string): T[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function calcOutstanding(order: WorkOrderRecord, customer?: CustomerRecord): number {
  const laborRate = order.laborRate ?? customer?.laborRate ?? 80;
  const markup = order.partMarkup ?? customer?.partMarkup ?? 25;
  const labor = parseLines<{ hours?: number }>(order.labor).reduce((sum, line) => sum + (Number(line.hours) || 0), 0) * laborRate;
  const parts = parseLines<{ cost?: number }>(order.parts).reduce((sum, line) => sum + (Number(line.cost) || 0), 0) * (1 + markup / 100);
  const adjustments = parseLines<{ cost?: number }>(order.adjustments).reduce((sum, line) => sum + (Number(line.cost) || 0), 0);
  const payments = parseLines<{ amount?: number }>(order.payments).reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
  return Math.max(0, labor + parts + adjustments - payments);
}

function statusKey(value: string): string {
  return normalize(value).replace(/\s+/g, '_');
}

const stageLabels: Record<string, string> = {
  quote_requested: 'Quote requested',
  quote_sent: 'Quote sent',
  diagnose: 'Diagnose',
  quote_accepted: 'Quote accepted',
  waiting_parts: 'Waiting parts',
  waiting_on_cust: 'Waiting on customer',
  waiting_cust: 'Waiting on customer',
  ready: 'Ready',
  in_progress: 'In progress',
  completed: 'Completed',
  awaiting_payment: 'Awaiting payment',
  cancelled: 'Cancelled',
};

const stageColors = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))', 'hsl(var(--primary))', 'hsl(160 60% 45%)', 'hsl(280 65% 60%)'];

export default function Dashboard() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderRecord[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [customerRows, vehicleRows, workOrderRows] = await Promise.all([getNodes(PROJECTS.customers), getNodes(PROJECTS.vehicles), getNodes(PROJECTS.workOrders)]);
      setCustomers(customerRows.map((row) => ({ id: row.id, name: getTitle(row, 'Name', 'Customer', 'Title') ?? 'Unnamed customer', phone: getFieldValue(row, 'Phone') ?? '', email: getFieldValue(row, 'Email') ?? '', status: getFieldValue(row, 'Status') ?? 'Active', laborRate: getFieldNumber(row, 'Labor Rate'), partMarkup: getFieldNumber(row, 'Part Markup') })));
      setVehicles(vehicleRows.map((row) => ({ id: row.id, name: getTitle(row, 'Vehicle', 'Title') ?? 'Unnamed vehicle', customer: getFieldValue(row, 'Customer') ?? '', year: getFieldNumber(row, 'Year'), make: getFieldValue(row, 'Make') ?? '', model: getFieldValue(row, 'Model') ?? '', vin: getFieldValue(row, 'VIN') ?? '' })));
      setWorkOrders(workOrderRows.map((row) => ({
        id: row.id,
        title: getTitle(row, 'Work Order', 'Title') ?? 'Untitled work order',
        customer: getFieldValue(row, 'Customer') ?? '',
        vehicle: getFieldValue(row, 'Vehicle') ?? '',
        status: statusKey(getFieldValue(row, '/attributes/@wostatus') ?? getFieldValue(row, 'Status') ?? ''),
        labor: getFieldValue(row, 'Labor') ?? '',
        parts: getFieldValue(row, 'Parts') ?? '',
        adjustments: getFieldValue(row, 'Adjustments') ?? '',
        payments: getFieldValue(row, 'Payments') ?? '',
        laborRate: getFieldNumber(row, 'Labor Rate'),
        partMarkup: getFieldNumber(row, 'Part Markup'),
      })));
    } catch {
      setError('We could not load the customer and vehicle records. Try refreshing the dashboard.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const filteredCustomers = useMemo(() => {
    const needle = normalize(query);
    const matches = needle ? customers.filter((customer) => normalize(`${customer.name} ${customer.phone} ${customer.email} ${customer.status}`).includes(needle)) : customers;
    return matches.slice(0, 8);
  }, [customers, query]);
  const vehicleByCustomer = useMemo(() => vehicles.reduce<Record<string, number>>((counts, vehicle) => { const key = normalize(vehicle.customer); if (key) counts[key] = (counts[key] ?? 0) + 1; return counts; }, {}), [vehicles]);
  const activeCustomers = customers.filter((customer) => normalize(customer.status) === 'active').length;
  const customersWithVehicles = Object.keys(vehicleByCustomer).length;
  const unassignedVehicles = vehicles.filter((vehicle) => !vehicle.customer.trim()).length;
  const acceptedQuoteItems = workOrders.filter((order) => normalize(order.status) === 'quote_accepted').slice(0, 6);
  const waitingPartsItems = workOrders.filter((order) => normalize(order.status) === 'waiting_parts').slice(0, 6);
  const customerPricing = customers.reduce<Record<string, CustomerRecord>>((map, customer) => {
    map[normalize(customer.name)] = customer;
    map[normalizeCustomerName(customer.name)] = customer;
    return map;
  }, {});
  const outstandingOrders = workOrders.map((order) => ({ ...order, outstanding: calcOutstanding(order, customerPricing[normalize(order.customer)] ?? customerPricing[normalizeCustomerName(order.customer)]) })).filter((order) => order.outstanding > 0 && order.status !== 'completed' && order.status !== 'cancelled');
  const stageOutstanding = Array.from(outstandingOrders.reduce((groups, order) => {
    const current = groups.get(order.status) ?? { status: order.status, amount: 0, orders: 0 };
    current.amount += order.outstanding;
    current.orders += 1;
    groups.set(order.status, current);
    return groups;
  }, new Map<string, { status: string; amount: number; orders: number }>()).values()).sort((a, b) => {
    if (a.status === 'awaiting_payment') return -1;
    if (b.status === 'awaiting_payment') return 1;
    return b.amount - a.amount;
  });
  const paymentQueue = outstandingOrders.filter((order) => order.status === 'awaiting_payment');
  const clientOutstanding = Array.from(paymentQueue.reduce((groups, order) => {
    const normalizedName = normalizeCustomerName(order.customer);
    const key = normalize(normalizedName) || 'unknown';
    const current = groups.get(key) ?? { name: normalizedName || 'Unknown client', outstanding: 0, orders: 0, orderIds: [] };
    current.outstanding += order.outstanding;
    current.orders += 1;
    current.orderIds.push(order.id);
    groups.set(key, current);
    return groups;
  }, new Map<string, PaymentClientRecord>()).values()).sort((a, b) => b.outstanding - a.outstanding);
  const stageChartData = stageOutstanding.map((stage, index) => ({ name: stageLabels[stage.status] ?? stage.status, amount: stage.amount, fill: stageColors[index % stageColors.length] }));
  const stageChartConfig: ChartConfig = Object.fromEntries(stageChartData.map((stage) => [stage.name, { label: stage.name, color: stage.fill }]));
  const totalOutstanding = outstandingOrders.reduce((sum, order) => sum + order.outstanding, 0);

  if (loading) return <div className="space-y-6"><div className="h-36 animate-pulse rounded-2xl bg-muted" /><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />)}</div><div className="grid gap-6 lg:grid-cols-2"><div className="h-96 animate-pulse rounded-xl bg-muted" /><div className="h-96 animate-pulse rounded-xl bg-muted" /></div></div>;

  return <div className="space-y-6">
    <section className="relative overflow-hidden rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8"><div className="absolute right-0 top-0 h-40 w-40 rounded-full bg-primary/10 blur-3xl" /><div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between"><div className="max-w-2xl"><p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">Customer base</p><h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Know every customer and every vehicle.</h1><p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">Find a customer, see their vehicles, and move straight into the record that needs attention.</p></div><div className="flex flex-wrap gap-2"><Link to="/customers" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"><Users className="h-4 w-4" /> Customers</Link><Link to="/vehicles" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-semibold hover:bg-muted"><Car className="h-4 w-4" /> Vehicles</Link></div></div></section>
    {error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><MetricCard href="/customers" icon={<Users className="h-5 w-5 text-primary" />} eyebrow="Directory" value={customers.length} label="Customers" /><MetricCard href="/vehicles" icon={<Car className="h-5 w-5 text-primary" />} eyebrow="Garage" value={vehicles.length} label="Vehicles" /><MetricCard href="/work-orders" icon={<DollarSign className="h-5 w-5 text-primary" />} eyebrow="Receivables" value={totalOutstanding} label="Billable outstanding" format="currency" /></section>
    <section className="grid gap-6 lg:grid-cols-2"><WorkOrderPanel title="Quote accepted" icon={<CheckCircle2 className="h-4 w-4 text-emerald-500" />} items={acceptedQuoteItems} empty="No quote-accepted work orders." /><WorkOrderPanel title="Waiting parts" icon={<Clock3 className="h-4 w-4 text-amber-500" />} items={waitingPartsItems} empty="No work orders waiting for parts." /></section>
    <section className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-4"><div><h2 className="font-semibold">Billable outstanding by stage</h2><p className="mt-1 text-xs text-muted-foreground">Open balance grouped by the current work order stage.</p></div><Link to="/work-orders" className="text-xs font-semibold text-primary hover:underline">Open work orders <ArrowRight className="inline h-3 w-3" /></Link></div>
        {stageChartData.length === 0 ? <EmptyState text="No outstanding balance across the work order pipeline." /> : <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(220px,0.9fr)] md:items-center"><ChartContainer config={stageChartConfig} className="mx-auto aspect-square w-full max-w-[300px]"><PieChart><ChartTooltip content={<ChartTooltipContent formatter={(value) => <span>${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>} />} /><Pie data={stageChartData} dataKey="amount" nameKey="name" innerRadius={62} outerRadius={104} paddingAngle={2} strokeWidth={2}>{stageChartData.map((stage) => <Cell key={stage.name} fill={stage.fill} />)}</Pie></PieChart></ChartContainer><div className="space-y-2">{stageOutstanding.map((stage, index) => <Link key={stage.status} to={`/work-orders?status=${encodeURIComponent(stage.status)}`} className="flex items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2.5 hover:bg-muted/40"><span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: stageColors[index % stageColors.length] }} /><span className="truncate text-sm">{stageLabels[stage.status] ?? stage.status}</span></span><span className="shrink-0 text-right"><span className="block text-sm font-semibold tabular-nums">${stage.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span><span className="block text-[10px] text-muted-foreground">{stage.orders} order{stage.orders === 1 ? '' : 's'}</span></span></Link>)}</div></div>}
      </div>
      <div className="rounded-xl border border-border bg-card"><div className="flex items-start justify-between gap-4 border-b border-border p-5"><div><h2 className="font-semibold">Awaiting payment by client</h2><p className="mt-1 text-xs text-muted-foreground">Clients with an open balance across their work orders.</p></div><span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-600 dark:text-amber-400">{clientOutstanding.length}</span></div><div className="divide-y divide-border">{clientOutstanding.length === 0 ? <EmptyState text="No clients are currently awaiting payment." /> : clientOutstanding.slice(0, 8).map((client) => <Link key={client.name} to={`/work-orders?customer=${encodeURIComponent(client.name)}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-muted/40"><div className="min-w-0"><p className="truncate text-sm font-semibold">{client.name}</p><p className="mt-1 text-xs text-muted-foreground">{client.orders} open balance{client.orders === 1 ? '' : 's'}</p></div><p className="shrink-0 text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">${client.outstanding.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p></Link>)}</div>{clientOutstanding.length > 8 && <div className="border-t border-border px-5 py-3 text-xs text-muted-foreground">Showing the 8 largest balances</div>}</div>
    </section>
    <section className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
      <div className="rounded-xl border border-border bg-card"><div className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold">Customer directory</h2><p className="mt-1 text-xs text-muted-foreground">Search by name, phone, email, or status.</p></div><Link to="/customers" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">Open directory <ArrowRight className="h-3 w-3" /></Link></div><div className="border-b border-border p-4"><div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input aria-label="Search customers" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search customers..." className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div></div><div className="divide-y divide-border">{customers.length === 0 ? <EmptyState text="No customers yet. Add your first customer to start building the directory." /> : filteredCustomers.length === 0 ? <EmptyState text="No customers match that search." /> : filteredCustomers.map((customer) => <Link key={customer.id} to={`/customers?customer=${encodeURIComponent(customer.id)}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-muted/40"><div className="min-w-0"><div className="flex items-center gap-2"><p className="truncate text-sm font-semibold">{customer.name}</p><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', statusStyles[customer.status] ?? statusStyles.Inactive)}>{customer.status}</span></div><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{customer.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{customer.phone}</span>}{customer.email && <span className="inline-flex items-center gap-1 truncate"><Mail className="h-3 w-3" />{customer.email}</span>}</div></div><div className="shrink-0 text-right"><p className="text-lg font-semibold tabular-nums">{vehicleByCustomer[normalize(customer.name)] ?? 0}</p><p className="text-[10px] uppercase tracking-wide text-muted-foreground">vehicles</p></div></Link>)}</div></div>
      <div className="rounded-xl border border-border bg-card"><div className="flex items-center justify-between border-b border-border p-5"><div><h2 className="font-semibold">Vehicle coverage</h2><p className="mt-1 text-xs text-muted-foreground">The latest vehicles in your garage records.</p></div><Link to="/vehicles" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">View all <ArrowRight className="h-3 w-3" /></Link></div><div className="divide-y divide-border">{vehicles.length === 0 ? <EmptyState text="No vehicles yet. Add a vehicle to connect it to a customer." /> : vehicles.slice(0, 6).map((vehicle) => <Link key={vehicle.id} to={`/vehicles?vehicle=${encodeURIComponent(vehicle.id)}`} className="flex items-center gap-3 px-5 py-4 hover:bg-muted/40"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Car className="h-4 w-4" /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{vehicle.name}</p><p className="truncate text-xs text-muted-foreground">{vehicle.customer || 'No customer linked'}{vehicle.vin ? ` · ${vehicle.vin}` : ''}</p></div><span className="text-right text-xs text-muted-foreground">{vehicle.year ?? ''} {vehicle.make} {vehicle.model}</span></Link>)}</div><div className="grid grid-cols-2 gap-3 border-t border-border p-5"><div className="rounded-lg bg-muted/50 p-3"><p className="text-2xl font-bold tabular-nums">{activeCustomers}</p><p className="text-xs text-muted-foreground">Active customers</p></div><div className="rounded-lg bg-muted/50 p-3"><p className="text-2xl font-bold tabular-nums">{unassignedVehicles}</p><p className="text-xs text-muted-foreground">Vehicles needing a link</p></div></div></div>
    </section>
  </div>;
}

function MetricCard({ href, icon, eyebrow, value, label, format }: { href?: string; icon: React.ReactNode; eyebrow: string; value: number; label: string; format?: 'currency' }) { const displayValue = format === 'currency' ? `$${value.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}` : value.toLocaleString(); const content = <><div className="flex items-center justify-between">{icon}<span className="text-xs text-muted-foreground">{eyebrow}</span></div><p className="mt-4 text-3xl font-bold tabular-nums">{displayValue}</p><p className="mt-1 text-sm text-muted-foreground">{label}</p></>; return href ? <Link to={href} className="rounded-xl border border-border bg-card p-5 hover:border-primary/50">{content}</Link> : <div className="rounded-xl border border-border bg-card p-5">{content}</div>; }
function WorkOrderPanel({ title, icon, items, empty }: { title: string; icon: React.ReactNode; items: WorkOrderRecord[]; empty: string }) { return <div className="rounded-xl border border-border bg-card"><div className="flex items-center justify-between border-b border-border p-4"><h2 className="flex items-center gap-2 text-sm font-semibold">{icon}{title}</h2><Link to="/work-orders" className="text-xs font-semibold text-primary hover:underline">View all</Link></div><div className="divide-y divide-border">{items.length === 0 ? <EmptyState text={empty} /> : items.map((item) => <Link key={item.id} to={`/work-orders?workOrder=${encodeURIComponent(item.id)}`} className="block px-4 py-3 hover:bg-muted/40"><p className="truncate text-sm font-semibold">{item.title}</p><p className="mt-1 truncate text-xs text-muted-foreground">{item.customer || 'No customer'}{item.vehicle ? ` · ${item.vehicle}` : ''}</p></Link>)}</div></div>; }
function EmptyState({ text }: { text: string }) { return <div className="px-5 py-12 text-center text-sm text-muted-foreground">{text}</div>; }
