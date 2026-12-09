import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  ClipboardPaste,
  Download,
  Eye,
  FileUp,
  FolderOpen,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { getFieldValue, getNodes, updateNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import {
  ATTACHMENT_ACCEPT_ATTR,
  FILE_CATEGORIES,
  deleteMediaObject,
  extractMediaIdFromUrl,
  formatFileSize,
  getDownloadUrl,
  getFileKind,
  inferDefaultCategory,
  isAccessibleFileUrl,
  listAllMediaObjects,
  renameMediaObject,
  safeParseWorkOrderAttachments,
  uploadWorkOrderFile,
  validateAttachment,
  type FileCategory,
  type MediaLibraryItem,
  type WorkOrderAttachment,
} from '@/lib/work-order-files';
import { FilePreviewDialog } from '@/components/files/FilePreviewDialog';
import { FileTypeBadgeIcon } from '@/components/files/WorkOrderFileManager';

interface WorkOrderSummary {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  vin: string;
  status: string;
  attachmentsRaw: string;
  updatedAt: string;
}

interface UnifiedFileEntry {
  key: string;
  attachment: WorkOrderAttachment;
  workOrder: WorkOrderSummary | null;
  attachmentIndex: number | null;
  mediaId: string | null;
  uploadedAt: string;
}

interface QueuedUpload {
  id: string;
  file: File;
  category: FileCategory;
  note: string;
}

const CLOSED_STATUSES = new Set(['completed', 'cancelled']);

function workOrderDisplayLabel(wo: WorkOrderSummary): string {
  const main = wo.title || [wo.vehicle, wo.customer].filter(Boolean).join(' - ') || 'Untitled Work Order';
  const meta = [wo.customer, wo.vehicle].filter(Boolean).join(' · ');
  return meta && !main.toLowerCase().includes(meta.toLowerCase()) ? `${main} — ${meta}` : main;
}

export default function Files() {
  const [workOrders, setWorkOrders] = useState<WorkOrderSummary[]>([]);
  const [mediaLibrary, setMediaLibrary] = useState<MediaLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Upload into WO panel state
  const [targetWoId, setTargetWoId] = useState('');
  const [woPickerQuery, setWoPickerQuery] = useState('');
  const [includeClosedInPicker, setIncludeClosedInPicker] = useState(false);
  const [queued, setQueued] = useState<QueuedUpload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Browser filters & view
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'image' | 'pdf' | 'docs' | 'other'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [workOrderFilter, setWorkOrderFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Action dialogs
  const [previewEntry, setPreviewEntry] = useState<UnifiedFileEntry | null>(null);

  const [editEntry, setEditEntry] = useState<UnifiedFileEntry | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<FileCategory>('Other');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [moveEntry, setMoveEntry] = useState<UnifiedFileEntry | null>(null);
  const [moveTargetWoId, setMoveTargetWoId] = useState('');
  const [movingFile, setMovingFile] = useState(false);

  const [deleteEntry, setDeleteEntry] = useState<UnifiedFileEntry | null>(null);
  const [deletingFile, setDeletingFile] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [woNodes, mediaItems] = await Promise.all([
        getNodes(PROJECTS.workOrders),
        listAllMediaObjects().catch(() => [] as MediaLibraryItem[]),
      ]);

      const parsedWos: WorkOrderSummary[] = woNodes.map((n) => ({
        id: n.id,
        title: (getFieldValue(n, '/text') ?? '').trim(),
        customer: (getFieldValue(n, 'Customer') ?? '').trim(),
        vehicle: (getFieldValue(n, 'Vehicle') ?? '').trim(),
        vin: (getFieldValue(n, 'VIN') ?? '').trim(),
        status: (getFieldValue(n, '/attributes/@wostatus') ?? getFieldValue(n, 'Status') ?? '').trim().toLowerCase(),
        attachmentsRaw: getFieldValue(n, 'Attachments') ?? '',
        updatedAt: n.updatedAt ?? n.createdAt ?? '',
      }));

      parsedWos.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      setWorkOrders(parsedWos);
      setMediaLibrary(mediaItems);
    } catch {
      toast.error('Failed to load work order files');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const mediaById = useMemo(() => {
    const map = new Map<string, MediaLibraryItem>();
    mediaLibrary.forEach((item) => map.set(item.id, item));
    return map;
  }, [mediaLibrary]);

  const allEntries = useMemo<UnifiedFileEntry[]>(() => {
    const entries: UnifiedFileEntry[] = [];
    const referencedMediaIds = new Set<string>();

    for (const wo of workOrders) {
      const list = safeParseWorkOrderAttachments(wo.attachmentsRaw);
      if (!list) continue;
      list.forEach((att, idx) => {
        const mediaId = extractMediaIdFromUrl(att.url);
        const mediaMeta = mediaId ? mediaById.get(mediaId) : undefined;
        if (mediaId) referencedMediaIds.add(mediaId);

        const enriched: WorkOrderAttachment = {
          ...att,
          mimeType: att.mimeType || mediaMeta?.contentType,
          size: att.size ?? mediaMeta?.size,
          uploadedAt: att.uploadedAt || mediaMeta?.createdAt,
        };

        entries.push({
          key: `wo:${wo.id}:${idx}:${att.url}`,
          attachment: enriched,
          workOrder: wo,
          attachmentIndex: idx,
          mediaId,
          uploadedAt: enriched.uploadedAt || wo.updatedAt || '',
        });
      });
    }

    // Include any R2 media objects not yet linked to a work order so users can attach or clean them up
    for (const item of mediaLibrary) {
      if (referencedMediaIds.has(item.id)) continue;
      entries.push({
        key: `unassigned:${item.id}`,
        attachment: {
          name: item.filename,
          url: item.url,
          mimeType: item.contentType,
          size: item.size,
          uploadedAt: item.createdAt,
        },
        workOrder: null,
        attachmentIndex: null,
        mediaId: item.id,
        uploadedAt: item.createdAt,
      });
    }

    entries.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
    return entries;
  }, [workOrders, mediaLibrary, mediaById]);

  const stats = useMemo(() => {
    const uniqueSizeByUrl = new Map<string, number>();
    const woWithFiles = new Set<string>();
    let unassignedCount = 0;

    allEntries.forEach((entry) => {
      if (entry.workOrder) woWithFiles.add(entry.workOrder.id);
      else unassignedCount += 1;
      if (entry.attachment.size && !uniqueSizeByUrl.has(entry.attachment.url)) {
        uniqueSizeByUrl.set(entry.attachment.url, entry.attachment.size);
      }
    });

    const totalBytes = Array.from(uniqueSizeByUrl.values()).reduce((sum, n) => sum + n, 0);
    return {
      totalFiles: allEntries.length,
      totalBytes,
      workOrdersWithFiles: woWithFiles.size,
      unassignedCount,
    };
  }, [allEntries]);

  const pickerWorkOrders = useMemo(() => {
    const q = woPickerQuery.trim().toLowerCase();
    return workOrders.filter((wo) => {
      if (!includeClosedInPicker && CLOSED_STATUSES.has(wo.status)) return false;
      if (!q) return true;
      return `${wo.title} ${wo.customer} ${wo.vehicle} ${wo.vin}`.toLowerCase().includes(q);
    });
  }, [workOrders, woPickerQuery, includeClosedInPicker]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (workOrderFilter === 'unassigned' && entry.workOrder !== null) return false;
      if (workOrderFilter !== 'all' && workOrderFilter !== 'unassigned' && entry.workOrder?.id !== workOrderFilter) {
        return false;
      }

      if (categoryFilter !== 'all') {
        const cat = entry.attachment.category || 'Other';
        if (cat !== categoryFilter) return false;
      }

      if (typeFilter !== 'all') {
        const kind = getFileKind(entry.attachment);
        if (typeFilter === 'image' && kind !== 'image') return false;
        if (typeFilter === 'pdf' && kind !== 'pdf') return false;
        if (typeFilter === 'docs' && !['document', 'spreadsheet', 'text'].includes(kind)) return false;
        if (typeFilter === 'other' && !['video', 'audio', 'archive', 'other'].includes(kind)) return false;
      }

      if (!q) return true;
      const hay = [
        entry.attachment.name,
        entry.attachment.category ?? '',
        entry.attachment.note ?? '',
        entry.workOrder?.title ?? 'unassigned',
        entry.workOrder?.customer ?? '',
        entry.workOrder?.vehicle ?? '',
        entry.workOrder?.vin ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allEntries, search, typeFilter, categoryFilter, workOrderFilter]);

  const hasActiveFilters =
    search.trim() !== '' ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    workOrderFilter !== 'all';

  const resetBrowserFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setWorkOrderFilter('all');
  };

  const enqueueFiles = (incoming: FileList | File[]) => {
    const valid: QueuedUpload[] = [];
    Array.from(incoming).forEach((file) => {
      const problem = validateAttachment(file);
      if (problem) {
        toast.error(`${file.name}: ${problem}`);
      } else {
        valid.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          category: inferDefaultCategory(file),
          note: '',
        });
      }
    });
    if (valid.length > 0) {
      setQueued((prev) => [...prev, ...valid]);
    }
  };

  const handlePaste = (event: React.ClipboardEvent) => {
    const files: File[] = [];
    Array.from(event.clipboardData?.items ?? []).forEach((item) => {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    });
    if (files.length > 0) {
      event.preventDefault();
      enqueueFiles(files);
      toast.success(`Added ${files.length} pasted file${files.length === 1 ? '' : 's'} to upload queue`);
    }
  };

  const handlePasteButton = async () => {
    if (!navigator.clipboard?.read) {
      toast.info('Click the upload box and press Ctrl+V to paste a screenshot.');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
          files.push(new File([blob], `pasted-${Date.now()}.${ext}`, { type: imageType }));
        }
      }
      if (files.length === 0) {
        toast.info('No image found in clipboard.');
        return;
      }
      enqueueFiles(files);
    } catch {
      toast.info('Clipboard access blocked — click the upload box and press Ctrl+V instead.');
    }
  };

  const handleUploadToWorkOrder = async () => {
    if (!targetWoId) {
      toast.error('Select a Work Order first');
      return;
    }
    const targetWo = workOrders.find((wo) => wo.id === targetWoId);
    if (!targetWo) {
      toast.error('Selected Work Order not found');
      return;
    }
    const existingList = safeParseWorkOrderAttachments(targetWo.attachmentsRaw);
    if (existingList === null) {
      toast.error('Target Work Order attachments could not be read.');
      return;
    }
    if (queued.length === 0) return;

    setUploading(true);
    setUploadProgress({ current: 0, total: queued.length });

    const nextList = [...existingList];
    const remaining = [...queued];
    let uploadedCount = 0;

    try {
      for (let i = 0; i < queued.length; i += 1) {
        const item = queued[i];
        setUploadProgress({ current: i + 1, total: queued.length });

        const uploaded = await uploadWorkOrderFile(item.file, {
          category: item.category,
          note: item.note,
        });
        const candidateList = [...nextList, uploaded];
        const serialized = JSON.stringify(candidateList);
        const result = await updateNode(PROJECTS.workOrders, targetWo.id, {
          '/attributes/@woatt': serialized,
        });
        if (result.ignoredKeys.length > 0) {
          throw new Error('File uploaded, but Work Order link update failed.');
        }

        nextList.push(uploaded);
        uploadedCount += 1;
        const idx = remaining.findIndex((q) => q.id === item.id);
        if (idx !== -1) remaining.splice(idx, 1);

        setQueued([...remaining]);
        setWorkOrders((prev) =>
          prev.map((wo) => (wo.id === targetWo.id ? { ...wo, attachmentsRaw: serialized } : wo)),
        );
      }

      toast.success(
        `Uploaded ${uploadedCount} file${uploadedCount === 1 ? '' : 's'} to ${targetWo.title || 'Work Order'}`,
      );
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const openEdit = (entry: UnifiedFileEntry) => {
    setEditEntry(entry);
    setEditName(entry.attachment.name);
    const matchedCat = FILE_CATEGORIES.find((c) => c === entry.attachment.category) ?? 'Other';
    setEditCategory(matchedCat);
    setEditNote(entry.attachment.note ?? '');
  };

  const handleSaveEdit = async () => {
    if (!editEntry) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      toast.error('File name cannot be empty');
      return;
    }

    setSavingEdit(true);
    try {
      if (editEntry.mediaId && trimmedName !== editEntry.attachment.name) {
        try {
          await renameMediaObject(editEntry.mediaId, trimmedName);
        } catch {
          // Continue updating work order record
        }
      }

      if (editEntry.workOrder && editEntry.attachmentIndex !== null) {
        const list = safeParseWorkOrderAttachments(editEntry.workOrder.attachmentsRaw);
        if (list) {
          const nextList = list.map((att, idx) =>
            idx === editEntry.attachmentIndex
              ? {
                  ...att,
                  name: trimmedName,
                  category: editCategory,
                  note: editNote.trim() || undefined,
                }
              : att,
          );
          const serialized = JSON.stringify(nextList);
          await updateNode(PROJECTS.workOrders, editEntry.workOrder.id, {
            '/attributes/@woatt': serialized,
          });
        }
      }

      toast.success('File updated');
      setEditEntry(null);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update file');
    } finally {
      setSavingEdit(false);
    }
  };

  const openMoveDialog = (entry: UnifiedFileEntry) => {
    setMoveEntry(entry);
    setMoveTargetWoId(entry.workOrder?.id ?? '');
  };

  const handleConfirmMove = async () => {
    if (!moveEntry || !moveTargetWoId) return;
    if (moveEntry.workOrder?.id === moveTargetWoId) {
      setMoveEntry(null);
      return;
    }

    const destWo = workOrders.find((w) => w.id === moveTargetWoId);
    if (!destWo) {
      toast.error('Destination Work Order not found');
      return;
    }
    const destList = safeParseWorkOrderAttachments(destWo.attachmentsRaw);
    if (destList === null) {
      toast.error('Destination Work Order attachments are unreadable.');
      return;
    }

    setMovingFile(true);
    try {
      // 1. Add to destination work order if not already present
      const alreadyThere = destList.some((att) => att.url === moveEntry.attachment.url);
      const nextDestList = alreadyThere ? destList : [...destList, moveEntry.attachment];
      await updateNode(PROJECTS.workOrders, destWo.id, {
        '/attributes/@woatt': JSON.stringify(nextDestList),
      });

      // 2. Remove from source work order if it came from one
      if (moveEntry.workOrder && moveEntry.attachmentIndex !== null) {
        const srcList = safeParseWorkOrderAttachments(moveEntry.workOrder.attachmentsRaw);
        if (srcList) {
          const nextSrcList = srcList.filter((_, idx) => idx !== moveEntry.attachmentIndex);
          await updateNode(PROJECTS.workOrders, moveEntry.workOrder.id, {
            '/attributes/@woatt': JSON.stringify(nextSrcList),
          });
        }
      }

      toast.success(
        moveEntry.workOrder
          ? `Moved ${moveEntry.attachment.name} to ${destWo.title || 'Work Order'}`
          : `Attached ${moveEntry.attachment.name} to ${destWo.title || 'Work Order'}`,
      );
      setMoveEntry(null);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to move file');
    } finally {
      setMovingFile(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteEntry) return;
    setDeletingFile(true);
    try {
      let remainingRefCount = allEntries.filter(
        (e) => e.key !== deleteEntry.key && e.attachment.url === deleteEntry.attachment.url && e.workOrder !== null,
      ).length;

      if (deleteEntry.workOrder && deleteEntry.attachmentIndex !== null) {
        const list = safeParseWorkOrderAttachments(deleteEntry.workOrder.attachmentsRaw);
        if (list) {
          const nextList = list.filter((_, idx) => idx !== deleteEntry.attachmentIndex);
          await updateNode(PROJECTS.workOrders, deleteEntry.workOrder.id, {
            '/attributes/@woatt': JSON.stringify(nextList),
          });
          if (nextList.some((att) => att.url === deleteEntry.attachment.url)) {
            remainingRefCount += 1;
          }
        }
      }

      if (deleteEntry.mediaId && remainingRefCount === 0) {
        try {
          await deleteMediaObject(deleteEntry.mediaId);
        } catch {
          // Best-effort storage cleanup
        }
      }

      toast.success(`Deleted ${deleteEntry.attachment.name}`);
      setDeleteEntry(null);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete file');
    } finally {
      setDeletingFile(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <FolderOpen className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight">Files</h1>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Files</h1>
          <p className="text-sm text-muted-foreground">
            Upload, organize, preview, and attach files to any work order.
          </p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total files</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{stats.totalFiles}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Storage used</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatFileSize(stats.totalBytes) || '0 B'}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Work orders with files</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{stats.workOrdersWithFiles}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Unassigned library files</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{stats.unassignedCount}</p>
        </div>
      </div>

      {/* Upload into Work Order Card */}
      <section
        className="rounded-xl border border-border bg-card p-4 space-y-4"
        onPaste={handlePaste}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Upload Files into a Work Order</h2>
            <p className="text-xs text-muted-foreground">
              Choose the destination work order, then drop, browse, or paste files (up to 25 MB each).
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs text-muted-foreground hover:text-foreground"
            onClick={handlePasteButton}
            disabled={uploading}
          >
            <ClipboardPaste className="mr-1.5 h-3.5 w-3.5" />
            Paste image
          </Button>
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)_auto] md:items-center">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={woPickerQuery}
              onChange={(e) => setWoPickerQuery(e.target.value)}
              placeholder="Filter work orders..."
              className="h-10 pl-8 text-xs"
            />
          </div>

          <select
            value={targetWoId}
            onChange={(e) => setTargetWoId(e.target.value)}
            aria-label="Destination work order"
            className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">Select a work order ({pickerWorkOrders.length} shown)...</option>
            {pickerWorkOrders.map((wo) => (
              <option key={wo.id} value={wo.id}>
                {workOrderDisplayLabel(wo)}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 text-xs text-muted-foreground whitespace-nowrap">
            <input
              type="checkbox"
              checked={includeClosedInPicker}
              onChange={(e) => setIncludeClosedInPicker(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Include completed
          </label>
        </div>

        <div
          role="button"
          tabIndex={0}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files?.length) enqueueFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center transition-colors focus:outline-none focus:ring-2 focus:ring-ring',
            dragging
              ? 'border-primary bg-primary/5 text-primary'
              : 'border-border bg-muted/20 text-muted-foreground hover:bg-muted/40',
          )}
        >
          <FileUp className="h-6 w-6" />
          <p className="text-sm font-medium text-foreground">
            Drop files here, click to browse, or press Ctrl+V to paste
          </p>
          <p className="text-xs text-muted-foreground">
            Images, PDF, Office docs, TXT/CSV/JSON/LOG, ZIP, video/audio &middot; up to 25 MB each
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT_ATTR}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) enqueueFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {queued.length > 0 && (
          <div className="space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                Upload queue ({queued.length} file{queued.length === 1 ? '' : 's'})
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setQueued([])}
                  disabled={uploading}
                >
                  Clear queue
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleUploadToWorkOrder}
                  disabled={uploading || !targetWoId}
                >
                  {uploading ? (
                    <>
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      {uploadProgress
                        ? `Uploading ${uploadProgress.current}/${uploadProgress.total}...`
                        : 'Uploading...'}
                    </>
                  ) : (
                    <>
                      <FileUp className="mr-1.5 h-3.5 w-3.5" />
                      Upload to Work Order
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              {queued.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 rounded-md border border-border bg-background p-2 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <FileTypeBadgeIcon file={{ name: item.file.name, mimeType: item.file.type }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium">{item.file.name}</p>
                      <p className="text-[11px] text-muted-foreground">{formatFileSize(item.file.size)}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
                    <select
                      value={item.category}
                      onChange={(e) => {
                        const nextCat = e.target.value as FileCategory;
                        setQueued((prev) =>
                          prev.map((q) => (q.id === item.id ? { ...q, category: nextCat } : q)),
                        );
                      }}
                      disabled={uploading}
                      className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                    >
                      {FILE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={item.note}
                      onChange={(e) => {
                        const nextNote = e.target.value;
                        setQueued((prev) =>
                          prev.map((q) => (q.id === item.id ? { ...q, note: nextNote } : q)),
                        );
                      }}
                      disabled={uploading}
                      placeholder="Optional note..."
                      className="h-8 w-full text-xs sm:w-48"
                    />
                    <button
                      type="button"
                      onClick={() => setQueued((prev) => prev.filter((q) => q.id !== item.id))}
                      disabled={uploading}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename, work order, customer, vehicle, VIN, or note..."
              className="pl-9"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetBrowserFilters}
              disabled={!hasActiveFilters}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Filter Reset
            </Button>
            <div className="inline-flex rounded-md border border-border bg-card p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={cn(
                  'rounded px-2 py-1 text-xs',
                  viewMode === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
                aria-label="Grid view"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={cn(
                  'rounded px-2 py-1 text-xs',
                  viewMode === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
                aria-label="List view"
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([
            ['all', 'All types'],
            ['image', 'Images'],
            ['pdf', 'PDFs'],
            ['docs', 'Docs & Text'],
            ['other', 'Media & Other'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTypeFilter(key)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                typeFilter === key
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80',
              )}
            >
              {label}
            </button>
          ))}

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="h-8 rounded-full border-0 bg-muted px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="all">All categories</option>
            {FILE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={workOrderFilter}
            onChange={(e) => setWorkOrderFilter(e.target.value)}
            aria-label="Filter by work order"
            className="h-8 max-w-xs rounded-full border-0 bg-muted px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="all">All work orders</option>
            <option value="unassigned">Unassigned library files ({stats.unassignedCount})</option>
            {workOrders
              .filter((wo) => (safeParseWorkOrderAttachments(wo.attachmentsRaw)?.length ?? 0) > 0)
              .map((wo) => (
                <option key={wo.id} value={wo.id}>
                  {workOrderDisplayLabel(wo)}
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* File Grid / List */}
      {filteredEntries.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-6 py-16 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <p className="mt-3 text-sm font-medium">No files match the current filters</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Upload files above into a work order, or reset your filters to view everything.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredEntries.map((entry) => {
            const accessible = isAccessibleFileUrl(entry.attachment.url);
            const isImage = accessible && getFileKind(entry.attachment) === 'image';
            return (
              <div
                key={entry.key}
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/30"
              >
                <button
                  type="button"
                  onClick={() => accessible && setPreviewEntry(entry)}
                  disabled={!accessible}
                  className="flex h-36 w-full items-center justify-center overflow-hidden bg-muted/40"
                >
                  {isImage ? (
                    <img
                      src={entry.attachment.url}
                      alt={entry.attachment.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <FileTypeBadgeIcon file={entry.attachment} className="h-10 w-10" />
                  )}
                </button>

                <div className="flex flex-1 flex-col gap-1.5 p-3">
                  <button
                    type="button"
                    onClick={() => accessible && setPreviewEntry(entry)}
                    disabled={!accessible}
                    className="truncate text-left text-xs font-semibold hover:text-primary hover:underline"
                    title={entry.attachment.name}
                  >
                    {entry.attachment.name}
                  </button>

                  <p className="truncate text-[11px] text-muted-foreground" title={entry.workOrder ? workOrderDisplayLabel(entry.workOrder) : 'Unassigned'}>
                    {entry.workOrder ? workOrderDisplayLabel(entry.workOrder) : 'Unassigned library file'}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    {entry.attachment.category && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">
                        {entry.attachment.category}
                      </span>
                    )}
                    {entry.attachment.size != null && entry.attachment.size > 0 && (
                      <span>{formatFileSize(entry.attachment.size)}</span>
                    )}
                    {entry.uploadedAt && (
                      <span>{new Date(entry.uploadedAt).toLocaleDateString()}</span>
                    )}
                  </div>

                  {entry.attachment.note && (
                    <p className="truncate text-[11px] text-muted-foreground" title={entry.attachment.note}>
                      {entry.attachment.note}
                    </p>
                  )}

                  <div className="mt-auto flex items-center justify-end gap-1 border-t border-border pt-2">
                    {accessible && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewEntry(entry)}
                          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="Preview"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={getDownloadUrl(entry.attachment.url)}
                          download={entry.attachment.name}
                          className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="Download"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => openMoveDialog(entry)}
                      className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      title={entry.workOrder ? 'Move to another work order' : 'Attach to work order'}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(entry)}
                      className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      title="Rename / edit details"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteEntry(entry)}
                      className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="Delete file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                  <th className="px-4 py-2.5 font-medium">File</th>
                  <th className="px-4 py-2.5 font-medium">Work Order</th>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium text-right">Size</th>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredEntries.map((entry) => {
                  const accessible = isAccessibleFileUrl(entry.attachment.url);
                  return (
                    <tr key={entry.key} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <FileTypeBadgeIcon file={entry.attachment} />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => accessible && setPreviewEntry(entry)}
                              disabled={!accessible}
                              className="block max-w-[260px] truncate font-medium hover:text-primary hover:underline"
                            >
                              {entry.attachment.name}
                            </button>
                            {entry.attachment.note && (
                              <p className="max-w-[260px] truncate text-[11px] text-muted-foreground">
                                {entry.attachment.note}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        <span className="block max-w-[240px] truncate">
                          {entry.workOrder ? workOrderDisplayLabel(entry.workOrder) : 'Unassigned'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.attachment.category ? (
                          <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium">
                            {entry.attachment.category}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                        {formatFileSize(entry.attachment.size) || '—'}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                        {entry.uploadedAt ? new Date(entry.uploadedAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          {accessible && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPreviewEntry(entry)}
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                title="Preview"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <a
                                href={getDownloadUrl(entry.attachment.url)}
                                download={entry.attachment.name}
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                title="Download"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => openMoveDialog(entry)}
                            className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            title={entry.workOrder ? 'Move to another work order' : 'Attach to work order'}
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(entry)}
                            className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            title="Rename / edit details"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteEntry(entry)}
                            className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            title="Delete file"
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
        </div>
      )}

      {/* Preview Dialog */}
      <FilePreviewDialog
        file={previewEntry?.attachment ?? null}
        open={Boolean(previewEntry)}
        onOpenChange={(open) => {
          if (!open) setPreviewEntry(null);
        }}
        subtitle={previewEntry?.workOrder ? workOrderDisplayLabel(previewEntry.workOrder) : 'Unassigned library file'}
      />

      {/* Edit Details Dialog */}
      <Dialog
        open={Boolean(editEntry)}
        onOpenChange={(open) => {
          if (!open) setEditEntry(null);
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Edit File Details</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-1">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">File Name</label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            {editEntry?.workOrder && (
              <>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Category</label>
                  <Select value={editCategory} onValueChange={(v) => setEditCategory(v as FileCategory)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FILE_CATEGORIES.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Note</label>
                  <Input
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="Optional note..."
                  />
                </div>
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditEntry(null)} disabled={savingEdit}>
                Cancel
              </Button>
              <Button onClick={handleSaveEdit} disabled={savingEdit || !editName.trim()}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Move / Attach to Work Order Dialog */}
      <Dialog
        open={Boolean(moveEntry)}
        onOpenChange={(open) => {
          if (!open) setMoveEntry(null);
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>
              {moveEntry?.workOrder ? 'Move File to Another Work Order' : 'Attach File to Work Order'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-1">
            <p className="text-xs text-muted-foreground">
              File: <span className="font-medium text-foreground">{moveEntry?.attachment.name}</span>
            </p>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Destination Work Order</label>
              <select
                value={moveTargetWoId}
                onChange={(e) => setMoveTargetWoId(e.target.value)}
                className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">Select a work order...</option>
                {workOrders.map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    {workOrderDisplayLabel(wo)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setMoveEntry(null)} disabled={movingFile}>
                Cancel
              </Button>
              <Button onClick={handleConfirmMove} disabled={movingFile || !moveTargetWoId}>
                {movingFile ? 'Saving...' : moveEntry?.workOrder ? 'Move File' : 'Attach File'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(deleteEntry)}
        onOpenChange={(open) => {
          if (!open) setDeleteEntry(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete file?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <span className="font-medium text-foreground">{deleteEntry?.attachment.name}</span>
              {deleteEntry?.workOrder ? ` from ${deleteEntry.workOrder.title || 'this work order'}` : ' from cloud storage'}?
              If no other work order references it, the stored file will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingFile}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              disabled={deletingFile}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingFile ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
