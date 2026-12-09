import { useRef, useState } from 'react';
import {
  ClipboardPaste,
  Download,
  Eye,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileUp,
  FileVideo,
  File as FileIcon,
  Loader2,
  Paperclip,
  Pencil,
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
import { updateNode } from '@/lib/genesis-data';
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
  renameMediaObject,
  safeParseWorkOrderAttachments,
  uploadWorkOrderFile,
  validateAttachment,
  type FileCategory,
  type WorkOrderAttachment,
} from '@/lib/work-order-files';
import { FilePreviewDialog } from './FilePreviewDialog';

interface QueuedFile {
  id: string;
  file: File;
  category: FileCategory;
  note: string;
}

interface WorkOrderFileManagerProps {
  workOrderId: string;
  workOrderLabel?: string;
  attachmentsRaw: string;
  onAttachmentsUpdated: (nextRaw: string) => void;
  /** Optional count of other work orders referencing a given media URL (to avoid deleting shared media from R2). */
  isMediaReferencedElsewhere?: (url: string, currentWorkOrderId: string) => boolean;
}

export function FileTypeBadgeIcon({ file, className }: { file: { name: string; mimeType?: string }; className?: string }) {
  const kind = getFileKind(file);
  const cls = cn('h-4 w-4 shrink-0', className);
  switch (kind) {
    case 'image':
      return <FileImage className={cn(cls, 'text-sky-600 dark:text-sky-400')} />;
    case 'pdf':
      return <FileText className={cn(cls, 'text-rose-600 dark:text-rose-400')} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={cn(cls, 'text-emerald-600 dark:text-emerald-400')} />;
    case 'document':
    case 'text':
      return <FileText className={cn(cls, 'text-blue-600 dark:text-blue-400')} />;
    case 'video':
      return <FileVideo className={cn(cls, 'text-purple-600 dark:text-purple-400')} />;
    case 'audio':
      return <FileAudio className={cn(cls, 'text-pink-600 dark:text-pink-400')} />;
    case 'archive':
      return <FileArchive className={cn(cls, 'text-amber-600 dark:text-amber-400')} />;
    default:
      return <FileIcon className={cn(cls, 'text-muted-foreground')} />;
  }
}

