import { getFieldNumber, getFieldValue, getTitle, type GenesisNode } from '@/lib/genesis-data';

export interface InvoiceCustomer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  laborRate: number | null;
  partMarkup: number | null;
}

export interface InvoiceWorkOrder {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  vin: string;
  status: string;
  description: string;
  dateCreated: string;
  labor: string;
  parts: string;
  adjustments: string;
  payments: string;
  attachments: string;
  laborRate: number | null;
  partMarkup: number | null;
}

export interface LaborLine {
  desc?: string;
  hours?: number;
}

export interface PartLine {
  desc?: string;
  pn?: string;
  cost?: number;
}

export interface AdjustmentLine {
  desc?: string;
  cost?: number;
}

export interface PaymentLine {
  desc?: string;
  amount?: number;
}

export interface OrderCalculation {
  laborRate: number;
  markup: number;
  laborHours: number;
  labor: number;
  parts: number;
  adjustments: number;
  recordedPayments: number;
  completedCredit: number;
  paid: number;
  total: number;
  balance: number;
  laborLines: LaborLine[];
  partLines: PartLine[];
  adjustmentLines: AdjustmentLine[];
  paymentLines: PaymentLine[];
}

export type DocumentType = 'INVOICE' | 'ESTIMATE' | 'STATEMENT' | 'RECEIPT';
export type TaxScope = 'parts' | 'subtotal';

export interface InvoiceTotals {
  labor: number;
  parts: number;
  adjustments: number;
  subtotal: number;
  taxAmount: number;
  grandTotal: number;
  recordedPayments: number;
  completedCredit: number;
  paid: number;
  balance: number;
}

