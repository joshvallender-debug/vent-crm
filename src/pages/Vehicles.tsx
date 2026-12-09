import { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Search, Plus, Hash, Pencil, ChevronDown, Trash2 } from 'lucide-react';
import { getNodes, getFieldValue, createNode, updateNode, deleteNode } from '@/lib/genesis-data';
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';

interface Customer {
  id: string;
  name: string;
  phone: string;
}

interface WorkOrder {
  id: string;
  title: string;
  vehicle: string;
  status: string;
}

interface Vehicle {
  id: string;
  title: string;
  vin: string;
  customer: string;
  workOrders: WorkOrder[];
}

function CustomerCombo({ customers, value, onChange }: { customers: Customer[]; value: string; onChange: (v: string) => void }) {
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

  const filtered = customers.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  const selected = value ? customers.find((c) => c.name === value) : null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => { setOpen(!open); setQ(''); }}
        className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <span className={cn(!value && 'text-muted-foreground')}>
          {value || 'Select customer'}
          {selected && selected.phone
            ? <span className="ml-2 text-xs text-muted-foreground">{selected.phone}</span>
            : null}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-md border border-border bg-popover shadow-md">
          <Input
            autoFocus
            className="border-0 border-b border-border rounded-b-none shadow-none focus-visible:ring-0"
            placeholder="Search customers..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="max-h-40 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">No customers found</p>
            ) : (
              filtered.map((c) => {
                const isActive = c.name === value;
                const hasPhone = c.phone;
                return (
                <button
                  key={c.id}
                  type="button"
                  className={cn(
                    'w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent',
                    isActive && 'bg-accent font-medium',
                  )}
                  onClick={() => { onChange(c.name); setOpen(false); }}
                >
                  <span>{c.name}</span>
                  {hasPhone ? <span className="ml-2 text-xs text-muted-foreground">{c.phone}</span> : null}
                </button>
              );})
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Vehicles() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [expandedVehicleIds, setExpandedVehicleIds] = useState<Set<string>>(new Set());
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ info: '', vin: '', customer: '' });
  const [submitting, setSubmitting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [editForm, setEditForm] = useState({ info: '', vin: '', customer: '' });
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchVehicles = useCallback(async () => {
    setLoading(true);
    try {
      const [vRows, cRows, woRows] = await Promise.all([
        getNodes(PROJECTS.vehicles),
        getNodes(PROJECTS.customers),
        getNodes(PROJECTS.workOrders),
      ]);
      const loadedWorkOrders = woRows.map((r) => ({
        id: r.id,
        title: getFieldValue(r, '/text') ?? '',
        vehicle: getFieldValue(r, 'Vehicle') ?? '',
        status: getFieldValue(r, 'Status') ?? '',
      }));
      setWorkOrders(loadedWorkOrders);
      setVehicles(
        vRows.map((r) => {
          const title = getFieldValue(r, '/text') ?? '';
          return {
            id: r.id,
            title,
            vin: getFieldValue(r, 'VIN') ?? '',
            customer: getFieldValue(r, 'Customer') ?? '',
            workOrders: loadedWorkOrders.filter((wo) => wo.vehicle.trim().toLowerCase() === title.trim().toLowerCase()),
          };
        }),
      );
      setCustomers(
        cRows.map((r) => ({
          id: r.id,
          name: getFieldValue(r, '/text') ?? '',
          phone: getFieldValue(r, 'Phone') ?? '',
        })).filter((c) => c.name),
      );
    } catch {
      // empty
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVehicles();
  }, [fetchVehicles]);

  const handleCreate = async () => {
    if (!form.info.trim()) return;
    setSubmitting(true);
    try {
      const fields: Record<string, string> = { '/text': form.info.trim() };
      if (form.vin.trim()) fields['VIN'] = form.vin.trim();
      if (form.customer.trim()) fields['Customer'] = form.customer.trim();
      await createNode(PROJECTS.vehicles, fields);
      setDialogOpen(false);
      setForm({ info: '', vin: '', customer: '' });
      await fetchVehicles();
    } catch {
      // ignore
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (v: Vehicle) => {
    setEditing(v);
    setEditForm({ info: v.title, vin: v.vin, customer: v.customer });
    setEditOpen(true);
  };

  const handleUpdate = async () => {
    if (!editing || !editForm.info.trim()) return;
    setSubmitting(true);
    try {
      await updateNode(PROJECTS.vehicles, editing.id, {
        '/text': editForm.info.trim(),
        VIN: editForm.vin.trim(),
        Customer: editForm.customer.trim(),
      });
      setEditOpen(false);
      setEditing(null);
      await fetchVehicles();
    } catch {
      // ignore
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteNode(PROJECTS.vehicles, deleteTarget.id);
      toast.success(`${deleteTarget.title} deleted`);
      setDeleteTarget(null);
      await fetchVehicles();
    } catch (err) {
      toast.error(`Failed to delete: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setDeleting(false);
    }
  };

  const filtered = vehicles.filter((v) => {
    const q = search.toLowerCase();
    return (
      v.title.toLowerCase().includes(q) ||
      (v.vin && v.vin.toLowerCase().includes(q)) ||
      (v.customer && v.customer.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Vehicles</h1>
          <p className="text-sm text-muted-foreground">{filtered.length} vehicle{filtered.length !== 1 ? 's' : ''}</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="mr-1.5 h-4 w-4" /> Add Vehicle
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New Vehicle</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Vehicle Info *</label>
                <Input
                  placeholder="e.g. 2020 Toyota Camry - White"
                  value={form.info}
                  onChange={(e) => setForm((p) => ({ ...p, info: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">VIN</label>
                <Input
                  value={form.vin}
                  onChange={(e) => setForm((p) => ({ ...p, vin: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Customer</label>
                <CustomerCombo customers={customers} value={form.customer} onChange={(v) => setForm((p) => ({ ...p, customer: v }))} />
              </div>
              <Button
                onClick={handleCreate}
                disabled={!form.info.trim() || submitting}
                className="w-full"
              >
                {submitting ? 'Adding...' : 'Add Vehicle'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Vehicle</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Vehicle Info *</label>
                <Input
                  value={editForm.info}
                  onChange={(e) => setEditForm((p) => ({ ...p, info: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">VIN</label>
                <Input
                  value={editForm.vin}
                  onChange={(e) => setEditForm((p) => ({ ...p, vin: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Customer</label>
                <CustomerCombo customers={customers} value={editForm.customer} onChange={(v) => setEditForm((p) => ({ ...p, customer: v }))} />
              </div>
              <Button
                onClick={handleUpdate}
                disabled={!editForm.info.trim() || submitting}
                className="w-full"
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search vehicles..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {search ? 'No vehicles match your search' : 'No vehicles yet — add your first one'}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((v) => (
            <div
              key={v.id}
              className="rounded-lg border border-border bg-card p-4 transition-shadow hover:shadow-sm"
            >
              <div
                className="flex items-start justify-between gap-3"
                role="button"
                tabIndex={0}
                onClick={() => setExpandedVehicleIds((current) => {
                  const next = new Set(current);
                  if (next.has(v.id)) next.delete(v.id); else next.add(v.id);
                  return next;
                })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setExpandedVehicleIds((current) => {
                      const next = new Set(current);
                      if (next.has(v.id)) next.delete(v.id); else next.add(v.id);
                      return next;
                    });
                  }
                }}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{v.title}</p>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {v.vin && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Hash className="h-3 w-3" /> {v.vin}
                      </span>
                    )}
                    {v.customer && (
                      <Link
                        to="/customers"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        {v.customer}
                      </Link>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => openEdit(v)}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={`Edit ${v.title}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDeleteTarget(v)}
                    className="rounded p-1 text-muted-foreground hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400"
                    aria-label={`Delete ${v.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {expandedVehicleIds.has(v.id) && (
                <div className="mt-3 border-t border-border pt-3" onClick={(e) => e.stopPropagation()}>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Work orders</p>
                  {v.workOrders.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No work orders linked to this vehicle.</p>
                  ) : (
                    <div className="space-y-1">
                      {v.workOrders.map((wo) => (
                        <Link key={wo.id} to="/work-orders" className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                          <span className="truncate">{wo.title || 'Untitled work order'}</span>
                          <span className="ml-3 shrink-0 text-xs text-muted-foreground">{wo.status}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Vehicle</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove <strong>{deleteTarget?.title}</strong>. Existing work orders will remain, but they will no longer be grouped under this vehicle.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} className="bg-red-600 hover:bg-red-700 focus:ring-red-600">
              {deleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}