export function WorkOrderFileManager({
  workOrderId,
  workOrderLabel,
  attachmentsRaw,
  onAttachmentsUpdated,
  isMediaReferencedElsewhere,
}: WorkOrderFileManagerProps) {
  const savedAttachments = safeParseWorkOrderAttachments(attachmentsRaw);

  const [queued, setQueued] = useState<QueuedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);

  const [previewFile, setPreviewFile] = useState<WorkOrderAttachment | null>(null);

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<FileCategory>('Other');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  const enqueueFiles = (incoming: FileList | File[]) => {
    const valid: QueuedFile[] = [];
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

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    if (event.dataTransfer.files?.length) {
      enqueueFiles(event.dataTransfer.files);
    }
  };

  const handlePasteEvent = (event: React.ClipboardEvent) => {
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

  const handlePasteFromClipboardButton = async () => {
    if (!navigator.clipboard?.read) {
      toast.info('Press Ctrl+V while focused in the drop area to paste a screenshot or file.');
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
        toast.info('No image found in clipboard. You can also drag & drop or press Ctrl+V.');
        return;
      }
      enqueueFiles(files);
    } catch {
      toast.info('Clipboard access blocked — click the upload box and press Ctrl+V instead.');
    }
  };

  const handleUploadAll = async () => {
    if (savedAttachments === null) {
      toast.error('Existing attachment list is unreadable; upload cancelled to protect data.');
      return;
    }
    if (queued.length === 0) return;

    setUploading(true);
    setUploadProgress({ current: 0, total: queued.length });

    const nextList = [...savedAttachments];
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

        const result = await updateNode(PROJECTS.workOrders, workOrderId, {
          '/attributes/@woatt': serialized,
        });
        if (result.ignoredKeys.length > 0) {
          throw new Error('The file uploaded, but its link was not accepted by the Work Order.');
        }

        nextList.push(uploaded);
        uploadedCount += 1;
        const idx = remaining.findIndex((q) => q.id === item.id);
        if (idx !== -1) remaining.splice(idx, 1);

        setQueued([...remaining]);
        onAttachmentsUpdated(serialized);
      }

      toast.success(`Uploaded ${uploadedCount} file${uploadedCount === 1 ? '' : 's'} to Work Order`);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'try again';
      toast.error(
        uploadedCount > 0
          ? `Uploaded ${uploadedCount} file${uploadedCount === 1 ? '' : 's'}; stopped on next file: ${detail}`
          : `Upload failed: ${detail}`,
      );
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const openEditDialog = (index: number) => {
    if (!savedAttachments || !savedAttachments[index]) return;
    const item = savedAttachments[index];
    setEditingIndex(index);
    setEditName(item.name);
    const matchedCat = FILE_CATEGORIES.find((c) => c === item.category) ?? 'Other';
    setEditCategory(matchedCat);
    setEditNote(item.note ?? '');
  };

  const handleSaveEdit = async () => {
    if (editingIndex === null || !savedAttachments || !savedAttachments[editingIndex]) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      toast.error('File name cannot be empty');
      return;
    }

    setSavingEdit(true);
    try {
      const target = savedAttachments[editingIndex];
      const mediaId = extractMediaIdFromUrl(target.url);
      if (mediaId && trimmedName !== target.name) {
        try {
          await renameMediaObject(mediaId, trimmedName);
        } catch {
          // Non-fatal: still update the work order metadata
        }
      }

      const nextList = savedAttachments.map((att, idx) =>
        idx === editingIndex
          ? {
              ...att,
              name: trimmedName,
              category: editCategory,
              note: editNote.trim() || undefined,
            }
          : att,
      );
      const serialized = JSON.stringify(nextList);
      await updateNode(PROJECTS.workOrders, workOrderId, {
        '/attributes/@woatt': serialized,
      });
      onAttachmentsUpdated(serialized);
      setEditingIndex(null);
      toast.success('File details updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update file details');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleteIndex === null || !savedAttachments || !savedAttachments[deleteIndex]) return;
    const target = savedAttachments[deleteIndex];
    setDeleting(true);
    try {
      const nextList = savedAttachments.filter((_, idx) => idx !== deleteIndex);
      const serialized = JSON.stringify(nextList);
      await updateNode(PROJECTS.workOrders, workOrderId, {
        '/attributes/@woatt': serialized,
      });

      const mediaId = extractMediaIdFromUrl(target.url);
      const referencedElsewhere =
        nextList.some((att) => att.url === target.url) ||
        Boolean(isMediaReferencedElsewhere?.(target.url, workOrderId));

      if (mediaId && !referencedElsewhere) {
        try {
          await deleteMediaObject(mediaId);
        } catch {
          // Work order link already removed; R2 cleanup is best-effort
        }
      }

      onAttachmentsUpdated(serialized);
      setDeleteIndex(null);
      toast.success(`Removed ${target.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove file');
    } finally {
      setDeleting(false);
    }
  };

  const pendingDeleteFile =
    deleteIndex !== null && savedAttachments ? savedAttachments[deleteIndex] ?? null : null;

  return (
    <div
      className="rounded-lg border border-border bg-card p-3 space-y-3"
      onClick={(e) => e.stopPropagation()}
      onPaste={handlePasteEvent}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-primary" />
          <span className="font-medium text-foreground">
            Files
            {savedAttachments && savedAttachments.length > 0 && (
              <span className="ml-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground tabular-nums">
                {savedAttachments.length}
              </span>
            )}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
          onClick={handlePasteFromClipboardButton}
          disabled={uploading}
        >
          <ClipboardPaste className="mr-1.5 h-3.5 w-3.5" />
          Paste image
        </Button>
      </div>

      {/* Dropzone */}
      <div
        role="button"
        tabIndex={0}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragging(false);
        }}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-4 text-center transition-colors focus:outline-none focus:ring-2 focus:ring-ring',
          dragging
            ? 'border-primary bg-primary/5 text-primary'
            : 'border-border bg-muted/20 text-muted-foreground hover:bg-muted/40',
        )}
      >
        <FileUp className="h-5 w-5" />
        <p className="text-xs font-medium text-foreground">
          Drop files here, click to browse, or press Ctrl+V to paste
        </p>
        <p className="text-[11px] text-muted-foreground">
          Images, PDF, Office docs, TXT/CSV/JSON/LOG, ZIP, video/audio &middot; up to 25 MB each
        </p>
        <input
          ref={inputRef}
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

      {/* Queued files ready to upload */}
      {queued.length > 0 && (
        <div className="space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              Ready to upload ({queued.length} file{queued.length === 1 ? '' : 's'})
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setQueued([])}
                disabled={uploading}
              >
                Clear queue
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs"
                onClick={handleUploadAll}
                disabled={uploading || savedAttachments === null}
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
                    Upload {queued.length} file{queued.length === 1 ? '' : 's'}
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
                    <p className="truncate text-xs font-medium text-foreground">{item.file.name}</p>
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
                    aria-label={`Category for ${item.file.name}`}
                    className="h-8 rounded-md border border-border bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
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
                    className="h-8 w-full text-xs sm:w-40"
                  />
                  <button
                    type="button"
                    onClick={() => setQueued((prev) => prev.filter((q) => q.id !== item.id))}
                    disabled={uploading}
                    aria-label={`Remove ${item.file.name} from queue`}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Saved files list */}
      {savedAttachments === null ? (
        <p className="text-[11px] text-destructive">
          Saved attachment links could not be read. New files are not added to avoid overwriting them.
        </p>
      ) : savedAttachments.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">No files attached to this work order yet.</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {savedAttachments.map((att, index) => {
            const accessible = isAccessibleFileUrl(att.url);
            const isImage = accessible && getFileKind(att) === 'image';
            return (
              <div
                key={`${att.url}-${index}`}
                className="flex items-center gap-2.5 rounded-lg border border-border bg-background p-2 transition-colors hover:border-primary/30"
              >
                {isImage ? (
                  <button
                    type="button"
                    onClick={() => setPreviewFile(att)}
                    className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-border bg-muted"
                    title={`Preview ${att.name}`}
                  >
                    <img
                      src={att.url}
                      alt={att.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => accessible && setPreviewFile(att)}
                    disabled={!accessible}
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40"
                    title={accessible ? `Preview ${att.name}` : 'Link unavailable'}
                  >
                    <FileTypeBadgeIcon file={att} className="h-5 w-5" />
                  </button>
                )}

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => accessible && setPreviewFile(att)}
                    disabled={!accessible}
                    className="block max-w-full truncate text-left text-xs font-medium text-foreground hover:text-primary hover:underline disabled:cursor-default disabled:no-underline"
                    title={att.name}
                  >
                    {att.name}
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    {att.category && (
                      <span className="rounded bg-muted px-1.5 py-0.25 text-[10px] font-medium">
                        {att.category}
                      </span>
                    )}
                    {att.size != null && att.size > 0 && <span>{formatFileSize(att.size)}</span>}
                    {att.uploadedAt && (
                      <span>{new Date(att.uploadedAt).toLocaleDateString()}</span>
                    )}
                    {!accessible && <span className="text-destructive">Link unavailable</span>}
                  </div>
                  {att.note && (
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground" title={att.note}>
                      {att.note}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  {accessible && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewFile(att)}
                        className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Preview"
                        aria-label={`Preview ${att.name}`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <a
                        href={getDownloadUrl(att.url)}
                        download={att.name}
                        className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Download"
                        aria-label={`Download ${att.name}`}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditDialog(index)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Rename / edit details"
                    aria-label={`Edit ${att.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteIndex(index)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    title="Delete file"
                    aria-label={`Delete ${att.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview modal */}
      <FilePreviewDialog
        file={previewFile}
        open={Boolean(previewFile)}
        onOpenChange={(open) => {
          if (!open) setPreviewFile(null);
        }}
        subtitle={workOrderLabel}
      />

      {/* Rename / Edit Details dialog */}
      <Dialog
        open={editingIndex !== null}
        onOpenChange={(open) => {
          if (!open) setEditingIndex(null);
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Edit File Details</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-1">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">File Name</label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="filename.pdf"
              />
            </div>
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
                placeholder="Optional note about this file..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditingIndex(null)} disabled={savingEdit}>
                Cancel
              </Button>
              <Button onClick={handleSaveEdit} disabled={savingEdit || !editName.trim()}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog
        open={deleteIndex !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteIndex(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete file?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove <span className="font-medium text-foreground">{pendingDeleteFile?.name}</span> from this work order?
              If no other work order references this file, it will also be deleted from cloud storage.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