export function getLocalDateYmd(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysYmd(baseYmd: string, days: number): string {
  const match = baseYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
    : new Date();
  base.setDate(base.getDate() + days);
  return getLocalDateYmd(base);
}

export function formatDisplayDate(ymd: string): string {
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return 'Not specified';
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  if (Number.isNaN(d.getTime())) return 'Not specified';
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(d);
}

export function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeCustomerName(value: string): string {
  return value
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+\(\s*\+?[\d\s().-]{7,}\s*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function parseJsonArray<T>(raw: string): T[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function readInvoiceCustomer(row: GenesisNode): InvoiceCustomer {
  return {
    id: row.id,
    name: getTitle(row, 'Name', 'Customer', 'Title') ?? 'Unnamed customer',
    phone: getFieldValue(row, 'Phone') ?? '',
    email: getFieldValue(row, 'Email') ?? '',
    address: getFieldValue(row, 'Address') ?? '',
    laborRate: getFieldNumber(row, 'Labor Rate'),
    partMarkup: getFieldNumber(row, 'Part Markup'),
  };
}

export function readInvoiceWorkOrder(row: GenesisNode): InvoiceWorkOrder {
  return {
    id: row.id,
    title: getTitle(row, 'Work Order', 'Title') ?? 'Untitled work order',
    customer: getFieldValue(row, 'Customer') ?? '',
    vehicle: getFieldValue(row, 'Vehicle') ?? '',
    vin: getFieldValue(row, 'VIN') ?? '',
    status: normalizeText(
      getFieldValue(row, '/attributes/@wostatus') ?? getFieldValue(row, 'Status') ?? '',
    ).replace(/\s+/g, '_'),
    description: getFieldValue(row, 'Description') ?? '',
    dateCreated: getFieldValue(row, 'Date Created') ?? row.createdAt ?? '',
    labor: getFieldValue(row, 'Labor') ?? '',
    parts: getFieldValue(row, 'Parts') ?? '',
    adjustments: getFieldValue(row, 'Adjustments') ?? '',
    payments: getFieldValue(row, 'Payments') ?? '',
    attachments: getFieldValue(row, 'Attachments') ?? '',
    laborRate: getFieldNumber(row, 'Labor Rate'),
    partMarkup: getFieldNumber(row, 'Part Markup'),
  };
}

export function calculateWorkOrder(
  order: InvoiceWorkOrder,
  customer: InvoiceCustomer | undefined,
  options: { defaultLaborRate: number; treatCompletedAsPaid: boolean },
): OrderCalculation {
  const laborRate = order.laborRate ?? customer?.laborRate ?? options.defaultLaborRate;
  const markup = order.partMarkup ?? customer?.partMarkup ?? 25;

  const laborLines = parseJsonArray<LaborLine>(order.labor).filter(
    (l) => (l.desc && l.desc.trim()) || (Number(l.hours) || 0) !== 0,
  );
  const partLines = parseJsonArray<PartLine>(order.parts).filter(
    (p) => (p.desc && p.desc.trim()) || (p.pn && p.pn.trim()) || (Number(p.cost) || 0) !== 0,
  );
  const adjustmentLines = parseJsonArray<AdjustmentLine>(order.adjustments).filter(
    (a) => (a.desc && a.desc.trim()) || (Number(a.cost) || 0) !== 0,
  );
  const paymentLines = parseJsonArray<PaymentLine>(order.payments).filter(
    (p) => (p.desc && p.desc.trim()) || (Number(p.amount) || 0) !== 0,
  );

  const laborHours = laborLines.reduce((sum, line) => sum + (Number(line.hours) || 0), 0);
  const labor = laborHours * laborRate;
  const parts =
    partLines.reduce((sum, line) => sum + (Number(line.cost) || 0), 0) * (1 + markup / 100);
  const adjustments = adjustmentLines.reduce((sum, line) => sum + (Number(line.cost) || 0), 0);
  const recordedPayments = paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
  const total = labor + parts + adjustments;
  const recordedBalance = Math.max(0, total - recordedPayments);
  const completedCredit =
    options.treatCompletedAsPaid && order.status === 'completed' && recordedBalance > 0
      ? recordedBalance
      : 0;
  const paid = recordedPayments + completedCredit;

  return {
    laborRate,
    markup,
    laborHours,
    labor,
    parts,
    adjustments,
    recordedPayments,
    completedCredit,
    paid,
    total,
    balance: Math.max(0, total - paid),
    laborLines,
    partLines,
    adjustmentLines,
    paymentLines,
  };
}

export function computeInvoiceTotals(
  items: Array<{ calculation: OrderCalculation }>,
  taxRatePercent: number,
  taxScope: TaxScope,
): InvoiceTotals {
  const safeTaxRate = Number.isFinite(taxRatePercent) && taxRatePercent > 0 ? taxRatePercent : 0;

  const base = items.reduce(
    (acc, { calculation }) => ({
      labor: acc.labor + calculation.labor,
      parts: acc.parts + calculation.parts,
      adjustments: acc.adjustments + calculation.adjustments,
      subtotal: acc.subtotal + calculation.total,
      recordedPayments: acc.recordedPayments + calculation.recordedPayments,
      completedCredit: acc.completedCredit + calculation.completedCredit,
      paid: acc.paid + calculation.paid,
    }),
    {
      labor: 0,
      parts: 0,
      adjustments: 0,
      subtotal: 0,
      recordedPayments: 0,
      completedCredit: 0,
      paid: 0,
    },
  );

  const taxableBase = taxScope === 'parts' ? Math.max(0, base.parts) : Math.max(0, base.subtotal);
  const taxAmount = taxableBase * (safeTaxRate / 100);
  const grandTotal = base.subtotal + taxAmount;
  const balance = Math.max(0, grandTotal - base.paid);

  return {
    ...base,
    taxAmount,
    grandTotal,
    balance,
  };
}

export function formatMoney(value: number): string {
  const abs = Math.abs(value);
  const formatted = `$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  return value < 0 ? `-${formatted}` : formatted;
}

export function getInvoicePaymentStatus(calc: { total: number; paid: number; balance: number }): string {
  if (calc.total <= 0) return 'no-charge';
  if (calc.balance <= 0.005) return 'paid';
  if (calc.paid > 0) return 'partially-paid';
  return 'outstanding';
}

export function buildSmsCopyText(params: {
  customerName: string;
  invoiceNumber: string;
  docType: DocumentType;
  dueDate: string;
  items: Array<{ order: InvoiceWorkOrder; calculation: OrderCalculation }>;
  totals: InvoiceTotals;
  taxRate: number;
}): string {
  const { customerName, invoiceNumber, docType, dueDate, items, totals, taxRate } = params;
  const header = `vEnt Auto ${docType} ${invoiceNumber} for ${customerName}${docType !== 'RECEIPT' ? ` (Due ${formatDisplayDate(dueDate)})` : ''}`;
  const orderLines = items.map(({ order, calculation }) => {
    const segments: string[] = [];
    if (calculation.parts !== 0) segments.push(`Parts ${formatMoney(calculation.parts)}`);
    if (calculation.labor !== 0) segments.push(`Labor ${formatMoney(calculation.labor)}`);
    if (calculation.adjustments !== 0) segments.push(`Adj ${formatMoney(calculation.adjustments)}`);
    const detail = segments.length > 0 ? segments.join(', ') : 'No charges';
    return `${order.title}${order.vehicle ? ` (${order.vehicle})` : ''}: ${detail} = ${formatMoney(calculation.total)}`;
  });

  const summaryParts = [
    `Subtotal ${formatMoney(totals.subtotal)}`,
    taxRate > 0 ? `Tax (${taxRate}%) ${formatMoney(totals.taxAmount)}` : '',
    totals.paid > 0 ? `Paid ${formatMoney(totals.paid)}` : '',
    `Balance Due ${formatMoney(totals.balance)}`,
  ].filter(Boolean);

  return [header, ...orderLines, summaryParts.join(' · ')].join(' | ');
}

export function buildFormattedMessageText(params: {
  customerName: string;
  invoiceNumber: string;
  docType: DocumentType;
  issueDate: string;
  dueDate: string;
  items: Array<{ order: InvoiceWorkOrder; calculation: OrderCalculation }>;
  totals: InvoiceTotals;
  taxRate: number;
  customNote: string;
}): string {
  const {
    customerName,
    invoiceNumber,
    docType,
    issueDate,
    dueDate,
    items,
    totals,
    taxRate,
    customNote,
  } = params;

  const lines: string[] = [
    `vEnt Auto (Vallender Enterprises LLC) — ${docType}`,
    `Invoice #: ${invoiceNumber}`,
    `Customer: ${customerName}`,
    `Issued: ${formatDisplayDate(issueDate)}${docType !== 'RECEIPT' ? ` | Due: ${formatDisplayDate(dueDate)}` : ''}`,
    '',
  ];

  items.forEach(({ order, calculation }) => {
    lines.push(`• ${order.title}${order.vehicle ? ` — ${order.vehicle}` : ''}`);
    calculation.laborLines.forEach((l) => {
      const hrs = Number(l.hours) || 0;
      const amt = hrs * calculation.laborRate;
      lines.push(`    Labor: ${l.desc || 'Labor'} (${hrs.toFixed(1)} hrs @ ${formatMoney(calculation.laborRate)}/hr) — ${formatMoney(amt)}`);
    });
    calculation.partLines.forEach((p) => {
      const amt = (Number(p.cost) || 0) * (1 + calculation.markup / 100);
      lines.push(`    Part: ${p.desc || p.pn || 'Part'}${p.pn ? ` [${p.pn}]` : ''} — ${formatMoney(amt)}`);
    });
    calculation.adjustmentLines.forEach((a) => {
      const amt = Number(a.cost) || 0;
      lines.push(`    Adjustment: ${a.desc || 'Adjustment'} — ${formatMoney(amt)}`);
    });
    lines.push(`    Work Order Total: ${formatMoney(calculation.total)}`);
    lines.push('');
  });

  lines.push(`Subtotal: ${formatMoney(totals.subtotal)}`);
  if (taxRate > 0) {
    lines.push(`Sales Tax (${taxRate}%): ${formatMoney(totals.taxAmount)}`);
    lines.push(`Total: ${formatMoney(totals.grandTotal)}`);
  }
  if (totals.recordedPayments > 0) {
    lines.push(`Recorded Payments: -${formatMoney(totals.recordedPayments)}`);
  }
  if (totals.completedCredit > 0) {
    lines.push(`Completed Work Credit: -${formatMoney(totals.completedCredit)}`);
  }
  lines.push(`Balance Due: ${formatMoney(totals.balance)}`);

  if (customNote.trim()) {
    lines.push('', customNote.trim());
  }
  lines.push('', 'Accepted payments: Cash, Credit/Debit, Zelle. Thank you for choosing vEnt Auto!');
  return lines.join('\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a clean, self-contained HTML invoice suitable for downloading or saving
 * directly into Work Order Files (Cloudflare R2).
 */
export function buildStandaloneInvoiceHtml(params: {
  docType: DocumentType;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  billToName: string;
  billToPhone: string;
  billToEmail: string;
  billToAddress: string;
  items: Array<{ order: InvoiceWorkOrder; calculation: OrderCalculation }>;
  totals: InvoiceTotals;
  taxRate: number;
  taxScope: TaxScope;
  showRates: boolean;
  showPartNumbers: boolean;
  showVin: boolean;
  showTerms: boolean;
  customNote: string;
}): string {
  const {
    docType,
    invoiceNumber,
    issueDate,
    dueDate,
    billToName,
    billToPhone,
    billToEmail,
    billToAddress,
    items,
    totals,
    taxRate,
    taxScope,
    showRates,
    showPartNumbers,
    showVin,
    showTerms,
    customNote,
  } = params;

  const isPaid = totals.grandTotal > 0 && totals.balance <= 0.005;
  const orderSections = items
    .map(({ order, calculation }) => {
      const rows: string[] = [];

      if (calculation.laborLines.length > 0) {
        rows.push(`<tr class="section-row"><td colspan="${showRates ? 4 : 2}">Labor</td></tr>`);
        calculation.laborLines.forEach((l) => {
          const hrs = Number(l.hours) || 0;
          const amt = hrs * calculation.laborRate;
          rows.push(
            showRates
              ? `<tr><td>${escapeHtml(l.desc || 'Labor')}</td><td class="num">${hrs.toFixed(1)} hrs</td><td class="num">${formatMoney(calculation.laborRate)}/hr</td><td class="num strong">${formatMoney(amt)}</td></tr>`
              : `<tr><td>${escapeHtml(l.desc || 'Labor')}</td><td class="num strong">${formatMoney(amt)}</td></tr>`,
          );
        });
      }

      if (calculation.partLines.length > 0) {
        rows.push(`<tr class="section-row"><td colspan="${showRates ? 4 : 2}">Parts</td></tr>`);
        calculation.partLines.forEach((p) => {
          const amt = (Number(p.cost) || 0) * (1 + calculation.markup / 100);
          const pnHtml = showPartNumbers && p.pn ? `<div class="sub">PN: ${escapeHtml(p.pn)}</div>` : '';
          rows.push(
            showRates
              ? `<tr><td>${escapeHtml(p.desc || p.pn || 'Part')}${pnHtml}</td><td class="num">1</td><td class="num">${formatMoney(amt)}</td><td class="num strong">${formatMoney(amt)}</td></tr>`
              : `<tr><td>${escapeHtml(p.desc || p.pn || 'Part')}${pnHtml}</td><td class="num strong">${formatMoney(amt)}</td></tr>`,
          );
        });
      }

      if (calculation.adjustmentLines.length > 0) {
        rows.push(`<tr class="section-row"><td colspan="${showRates ? 4 : 2}">Adjustments &amp; Fees</td></tr>`);
        calculation.adjustmentLines.forEach((a) => {
          const amt = Number(a.cost) || 0;
          rows.push(
            showRates
              ? `<tr><td>${escapeHtml(a.desc || 'Adjustment')}</td><td class="num">—</td><td class="num">—</td><td class="num strong">${formatMoney(amt)}</td></tr>`
              : `<tr><td>${escapeHtml(a.desc || 'Adjustment')}</td><td class="num strong">${formatMoney(amt)}</td></tr>`,
          );
        });
      }

      const vehicleLine = [order.vehicle, showVin && order.vin ? `VIN: ${order.vin}` : '']
        .filter(Boolean)
        .join(' · ');

      return `
        <div class="wo-card">
          <div class="wo-head">
            <div>
              <div class="wo-title">${escapeHtml(order.title)}</div>
              ${vehicleLine ? `<div class="wo-sub">${escapeHtml(vehicleLine)}</div>` : ''}
            </div>
            <div class="wo-total">${formatMoney(calculation.total)}</div>
          </div>
          ${
            rows.length > 0
              ? `<table><thead><tr><th>Description</th>${showRates ? '<th class="num">Qty / Hrs</th><th class="num">Rate</th>' : ''}<th class="num">Amount</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
              : '<div class="empty-row">No line items recorded</div>'
          }
        </div>
      `;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>vEnt Auto ${escapeHtml(docType)} ${escapeHtml(invoiceNumber)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 32px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1c1917; background: #faf8f5; }
    .sheet { max-width: 820px; margin: 0 auto; background: #ffffff; border: 1px solid #e7e2da; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.05); }
    .accent { height: 6px; background: linear-gradient(90deg, #e06314, #f59e0b); }
    .inner { padding: 36px 40px; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; border-bottom: 2px solid #f0ece5; padding-bottom: 24px; }
    .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.22em; text-transform: uppercase; color: #e06314; }
    .llc { font-size: 12px; color: #78716c; margin-top: 2px; }
    .doc-title { font-size: 32px; font-weight: 800; letter-spacing: -0.02em; margin: 6px 0 0; }
    .meta { text-align: right; font-size: 13px; line-height: 1.7; }
    .meta strong { color: #1c1917; }
    .meta span { color: #78716c; }
    .pill { display: inline-block; margin-top: 8px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; background: ${isPaid ? '#dcfce7' : '#fef3c7'}; color: ${isPaid ? '#166534' : '#92400e'}; }
    .bill-grid { display: flex; justify-content: space-between; gap: 24px; padding: 24px 0; border-bottom: 1px solid #ece7df; }
    .label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.16em; color: #78716c; }
    .cust-name { font-size: 19px; font-weight: 700; margin-top: 6px; }
    .cust-sub { font-size: 13px; color: #57534e; margin-top: 3px; }
    .due-box { text-align: right; }
    .due-amt { font-size: 34px; font-weight: 800; font-variant-numeric: tabular-nums; color: ${isPaid ? '#15803d' : '#d97706'}; margin-top: 4px; }
    .wo-card { border: 1px solid #e7e2da; border-radius: 10px; overflow: hidden; margin-top: 18px; page-break-inside: avoid; }
    .wo-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; background: #f8f5f0; padding: 12px 16px; border-bottom: 1px solid #e7e2da; }
    .wo-title { font-weight: 700; font-size: 15px; }
    .wo-sub { font-size: 12px; color: #78716c; margin-top: 2px; }
    .wo-total { font-weight: 700; font-size: 15px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; padding: 8px 16px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #78716c; background: #fcfbf9; border-bottom: 1px solid #ece7df; }
    td { padding: 9px 16px; border-bottom: 1px solid #f2eee8; vertical-align: top; }
    tr:last-child td { border-bottom: 0; }
    .section-row td { background: #f9f7f4; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c; padding: 6px 16px; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .strong { font-weight: 600; }
    .sub { font-size: 11px; color: #78716c; font-family: ui-monospace, SFMono-Regular, monospace; margin-top: 2px; }
    .empty-row { padding: 12px 16px; font-size: 12px; color: #78716c; }
    .summary { margin-left: auto; margin-top: 24px; max-width: 340px; font-size: 13px; }
    .sum-row { display: flex; justify-content: space-between; padding: 5px 0; }
    .sum-row span:first-child { color: #57534e; }
    .sum-row.paid span:last-child { color: #15803d; font-weight: 600; }
    .sum-total { display: flex; justify-content: space-between; margin-top: 10px; padding-top: 12px; border-top: 2px solid #1c1917; font-size: 18px; font-weight: 800; }
    .sum-total span:last-child { color: ${isPaid ? '#15803d' : '#d97706'}; }
    .note { margin-top: 24px; padding: 14px 16px; background: #faf8f5; border-left: 3px solid #e06314; border-radius: 6px; font-size: 13px; white-space: pre-wrap; }
    footer { margin-top: 28px; padding-top: 16px; border-top: 1px solid #ece7df; font-size: 11px; color: #78716c; line-height: 1.6; }
    @media print {
      body { padding: 0; background: #ffffff; }
      .sheet { border: 0; border-radius: 0; box-shadow: none; max-width: none; }
      .inner { padding: 12px 0; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="accent"></div>
    <div class="inner">
      <div class="top">
        <div>
          <div class="brand">vEnt Auto</div>
          <div class="llc">Vallender Enterprises LLC</div>
          <h1 class="doc-title">${escapeHtml(docType)}</h1>
          <div class="pill">${isPaid ? 'Paid in Full' : totals.paid > 0 ? 'Partial Payment' : 'Balance Due'}</div>
        </div>
        <div class="meta">
          <div><span>Invoice #:</span> <strong>${escapeHtml(invoiceNumber)}</strong></div>
          <div><span>Issued:</span> <strong>${escapeHtml(formatDisplayDate(issueDate))}</strong></div>
          ${docType !== 'RECEIPT' ? `<div><span>Due:</span> <strong>${escapeHtml(formatDisplayDate(dueDate))}</strong></div>` : ''}
        </div>
      </div>

      <div class="bill-grid">
        <div>
          <div class="label">Bill To</div>
          <div class="cust-name">${escapeHtml(billToName)}</div>
          ${billToPhone ? `<div class="cust-sub">${escapeHtml(billToPhone)}</div>` : ''}
          ${billToEmail ? `<div class="cust-sub">${escapeHtml(billToEmail)}</div>` : ''}
          ${billToAddress ? `<div class="cust-sub">${escapeHtml(billToAddress)}</div>` : ''}
        </div>
        <div class="due-box">
          <div class="label">${isPaid ? 'Balance Due' : docType === 'ESTIMATE' ? 'Estimated Total' : 'Amount Due'}</div>
          <div class="due-amt">${formatMoney(docType === 'ESTIMATE' ? totals.grandTotal : totals.balance)}</div>
          <div class="cust-sub">${items.length} work order${items.length === 1 ? '' : 's'} included</div>
        </div>
      </div>

      ${orderSections}

      <div class="summary">
        ${totals.labor !== 0 ? `<div class="sum-row"><span>Labor</span><span class="num">${formatMoney(totals.labor)}</span></div>` : ''}
        ${totals.parts !== 0 ? `<div class="sum-row"><span>Parts</span><span class="num">${formatMoney(totals.parts)}</span></div>` : ''}
        ${totals.adjustments !== 0 ? `<div class="sum-row"><span>Adjustments &amp; Fees</span><span class="num">${formatMoney(totals.adjustments)}</span></div>` : ''}
        <div class="sum-row"><span>Subtotal</span><span class="num strong">${formatMoney(totals.subtotal)}</span></div>
        ${taxRate > 0 ? `<div class="sum-row"><span>Sales Tax (${taxRate}% on ${taxScope})</span><span class="num">${formatMoney(totals.taxAmount)}</span></div>` : ''}
        ${taxRate > 0 ? `<div class="sum-row"><span>Total Billed</span><span class="num strong">${formatMoney(totals.grandTotal)}</span></div>` : ''}
        ${totals.recordedPayments > 0 ? `<div class="sum-row paid"><span>Recorded Payments</span><span class="num">− ${formatMoney(totals.recordedPayments)}</span></div>` : ''}
        ${totals.completedCredit > 0 ? `<div class="sum-row paid"><span>Completed Work Credit</span><span class="num">− ${formatMoney(totals.completedCredit)}</span></div>` : ''}
        <div class="sum-total"><span>${docType === 'ESTIMATE' ? 'Estimated Total' : 'Balance Due'}</span><span class="num">${formatMoney(docType === 'ESTIMATE' ? totals.grandTotal : totals.balance)}</span></div>
      </div>

      ${customNote.trim() ? `<div class="note">${escapeHtml(customNote.trim())}</div>` : ''}

      <footer>
        <div><strong>Payment Methods:</strong> Cash, Credit/Debit, and Zelle. Please reference invoice <strong>${escapeHtml(invoiceNumber)}</strong> with your payment.</div>
        ${showTerms ? '<div style="margin-top:6px;"><strong>Terms:</strong> Payment in full is due upon completion of authorized work unless otherwise stated above. Thank you for choosing Vallender Enterprises LLC / vEnt Auto.</div>' : ''}
      </footer>
    </div>
  </div>
</body>
</html>`;
}
