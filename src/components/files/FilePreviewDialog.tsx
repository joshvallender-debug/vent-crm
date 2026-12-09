import { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileArchive,
  FileSpreadsheet,
  FileText,
  File as FileIcon,
  Loader2,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  formatFileSize,
  getDownloadUrl,
  getFileKind,
  isAccessibleFileUrl,
  type WorkOrderAttachment,
} from '@/lib/work-order-files';

interface FilePreviewDialogProps {
  file: WorkOrderAttachment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subtitle?: string;
}

export function FilePreviewDialog({
  file,
  open,
  onOpenChange,
  subtitle,
}: FilePreviewDialogProps) {
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  const kind = file ? getFileKind(file) : 'other';
  const accessible = file ? isAccessibleFileUrl(file.url) : false;

  useEffect(() => {
    if (!open || !file || !accessible || kind !== 'text') {
      setTextContent(null);
      setTextError(null);
      setTextLoading(false);
      return;
    }

    let cancelled = false;
    setTextLoading(true);
    setTextError(null);

    fetch(file.url, { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!cancelled) {
          setTextContent(text.length > 200_000 ? `${text.slice(0, 200_000)}\n\n… (truncated preview)` : text);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setTextError(err instanceof Error ? err.message : 'Unable to load text preview');
        }
      })
      .finally(() => {
        if (!cancelled) setTextLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, file, accessible, kind]);

  if (!file) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-base">{file.name}</DialogTitle>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {subtitle && <span>{subtitle}</span>}
            {file.category && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                {file.category}
              </span>
            )}
            {file.size != null && file.size > 0 && <span>{formatFileSize(file.size)}</span>}
            {file.uploadedAt && (
              <span>{new Date(file.uploadedAt).toLocaleDateString()}</span>
            )}
          </div>
          {file.note && (
            <p className="pt-1 text-xs text-muted-foreground">{file.note}</p>
          )}
        </DialogHeader>

        <div className="flex min-h-[300px] flex-1 items-center justify-center overflow-auto rounded-lg border border-border bg-muted/30 p-3">
          {!accessible ? (
            <p className="text-sm text-muted-foreground">File link is unavailable.</p>
          ) : kind === 'image' ? (
            <img
              src={file.url}
              alt={file.name}
              className="max-h-[65vh] max-w-full rounded object-contain"
            />
          ) : kind === 'pdf' ? (
            <iframe
              src={file.url}
              title={file.name}
              className="h-[68vh] w-full rounded border-0 bg-white"
            />
          ) : kind === 'video' ? (
            <video src={file.url} controls className="max-h-[65vh] max-w-full rounded" />
          ) : kind === 'audio' ? (
            <audio src={file.url} controls className="w-full max-w-md" />
          ) : kind === 'text' ? (
            textLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading preview...
              </div>
            ) : textError ? (
              <p className="text-sm text-destructive">{textError}</p>
            ) : (
              <pre className="max-h-[65vh] w-full overflow-auto whitespace-pre-wrap break-words rounded bg-background p-3 font-mono text-xs text-foreground">
                {textContent ?? ''}
              </pre>
            )
          ) : (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              {kind === 'spreadsheet' ? (
                <FileSpreadsheet className="h-12 w-12 text-emerald-600" />
              ) : kind === 'document' ? (
                <FileText className="h-12 w-12 text-blue-600" />
              ) : kind === 'archive' ? (
                <FileArchive className="h-12 w-12 text-amber-600" />
              ) : (
                <FileIcon className="h-12 w-12 text-muted-foreground" />
              )}
              <div>
                <p className="text-sm font-medium">{file.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Inline preview isn&apos;t available for this file type. Download or open it directly.
                </p>
              </div>
            </div>
          )}
        </div>

        {accessible && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={file.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                Open in new tab
              </a>
            </Button>
            <Button size="sm" asChild>
              <a href={getDownloadUrl(file.url)} download={file.name}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Download
              </a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
