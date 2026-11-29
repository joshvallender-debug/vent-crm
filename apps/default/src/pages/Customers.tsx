import { useEffect, useState, useCallback } from 'react';
import { Search, Plus, Phone, Mail, MapPin, Link2, Users, Pencil, Trash2, Car } from 'lucide-react';
import { getNodes, getFieldValue, getFieldNumber, createNode, updateNode, deleteNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { syncCustomer, syncDeleteCustomer } from '@/lib/google-sync';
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



interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: string;
  address: string;
  notes: string;
  referral: string;
  link: string;
  laborRate: number | null;
  partMarkup: number | null;
  vehicles: string[];
}

export default function Customers() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', email: '', phone: '', address: '', referral: '', link: '', laborRate: '', markup: '' });
  const [submitting, setSubmitting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [editForm, setEditForm] = useState({ name: '', email: '', phone: '', address: '', referral: '', link: '', status: '', laborRate: '', markup: '' });
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, vehicleRows] = await Promise.all([
        getNodes(PROJECTS.customers),
        getNodes(PROJECTS.vehicles),
      ]);
      const vehicleNamesByCustomer = new Map<string, string[]>();
      vehicleRows.forEach((r) => {
        const customer = (getFieldValue(r, 'Customer') ?? '').trim().toLowerCase();
        const vehicle = getFieldValue(r, '/text') ?? '';
        if (!customer || !vehicle) return;
        const names = vehicleNamesByCustomer.get(customer) ?? [];
        names.push(vehicle);
        vehicleNamesByCustomer.set(customer, names);
      });
      setCustomers(
        rows.map((r) => ({
          id: r.id,
          name: getFieldValue(r, '/text') ?? '',
          email: getFieldValue(r, 'Email') ?? '',
          phone: getFieldValue(r, 'Phone') ?? '',
          status: getFieldValue(r, 'Status') ?? '',
          address: getFieldValue(r, 'Address') ?? '',
          notes: getFieldValue(r, 'Notes') ?? '',
          referral: getFieldValue(r, 'Referral') ?? '',
          link: getFieldValue(r, 'Link') ?? '',
          laborRate: getFieldNumber(r, 'Labor Rate'),
          partMarkup: getFieldNumber(r, 'Part Markup'),
          vehicles: vehicleNamesByCustomer.get((getFieldValue(r, '/text') ?? '').trim().toLowerCase()) ?? [],
        })),
      );
    } catch {
      // empty
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const handleCreate = async () => {
    const name = newCustomer.name.trim();
    const hasEnough = name.length > 0;
    if (!hasEnough) return;
    setSubmitting(true);
    try {
      const fields: Record<string, string> = {
        '/text': name,
        Email: newCustomer.email.trim(),
        Phone: newCustomer.phone.trim(),
        Address: newCustomer.address.trim(),
        Status: 'Lead',
        Referral: newCustomer.referral.trim(),
        Link: newCustomer.link.trim(),
      };
      if (newCustomer.laborRate.trim()) fields['Labor Rate'] = newCustomer.laborRate.trim();
      if (newCustomer.markup.trim()) fields['Part Markup'] = newCustomer.markup.trim();
      await createNode(PROJECTS.customers, fields);
      setDialogOpen(false);
      setNewCustomer({ name: '', email: '', phone: '', address: '', referral: '', link: '', laborRate: '', markup: '' });
      await fetchCustomers();
      toast.success(`${name} added`);
      syncCustomer({ name, phone: fields.Phone, email: fields.Email, address: fields.Address });
    } catch (err) {
      toast.error(`Failed to add: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setEditForm({
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      referral: c.referral,
      link: c.link,
      status: c.status,
      laborRate: c.laborRate != null ? String(c.laborRate) : '',
      markup: c.partMarkup != null ? String(c.partMarkup) : '',
    });
    setEditOpen(true);
  };

  const handleUpdate = async () => {
    const hasEditName = editing;
    const hasNameText = editForm.name.trim().length > 0;
    if (!hasEditName || !hasNameText) return;
    setSubmitting(true);
    try {
      const fields: Record<string, string> = {
        '/text': editForm.name.trim(),
        Email: editForm.email.trim(),
        Phone: editForm.phone.trim(),
        Address: editForm.address.trim(),
        Status: editForm.status,
        Referral: editForm.referral.trim(),
        Link: editForm.link.trim(),
        'Labor Rate': editForm.laborRate.trim(),
        'Part Markup': editForm.markup.trim(),
      };
      await updateNode(PROJECTS.customers, editing.id, fields);
      setEditOpen(false);
      setEditing(null);
      await fetchCustomers();
      toast.success(`${editForm.name.trim()} updated`);
      syncCustomer({
        name: editForm.name.trim(),
        phone: fields.Phone,
        email: fields.Email,
        address: fields.Address,
      });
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
      await deleteNode(PROJECTS.customers, deleteTarget.id);
      toast.success(`${deleteTarget.name} deleted`);
      syncDeleteCustomer(deleteTarget.name);
      setDeleteTarget(null);
      await fetchCustomers();
    } catch (err) {
      toast.error(`Failed to delete: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setDeleting(false);
    }
  };

  const filtered = customers.filter((c) => {
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      c.referral.toLowerCase().includes(q)
    );
  });

  const statusColors: Record<string, string> = {
    Active: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
    Lead: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    Inactive: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Customers</h1>
          <p className="text-sm text-muted-foreground">{filtered.length} customer{filtered.length !== 1 ? 's' : ''}</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="mr-1.5 h-4 w-4" /> Add Customer
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New Customer</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <Input
                placeholder="Full Name *"
                value={newCustomer.name}
                onChange={(e) => setNewCustomer((p) => ({ ...p, name: e.target.value }))}
              />
              <Input
                placeholder="Email"
                type="email"
                value={newCustomer.email}
                onChange={(e) => setNewCustomer((p) => ({ ...p, email: e.target.value }))}
              />
              <Input
                placeholder="Phone"
                value={newCustomer.phone}
                onChange={(e) => setNewCustomer((p) => ({ ...p, phone: e.target.value }))}
              />
              <Input
                placeholder="Address"
                value={newCustomer.address}
                onChange={(e) => setNewCustomer((p) => ({ ...p, address: e.target.value }))}
              />
              <Input
                placeholder="Referred by (name)"
                value={newCustomer.referral}
                onChange={(e) => setNewCustomer((p) => ({ ...p, referral: e.target.value }))}
              />
              <Input
                placeholder="Link (website, social, etc.)"
                value={newCustomer.link}
                onChange={(e) => setNewCustomer((p) => ({ ...p, link: e.target.value }))}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  placeholder="Labor Rate ($/hr)"
                  value={newCustomer.laborRate}
                  onChange={(e) => setNewCustomer((p) => ({ ...p, laborRate: e.target.value }))}
                />
                <Input
                  placeholder="Part Markup (%)"
                  value={newCustomer.markup}
                  onChange={(e) => setNewCustomer((p) => ({ ...p, markup: e.target.value }))}
                />
              </div>
              <Button
                onClick={handleCreate}
                disabled={newCustomer.name.trim().length === 0 || submitting}
                className="w-full"
              >
                {submitting ? 'Adding...' : 'Add Customer'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Customer</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-2">
              <Input
                placeholder="Full Name *"
                value={editForm.name}
                onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
              />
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
                placeholder="Referred by (name)"
                value={editForm.referral}
                onChange={(e) => setEditForm((p) => ({ ...p, referral: e.target.value }))}
              />
              <Input
                placeholder="Link (website, social, etc.)"
                value={editForm.link}
                onChange={(e) => setEditForm((p) => ({ ...p, link: e.target.value }))}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  placeholder="Labor Rate ($/hr)"
                  value={editForm.laborRate}
                  onChange={(e) => setEditForm((p) => ({ ...p, laborRate: e.target.value }))}
                />
                <Input
                  placeholder="Part Markup (%)"
                  value={editForm.markup}
                  onChange={(e) => setEditForm((p) => ({ ...p, markup: e.target.value }))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Status</label>
                <Select
                  value={editForm.status}
                  onValueChange={(v) => setEditForm((p) => ({ ...p, status: v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Lead">Lead</SelectItem>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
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
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search customers..."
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
          {search ? 'No customers match your search' : 'No customers yet - add your first one'}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((c) => (
            <div
              key={c.id}
              className="rounded-lg border border-border bg-card p-4 transition-shadow hover:shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.name}</p>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {c.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3 w-3" /> {c.email}
                      </span>
                    )}
                    {c.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3 w-3" /> {c.phone}
                      </span>
                    )}
                    {c.address && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" /> {c.address}
                      </span>
                    )}
                    {c.laborRate != null && (
                      <span className="inline-flex items-center gap-1 font-medium text-foreground" title="Labor Rate">
                        ${c.laborRate}/hr
                      </span>
                    )}
                    {c.partMarkup != null && (
                      <span className="inline-flex items-center gap-1 font-medium text-foreground" title="Part Markup">
                        +{c.partMarkup}% parts
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3 shrink-0" />
                      <input
                        defaultValue={c.referral}
                        placeholder="referred by..."
                        className="w-28 border-0 bg-transparent p-0 text-xs text-muted-foreground placeholder:text-muted-foreground focus:outline-none"
                        onBlur={async (e) => {
                          if (e.target.value !== c.referral) {
                            await updateNode(PROJECTS.customers, c.id, { Referral: e.target.value });
                            fetchCustomers();
                          }
                        }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            const val = (e.target as HTMLInputElement).value;
                            if (val !== c.referral) {
                              await updateNode(PROJECTS.customers, c.id, { Referral: val });
                              fetchCustomers();
                            }
                          }
                        }}
                      />
                    </span>
                    {c.link && (
                      <a
                        href={c.link.startsWith('http') ? c.link : `https://${c.link}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <Link2 className="h-3 w-3" />
                        {c.link.length > 30 ? `${c.link.slice(0, 30)}...` : c.link}
                      </a>
                    )}
                  </div>
                  {c.vehicles.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border pt-2 text-xs">
                      <Car className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="font-medium text-muted-foreground">Vehicles:</span>
                      {c.vehicles.map((vehicle) => (
                        <span key={vehicle} className="rounded-full bg-muted px-2 py-0.5 text-foreground">{vehicle}</span>
                      ))}
                    </div>
                  )}
                  {c.notes && (
                    <p className="mt-1.5 whitespace-pre-wrap border-t border-border pt-1.5 text-xs text-muted-foreground">
                      {c.notes}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() => openEdit(c)}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={`Edit ${c.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDeleteTarget(c)}
                    className="rounded p-1 text-muted-foreground hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400"
                    aria-label={`Delete ${c.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  <span
                    className={cn(
                      'inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                      statusColors[c.status] ?? 'bg-gray-100 text-gray-600',
                    )}
                  >
                    {c.status}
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
            <AlertDialogTitle>Delete Customer</AlertDialogTitle>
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
