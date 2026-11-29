import { useEffect, useState, useCallback } from 'react';
import { Search, Plus, Phone, Mail, MapPin, Link2, Pencil, Store, Trash2 } from 'lucide-react';
import { getNodes, getFieldValue, createNode, updateNode, deleteNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { syncVendor, syncDeleteVendor } from '@/lib/google-sync';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Vendor {
  id: string;
  name: string;
  type: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  link: string;
}

export default function Vendors() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newVendor, setNewVendor] = useState({ name: '', type: 'Parts Vendor', email: '', phone: '', address: '', notes: '', link: '' });
  const [submitting, setSubmitting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [editForm, setEditForm] = useState({ name: '', type: '', email: '', phone: '', address: '', notes: '', link: '' });
  const [deleteTarget, setDeleteTarget] = useState<Vendor | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchVendors = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getNodes(PROJECTS.vendors);
      setVendors(
        rows.map((r) => ({
          id: r.id,
          name: getFieldValue(r, '/text') ?? '',
          type: getFieldValue(r, 'Type') ?? '',
          email: getFieldValue(r, 'Email') ?? '',
          phone: getFieldValue(r, 'Phone') ?? '',
          address: getFieldValue(r, 'Address') ?? '',
          notes: getFieldValue(r, 'Notes') ?? '',
          link: getFieldValue(r, 'Link') ?? '',
        })),
      );
    } catch {
      // empty
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVendors();
  }, [fetchVendors]);

  const handleCreate = async () => {
    const name = newVendor.name.trim();
    if (!name) return;
    setSubmitting(true);
    try {
      await createNode(PROJECTS.vendors, {
        '/text': name,
        Type: newVendor.type,
        Email: newVendor.email.trim(),
        Phone: newVendor.phone.trim(),
        Address: newVendor.address.trim(),
        Notes: newVendor.notes.trim(),
        Link: newVendor.link.trim(),
      });
      setDialogOpen(false);
      setNewVendor({ name: '', type: 'Parts Vendor', email: '', phone: '', address: '', notes: '', link: '' });
      await fetchVendors();
      toast.success(`${name} added`);
      syncVendor({ name, phone: newVendor.phone.trim(), email: newVendor.email.trim(), address: newVendor.address.trim() });
    } catch (err) {
      toast.error(`Failed to add: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (v: Vendor) => {
    setEditing(v);
    setEditForm({
      name: v.name,
      type: v.type,
      email: v.email,
      phone: v.phone,
      address: v.address,
      notes: v.notes,
      link: v.link,
    });
    setEditOpen(true);
  };

  const handleUpdate = async () => {
    if (!editing || !editForm.name.trim()) return;
    setSubmitting(true);
    try {
      await updateNode(PROJECTS.vendors, editing.id, {
        '/text': editForm.name.trim(),
        Type: editForm.type,
        Email: editForm.email.trim(),
        Phone: editForm.phone.trim(),
        Address: editForm.address.trim(),
        Notes: editForm.notes.trim(),
        Link: editForm.link.trim(),
      });
      setEditOpen(false);
      setEditing(null);
      await fetchVendors();
      toast.success(`${editForm.name.trim()} updated`);
      syncVendor({ name: editForm.name.trim(), phone: editForm.phone.trim(), email: editForm.email.trim(), address: editForm.address.trim() });
    } catch (err) {
      toast.error(`Failed to update: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteNode(PROJECTS.vendors, deleteTarget.id);
      toast.success(`${deleteTarget.name} deleted`);
      syncDeleteVendor(deleteTarget.name);
      setDeleteTarget(null);
      await fetchVendors();
    } catch (err) {
      toast.error(`Failed to delete: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setDeleting(false);
    }
  };

  const filtered = vendors.filter((v) => {
    const q = search.toLowerCase();
    return (
      v.name.toLowerCase().includes(q) ||
      v.email.toLowerCase().includes(q) ||
      v.phone.includes(q) ||
      v.type.toLowerCase().includes(q)
    );
  });

  const typeColors: Record<string, string> = {
    'Parts Vendor': 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
    'Service Vendor': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  };

  const partsCount = vendors.filter((v) => v.type === 'Parts Vendor').length;
  const serviceCount = vendors.filter((v) => v.type === 'Service Vendor').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Vendors</h1>
          <p className="text-sm text-muted-foreground">
            {filtered.length} vendor{filtered.length !== 1 ? 's' : ''} &middot; {partsCount} parts &middot; {serviceCount} service
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="mr-1.5 h-4 w-4" /> Add Vendor
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New Vendor</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <Input
                placeholder="Business Name *"
                value={newVendor.name}
                onChange={(e) => setNewVendor((p) => ({ ...p, name: e.target.value }))}
              />
              <div>
                <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Type</label>
                <Select
                  value={newVendor.type}
                  onValueChange={(v) => setNewVendor((p) => ({ ...p, type: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Parts Vendor">Parts Vendor</SelectItem>
                    <SelectItem value="Service Vendor">Service Vendor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Input
                placeholder="Email"
                type="email"
                value={newVendor.email}
                onChange={(e) => setNewVendor((p) => ({ ...p, email: e.target.value }))}
              />
              <Input
                placeholder="Phone"
                value={newVendor.phone}
                onChange={(e) => setNewVendor((p) => ({ ...p, phone: e.target.value }))}
              />
              <Input
                placeholder="Address"
                value={newVendor.address}
                onChange={(e) => setNewVendor((p) => ({ ...p, address: e.target.value }))}
              />
              <Input
                placeholder="Notes"
                value={newVendor.notes}
                onChange={(e) => setNewVendor((p) => ({ ...p, notes: e.target.value }))}
              />
              <Input
                placeholder="Link (website)"
                value={newVendor.link}
                onChange={(e) => setNewVendor((p) => ({ ...p, link: e.target.value }))}
              />
              <Button
                onClick={handleCreate}
                disabled={newVendor.name.trim().length === 0 || submitting}
                className="w-full"
              >
                {submitting ? 'Adding...' : 'Add Vendor'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Vendor</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <Input
                placeholder="Business Name *"
                value={editForm.name}
                onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
              />
              <div>
                <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Type</label>
                <Select
                  value={editForm.type}
                  onValueChange={(v) => setEditForm((p) => ({ ...p, type: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Parts Vendor">Parts Vendor</SelectItem>
                    <SelectItem value="Service Vendor">Service Vendor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Input
                placeholder="Email"
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))}
              />
              <Input
                placeholder="Phone"
                value={editForm.phone}
                onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
              />
              <Input
                placeholder="Address"
                value={editForm.address}
                onChange={(e) => setEditForm((p) => ({ ...p, address: e.target.value }))}
              />
              <Input
                placeholder="Notes"
                value={editForm.notes}
                onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
              />
              <Input
                placeholder="Link (website)"
                value={editForm.link}
                onChange={(e) => setEditForm((p) => ({ ...p, link: e.target.value }))}
              />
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
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search vendors..."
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
          {search ? 'No vendors match your search' : 'No vendors yet — add your first one'}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((v) => (
            <div
              key={v.id}
              className="rounded-lg border border-border bg-card p-4 transition-shadow hover:shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{v.name}</p>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {v.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3 w-3" /> {v.email}
                      </span>
                    )}
                    {v.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3 w-3" /> {v.phone}
                      </span>
                    )}
                    {v.address && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" /> {v.address}
                      </span>
                    )}
                    {v.notes && (
                      <span className="text-muted-foreground/70 max-w-xs truncate">
                        {v.notes}
                      </span>
                    )}
                    {v.link && (
                      <a
                        href={v.link.startsWith('http') ? v.link : `https://${v.link}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <Link2 className="h-3 w-3" />
                        {v.link.length > 30 ? `${v.link.slice(0, 30)}...` : v.link}
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() => openEdit(v)}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={`Edit ${v.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDeleteTarget(v)}
                    className="rounded p-1 text-muted-foreground hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400"
                    aria-label={`Delete ${v.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  <span
                    className={cn(
                      'inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                      typeColors[v.type] ?? 'bg-gray-100 text-gray-600',
                    )}
                  >
                    {v.type.replace(' Vendor', '')}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Vendor</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove <strong>{deleteTarget?.name}</strong> from both vEnt and Google Contacts. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}