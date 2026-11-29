import { useEffect, useState, useCallback } from 'react';
import { Search, Plus, AlertTriangle, Pencil, Trash2 } from 'lucide-react';
import { getNodes, getFieldValue, getFieldNumber, createNode, updateNode, deleteNode } from '@/lib/genesis-data';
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

interface Part {
  id: string;
  name: string;
  partNumber: string;
  category: string;
  supplier: string;
  cost: number | null;
  stock: number;
  reorder: number;
}

const categories = [
  'All',
  'Engine',
  'Brakes',
  'Suspension',
  'Electrical',
  'Body',
  'Interior',
  'Fluids',
  'Engine Oil',
  'Coolant',
  'Filters',
  'Other',
];

export default function PartsInventory() {
  const [parts, setParts] = useState<Part[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('All');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({
    name: '', partNumber: '', category: 'Other', supplier: '', cost: '', stock: '', reorder: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Part | null>(null);
  const [editForm, setEditForm] = useState({
    name: '', partNumber: '', category: 'Other', supplier: '', cost: '', stock: '', reorder: '',
  });
  const [deleteTarget, setDeleteTarget] = useState<Part | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchParts = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getNodes(PROJECTS.parts);
      setParts(
        rows.map((r) => ({
          id: r.id,
          name: getFieldValue(r, 'Part Name') ?? getFieldValue(r, '/text') ?? '',
          partNumber: getFieldValue(r, 'Part Number') ?? '',
          category: getFieldValue(r, 'Category') ?? '',
          supplier: getFieldValue(r, 'Supplier') ?? '',
          cost: getFieldNumber(r, 'Cost'),
          stock: getFieldNumber(r, 'Stock Qty') ?? 0,
          reorder: getFieldNumber(r, 'Reorder Point') ?? 0,
        })),
      );
    } catch {
      // empty
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchParts();
  }, [fetchParts]);

  const handleCreate = async () => {
    if (!form.name.trim()) return;
    setSubmitting(true);
    try {
      const fields: Record<string, string> = {
        '/text': form.name.trim(),
        'Part Name': form.name.trim(),
        'Part Number': form.partNumber.trim(),
        Category: form.category,
        Supplier: form.supplier.trim(),
      };
      if (form.cost.trim()) fields['Cost'] = form.cost.trim();
      if (form.stock.trim()) fields['Stock Qty'] = form.stock.trim();
      if (form.reorder.trim()) fields['Reorder Point'] = form.reorder.trim();
      await createNode(PROJECTS.parts, fields);
      setDialogOpen(false);
      setForm({
        name: '', partNumber: '', category: 'Other', supplier: '', cost: '', stock: '', reorder: '',
      });
      await fetchParts();
    } catch {
      // ignore
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (p: Part) => {
    setEditing(p);
    setEditForm({
      name: p.name,
      partNumber: p.partNumber,
      category: p.category || 'Other',
      supplier: p.supplier,
      cost: p.cost != null ? String(p.cost) : '',
      stock: String(p.stock),
      reorder: String(p.reorder),
    });
    setEditOpen(true);
  };

  const handleUpdate = async () => {
    if (!editing || !editForm.name.trim()) return;
    setSubmitting(true);
    try {
      const fields: Record<string, string> = {
        '/text': editForm.name.trim(),
        'Part Name': editForm.name.trim(),
        'Part Number': editForm.partNumber.trim(),
        Category: editForm.category,
        Supplier: editForm.supplier.trim(),
        Cost: editForm.cost.trim(),
        'Stock Qty': editForm.stock.trim(),
        'Reorder Point': editForm.reorder.trim(),
      };
      await updateNode(PROJECTS.parts, editing.id, fields);
      setEditOpen(false);
      setEditing(null);
      await fetchParts();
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
      await deleteNode(PROJECTS.parts, deleteTarget.id);
      setDeleteTarget(null);
      await fetchParts();
    } catch {
      // ignore
    } finally {
      setDeleting(false);
    }
  };

  const filtered = parts.filter((p) => {
    const q = search.toLowerCase();
    const matchesSearch =
      p.name.toLowerCase().includes(q) ||
      p.partNumber.toLowerCase().includes(q) ||
      p.supplier.toLowerCase().includes(q);
    const matchesCat = catFilter === 'All' || p.category === catFilter;
    const matchesLowStock = !lowStockOnly || (p.stock <= p.reorder && p.reorder > 0);
    return matchesSearch && matchesCat && matchesLowStock;
  });

  const categoryColors: Record<string, string> = {
    Engine: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
    Brakes: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
    Suspension: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300',
    Electrical: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
    Body: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
    Interior: 'bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300',
    Fluids: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300',
    'Engine Oil': 'bg-lime-100 text-lime-700 dark:bg-lime-900/40 dark:text-lime-300',
    Coolant: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300',
    Filters: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    Other: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  };

  const lowStockCount = parts.filter((p) => p.stock <= p.reorder && p.reorder > 0).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventory</h1>
          <p className="text-sm text-muted-foreground">
            {parts.length} part{parts.length !== 1 ? 's' : ''}
            {lowStockCount > 0 && (
              <span className="ml-2 text-amber-600">
                - {lowStockCount} low stock
              </span>
            )}
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="mr-1.5 h-4 w-4" /> Add Part
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Part</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Part Name *</label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Part Number</label>
                <Input
                  value={form.partNumber}
                  onChange={(e) => setForm((p) => ({ ...p, partNumber: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Category</label>
                <Select value={form.category} onValueChange={(v) => setForm((p) => ({ ...p, category: v }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.filter((c) => c !== 'All').map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Supplier</label>
                <Input
                  value={form.supplier}
                  onChange={(e) => setForm((p) => ({ ...p, supplier: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Cost</label>
                  <Input
                    type="number"
                    value={form.cost}
                    onChange={(e) => setForm((p) => ({ ...p, cost: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Stock Qty</label>
                  <Input
                    type="number"
                    value={form.stock}
                    onChange={(e) => setForm((p) => ({ ...p, stock: e.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Reorder Point</label>
                <Input
                  type="number"
                  value={form.reorder}
                  onChange={(e) => setForm((p) => ({ ...p, reorder: e.target.value }))}
                />
              </div>
              <Button
                onClick={handleCreate}
                disabled={!form.name.trim() || submitting}
                className="w-full"
              >
                {submitting ? 'Adding...' : 'Add Part'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Part</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Part Name *</label>
                <Input
                  value={editForm.name}
                  onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Part Number</label>
                <Input
                  value={editForm.partNumber}
                  onChange={(e) => setEditForm((p) => ({ ...p, partNumber: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Category</label>
                <Select value={editForm.category} onValueChange={(v) => setEditForm((p) => ({ ...p, category: v }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.filter((c) => c !== 'All').map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Supplier</label>
                <Input
                  value={editForm.supplier}
                  onChange={(e) => setEditForm((p) => ({ ...p, supplier: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Cost</label>
                  <Input
                    type="number"
                    value={editForm.cost}
                    onChange={(e) => setEditForm((p) => ({ ...p, cost: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Stock Qty</label>
                  <Input
                    type="number"
                    value={editForm.stock}
                    onChange={(e) => setEditForm((p) => ({ ...p, stock: e.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Reorder Point</label>
                <Input
                  type="number"
                  value={editForm.reorder}
                  onChange={(e) => setEditForm((p) => ({ ...p, reorder: e.target.value }))}
                />
              </div>
              <Button
                onClick={handleUpdate}
                disabled={!editForm.name.trim() || submitting}
                className="w-full"
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete Part</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete <strong>{deleteTarget?.name}</strong>? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
                {deleting ? 'Deleting...' : 'Delete'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search parts..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <button
          onClick={() => setLowStockOnly((v) => !v)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
            lowStockOnly
              ? 'border-amber-500/50 bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
              : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          Low Stock
          {lowStockOnly && (
            <span className="ml-0.5 rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold dark:bg-amber-800">
              {parts.filter((p) => p.stock <= p.reorder && p.reorder > 0).length}
            </span>
          )}
        </button>
        <Select value={catFilter} onValueChange={setCatFilter}>
          <SelectTrigger className="w-full sm:w-36">
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {search || catFilter !== 'All'
            ? 'No parts match your filters'
            : 'No parts in inventory - add your first part'}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Description</th>
                <th className="hidden px-4 py-3 text-left font-medium text-muted-foreground sm:table-cell">Part #</th>
                <th className="hidden px-4 py-3 text-left font-medium text-muted-foreground md:table-cell">Category</th>
                <th className="hidden px-4 py-3 text-right font-medium text-muted-foreground lg:table-cell">Cost</th>
                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Stock</th>
                <th className="w-10 px-2 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((p) => {
                const isLow = p.stock <= p.reorder && p.reorder > 0;
                return (
                  <tr key={p.id} className="transition-colors hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-2 min-w-0">
                        {isLow && (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium whitespace-normal break-words">{p.name}</p>
                          {p.supplier && (
                            <p className="mt-0.5 whitespace-normal break-words text-xs text-muted-foreground">{p.supplier}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 text-xs whitespace-normal break-words text-muted-foreground sm:table-cell">
                      {p.partNumber}
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2 py-0.5 text-xs font-medium',
                          categoryColors[p.category] ?? 'bg-gray-100 text-gray-600',
                        )}
                      >
                        {p.category}
                      </span>
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-right tabular-nums text-muted-foreground lg:table-cell">
                      {p.cost != null ? `$${p.cost.toFixed(2)}` : '-'}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={cn(
                          'inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold tabular-nums',
                          isLow
                            ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                            : 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
                        )}
                      >
                        {p.stock}
                      </span>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex items-center gap-0.5">
                        <button
                          onClick={() => openEdit(p)}
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={`Edit ${p.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); setDeleteTarget(p); }}
                          className="rounded p-1 text-muted-foreground hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400"
                          aria-label={`Delete ${p.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
