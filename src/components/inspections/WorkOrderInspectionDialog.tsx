import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  FolderPlus,
  Loader2,
  MessageSquarePlus,
  Plus,
  Printer,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { updateNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import {
  deleteMediaObject,
  extractMediaIdFromUrl,
  safeParseWorkOrderAttachments,
  uploadWorkOrderFile,
  validateAttachment,
  type WorkOrderAttachment,
} from '@/lib/work-order-files';
import { FilePreviewDialog } from '@/components/files/FilePreviewDialog';
import {
  FUEL_LEVEL_OPTIONS,
  buildDefaultChecklist,
  buildInspectionReportHtml,
  createEmptyInspectionForm,
  getWorkOrderInspectionOverview,
  inferInspectionTemplate,
  parseWorkOrderInspections,
  summarizeInspection,
  type InspectionForm,
  type InspectionItemStatus,
  type InspectionPhoto,
  type InspectionStage,
  type InspectionTemplateType,
  type WorkOrderInspections,
} from '@/lib/work-order-inspections';

export interface InspectionWorkOrderContext {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  vin: string;
  inspectionsRaw: string;
  attachmentsRaw: string;
}

interface WorkOrderInspectionStripProps {
  order: InspectionWorkOrderContext;
  onOpenStage: (stage: InspectionStage) => void;
}

export function WorkOrderInspectionStrip({
  order,
  onOpenStage,
}: WorkOrderInspectionStripProps) {
  const inspections = useMemo(
    () => parseWorkOrderInspections(order.inspectionsRaw),
    [order.inspectionsRaw],
  );
  const overview = useMemo(() => getWorkOrderInspectionOverview(inspections), [inspections]);

  const handlePrintBoth = () => {
    const html = buildInspectionReportHtml({
      workOrderTitle: order.title || order.vehicle || 'Work Order',
      customer: order.customer,
      vehicle: order.vehicle,
      vin: order.vin,
      inspections,
    });
    const win = window.open('', '_blank', 'width=920,height=780');
    if (!win) {
      toast.error('Pop-up blocked — allow pop-ups to print the inspection report');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 300);
  };

  const renderCard = (
    stage: InspectionStage,
    title: string,
    subtitle: string,
    form: InspectionForm | undefined,
    done: boolean,
    started: boolean,
  ) => {
    const counts = summarizeInspection(form);
    return (
      <div className="flex flex-col justify-between gap-2.5 rounded-lg border border-border bg-background p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-foreground">{title}</p>
            <p className="text-[11px] text-muted-foreground">{subtitle}</p>
          </div>
          <span
            className={cn(
              'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
              done
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : started
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-muted text-muted-foreground',
            )}
          >
            {done ? 'Signed Off' : started ? 'In Progress' : 'Not Started'}
          </span>
        </div>

        {started && form ? (
          <div className="space-y-1 text-[11px] text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">{counts.pass} OK</span>
              {counts.attention > 0 && (
                <span className="text-amber-600 dark:text-amber-400 font-medium">{counts.attention} Attn</span>
              )}
              {counts.fail > 0 && (
                <span className="text-rose-600 dark:text-rose-400 font-medium">{counts.fail} Fail</span>
              )}
              {form.photos.length > 0 && (
                <span>· {form.photos.length} photo{form.photos.length === 1 ? '' : 's'}</span>
              )}
              {form.odometerOrHours && <span>· {form.odometerOrHours}</span>}
            </div>
            {form.completedAt && (
              <p className="text-[10px]">
                Signed off {new Date(form.completedAt).toLocaleString()}
                {form.inspector ? ` by ${form.inspector}` : ''}
              </p>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            {stage === 'start'
              ? 'Record intake condition, warning lights, fluids & photos before starting work.'
              : 'Verify repairs, torque, fluid levels, zero leaks & cleanliness before release.'}
          </p>
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant={done ? 'outline' : 'default'}
            className="h-8 text-xs"
            onClick={() => onOpenStage(stage)}
          >
            <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" />
            {done ? 'View / Edit' : started ? 'Continue' : stage === 'start' ? 'Start Inspection' : 'End Inspection'}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="rounded-lg border border-border bg-card p-3 space-y-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-primary" />
          <span className="font-medium text-foreground">
            Work Order Inspections
            <span className="ml-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground tabular-nums">
              {overview.completedCount}/2 signed off
            </span>
          </span>
        </div>
        {(overview.startStarted || overview.endStarted) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={handlePrintBoth}
          >
            <Printer className="mr-1.5 h-3.5 w-3.5" />
            Print Report
          </Button>
        )}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {renderCard(
          'start',
          'Start Inspection',
          'Pre-Work / Intake Check',
          inspections.start,
          overview.startDone,
          overview.startStarted,
        )}
        {renderCard(
          'end',
          'End Inspection',
          'Post-Work / Quality & Release',
          inspections.end,
          overview.endDone,
          overview.endStarted,
        )}
      </div>
    </div>
  );
}

interface WorkOrderInspectionDialogProps {
  order: InspectionWorkOrderContext | null;
  initialStage: InspectionStage;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInspectionsSaved: (orderId: string, nextInspectionsRaw: string) => void;
  onAttachmentsSaved?: (orderId: string, nextAttachmentsRaw: string) => void;
}

export function WorkOrderInspectionDialog({
  order,
  initialStage,
  open,
  onOpenChange,
  onInspectionsSaved,
  onAttachmentsSaved,
}: WorkOrderInspectionDialogProps) {
  const [activeStage, setActiveStage] = useState<InspectionStage>(initialStage);
  const [drafts, setDrafts] = useState<{ start: InspectionForm; end: InspectionForm } | null>(null);
  const [expandedNoteIds, setExpandedNoteIds] = useState<Set<string>>(new Set());
  const [customItemLabel, setCustomItemLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<WorkOrderAttachment | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !order) return;
    setActiveStage(initialStage);
    const parsed = parseWorkOrderInspections(order.inspectionsRaw);
    const defaultTemplate = inferInspectionTemplate(order.vehicle, order.title);

    const startForm: InspectionForm =
      parsed.start ?? createEmptyInspectionForm('start', defaultTemplate);
    const endForm: InspectionForm =
      parsed.end ??
      createEmptyInspectionForm('end', startForm.template, {
        inspector: startForm.inspector,
        odometerOrHours: startForm.odometerOrHours,
        fuelLevel: startForm.fuelLevel,
      });

    setDrafts({ start: startForm, end: endForm });
    setExpandedNoteIds(new Set());
    setCustomItemLabel('');
  }, [open, order?.id, order?.inspectionsRaw, order?.vehicle, order?.title, initialStage]);

  const currentForm = drafts ? drafts[activeStage] : null;
  const counts = useMemo(() => summarizeInspection(currentForm ?? undefined), [currentForm]);

  const groupedItems = useMemo(() => {
    if (!currentForm) return [];
    const map = new Map<string, typeof currentForm.items>();
    for (const item of currentForm.items) {
      const grp = item.group || 'General';
      const arr = map.get(grp) ?? [];
      arr.push(item);
      map.set(grp, arr);
    }
    return Array.from(map.entries());
  }, [currentForm]);

  const updateCurrentForm = (updater: (prev: InspectionForm) => InspectionForm) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [activeStage]: updater(prev[activeStage]),
      };
    });
  };

  const handleTemplateSwitch = (nextTemplate: InspectionTemplateType) => {
    if (!currentForm || currentForm.template === nextTemplate) return;
    const hasCustomProgress = currentForm.items.some((i) => i.status !== 'unchecked' || i.note?.trim());
    if (
      hasCustomProgress &&
      !window.confirm('Switch template and replace the current checklist items for this stage?')
    ) {
      return;
    }
    updateCurrentForm((prev) => ({
      ...prev,
      template: nextTemplate,
      items: buildDefaultChecklist(activeStage, nextTemplate),
      completed: false,
    }));
  };

  const setItemStatus = (itemId: string, status: InspectionItemStatus) => {
    updateCurrentForm((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === itemId ? { ...item, status } : item)),
    }));
    if (status === 'attention' || status === 'fail') {
      setExpandedNoteIds((prev) => new Set(prev).add(itemId));
    }
  };

  const setItemNote = (itemId: string, note: string) => {
    updateCurrentForm((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === itemId ? { ...item, note } : item)),
    }));
  };

  const handleMarkAllOk = () => {
    updateCurrentForm((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.status === 'unchecked' ? { ...item, status: 'pass' } : item,
      ),
    }));
    toast.success('Marked remaining items OK');
  };

  const handleAddCustomItem = () => {
    const trimmed = customItemLabel.trim();
    if (!trimmed) return;
    const id = `custom_${Date.now()}`;
    updateCurrentForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        { id, group: 'Custom Items', label: trimmed, status: 'unchecked', note: '' },
      ],
    }));
    setCustomItemLabel('');
  };

  const handleRemoveCustomItem = (itemId: string) => {
    updateCurrentForm((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== itemId),
    }));
  };

  const handleUploadPhotos = async (files: FileList | File[]) => {
    const accepted: File[] = [];
    Array.from(files).forEach((file) => {
      const problem = validateAttachment(file);
      if (problem) toast.error(`${file.name}: ${problem}`);
      else accepted.push(file);
    });
    if (accepted.length === 0) return;

    setUploadingPhoto(true);
    try {
      const uploadedPhotos: InspectionPhoto[] = [];
      for (const file of accepted) {
        const uploaded = await uploadWorkOrderFile(file, {
          category: 'Photo',
          note: `${activeStage === 'start' ? 'Start' : 'End'} inspection photo`,
        });
        uploadedPhotos.push({
          name: uploaded.name,
          url: uploaded.url,
          caption: '',
          uploadedAt: uploaded.uploadedAt,
        });
      }
      updateCurrentForm((prev) => ({
        ...prev,
        photos: [...prev.photos, ...uploadedPhotos],
      }));
      toast.success(`Added ${uploadedPhotos.length} inspection photo${uploadedPhotos.length === 1 ? '' : 's'}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Photo upload failed');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = async (photo: InspectionPhoto) => {
    updateCurrentForm((prev) => ({
      ...prev,
      photos: prev.photos.filter((p) => p.url !== photo.url),
    }));
    const mediaId = extractMediaIdFromUrl(photo.url);
    if (mediaId) {
      try {
        await deleteMediaObject(mediaId);
      } catch {
        // Best-effort cleanup
      }
    }
  };

  const persistInspections = async (markCompleted: boolean) => {
    if (!order || !drafts) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const updatedCurrent: InspectionForm = {
        ...drafts[activeStage],
        updatedAt: nowIso,
        completed: markCompleted ? true : drafts[activeStage].completed,
        completedAt: markCompleted
          ? nowIso
          : drafts[activeStage].completedAt,
      };

      const nextDrafts = {
        ...drafts,
        [activeStage]: updatedCurrent,
      };
      setDrafts(nextDrafts);

      const existing = parseWorkOrderInspections(order.inspectionsRaw);
      const payload: WorkOrderInspections = { ...existing };

      const startCounts = summarizeInspection(nextDrafts.start);
      const endCounts = summarizeInspection(nextDrafts.end);
      const startHasData =
        nextDrafts.start.completed ||
        startCounts.checked > 0 ||
        Boolean(nextDrafts.start.notes.trim()) ||
        Boolean(nextDrafts.start.odometerOrHours.trim()) ||
        Boolean(nextDrafts.start.warningLights.trim()) ||
        nextDrafts.start.photos.length > 0;
      const endHasData =
        nextDrafts.end.completed ||
        endCounts.checked > 0 ||
        Boolean(nextDrafts.end.notes.trim()) ||
        Boolean(nextDrafts.end.odometerOrHours.trim()) ||
        Boolean(nextDrafts.end.warningLights.trim()) ||
        nextDrafts.end.photos.length > 0;

      if (activeStage === 'start' || startHasData) payload.start = nextDrafts.start;
      if (activeStage === 'end' || endHasData) payload.end = nextDrafts.end;

      const serialized = JSON.stringify(payload);
      const res = await updateNode(PROJECTS.workOrders, order.id, {
        '/attributes/@woinsp': serialized,
      });
      if (res.ignoredKeys.length > 0) {
        throw new Error('Inspection field was not accepted by the API');
      }

      onInspectionsSaved(order.id, serialized);
      toast.success(
        markCompleted
          ? `${activeStage === 'start' ? 'Start' : 'End'} inspection signed off`
          : `${activeStage === 'start' ? 'Start' : 'End'} inspection draft saved`,
      );
      if (markCompleted) {
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save inspection');
    } finally {
      setSaving(false);
    }
  };

  const buildCurrentPayload = (): WorkOrderInspections => {
    if (!drafts) return {};
    const out: WorkOrderInspections = {};
    const startCounts = summarizeInspection(drafts.start);
    const endCounts = summarizeInspection(drafts.end);
    if (drafts.start.completed || startCounts.checked > 0 || drafts.start.notes.trim() || drafts.start.photos.length > 0) {
      out.start = drafts.start;
    }
    if (drafts.end.completed || endCounts.checked > 0 || drafts.end.notes.trim() || drafts.end.photos.length > 0) {
      out.end = drafts.end;
    }
    return out;
  };

  const handlePrintReport = () => {
    if (!order) return;
    const html = buildInspectionReportHtml({
      workOrderTitle: order.title || order.vehicle || 'Work Order',
      customer: order.customer,
      vehicle: order.vehicle,
      vin: order.vin,
      inspections: buildCurrentPayload(),
    });
    const win = window.open('', '_blank', 'width=920,height=780');
    if (!win) {
      toast.error('Pop-up blocked — allow pop-ups to print the report');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 300);
  };

  const handleSaveReportToFiles = async () => {
    if (!order) return;
    const existingAtt = safeParseWorkOrderAttachments(order.attachmentsRaw);
    if (existingAtt === null) {
      toast.error('Existing work order attachments are unreadable');
      return;
    }
    setSavingReport(true);
    try {
      const html = buildInspectionReportHtml({
        workOrderTitle: order.title || order.vehicle || 'Work Order',
        customer: order.customer,
        vehicle: order.vehicle,
        vin: order.vin,
        inspections: buildCurrentPayload(),
      });
      const slug = (order.title || 'work-order').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const filename = `inspection-report-${slug || 'wo'}-${dateStamp}.html`;
      const file = new File([html], filename, { type: 'text/html' });
      const uploaded = await uploadWorkOrderFile(file, {
        category: 'Diagnostic',
        note: 'Start & End Work Order Inspection Report',
      });
      const nextAtt = [...existingAtt, uploaded];
      const serializedAtt = JSON.stringify(nextAtt);
      await updateNode(PROJECTS.workOrders, order.id, {
        '/attributes/@woatt': serializedAtt,
      });
      onAttachmentsSaved?.(order.id, serializedAtt);
      toast.success(`Saved ${filename} to Work Order files`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save report to files');
    } finally {
      setSavingReport(false);
    }
  };

  if (!order || !drafts || !currentForm) return null;

  const progressPct = counts.total > 0 ? Math.round((counts.checked / counts.total) * 100) : 0;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          {/* Header + Tabs */}
          <DialogHeader className="border-b border-border px-5 pt-5 pb-3">
            <div className="flex flex-wrap items-start justify-between gap-2 pr-8">
              <div>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <ClipboardCheck className="h-5 w-5 text-primary" />
                  Work Order Inspection
                </DialogTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {order.title}
                  {order.vehicle ? ` · ${order.vehicle}` : ''}
                  {order.customer ? ` · ${order.customer}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                {(['automotive', 'equipment'] as const).map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => handleTemplateSwitch(tpl)}
                    className={cn(
                      'rounded-md px-2.5 py-1 font-medium transition-colors',
                      currentForm.template === tpl
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {tpl === 'automotive' ? 'Automotive' : 'Equipment / Shop'}
                  </button>
                ))}
              </div>
            </div>

            {/* Stage Tabs */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              {([
                ['start', '1. Start Inspection (Intake)', drafts.start],
                ['end', '2. End Inspection (Quality & Release)', drafts.end],
              ] as const).map(([stageKey, label, form]) => {
                const stCounts = summarizeInspection(form);
                const isActive = activeStage === stageKey;
                return (
                  <button
                    key={stageKey}
                    type="button"
                    onClick={() => setActiveStage(stageKey)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                      isActive
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border bg-muted/20 text-muted-foreground hover:bg-muted/40',
                    )}
                  >
                    <span className="truncate font-semibold">{label}</span>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase',
                        form.completed
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : stCounts.checked > 0
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {form.completed ? 'Done ✓' : `${stCounts.checked}/${stCounts.total}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </DialogHeader>

          {/* Scrollable Body */}
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* Metadata bar */}
            <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Inspector</label>
                <Input
                  value={currentForm.inspector}
                  onChange={(e) => updateCurrentForm((p) => ({ ...p, inspector: e.target.value }))}
                  placeholder="Technician name"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">
                  {currentForm.template === 'equipment' ? 'Hours / Reading' : 'Odometer / Miles'}
                </label>
                <Input
                  value={currentForm.odometerOrHours}
                  onChange={(e) =>
                    updateCurrentForm((p) => ({ ...p, odometerOrHours: e.target.value }))
                  }
                  placeholder={currentForm.template === 'equipment' ? 'e.g. 1,420 hrs' : 'e.g. 112,450 mi'}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Fuel Level</label>
                <select
                  value={currentForm.fuelLevel}
                  onChange={(e) => updateCurrentForm((p) => ({ ...p, fuelLevel: e.target.value }))}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  {FUEL_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">
                  Warning Lights / Codes
                </label>
                <Input
                  value={currentForm.warningLights}
                  onChange={(e) =>
                    updateCurrentForm((p) => ({ ...p, warningLights: e.target.value }))
                  }
                  placeholder="None, CEL P0420, etc."
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {/* Progress & Quick Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-foreground tabular-nums">
                  {counts.checked}/{counts.total} checked ({progressPct}%)
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  {counts.pass} OK
                </span>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {counts.attention} Attn
                </span>
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                  {counts.fail} Fail
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={handleMarkAllOk}
                disabled={counts.unchecked === 0}
              >
                <CheckCheck className="mr-1.5 h-3.5 w-3.5" />
                Mark remaining OK
              </Button>
            </div>

            {/* Checklist Groups */}
            <div className="space-y-3">
              {groupedItems.map(([groupName, groupItems]) => (
                <div key={groupName} className="overflow-hidden rounded-xl border border-border">
                  <div className="border-b border-border bg-muted/40 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    {groupName}
                  </div>
                  <div className="divide-y divide-border">
                    {groupItems.map((item) => {
                      const showNoteInput =
                        expandedNoteIds.has(item.id) ||
                        Boolean(item.note?.trim()) ||
                        item.status === 'attention' ||
                        item.status === 'fail';
                      const isCustom = item.id.startsWith('custom_');

                      return (
                        <div key={item.id} className="space-y-2 bg-card px-3 py-2.5">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="text-xs font-medium text-foreground">
                                {item.label}
                              </span>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              {([
                                ['pass', 'OK', CheckCircle2, 'bg-emerald-600 text-white border-emerald-600'],
                                ['attention', 'Attn', AlertTriangle, 'bg-amber-500 text-white border-amber-500'],
                                ['fail', 'Fail', XCircle, 'bg-rose-600 text-white border-rose-600'],
                                ['na', 'N/A', null, 'bg-slate-600 text-white border-slate-600'],
                              ] as const).map(([val, lbl, Icon, activeCls]) => {
                                const selected = item.status === val;
                                return (
                                  <button
                                    key={val}
                                    type="button"
                                    onClick={() => setItemStatus(item.id, selected ? 'unchecked' : val)}
                                    className={cn(
                                      'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors',
                                      selected
                                        ? activeCls
                                        : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                                    )}
                                  >
                                    {Icon && <Icon className="h-3 w-3" />}
                                    {lbl}
                                  </button>
                                );
                              })}

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedNoteIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(item.id)) next.delete(item.id);
                                    else next.add(item.id);
                                    return next;
                                  })
                                }
                                title="Add item note"
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <MessageSquarePlus className="h-3.5 w-3.5" />
                              </button>

                              {isCustom && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveCustomItem(item.id)}
                                  title="Remove custom item"
                                  className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {showNoteInput && (
                            <Input
                              value={item.note ?? ''}
                              onChange={(e) => setItemNote(item.id, e.target.value)}
                              placeholder="Add finding, measurement, or action taken..."
                              className="h-7 text-xs"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Add Custom Item */}
            <div className="flex gap-2">
              <Input
                value={customItemLabel}
                onChange={(e) => setCustomItemLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomItem();
                  }
                }}
                placeholder="Add custom check item (e.g., Right tilt cylinder rod inspected)..."
                className="h-8 text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 text-xs"
                onClick={handleAddCustomItem}
                disabled={!customItemLabel.trim()}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add item
              </Button>
            </div>

            {/* Inspection Photos */}
            <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Camera className="h-4 w-4 text-primary" />
                  <span className="text-xs font-semibold">
                    {activeStage === 'start' ? 'Intake' : 'Final'} Inspection Photos
                    {currentForm.photos.length > 0 && ` (${currentForm.photos.length})`}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={uploadingPhoto}
                >
                  {uploadingPhoto ? (
                    <>
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Camera className="mr-1.5 h-3.5 w-3.5" />
                      Add / Take Photo
                    </>
                  )}
                </Button>
                <input
                  ref={photoInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) void handleUploadPhotos(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {currentForm.photos.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-3">
                  {currentForm.photos.map((photo, idx) => (
                    <div
                      key={`${photo.url}-${idx}`}
                      className="overflow-hidden rounded-lg border border-border bg-background"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewPhoto({
                            name: photo.caption || photo.name,
                            url: photo.url,
                            mimeType: 'image/jpeg',
                            uploadedAt: photo.uploadedAt,
                          })
                        }
                        className="block h-28 w-full overflow-hidden bg-muted"
                      >
                        <img
                          src={photo.url}
                          alt={photo.caption || photo.name}
                          className="h-full w-full object-cover"
                        />
                      </button>
                      <div className="flex items-center gap-1 p-1.5">
                        <Input
                          value={photo.caption ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateCurrentForm((p) => ({
                              ...p,
                              photos: p.photos.map((ph, i) => (i === idx ? { ...ph, caption: val } : ph)),
                            }));
                          }}
                          placeholder="Caption..."
                          className="h-6 border-0 bg-transparent px-1 text-[11px] shadow-none focus-visible:ring-1"
                        />
                        <button
                          type="button"
                          onClick={() => void handleDeletePhoto(photo)}
                          className="rounded p-1 text-muted-foreground hover:text-destructive"
                          title="Delete photo"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Capture walkaround condition, warning lights, fluid leaks, or completed work photos.
                </p>
              )}
            </div>

            {/* Overall Stage Notes */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">
                {activeStage === 'start' ? 'Intake / Pre-Work Notes' : 'Final QA / Release Notes'}
              </label>
              <Textarea
                rows={3}
                value={currentForm.notes}
                onChange={(e) => updateCurrentForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder={
                  activeStage === 'start'
                    ? 'Pre-existing damage, customer requests, noises, or safety concerns...'
                    : 'Test drive summary, torque notes, recommendations for next visit...'
                }
                className="text-xs"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={handlePrintReport}>
                <Printer className="mr-1.5 h-3.5 w-3.5" />
                Print Report
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void handleSaveReportToFiles()}
                disabled={savingReport}
              >
                {savingReport ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderPlus className="mr-1.5 h-3.5 w-3.5" />
                )}
                Save Report to Files
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void persistInspections(false)}
                disabled={saving}
              >
                {saving ? 'Saving...' : 'Save Draft'}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void persistInspections(true)}
                disabled={saving}
              >
                {saving ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="mr-1.5 h-3.5 w-3.5" />
                )}
                {currentForm.completed ? 'Update Sign-Off' : 'Complete & Sign Off'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <FilePreviewDialog
        file={previewPhoto}
        open={Boolean(previewPhoto)}
        onOpenChange={(v) => {
          if (!v) setPreviewPhoto(null);
        }}
        subtitle={`${order.title} · ${activeStage === 'start' ? 'Start' : 'End'} Inspection`}
      />
    </>
  );
}
