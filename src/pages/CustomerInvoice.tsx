import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Download,
  FileDown,
  FileText,
  FolderPlus,
  Loader2,
  Mail,
  MessageSquareText,
  Printer,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { getNodes, updateNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { DEFAULT_STATUSES, useSettingsStore } from '@/stores/settings';
import {
  safeParseWorkOrderAttachments,
  uploadWorkOrderFile,
} from '@/lib/work-order-files';
import {
  addDaysYmd,
  buildFormattedMessageText,
  buildSmsCopyText,
  buildStandaloneInvoiceHtml,
  calculateWorkOrder,
  computeInvoiceTotals,
  formatDisplayDate,
  formatMoney,
  getInvoicePaymentStatus,
  getLocalDateYmd,
  normalizeCustomerName,
  normalizeText,
  parseJsonArray,
  readInvoiceCustomer,
  readInvoiceWorkOrder,
  type DocumentType,
  type InvoiceCustomer,
  type InvoiceWorkOrder,
  type PaymentLine,
  type TaxScope,
} from '@/lib/invoice-utils';

const INVOICE_STATUS_LABELS: Record<string, string> = {
  all: 'All payment statuses',
  outstanding: 'Outstanding',
  'partially-paid': 'Partially paid',
  paid: 'Paid',
  'no-charge': 'No charge',
};

const DOC_TYPES: DocumentType[] = ['INVOICE', 'ESTIMATE', 'STATEMENT', 'RECEIPT'];
const PAYMENT_METHODS = ['Cash', 'Zelle', 'Credit / Debit', 'Check', 'Other'] as const;

export default function CustomerInvoice() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [customers, setCustomers] = useState<InvoiceCustomer[]>([]);
  const [workOrders, setWorkOrders] = useState<InvoiceWorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const today = useMemo(() => getLocalDateYmd(), []);
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [docType, setDocType] = useState<DocumentType>('INVOICE');
  const [customInvoiceNumber, setCustomInvoiceNumber] = useState('');
  const [taxRateInput, setTaxRateInput] = useState('0');
  const [taxScope, setTaxScope] = useState<TaxScope>('parts');
  const [customNote, setCustomNote] = useState('');

  // Filters & options
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('all');
  const [workOrderStatusFilter, setWorkOrderStatusFilter] = useState<string[]>([]);
  const [excludedOrderIds, setExcludedOrderIds] = useState<Set<string>>(new Set());
  const [showRates, setShowRates] = useState(true);
  const [showPartNumbers, setShowPartNumbers] = useState(true);
  const [showVin, setShowVin] = useState(true);
  const [showItemizedPayments, setShowItemizedPayments] = useState(true);
  const [treatCompletedAsPaid, setTreatCompletedAsPaid] = useState(true);
  const [showTerms, setShowTerms] = useState(true);
  const [controlsExpanded, setControlsExpanded] = useState(true);

  // Action states
  const [savingToFiles, setSavingToFiles] = useState(false);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentWoId, setPaymentWoId] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<(typeof PAYMENT_METHODS)[number]>('Zelle');
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentDate, setPaymentDate] = useState(today);
  const [markCompleteIfPaid, setMarkCompleteIfPaid] = useState(false);
  const [recordingPayment, setRecordingPayment] = useState(false);

  const selectedCustomerId = searchParams.get('customer') ?? '';
  const scopedOrdersParam = searchParams.get('orders') ?? '';
  const scopedOrderIds = useMemo(
    () => new Set(scopedOrdersParam.split(',').map((id) => id.trim()).filter(Boolean)),
    [scopedOrdersParam],
  );
  const hasScopedOrders = scopedOrderIds.size > 0;

  const { settings: appSettings, fetch: fetchSettings } = useSettingsStore();
  const defaultLaborRate = appSettings?.defaultLaborRate ?? 80;
  const statusDefs = appSettings?.statuses?.length ? appSettings.statuses : DEFAULT_STATUSES;
  const statusMap = useMemo(
    () => Object.fromEntries(statusDefs.map((s) => [s.key, s.label])),
    [statusDefs],
  );
  const statusReverse = useMemo(
    () => Object.fromEntries(statusDefs.map((s) => [normalizeText(s.label), s.key])),
    [statusDefs],
  );
  const defaultStatusFilter = useMemo(
    () =>
      Object.keys(statusMap).filter(
        (key) => key !== 'completed' && key !== 'cancelled' && key !== 'awaiting_payment',
      ),
    [statusMap],
  );

  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);

  const loadInvoice = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [customerRows, workOrderRows] = await Promise.all([
        getNodes(PROJECTS.customers),
        getNodes(PROJECTS.workOrders),
      ]);
      const nextCustomers = customerRows
        .map(readInvoiceCustomer)
        .sort((a, b) => a.name.localeCompare(b.name));
      setCustomers(nextCustomers);
      setWorkOrders(workOrderRows.map(readInvoiceWorkOrder));

      // IMPORTANT: Only default ?customer=... when NOT in scoped ?orders=... mode!
      if (!hasScopedOrders && !selectedCustomerId && nextCustomers[0]) {
        setSearchParams({ customer: nextCustomers[0].id }, { replace: true });
      }
    } catch {
      setError('Could not load invoice data. Try refreshing the page.');
    } finally {
      setLoading(false);
    }
  }, [hasScopedOrders, selectedCustomerId, setSearchParams]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  // Initialize status filter cleanly: all statuses when ?orders= scoped, active open statuses otherwise
  const initializedStatusModeRef = useRef<string | null>(null);
  useEffect(() => {
    const modeKey = hasScopedOrders ? 'scoped' : 'customer';
    const keys = Object.keys(statusMap);
    if (keys.length === 0) return;
    if (initializedStatusModeRef.current !== modeKey) {
      initializedStatusModeRef.current = modeKey;
      setWorkOrderStatusFilter(hasScopedOrders ? [] : defaultStatusFilter);
      setExcludedOrderIds(new Set());
    }
  }, [hasScopedOrders, statusMap, defaultStatusFilter]);

  const customerByNormalizedName = useMemo(() => {
    const map = new Map<string, InvoiceCustomer>();
    customers.forEach((c) => {
      const key = normalizeCustomerName(c.name);
      if (key && !map.has(key)) map.set(key, c);
    });
    return map;
  }, [customers]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? customers[0] ?? null,
    [customers, selectedCustomerId],
  );

  // Determine the candidate work orders before individual checkbox exclusion
  const candidateOrders = useMemo(() => {
    const resolveStatus = (order: InvoiceWorkOrder) => statusReverse[order.status] ?? order.status;
    const sourceOrders = hasScopedOrders
      ? workOrders.filter((order) => scopedOrderIds.has(order.id))
      : selectedCustomer
        ? workOrders.filter(
            (order) =>
              normalizeCustomerName(order.customer) === normalizeCustomerName(selectedCustomer.name),
          )
        : [];

    return sourceOrders
      .filter(
        (order) =>
          workOrderStatusFilter.length === 0 ||
          workOrderStatusFilter.includes(resolveStatus(order)),
      )
      .map((order) => {
        const matchedCustomer =
          customerByNormalizedName.get(normalizeCustomerName(order.customer)) ??
          (!hasScopedOrders ? selectedCustomer ?? undefined : undefined);
        const calculation = calculateWorkOrder(order, matchedCustomer, {
          defaultLaborRate,
          treatCompletedAsPaid,
        });
        return { order, customer: matchedCustomer, calculation };
      })
      .filter(
        ({ calculation }) =>
          invoiceStatusFilter === 'all' ||
          getInvoicePaymentStatus(calculation) === invoiceStatusFilter,
      );
  }, [
    hasScopedOrders,
    workOrders,
    scopedOrderIds,
    selectedCustomer,
    workOrderStatusFilter,
    statusReverse,
    customerByNormalizedName,
    defaultLaborRate,
    treatCompletedAsPaid,
    invoiceStatusFilter,
  ]);

  const includedOrders = useMemo(
    () => candidateOrders.filter(({ order }) => !excludedOrderIds.has(order.id)),
    [candidateOrders, excludedOrderIds],
  );

  // Resolve Bill-To info accurately (handles single-customer scoped orders AND multi-customer scoped sets!)
  const billToInfo = useMemo(() => {
    if (!hasScopedOrders) {
      return {
        name: selectedCustomer?.name ?? 'Customer',
        phone: selectedCustomer?.phone ?? '',
        email: selectedCustomer?.email ?? '',
        address: selectedCustomer?.address ?? '',
        isMultiple: false,
        uniqueCustomers: selectedCustomer ? [selectedCustomer] : [],
      };
    }

    const activeSet = includedOrders.length > 0 ? includedOrders : candidateOrders;
    const seen = new Map<string, InvoiceCustomer>();
    const rawNames = new Set<string>();

    activeSet.forEach(({ order, customer }) => {
      if (customer) {
        seen.set(customer.id, customer);
      } else if (order.customer.trim()) {
        rawNames.add(order.customer.trim());
      }
    });

    const uniqueCustomers = Array.from(seen.values());
    if (uniqueCustomers.length === 1 && rawNames.size === 0) {
      const c = uniqueCustomers[0];
      return {
        name: c.name,
        phone: c.phone,
        email: c.email,
        address: c.address,
        isMultiple: false,
        uniqueCustomers,
      };
    }

    if (uniqueCustomers.length === 0 && rawNames.size === 1) {
      return {
        name: Array.from(rawNames)[0],
        phone: '',
        email: '',
        address: '',
        isMultiple: false,
        uniqueCustomers: [],
      };
    }

    const totalCount = uniqueCustomers.length + rawNames.size;
    return {
      name: totalCount > 1 ? `Multiple Customers (${totalCount})` : 'Selected Work Orders',
      phone: '',
      email: '',
      address: '',
      isMultiple: totalCount > 1,
      uniqueCustomers,
    };
  }, [hasScopedOrders, selectedCustomer, includedOrders, candidateOrders]);

  const taxRate = Math.max(0, Number.parseFloat(taxRateInput) || 0);
  const totals = useMemo(
    () => computeInvoiceTotals(includedOrders, taxRate, taxScope),
    [includedOrders, taxRate, taxScope],
  );

  const defaultInvoiceNumber = useMemo(() => {
    const dateStamp = issueDate.replace(/-/g, '') || today.replace(/-/g, '');
    const idSeed = hasScopedOrders
      ? (includedOrders[0]?.order.id ?? candidateOrders[0]?.order.id ?? 'SCOPED')
      : (selectedCustomer?.id ?? 'PREVIEW');
    const prefix =
      docType === 'ESTIMATE'
        ? 'EST'
        : docType === 'STATEMENT'
          ? 'STMT'
          : docType === 'RECEIPT'
            ? 'RCPT'
            : 'INV';
    return `${prefix}-${dateStamp}-${idSeed.slice(0, 6).toUpperCase()}`;
  }, [docType, issueDate, today, hasScopedOrders, includedOrders, candidateOrders, selectedCustomer?.id]);

  const invoiceNumber = customInvoiceNumber.trim() || defaultInvoiceNumber;

  const uniqueVehicles = useMemo(() => {
    const seen = new Map<string, string>();
    includedOrders.forEach(({ order }) => {
      const veh = order.vehicle.trim();
      if (veh && !seen.has(veh.toLowerCase())) {
        seen.set(veh.toLowerCase(), showVin && order.vin ? `${veh} (${order.vin})` : veh);
      }
    });
    return Array.from(seen.values());
  }, [includedOrders, showVin]);

  const isPaidInFull = totals.grandTotal > 0 && totals.balance <= 0.005;
  const isOverdue =
    docType === 'INVOICE' &&
    !isPaidInFull &&
    totals.balance > 0.005 &&
    dueDate.length === 10 &&
    dueDate < today;

  const badgeState = useMemo(() => {
    if (docType === 'ESTIMATE') {
      return { label: 'Estimate', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };
    }
    if (totals.grandTotal <= 0) {
      return { label: 'No Charges', cls: 'bg-muted text-muted-foreground' };
    }
    if (isPaidInFull) {
      return { label: 'Paid in Full', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' };
    }
    if (isOverdue) {
      return { label: 'Past Due', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' };
    }
    if (totals.paid > 0) {
      return { label: 'Partial Payment', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300' };
    }
    return { label: 'Balance Due', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' };
  }, [docType, totals.grandTotal, totals.paid, isPaidInFull, isOverdue]);

  const smsCopyText = useMemo(
    () =>
      buildSmsCopyText({
        customerName: billToInfo.name,
        invoiceNumber,
        docType,
        dueDate,
        items: includedOrders,
        totals,
        taxRate,
      }),
    [billToInfo.name, invoiceNumber, docType, dueDate, includedOrders, totals, taxRate],
  );

  const detailedMessageText = useMemo(
    () =>
      buildFormattedMessageText({
        customerName: billToInfo.name,
        invoiceNumber,
        docType,
        issueDate,
        dueDate,
        items: includedOrders,
        totals,
        taxRate,
        customNote,
      }),
    [billToInfo.name, invoiceNumber, docType, issueDate, dueDate, includedOrders, totals, taxRate, customNote],
  );

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied to clipboard`);
    } catch {
      toast.error('Clipboard access was blocked by the browser');
    }
  };

  const handlePrintPdf = () => {
    const prevTitle = document.title;
    const safeCustomer = billToInfo.name.replace(/[^\w-]+/g, '_').replace(/_+/g, '_').slice(0, 32);
    document.title = `vEnt_Auto_${invoiceNumber}_${safeCustomer}`;
    window.print();
    window.setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  };

  const handleDownloadHtml = () => {
    const html = buildStandaloneInvoiceHtml({
      docType,
      invoiceNumber,
      issueDate,
      dueDate,
      billToName: billToInfo.name,
      billToPhone: billToInfo.phone,
      billToEmail: billToInfo.email,
      billToAddress: billToInfo.address,
      items: includedOrders,
      totals,
      taxRate,
      taxScope,
      showRates,
      showPartNumbers,
      showVin,
      showTerms,
      customNote,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoiceNumber}.html`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${invoiceNumber}.html`);
  };

  const handleSaveToWorkOrderFiles = async () => {
    if (includedOrders.length === 0) {
      toast.error('Include at least one work order first');
      return;
    }
    setSavingToFiles(true);
    try {
      const html = buildStandaloneInvoiceHtml({
        docType,
        invoiceNumber,
        issueDate,
        dueDate,
        billToName: billToInfo.name,
        billToPhone: billToInfo.phone,
        billToEmail: billToInfo.email,
        billToAddress: billToInfo.address,
        items: includedOrders,
        totals,
        taxRate,
        taxScope,
        showRates,
        showPartNumbers,
        showVin,
        showTerms,
        customNote,
      });
      const filename = `${invoiceNumber}.html`;
      const file = new File([html], filename, { type: 'text/html' });
      const uploaded = await uploadWorkOrderFile(file, {
        category: docType === 'ESTIMATE' ? 'Estimate' : 'Invoice / Receipt',
        note: `${docType} for ${billToInfo.name} (${formatMoney(docType === 'ESTIMATE' ? totals.grandTotal : totals.balance)})`,
      });

      const primaryWo = includedOrders[0].order;
      const existing = safeParseWorkOrderAttachments(primaryWo.attachments);
      if (existing === null) {
        throw new Error('Could not read existing work order attachments');
      }
      const nextList = [...existing, uploaded];
      await updateNode(PROJECTS.workOrders, primaryWo.id, {
        '/attributes/@woatt': JSON.stringify(nextList),
      });
      toast.success(`Saved ${filename} to ${primaryWo.title || 'Work Order'} files`);
      await loadInvoice();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save invoice to files');
    } finally {
      setSavingToFiles(false);
    }
  };

  const openPaymentDialog = () => {
    const firstWithBalance =
      includedOrders.find(({ calculation }) => calculation.balance > 0.005) ?? includedOrders[0];
    if (!firstWithBalance) {
      toast.error('No work orders included on this invoice');
      return;
    }
    setPaymentWoId(firstWithBalance.order.id);
    setPaymentAmount(
      firstWithBalance.calculation.balance > 0
        ? firstWithBalance.calculation.balance.toFixed(2)
        : '',
    );
    setPaymentMethod('Zelle');
    setPaymentNote('');
    setPaymentDate(today);
    setMarkCompleteIfPaid(false);
    setPaymentDialogOpen(true);
  };

  const handleRecordPayment = async () => {
    const amount = Number.parseFloat(paymentAmount);
    if (!paymentWoId || !Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter a valid payment amount greater than $0');
      return;
    }
    const targetItem = includedOrders.find(({ order }) => order.id === paymentWoId);
    if (!targetItem) {
      toast.error('Selected work order not found');
      return;
    }

    setRecordingPayment(true);
    try {
      const existingPayments = parseJsonArray<PaymentLine>(targetItem.order.payments);
      const descParts = [paymentMethod, paymentDate ? formatDisplayDate(paymentDate) : '', paymentNote.trim()]
        .filter(Boolean)
        .join(' · ');
      const nextPayments: PaymentLine[] = [
        ...existingPayments,
        { desc: descParts || 'Payment', amount },
      ];

      const updates: Record<string, string> = {
        '/attributes/@paymt': JSON.stringify(nextPayments),
      };

      const remainingAfter = Math.max(0, targetItem.calculation.balance - amount);
      if (markCompleteIfPaid && remainingAfter <= 0.005) {
        updates['/attributes/@wostatus'] = 'completed';
      }

      await updateNode(PROJECTS.workOrders, targetItem.order.id, updates);
      toast.success(`Recorded ${formatMoney(amount)} payment on ${targetItem.order.title}`);
      setPaymentDialogOpen(false);
      await loadInvoice();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record payment');
    } finally {
      setRecordingPayment(false);
    }
  };

  const toggleWorkOrderStatus = (status: string) => {
    setWorkOrderStatusFilter((current) => {
      const next = new Set(current);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return [...next];
    });
  };

  const toggleOrderIncluded = (orderId: string) => {
    setExcludedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const resetInvoiceFilters = () => {
    setInvoiceStatusFilter('all');
    setWorkOrderStatusFilter(hasScopedOrders ? [] : defaultStatusFilter);
    setExcludedOrderIds(new Set());
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="h-12 animate-pulse rounded-xl bg-muted" />
        <div className="h-44 animate-pulse rounded-2xl bg-muted" />
        <div className="h-[680px] animate-pulse rounded-2xl bg-muted" />
      </div>
    );
  }

  const mailtoHref = billToInfo.email
    ? `mailto:${encodeURIComponent(billToInfo.email)}?subject=${encodeURIComponent(
        `vEnt Auto ${docType} ${invoiceNumber}`,
      )}&body=${encodeURIComponent(detailedMessageText)}`
    : null;

  return (
    <div className="mx-auto max-w-5xl space-y-5 print:max-w-none print:space-y-0">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          to={hasScopedOrders ? '/work-orders' : '/balances'}
          className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {hasScopedOrders ? 'Back to work orders' : 'Back to balances'}
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadInvoice()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={openPaymentDialog}
            disabled={includedOrders.length === 0}
          >
            <CreditCard className="mr-1.5 h-3.5 w-3.5" />
            Record payment
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleSaveToWorkOrderFiles()}
            disabled={includedOrders.length === 0 || savingToFiles}
          >
            {savingToFiles ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderPlus className="mr-1.5 h-3.5 w-3.5" />
            )}
            Save to files
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={includedOrders.length === 0}>
                <Copy className="mr-1.5 h-3.5 w-3.5" />
                Share / Copy
                <ChevronDown className="ml-1 h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => void handleCopy(smsCopyText, 'SMS summary')}>
                <MessageSquareText className="mr-2 h-4 w-4" />
                Copy compact SMS text
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void handleCopy(detailedMessageText, 'Detailed invoice message')}>
                <Copy className="mr-2 h-4 w-4" />
                Copy itemized message
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleDownloadHtml}>
                <FileDown className="mr-2 h-4 w-4" />
                Download HTML invoice
              </DropdownMenuItem>
              {mailtoHref && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <a href={mailtoHref}>
                      <Mail className="mr-2 h-4 w-4" />
                      Open email draft ({billToInfo.email})
                    </a>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button size="sm" onClick={handlePrintPdf} disabled={includedOrders.length === 0}>
            <Printer className="mr-1.5 h-3.5 w-3.5" />
            Print / Save PDF
          </Button>
        </div>
      </div>

      {/* Scoped Orders Banner */}
      {hasScopedOrders && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">
              Showing {candidateOrders.length} selected work order{candidateOrders.length === 1 ? '' : 's'} from Work Orders
            </span>
            {billToInfo.isMultiple && billToInfo.uniqueCustomers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-muted-foreground">Narrow to:</span>
                {billToInfo.uniqueCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSearchParams({ customer: c.id })}
                    className="rounded-full bg-background px-2.5 py-0.5 text-[11px] font-medium text-primary border border-primary/20 hover:bg-primary/10"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              const targetCust = billToInfo.uniqueCustomers[0]?.id ?? customers[0]?.id ?? '';
              setSearchParams(targetCust ? { customer: targetCust } : {});
            }}
          >
            Switch to customer mode
          </Button>
        </div>
      )}

      {/* Invoice Builder Controls Panel */}
      <section className="rounded-2xl border border-border bg-card shadow-sm print:hidden">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            <div>
              <h1 className="text-sm font-semibold">Invoice Builder</h1>
              <p className="text-xs text-muted-foreground">
                Customize document details, tax, included work orders, and payment display
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={resetInvoiceFilters}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Reset Filters
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setControlsExpanded((v) => !v)}
            >
              {controlsExpanded ? (
                <>
                  Hide <ChevronUp className="ml-1 h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Customize <ChevronDown className="ml-1 h-3.5 w-3.5" />
                </>
              )}
            </Button>
          </div>
        </div>

        {controlsExpanded && (
          <div className="space-y-5 p-5">
            {/* Row 1: Primary selectors */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {!hasScopedOrders && (
                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-customer">
                    Customer
                  </label>
                  <select
                    id="invoice-customer"
                    value={selectedCustomer?.id ?? ''}
                    onChange={(e) => {
                      setExcludedOrderIds(new Set());
                      setCustomInvoiceNumber('');
                      setSearchParams({ customer: e.target.value });
                    }}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="">Choose a customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-doctype">
                  Document Type
                </label>
                <select
                  id="invoice-doctype"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as DocumentType)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {DOC_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.charAt(0) + t.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-number">
                  Invoice #
                </label>
                <Input
                  id="invoice-number"
                  value={customInvoiceNumber}
                  onChange={(e) => setCustomInvoiceNumber(e.target.value)}
                  placeholder={defaultInvoiceNumber}
                  className="h-10 font-mono text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-pay-status">
                  Payment Status
                </label>
                <select
                  id="invoice-pay-status"
                  value={invoiceStatusFilter}
                  onChange={(e) => setInvoiceStatusFilter(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {Object.entries(INVOICE_STATUS_LABELS).map(([val, lbl]) => (
                    <option key={val} value={val}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Row 2: Dates & Tax */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-issue">
                  Issue Date
                </label>
                <div className="relative">
                  <CalendarDays className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="invoice-issue"
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="h-10 pl-9"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-due">
                    Due Date
                  </label>
                  <div className="flex gap-1 text-[10px]">
                    {([
                      ['Today', 0],
                      ['+7d', 7],
                      ['+15d', 15],
                      ['+30d', 30],
                    ] as const).map(([lbl, days]) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => setDueDate(addDaysYmd(issueDate || today, days))}
                        className="rounded bg-muted px-1.5 py-0.5 font-medium text-muted-foreground hover:bg-primary/15 hover:text-primary"
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="relative">
                  <CalendarDays className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="invoice-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="h-10 pl-9"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-tax">
                  Sales Tax (%)
                </label>
                <Input
                  id="invoice-tax"
                  type="number"
                  min={0}
                  max={25}
                  step={0.1}
                  value={taxRateInput}
                  onChange={(e) => setTaxRateInput(e.target.value)}
                  className="h-10 tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="invoice-tax-scope">
                  Apply Tax To
                </label>
                <select
                  id="invoice-tax-scope"
                  value={taxScope}
                  onChange={(e) => setTaxScope(e.target.value as TaxScope)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="parts">Parts only</option>
                  <option value="subtotal">Full subtotal (parts + labor + adj)</option>
                </select>
              </div>
            </div>

            {/* Row 3: Work order status pills */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Work order statuses
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {Object.entries(statusMap).map(([key, label]) => {
                  const isActive = workOrderStatusFilter.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleWorkOrderStatus(key)}
                      aria-pressed={isActive}
                      className={cn(
                        'inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                        isActive
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground hover:bg-muted/80',
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
                {workOrderStatusFilter.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setWorkOrderStatusFilter([])}
                    className="ml-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    Show all
                  </button>
                )}
              </div>
            </div>

            {/* Row 4: Interactive Work Order Inclusion Checklist */}
            {candidateOrders.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Included work orders ({includedOrders.length} of {candidateOrders.length})
                  </p>
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setExcludedOrderIds(new Set())}
                      className="text-primary hover:underline"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExcludedOrderIds(
                          new Set(
                            candidateOrders
                              .filter(({ calculation }) => calculation.balance <= 0.005)
                              .map(({ order }) => order.id),
                          ),
                        )
                      }
                      className="text-muted-foreground hover:text-foreground"
                    >
                      Balance due only
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExcludedOrderIds(new Set(candidateOrders.map(({ order }) => order.id)))
                      }
                      className="text-muted-foreground hover:text-foreground"
                    >
                      None
                    </button>
                  </div>
                </div>
                <div className="grid max-h-40 gap-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2 sm:grid-cols-2">
                  {candidateOrders.map(({ order, calculation }) => {
                    const checked = !excludedOrderIds.has(order.id);
                    return (
                      <label
                        key={order.id}
                        className={cn(
                          'flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors',
                          checked
                            ? 'border-primary/30 bg-background'
                            : 'border-transparent bg-muted/40 text-muted-foreground',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleOrderIncluded(order.id)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span className="truncate font-medium">
                            {order.title}
                            {order.vehicle ? ` · ${order.vehicle}` : ''}
                          </span>
                        </div>
                        <span className="shrink-0 tabular-nums font-semibold">
                          {formatMoney(calculation.balance)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Row 5: Display & Calculation Toggles + Custom Note */}
            <div className="grid gap-4 border-t border-border pt-4 lg:grid-cols-2">
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
                {[
                  ['Show hours & rates', showRates, setShowRates],
                  ['Show part numbers', showPartNumbers, setShowPartNumbers],
                  ['Show VIN', showVin, setShowVin],
                  ['Itemize payments', showItemizedPayments, setShowItemizedPayments],
                  ['Treat completed WOs as paid', treatCompletedAsPaid, setTreatCompletedAsPaid],
                  ['Include terms', showTerms, setShowTerms],
                ].map(([label, value, setter]) => (
                  <label key={label as string} className="inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-foreground">
                    <input
                      type="checkbox"
                      checked={value as boolean}
                      onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    {label as string}
                  </label>
                ))}
              </div>

              <div>
                <Textarea
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  rows={2}
                  placeholder="Optional note printed on invoice (e.g., Zelle handle, pickup instructions, warranty note)..."
                  className="text-xs"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive print:hidden">
          {error}
        </div>
      )}

      {/* Printable Invoice Document Sheet */}
      {!hasScopedOrders && !selectedCustomer ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-16 text-center">
          <FileText className="mx-auto h-9 w-9 text-muted-foreground" />
          <p className="mt-3 font-semibold">No customers yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add a customer before generating an invoice.</p>
        </div>
      ) : (
        <article className="overflow-hidden rounded-2xl border border-border bg-card shadow-md print:rounded-none print:border-0 print:bg-white print:shadow-none">
          {/* Top Brand Accent Bar */}
          <div className="h-2 w-full bg-gradient-to-r from-primary via-orange-500 to-amber-500" />

          <div className="p-6 sm:p-10 print:px-0 print:py-4">
            {/* Document Header */}
            <header className="flex flex-col gap-6 border-b-2 border-foreground/10 pb-7 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-3">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                    <Wrench className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.22em] text-primary">
                      vEnt Auto
                    </p>
                    <p className="text-xs text-muted-foreground">Vallender Enterprises LLC</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <h2 className="text-3xl font-extrabold tracking-tight">{docType}</h2>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider',
                      badgeState.cls,
                    )}
                  >
                    {isPaidInFull && <Check className="h-3 w-3" />}
                    {badgeState.label}
                  </span>
                </div>
              </div>

              <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1.5 rounded-xl border border-border bg-muted/30 px-4 py-3 text-right text-sm sm:min-w-[260px]">
                <dt className="text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {docType === 'ESTIMATE' ? 'Estimate #' : 'Invoice #'}
                </dt>
                <dd className="font-mono text-xs font-bold tabular-nums">{invoiceNumber}</dd>
                <dt className="text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Issued
                </dt>
                <dd className="text-xs font-medium">{formatDisplayDate(issueDate)}</dd>
                {docType !== 'RECEIPT' && (
                  <>
                    <dt className="text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Due Date
                    </dt>
                    <dd className={cn('text-xs font-semibold', isOverdue && 'text-rose-600 dark:text-rose-400')}>
                      {formatDisplayDate(dueDate)}
                    </dd>
                  </>
                )}
              </dl>
            </header>

            {/* Bill To + Amount Due Callout */}
            <section className="grid gap-6 border-b border-border py-7 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Bill To
                </p>
                <h3 className="pt-1 text-xl font-bold tracking-tight">{billToInfo.name}</h3>
                {billToInfo.phone && <p className="text-sm text-muted-foreground">{billToInfo.phone}</p>}
                {billToInfo.email && <p className="text-sm text-muted-foreground">{billToInfo.email}</p>}
                {billToInfo.address && (
                  <p className="max-w-md whitespace-pre-line text-sm text-muted-foreground">
                    {billToInfo.address}
                  </p>
                )}
                {uniqueVehicles.length > 0 && (
                  <div className="pt-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Vehicle{uniqueVehicles.length > 1 ? 's' : ''}
                    </p>
                    <p className="text-xs font-medium text-foreground">
                      {uniqueVehicles.join(' · ')}
                    </p>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-muted/25 px-5 py-4 sm:min-w-[230px] sm:text-right">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  {docType === 'ESTIMATE' ? 'Estimated Total' : isPaidInFull ? 'Balance Due' : 'Amount Due'}
                </p>
                <p
                  className={cn(
                    'mt-1.5 text-3xl font-extrabold tabular-nums tracking-tight',
                    docType === 'ESTIMATE'
                      ? 'text-foreground'
                      : isPaidInFull
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isOverdue
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400',
                  )}
                >
                  {formatMoney(docType === 'ESTIMATE' ? totals.grandTotal : totals.balance)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {includedOrders.length} work order{includedOrders.length === 1 ? '' : 's'} included
                </p>
              </div>
            </section>

            {/* Line Items by Work Order */}
            {includedOrders.length === 0 ? (
              <div className="border-b border-border py-14 text-center">
                <p className="font-semibold">No work orders selected for this invoice</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Check one or more work orders above or adjust the status filters.
                </p>
              </div>
            ) : (
              <section className="space-y-5 py-7">
                {includedOrders.map(({ order, calculation }) => {
                  const hasLines =
                    calculation.laborLines.length > 0 ||
                    calculation.partLines.length > 0 ||
                    calculation.adjustmentLines.length > 0;
                  const vehicleMeta = [
                    order.vehicle,
                    showVin && order.vin ? `VIN: ${order.vin}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <div
                      key={order.id}
                      className="invoice-print-block overflow-hidden rounded-xl border border-border"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-foreground">{order.title}</p>
                            {calculation.completedCredit > 0 && (
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                Paid · Completed
                              </span>
                            )}
                          </div>
                          {vehicleMeta && (
                            <p className="mt-0.5 text-xs text-muted-foreground">{vehicleMeta}</p>
                          )}
                          {order.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              {order.description}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold tabular-nums">
                            {formatMoney(calculation.total)}
                          </p>
                          {calculation.recordedPayments > 0 && (
                            <p className="text-[11px] font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                              Paid {formatMoney(calculation.recordedPayments)}
                            </p>
                          )}
                        </div>
                      </div>

                      {hasLines ? (
                        <table className="w-full text-left text-sm">
                          <thead>
                            <tr className="border-b border-border bg-muted/20 text-[11px] uppercase tracking-wider text-muted-foreground">
                              <th className="px-4 py-2 font-semibold">Description</th>
                              {showRates && (
                                <>
                                  <th className="w-24 px-3 py-2 text-right font-semibold">Qty / Hrs</th>
                                  <th className="w-28 px-3 py-2 text-right font-semibold">Rate</th>
                                </>
                              )}
                              <th className="w-28 px-4 py-2 text-right font-semibold">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {calculation.laborLines.length > 0 && (
                              <>
                                <tr>
                                  <td
                                    colSpan={showRates ? 4 : 2}
                                    className="bg-muted/25 px-4 py-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                                  >
                                    Labor
                                  </td>
                                </tr>
                                {calculation.laborLines.map((line, index) => {
                                  const hrs = Number(line.hours) || 0;
                                  const amt = hrs * calculation.laborRate;
                                  return (
                                    <tr key={`labor-${index}`}>
                                      <td className="px-4 py-2.5 font-medium">
                                        {line.desc || 'Labor'}
                                      </td>
                                      {showRates && (
                                        <>
                                          <td className="px-3 py-2.5 text-right text-xs tabular-nums text-muted-foreground">
                                            {hrs.toFixed(1)} hrs
                                          </td>
                                          <td className="px-3 py-2.5 text-right text-xs tabular-nums text-muted-foreground">
                                            {formatMoney(calculation.laborRate)}/hr
                                          </td>
                                        </>
                                      )}
                                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                                        {formatMoney(amt)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </>
                            )}

                            {calculation.partLines.length > 0 && (
                              <>
                                <tr>
                                  <td
                                    colSpan={showRates ? 4 : 2}
                                    className="bg-muted/25 px-4 py-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                                  >
                                    Parts
                                  </td>
                                </tr>
                                {calculation.partLines.map((line, index) => {
                                  const amt = (Number(line.cost) || 0) * (1 + calculation.markup / 100);
                                  return (
                                    <tr key={`part-${index}`}>
                                      <td className="px-4 py-2.5">
                                        <span className="font-medium">
                                          {line.desc || line.pn || 'Part'}
                                        </span>
                                        {showPartNumbers && line.pn && (
                                          <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">
                                            PN: {line.pn}
                                          </span>
                                        )}
                                      </td>
                                      {showRates && (
                                        <>
                                          <td className="px-3 py-2.5 text-right text-xs tabular-nums text-muted-foreground">
                                            1
                                          </td>
                                          <td className="px-3 py-2.5 text-right text-xs tabular-nums text-muted-foreground">
                                            {formatMoney(amt)}
                                          </td>
                                        </>
                                      )}
                                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                                        {formatMoney(amt)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </>
                            )}

                            {calculation.adjustmentLines.length > 0 && (
                              <>
                                <tr>
                                  <td
                                    colSpan={showRates ? 4 : 2}
                                    className="bg-muted/25 px-4 py-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                                  >
                                    Adjustments &amp; Fees
                                  </td>
                                </tr>
                                {calculation.adjustmentLines.map((line, index) => {
                                  const amt = Number(line.cost) || 0;
                                  return (
                                    <tr key={`adj-${index}`}>
                                      <td className="px-4 py-2.5 font-medium">
                                        {line.desc || 'Adjustment'}
                                      </td>
                                      {showRates && (
                                        <>
                                          <td className="px-3 py-2.5 text-right text-xs text-muted-foreground">
                                            —
                                          </td>
                                          <td className="px-3 py-2.5 text-right text-xs text-muted-foreground">
                                            —
                                          </td>
                                        </>
                                      )}
                                      <td
                                        className={cn(
                                          'px-4 py-2.5 text-right font-semibold tabular-nums',
                                          amt < 0 && 'text-emerald-600 dark:text-emerald-400',
                                        )}
                                      >
                                        {formatMoney(amt)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </>
                            )}
                          </tbody>
                        </table>
                      ) : (
                        <p className="px-4 py-3 text-xs italic text-muted-foreground">
                          No itemized charges recorded on this work order.
                        </p>
                      )}

                      {showItemizedPayments && calculation.paymentLines.length > 0 && (
                        <div className="border-t border-border bg-emerald-50/50 px-4 py-2.5 text-xs dark:bg-emerald-950/20">
                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                            Payments Recorded on This Order
                          </p>
                          <div className="space-y-1">
                            {calculation.paymentLines.map((p, idx) => (
                              <div key={idx} className="flex justify-between text-emerald-800 dark:text-emerald-300">
                                <span>{p.desc || 'Payment'}</span>
                                <span className="font-semibold tabular-nums">
                                  − {formatMoney(Number(p.amount) || 0)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            {/* Financial Summary */}
            <section className="invoice-print-block ml-auto max-w-sm rounded-xl border border-border bg-muted/20 p-5">
              <div className="space-y-1.5 text-sm">
                {totals.labor !== 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Labor</span>
                    <span className="tabular-nums">{formatMoney(totals.labor)}</span>
                  </div>
                )}
                {totals.parts !== 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Parts</span>
                    <span className="tabular-nums">{formatMoney(totals.parts)}</span>
                  </div>
                )}
                {totals.adjustments !== 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Adjustments &amp; Fees</span>
                    <span
                      className={cn(
                        'tabular-nums',
                        totals.adjustments < 0 && 'text-emerald-600 dark:text-emerald-400',
                      )}
                    >
                      {formatMoney(totals.adjustments)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-2 font-medium">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="tabular-nums">{formatMoney(totals.subtotal)}</span>
                </div>
                {taxRate > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        Sales Tax ({taxRate}% on {taxScope === 'parts' ? 'parts' : 'subtotal'})
                      </span>
                      <span className="tabular-nums">{formatMoney(totals.taxAmount)}</span>
                    </div>
                    <div className="flex justify-between font-semibold">
                      <span>Total Billed</span>
                      <span className="tabular-nums">{formatMoney(totals.grandTotal)}</span>
                    </div>
                  </>
                )}
                {docType !== 'ESTIMATE' && totals.recordedPayments > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Payments Recorded</span>
                    <span className="font-medium tabular-nums">− {formatMoney(totals.recordedPayments)}</span>
                  </div>
                )}
                {docType !== 'ESTIMATE' && totals.completedCredit > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Completed Work Credit</span>
                    <span className="font-medium tabular-nums">− {formatMoney(totals.completedCredit)}</span>
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-baseline justify-between border-t-2 border-foreground/15 pt-3 text-lg font-extrabold">
                <span>{docType === 'ESTIMATE' ? 'Estimated Total' : 'Balance Due'}</span>
                <span
                  className={cn(
                    'tabular-nums',
                    docType === 'ESTIMATE'
                      ? 'text-foreground'
                      : isPaidInFull
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isOverdue
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400',
                  )}
                >
                  {formatMoney(docType === 'ESTIMATE' ? totals.grandTotal : totals.balance)}
                </span>
              </div>
            </section>

            {/* Custom Note */}
            {customNote.trim() && (
              <div className="invoice-print-block mt-6 rounded-lg border-l-4 border-primary bg-muted/30 px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap text-foreground">
                {customNote.trim()}
              </div>
            )}

            {/* Footer */}
            <footer className="invoice-print-block mt-10 border-t border-border pt-5 text-xs leading-5 text-muted-foreground">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <p>
                  <span className="font-semibold text-foreground">Accepted Payment Methods:</span>{' '}
                  Cash, Credit / Debit, and Zelle
                </p>
                <p className="font-mono text-[11px]">Ref: {invoiceNumber}</p>
              </div>
              {showTerms && (
                <p className="mt-2">
                  Payment in full is due by the due date shown above (or upon completion of authorized
                  work). Please reference the invoice number with your payment. Thank you for choosing{' '}
                  <span className="font-medium text-foreground">vEnt Auto / Vallender Enterprises LLC</span>.
                </p>
              )}
              <p className="mt-2 print:hidden">
                Tip: Click <span className="font-medium text-foreground">Print / Save PDF</span> to
                export a clean multi-page PDF with automatic filename, or{' '}
                <span className="font-medium text-foreground">Save to files</span> to archive a copy
                directly in this work order&apos;s files.
              </p>
            </footer>
          </div>
        </article>
      )}

      {/* Record Payment Dialog */}
      <Dialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Record Payment</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-1">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Work Order</label>
              <select
                value={paymentWoId}
                onChange={(e) => {
                  const id = e.target.value;
                  setPaymentWoId(id);
                  const found = includedOrders.find(({ order }) => order.id === id);
                  if (found && found.calculation.balance > 0) {
                    setPaymentAmount(found.calculation.balance.toFixed(2));
                  }
                }}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {includedOrders.map(({ order, calculation }) => (
                  <option key={order.id} value={order.id}>
                    {order.title} — Balance {formatMoney(calculation.balance)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Amount ($)</label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  placeholder="0.00"
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as (typeof PAYMENT_METHODS)[number])
                  }
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Date</label>
                <Input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Note (optional)</label>
                <Input
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="Deposit, final, etc."
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={markCompleteIfPaid}
                onChange={(e) => setMarkCompleteIfPaid(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Mark work order as Completed if this pays the full balance
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => setPaymentDialogOpen(false)}
                disabled={recordingPayment}
              >
                Cancel
              </Button>
              <Button onClick={handleRecordPayment} disabled={recordingPayment}>
                {recordingPayment ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Download className="mr-1.5 h-4 w-4" />
                    Save Payment
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
