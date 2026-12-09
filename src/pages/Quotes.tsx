import { useEffect, useState, useCallback } from 'react';
import { Search, Plus } from 'lucide-react';
import { getNodes, getFieldValue, getFieldNumber, createNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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

interface Quote {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  status: string;
  total: number | null;
  date: string;
  description: string;
}

export default function Quotes() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ customer: '', vehicle: '', description: '', total: '' });
  const [submitting, setSubmitting] = useState(false);

  const fetchQuotes = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getNodes(PROJECTS.quotes);
      setQuotes(
        rows.map((r) => ({
          id: r.id,
          title: getFieldValue(r, '/text') ?? '',
          customer: getFieldValue(r, 'Customer') ?? '',
          vehicle: getFieldValue(r, 'Vehicle') ?? '',
          status: getFieldValue(r, 'Status') ?? '',
          total: getFieldNumber(r, 'Total'),
          date: getFieldValue(r, 'Date') ?? '',
          description: getFieldValue(r, 'Description') ?? '',
        })),
      );
    } catch {
      // empty
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchQuotes();
  }, [fetchQuotes]);

  const handleCreate = async () => {
    if (!form.customer.trim() || !form.vehicle.trim()) return;
    setSubmitting(true);
    try {
      const fields: Record<string, string> = {
        '/text': `${form.description.trim() || 'New Quote'} - ${form.customer.trim()}`,
        Customer: form.customer.trim(),
        Vehicle: form.vehicle.trim(),
        Description: form.description.trim(),
        Status: 'Draft',
      };
      if (form.total.trim()) {
        fields['Total'] = form.total.trim();
      }
      await createNode(PROJECTS.quotes, fields);
      setDialogOpen(false);
      setForm({ customer: '', vehicle: '', description: '', total: '' });
      await fetchQuotes();
    } catch {
      // ignore
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = quotes.filter((q) => {
    const qs = search.toLowerCase();
    const matchesSearch =
      q.title.toLowerCase().includes(qs) ||
      q.customer.toLowerCase().includes(qs) ||
      q.vehicle.toLowerCase().includes(qs);
    const matchesStatus = statusFilter === 'all' || q.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const statusColors: Record<string, string> = {
    Draft: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
    Sent: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
    Accepted: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
    Declined: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  };

  const totalAccepted = quotes
    .filter((q) => q.status === 'Accepted')
    .reduce((sum, q) => sum + (q.total ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Quotes</h1>
          <p className="text-sm text-muted-foreground">
            {quotes.length} quote{quotes.length !== 1 ? 's' : ''}{' '}
            {totalAccepted > 0 && (
              <span className="text-green-600">
                - ${totalAccepted.toLocaleString()} accepted
              </span>
            )}
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="mr-1.5 h-4 w-4" /> New Quote
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New Quote</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <Input
                placeholder="Customer Name *"
                value={form.customer}
                onChange={(e) => setForm((p) => ({ ...p, customer: e.target.value }))}
              />
              <Input
                placeholder="Vehicle *"
                value={form.vehicle}
                onChange={(e) => setForm((p) => ({ ...p, vehicle: e.target.value }))}
              />
              <Input
                placeholder="Service Description"
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              />
              <Input
                placeholder="Total Amount"
                type="number"
                value={form.total}
                onChange={(e) => setForm((p) => ({ ...p, total: e.target.value }))}
              />
              <Button
                onClick={handleCreate}
                disabled={!form.customer.trim() || !form.vehicle.trim() || submitting}
                className="w-full"
              >
                {submitting ? 'Creating...' : 'Create Quote'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search quotes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue placeholder="All Statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="Draft">Draft</SelectItem>
            <SelectItem value="Sent">Sent</SelectItem>
            <SelectItem value="Accepted">Accepted</SelectItem>
            <SelectItem value="Declined">Declined</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {search || statusFilter !== 'all'
            ? 'No quotes match your filters'
            : 'No quotes yet - create your first one'}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((q) => (
            <div
              key={q.id}
              className="rounded-lg border border-border bg-card p-4 transition-shadow hover:shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{q.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {q.customer} - {q.vehicle}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {q.total != null && (
                    <span className="text-sm font-semibold tabular-nums">
                      ${q.total.toLocaleString()}
                    </span>
                  )}
                  <span
                    className={cn(
                      'inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                      statusColors[q.status] ?? 'bg-gray-100 text-gray-600',
                    )}
                  >
                    {q.status}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
