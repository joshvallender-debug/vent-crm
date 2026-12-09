import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getNodes, getFieldValue, getFieldNumber } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';
import {
  Printer, ArrowLeft, Loader2,
} from 'lucide-react';

interface LineItem {
  desc: string;
  hours?: number;
  cost?: number;
  pn?: string;
}

interface AdjItem {
  desc: string;
  cost: number;
}

interface PayItem {
  desc: string;
  amount: number;
}

interface QuoteData {
  id: string;
  title: string;
  customer: string;
  vehicle: string;
  status: string;
  total: number;
  laborTotal: number;
  partsTotal: number;
  laborRate: number;
  partMarkup: number;
  laborHours: number;
  date: string;
  woRef: string;
}

function parseLaborJSON(raw: string): LineItem[] {
  if (!raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}

function parsePartsJSON(raw: string): LineItem[] {
  if (!raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}

function parseAdjJSON(raw: string): AdjItem[] {
  if (!raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}

function parsePayJSON(raw: string): PayItem[] {
  if (!raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}

function formatCurrency(v: number | null | undefined): string {
  if (v == null || isNaN(v)) return '$0.00';
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export default function QuotePreview() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [quote, setQuote] = useState<QuoteData | null>(null);
  const [laborItems, setLaborItems] = useState<LineItem[]>([]);
  const [partsItems, setPartsItems] = useState<LineItem[]>([]);
  const [adjItems, setAdjItems] = useState<AdjItem[]>([]);
  const [payItems, setPayItems] = useState<PayItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const nodes = await getNodes(PROJECTS.quotes);
        const found = nodes.find((n) => n.id === id);
        if (!found) { setError('Quote not found'); setLoading(false); return; }

        const woId = (getFieldValue(found, 'Work Order') ?? '').toString();

        setQuote({
          id: found.id,
          title: (getFieldValue(found, '/text') ?? 'Quote').toString(),
          customer: (getFieldValue(found, 'Customer') ?? '').toString(),
          vehicle: (getFieldValue(found, 'Vehicle') ?? '').toString(),
          status: (getFieldValue(found, 'Status') ?? '').toString(),
          total: getFieldNumber(found, 'Total') ?? 0,
          laborTotal: getFieldNumber(found, 'Labor') ?? 0,
          partsTotal: getFieldNumber(found, 'Parts') ?? 0,
          laborRate: getFieldNumber(found, 'Labor Rate') ?? 0,
          partMarkup: getFieldNumber(found, 'Part Markup') ?? 0,
          laborHours: getFieldNumber(found, 'Labor Hours') ?? 0,
          date: (getFieldValue(found, 'Date') ?? '').toString(),
          woRef: woId,
        });

        let labor: LineItem[] = [];
        let parts: LineItem[] = [];
        let adj: AdjItem[] = [];
        let payments: PayItem[] = [];

        // Primary: fetch work order native fields
        if (woId) {
          try {
            const woNodes = await getNodes(PROJECTS.workOrders);
            const wo = woNodes.find((n) => n.id === woId);
            if (wo) {
              labor = parseLaborJSON((getFieldValue(wo, 'Labor') ?? '').toString());
              parts = parsePartsJSON((getFieldValue(wo, 'Parts') ?? '').toString());
              adj = parseAdjJSON((getFieldValue(wo, 'Adjustments') ?? '').toString());
              payments = parsePayJSON((getFieldValue(wo, 'Payments') ?? '').toString());
            }
          } catch { /* fall back to Line Items */ }
        }

        // Fallback: parse from Line Items JSON
        if (labor.length === 0 && parts.length === 0 && adj.length === 0) {
          const liRaw = (getFieldValue(found, 'Line Items', '@qitems', '/attributes/@qitems') ?? '').toString();
          try {
            const parsed = JSON.parse(liRaw || '{}');
            labor = Array.isArray(parsed.labor) ? parsed.labor : [];
            parts = Array.isArray(parsed.parts) ? parsed.parts : [];
            adj = Array.isArray(parsed.adjustments) ? parsed.adjustments : [];
          } catch { /* stay empty */ }
        }

        setLaborItems(labor);
        setPartsItems(parts);
        setAdjItems(adj);
        setPayItems(payments);

        const qt = (getFieldValue(found, '/text') ?? '').toString().replace(/^Quote for\s+/i, '');
        document.title = `QUOTE / INVOICE — ${qt || `#${id.slice(0, 8).toUpperCase()}`}`;
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id]);

  const handlePrint = () => window.print();

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !quote) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <p className="text-muted-foreground">{error ?? 'Quote not found'}</p>
        <button onClick={() => navigate('/work-orders')} className="mt-4 text-sm text-primary hover:underline">
          Back to Work Orders
        </button>
      </div>
    );
  }

  const partsSubtotal = partsItems.reduce((s, p) => s + (p.cost ?? 0), 0);
  const markupPct = quote.partMarkup / 100;
  const partsWithMarkup = partsSubtotal * (1 + markupPct);
  const adjustmentsTotal = adjItems.reduce((s, a) => s + a.cost, 0);
  const paymentsTotal = payItems.reduce((s, p) => s + p.amount, 0);
  const grandTotal = quote.laborTotal + partsWithMarkup + adjustmentsTotal;
  const amountOwed = grandTotal - paymentsTotal;

  return (
    <>
      {/* print-only styles */}
      <style>{`
        @media print {
          @page { margin: 0.5in; size: letter; }
          html, body { height: auto !important; overflow: visible !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }

          /* Unlock layout constraints */
          body > div, #root, #root > div { height: auto !important; overflow: visible !important; display: block !important; }
          main, main > div { overflow: visible !important; height: auto !important; max-height: none !important; }

          /* Hide chrome */
          .no-print, aside, header, nav, [role=\"banner\"], [data-sonner-toaster] { display: none !important; }
          button:not(.keep-print) { display: none !important; }

          /* Unconstrain the quote */
          .print-wrap { max-width: none !important; padding: 0 !important; margin: 0 !important; }
          .print-area { padding: 0 !important; box-shadow: none !important; border: none !important; max-width: none !important; }
          .print-area table { page-break-inside: auto; }
          .print-area tr { page-break-inside: avoid; }
          .print-area h2 { page-break-after: avoid; }
        }
      `}</style>

      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 print-wrap">
        {/* Toolbar */}
        <div className="no-print mb-4 flex items-center gap-3">
          <button
            onClick={() => navigate('/work-orders')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:opacity-90"
          >
            <Printer className="h-4 w-4" />
            Print / Save PDF
          </button>
        </div>

        {/* Quote Document */}
        <div className="print-area rounded-xl border border-border bg-card p-8 shadow-sm sm:p-10">
          {/* Header */}
          <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">QUOTE / INVOICE</h1>
              <p className="text-sm font-medium text-foreground">{quote.title.replace(/^Quote for\s+/i, '')}</p>
              <p className="text-sm text-muted-foreground">#{quote.id.slice(0, 8).toUpperCase()}</p>
              {quote.date && (
                <p className="text-sm text-muted-foreground">
                  {new Date(quote.date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
                </p>
              )}
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold text-foreground">{quote.customer}</p>
              <p className="text-sm text-muted-foreground">{quote.vehicle}</p>
            </div>
          </div>

          {/* Labor Table */}
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Labor</h2>
          {laborItems.length > 0 ? (
            <table className="mb-6 w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Description</th>
                  <th className="py-2 px-2 text-right font-medium">Hours</th>
                  <th className="py-2 px-2 text-right font-medium">Rate</th>
                  <th className="py-2 pl-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {laborItems.map((li, i) => {
                  const amount = (li.hours ?? 0) * quote.laborRate;
                  return (
                    <tr key={i} className="border-b border-border/50">
                      <td className="py-2 pr-2 text-foreground">{li.desc}</td>
                      <td className="py-2 px-2 text-right text-foreground font-mono tabular-nums">{li.hours?.toFixed(1)}</td>
                      <td className="py-2 px-2 text-right text-foreground font-mono tabular-nums">{formatCurrency(quote.laborRate)}</td>
                      <td className="py-2 pl-2 text-right text-foreground font-mono tabular-nums">{formatCurrency(amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} className="py-2 pr-2 text-right text-sm font-semibold text-foreground">Labor Total ({quote.laborHours?.toFixed(1) ?? '0'} hrs)</td>
                  <td className="py-2 pl-2 text-right text-sm font-bold font-mono tabular-nums text-foreground">{formatCurrency(quote.laborTotal)}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="mb-6 text-sm italic text-muted-foreground">No labor items</p>
          )}

          {/* Parts Table */}
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Parts</h2>
          {partsItems.length > 0 ? (
            <table className="mb-6 w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Description</th>
                  <th className="py-2 px-2 font-medium">Part #</th>
                  <th className="py-2 px-2 text-right font-medium">Cost</th>
                  <th className="py-2 pl-2 text-right font-medium">Sell</th>
                </tr>
              </thead>
              <tbody>
                {partsItems.map((pi, i) => {
                  const sell = (pi.cost ?? 0) * (1 + markupPct);
                  return (
                    <tr key={i} className="border-b border-border/50">
                      <td className="py-2 pr-2 text-foreground">{pi.desc}</td>
                      <td className="py-2 px-2 font-mono text-xs text-muted-foreground">{pi.pn || '—'}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-foreground">{formatCurrency(pi.cost)}</td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-foreground">{formatCurrency(sell)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} className="py-2 pr-2 text-right text-sm font-semibold text-foreground">Parts Total</td>
                  <td className="py-2 pl-2 text-right text-sm font-bold font-mono tabular-nums text-foreground">{formatCurrency(partsWithMarkup)}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="mb-6 text-sm italic text-muted-foreground">No parts items</p>
          )}

          {/* Adjustments Table */}
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Adjustments</h2>
          {adjItems.length > 0 ? (
            <table className="mb-6 w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Description</th>
                  <th className="py-2 pl-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {adjItems.map((ai, i) => (
                  <tr key={i} className="border-b border-border/50">
                    <td className="py-2 pr-2 text-foreground">{ai.desc}</td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-foreground">{formatCurrency(ai.cost)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="py-2 pr-2 text-right text-sm font-semibold text-foreground">Adjustments Total</td>
                  <td className="py-2 pl-2 text-right text-sm font-bold font-mono tabular-nums text-foreground">{formatCurrency(adjustmentsTotal)}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="mb-6 text-sm italic text-muted-foreground">No adjustments</p>
          )}

          {/* Payments Table */}
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Payments Received</h2>
          {payItems.length > 0 ? (
            <table className="mb-6 w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Description</th>
                  <th className="py-2 pl-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payItems.map((pi, i) => (
                  <tr key={i} className="border-b border-border/50">
                    <td className="py-2 pr-2 text-foreground">{pi.desc}</td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-foreground">{formatCurrency(pi.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="py-2 pr-2 text-right text-sm font-semibold text-foreground">Payments Total</td>
                  <td className="py-2 pl-2 text-right text-sm font-bold font-mono tabular-nums text-foreground">{formatCurrency(paymentsTotal)}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="mb-6 text-sm italic text-muted-foreground">No payments recorded</p>
          )}

          {/* Grand Total */}
          <div className="space-y-2 border-t border-border pt-4 text-right">
            <p className="text-sm text-muted-foreground">
              Quote Total: {formatCurrency(grandTotal)}
            </p>
            {paymentsTotal > 0 && (
              <p className="text-sm text-muted-foreground">
                Payments: &minus;{formatCurrency(paymentsTotal)}
              </p>
            )}
            <p className="text-lg font-bold text-foreground">
              Amount Owed: {formatCurrency(amountOwed)}
            </p>
          </div>

          {/* Legal Block */}
          <div className="mt-10 border-t border-border pt-4 text-xs text-muted-foreground leading-relaxed space-y-2">
            <p className="text-foreground font-semibold">1. Authorization of Work</p>
            <p>I hereby authorize Vallender Enterprises LLC to perform the repair work described on the provided estimate/invoice, including the necessary diagnosis, labor, and installation of parts. I grant permission to operate the vehicle on public roadways or private property for testing and diagnostic purposes.</p>

            <p className="text-foreground font-semibold">2. Estimates & Unforeseen Issues</p>
            <p>I understand that the initial estimate is based on the visible or described symptoms. If further teardown or diagnosis reveals additional necessary repairs, work will pause, and I will be contacted for authorization before any additional charges are incurred.</p>
            <p>Due to age and environmental exposure, bolts, studs, and surrounding components may break or fail during standard disassembly. Vallender Enterprises LLC is not liable for these unavoidable failures. Additional labor or parts required to extract broken hardware or replace damaged surrounding components will be billed to the customer after notification.</p>

            <p className="text-foreground font-semibold">3. Mobile Operations & Property Release</p>
            <p>If repairs are being performed on-site at my requested location, I confirm that I have the legal right or property owner's permission to authorize mechanical work at this address. Vallender Enterprises LLC will take all reasonable precautions to prevent fluid spills or property damage but is not liable for incidental marking or staining of the driveway, street, or workspace.</p>

            <p className="text-foreground font-semibold">4. Parts & Warranty</p>
            <p>Parts supplied by Vallender Enterprises LLC carry the manufacturer's warranty. Labor for replacing a defective part under warranty is 6 months / 6,000 miles. If I supply my own parts, I understand there is no warranty provided by Vallender Enterprises LLC on those parts or the labor to install them except if there was an error in labor performed. If a customer-supplied part fails or is incorrect, requiring the job to be redone, standard labor rates will apply for the removal and reinstallation.</p>

            <p className="text-foreground font-semibold">5. Payment Terms</p>
            <p>Payment in full is due immediately upon completion of the authorized work. Acceptable forms of payment include Cash, Credit/Debit, and Zelle. Vehicles will not be released, and keys will not be returned, until the invoice is paid in full.</p>
          </div>
        </div>
      </div>
    </>
  );
}
