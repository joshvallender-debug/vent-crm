import { useCallback, useEffect, useMemo, useState } from 'react';
import { MessageCircle, Plus, Search, Send, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { getFieldValue, getNodes, getTitle, updateNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface CommunicationRecord {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  status: string;
  note: string;
  plannedDate: string;
}

const channelLabels: Record<string, string> = {
  phone: 'Phone',
  text: 'Text',
  email: 'Email',
  in_person: 'In person',
};

const activeStatuses = new Set([
  'quote_requested',
  'quote_sent',
  'quote_accepted',
  'waiting_parts',
  'waiting_cust',
  'ready',
  'in_progress',
  'awaiting_payment',
]);

export default function Communications() {
  const [records, setRecords] = useState<CommunicationRecord[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [channel, setChannel] = useState('phone');
  const [message, setMessage] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await getNodes(PROJECTS.workOrders);
      setRecords(rows.map((row) => ({
        id: row.id,
        title: getTitle(row, 'Work Order', 'Title') ?? 'Untitled work order',
        customer: getFieldValue(row, 'Customer') ?? '',
        vehicle: getFieldValue(row, 'Vehicle') ?? '',
        status: getFieldValue(row, 'Status') ?? '',
        note: getFieldValue(row, '/attributes/note') ?? '',
        plannedDate: getFieldValue(row, 'Start Date', '/attributes/@start') ?? '',
      })));
    } catch {
      setError('We could not load the work-order communication notes. Try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void fetchRecords(); }, [fetchRecords]);

  const activeRecords = useMemo(() => records.filter((record) => activeStatuses.has(record.status)), [records]);
  const filteredRecords = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return records;
    return records.filter((record) => `${record.title} ${record.customer} ${record.vehicle} ${record.note}`.toLowerCase().includes(needle));
  }, [records, query]);

  const selectedRecord = records.find((record) => record.id === selectedId);
  const openComposer = (recordId = '') => {
    setSelectedId(recordId || activeRecords[0]?.id || '');
    setChannel('phone');
    setMessage('');
    setFollowUp('');
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!selectedRecord || !message.trim()) return;
    setSaving(true);
    try {
      const timestamp = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
      const followUpLine = followUp ? ` Follow up: ${new Date(`${followUp}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.` : '';
      const entry = `[${timestamp}] ${channelLabels[channel]}: ${message.trim()}${followUpLine}`;
      const nextNote = selectedRecord.note.trim() ? `${selectedRecord.note.trim()}\n${entry}` : entry;
      await updateNode(PROJECTS.workOrders, selectedRecord.id, { '/attributes/note': nextNote });
      toast.success('Communication saved to the work order');
      setDialogOpen(false);
      await fetchRecords();
    } catch {
      toast.error('Communication could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="absolute right-0 top-0 h-40 w-40 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">Customer care</p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Keep every customer touchpoint with the work.</h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">Log calls, texts, and emails directly on the work order so the next advisor sees the full story.</p>
          </div>
          <Button onClick={() => openComposer()} disabled={activeRecords.length === 0} className="min-h-11 gap-2"><Plus className="h-4 w-4" /> Log communication</Button>
        </div>
      </section>

      {error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Work orders" value={records.length} />
        <Stat label="Active follow-ups" value={activeRecords.length} tone="text-primary" />
        <Stat label="With notes" value={records.filter((record) => record.note.trim()).length} tone="text-emerald-600 dark:text-emerald-400" />
      </section>

      <section className="rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold">Work-order communication log</h2><p className="mt-1 text-xs text-muted-foreground">Notes are stored on the matching work order.</p></div>
          <div className="relative w-full sm:w-72"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search communications" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search customer, vehicle, note..." className="pl-9" /></div>
        </div>
        {loading ? <div className="space-y-3 p-5">{Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-20 animate-pulse rounded-lg bg-muted" />)}</div> : filteredRecords.length === 0 ? <div className="px-5 py-16 text-center text-sm text-muted-foreground">No work orders match this search.</div> : <div className="divide-y divide-border">{filteredRecords.map((record) => <article key={record.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between"><div className="flex min-w-0 gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><MessageCircle className="h-5 w-5" /></div><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate font-semibold">{record.title}</h3><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide', activeStatuses.has(record.status) ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{record.status.replaceAll('_', ' ') || 'No status'}</span></div><p className="mt-1 text-xs text-muted-foreground">{record.customer || 'No customer'}{record.vehicle ? ` · ${record.vehicle}` : ''}</p>{record.note ? <p className="mt-3 whitespace-pre-line text-sm leading-6 text-muted-foreground">{record.note}</p> : <p className="mt-3 text-sm italic text-muted-foreground">No communication note yet.</p>}</div></div><Button variant="outline" size="sm" onClick={() => openComposer(record.id)} disabled={!activeStatuses.has(record.status)} className="min-h-11 shrink-0 gap-2"><Send className="h-4 w-4" /> Log touchpoint</Button></article>)}</div>}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Log customer communication</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5"><label className="text-sm font-medium">Work order</label><Select value={selectedId} onValueChange={setSelectedId}><SelectTrigger><SelectValue placeholder="Choose a work order" /></SelectTrigger><SelectContent>{activeRecords.map((record) => <SelectItem key={record.id} value={record.id}>{record.title}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><label className="text-sm font-medium">Channel</label><Select value={channel} onValueChange={setChannel}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(channelLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><label className="text-sm font-medium">What happened</label><Textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={4} placeholder="Summarize the customer request, decision, or next step." /></div>
            <div className="space-y-1.5"><label className="text-sm font-medium">Follow-up date <span className="text-muted-foreground">(optional)</span></label><Input type="date" value={followUp} onChange={(event) => setFollowUp(event.target.value)} /></div>
            <Button onClick={handleSave} disabled={!selectedRecord || !message.trim() || saving} className="w-full min-h-11">{saving ? 'Saving...' : 'Save communication'}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value, tone = 'text-foreground' }: { label: string; value: number; tone?: string }) {
  return <div className="rounded-xl border border-border bg-card p-5"><p className={cn('text-3xl font-bold tabular-nums', tone)}>{value}</p><p className="mt-1 text-sm text-muted-foreground">{label}</p></div>;
}
