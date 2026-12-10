export type InspectionStage = 'start' | 'end';
export type InspectionTemplateType = 'automotive' | 'equipment';
export type InspectionItemStatus = 'pass' | 'attention' | 'fail' | 'na' | 'unchecked';

export interface InspectionChecklistItem {
  id: string;
  label: string;
  group: string;
  status: InspectionItemStatus;
  note?: string;
}

export interface InspectionPhoto {
  name: string;
  url: string;
  caption?: string;
  uploadedAt?: string;
}

export interface InspectionForm {
  stage: InspectionStage;
  template: InspectionTemplateType;
  completed: boolean;
  completedAt?: string;
  updatedAt?: string;
  inspector: string;
  odometerOrHours: string;
  fuelLevel: string;
  warningLights: string;
  items: InspectionChecklistItem[];
  notes: string;
  photos: InspectionPhoto[];
}

export interface WorkOrderInspections {
  start?: InspectionForm;
  end?: InspectionForm;
}

export const FUEL_LEVEL_OPTIONS = ['N/A', 'Empty', '1/4', '1/2', '3/4', 'Full'] as const;

interface TemplateItemSeed {
  id: string;
  group: string;
  label: string;
}

const AUTO_START_ITEMS: TemplateItemSeed[] = [
  { id: 'ext_body', group: 'Walkaround & Intake', label: 'Exterior body, trim & glass (note pre-existing dents/scratches)' },
  { id: 'dash_lights', group: 'Walkaround & Intake', label: 'Dash warning lights & active DTC scan' },
  { id: 'customer_concern', group: 'Walkaround & Intake', label: 'Customer concern verified / reproduced' },
  { id: 'belongings_lock', group: 'Walkaround & Intake', label: 'Wheel lock key, keys & valuables accounted for' },
  { id: 'engine_oil', group: 'Underhood & Fluids', label: 'Engine oil level & condition' },
  { id: 'coolant', group: 'Underhood & Fluids', label: 'Coolant level & condition' },
  { id: 'other_fluids', group: 'Underhood & Fluids', label: 'Brake, power steering & transmission fluid' },
  { id: 'battery', group: 'Underhood & Fluids', label: 'Battery terminals, hold-down & charging health' },
  { id: 'leaks_in', group: 'Underhood & Fluids', label: 'Engine bay / under-vehicle fluid leaks' },
  { id: 'tires_in', group: 'Tires, Brakes & Lights', label: 'Tires (tread depth, pressure & uneven wear)' },
  { id: 'brakes_susp', group: 'Tires, Brakes & Lights', label: 'Brakes & suspension visual check' },
  { id: 'lights_wipers', group: 'Tires, Brakes & Lights', label: 'Exterior lights, wipers & horn' },
];

const AUTO_END_ITEMS: TemplateItemSeed[] = [
  { id: 'work_complete', group: 'Repair Verification', label: 'All requested work verified complete' },
  { id: 'torque_check', group: 'Repair Verification', label: 'Wheel lug nuts & critical fasteners torqued to spec' },
  { id: 'fluids_topped', group: 'Repair Verification', label: 'All fluids topped off & caps / dipsticks secured' },
  { id: 'no_leaks_out', group: 'Repair Verification', label: 'Engine bay & undercarriage dry — zero leaks after run-up' },
  { id: 'road_test', group: 'Quality & Safety', label: 'Road test / operational check passed' },
  { id: 'codes_cleared', group: 'Quality & Safety', label: 'Diagnostic codes cleared & dash lights verified off' },
  { id: 'tpms_maint', group: 'Quality & Safety', label: 'Tire pressures, TPMS & maintenance reminder reset (if applicable)' },
  { id: 'tools_clear', group: 'Handoff & Cleanliness', label: 'All tools, shop rags, fender covers & loose hardware removed' },
  { id: 'old_parts', group: 'Handoff & Cleanliness', label: 'Old parts bagged/saved (if requested) or disposed properly' },
  { id: 'interior_clean', group: 'Handoff & Cleanliness', label: 'Steering wheel, seat, floor & exterior wiped clean' },
  { id: 'parked_keys', group: 'Handoff & Cleanliness', label: 'Vehicle parked safely & keys ready for pickup' },
];

const EQUIP_START_ITEMS: TemplateItemSeed[] = [
  { id: 'eq_frame', group: 'Pre-Work Intake', label: 'Frame, guards & structure inspected (pre-existing damage noted)' },
  { id: 'eq_codes_in', group: 'Pre-Work Intake', label: 'Active fault codes / warning indicators recorded' },
  { id: 'eq_concern', group: 'Pre-Work Intake', label: 'Reported issue verified before teardown' },
  { id: 'eq_hyd_in', group: 'Fluids & Hardware', label: 'Hydraulic fluid level & active leaks checked' },
  { id: 'eq_eng_in', group: 'Fluids & Hardware', label: 'Engine oil & coolant levels checked (if applicable)' },
  { id: 'eq_hoses', group: 'Fluids & Hardware', label: 'Hoses, fittings, cylinders, pins & bushings visual check' },
  { id: 'eq_tires_tracks', group: 'Fluids & Hardware', label: 'Tires / tracks / mounting hardware inspected' },
  { id: 'eq_safety_in', group: 'Fluids & Hardware', label: 'Safety interlocks, controls & work area safe' },
];

const EQUIP_END_ITEMS: TemplateItemSeed[] = [
  { id: 'eq_work_done', group: 'Post-Work Verification', label: 'All requested repairs / installs verified complete' },
  { id: 'eq_torque', group: 'Post-Work Verification', label: 'Fasteners, pins & hydraulic fittings torqued & secured' },
  { id: 'eq_fluids_bleed', group: 'Post-Work Verification', label: 'Hydraulic / engine fluids topped off & air bled' },
  { id: 'eq_no_leaks', group: 'Post-Work Verification', label: 'Zero leaks verified under operating pressure / load' },
  { id: 'eq_func_test', group: 'Testing & Handoff', label: 'Full functional test & safety interlocks verified' },
  { id: 'eq_codes_out', group: 'Testing & Handoff', label: 'Fault codes cleared / re-checked' },
  { id: 'eq_grease', group: 'Testing & Handoff', label: 'Pivot pins greased & area cleaned' },
  { id: 'eq_tools_clear', group: 'Testing & Handoff', label: 'All tools, rags, caps & debris cleared from unit / site' },
];

export function inferInspectionTemplate(vehicle: string, title = ''): InspectionTemplateType {
  const hay = `${vehicle} ${title}`.toLowerCase();
  if (/(bobcat|skid\s*steer|building|trailer|harley|tractor|excavator|mower|equipment|ladder|faucet|door|pack|saw|kill\s*room)/.test(hay)) {
    return 'equipment';
  }
  return 'automotive';
}

export function buildDefaultChecklist(
  stage: InspectionStage,
  template: InspectionTemplateType,
): InspectionChecklistItem[] {
  const seeds =
    template === 'equipment'
      ? stage === 'start'
        ? EQUIP_START_ITEMS
        : EQUIP_END_ITEMS
      : stage === 'start'
        ? AUTO_START_ITEMS
        : AUTO_END_ITEMS;

  return seeds.map((seed) => ({
    id: seed.id,
    group: seed.group,
    label: seed.label,
    status: 'unchecked',
    note: '',
  }));
}

export function createEmptyInspectionForm(
  stage: InspectionStage,
  template: InspectionTemplateType,
  defaults?: { inspector?: string; odometerOrHours?: string; fuelLevel?: string },
): InspectionForm {
  return {
    stage,
    template,
    completed: false,
    inspector: defaults?.inspector ?? 'Josh Vallender',
    odometerOrHours: defaults?.odometerOrHours ?? '',
    fuelLevel: defaults?.fuelLevel ?? (template === 'equipment' ? 'N/A' : '1/2'),
    warningLights: '',
    items: buildDefaultChecklist(stage, template),
    notes: '',
    photos: [],
  };
}

export function parseWorkOrderInspections(raw: string | undefined | null): WorkOrderInspections {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as WorkOrderInspections;
  } catch {
    return {};
  }
}

export interface InspectionCounts {
  total: number;
  pass: number;
  attention: number;
  fail: number;
  na: number;
  unchecked: number;
  checked: number;
}

export function summarizeInspection(form: InspectionForm | undefined): InspectionCounts {
  if (!form || !Array.isArray(form.items)) {
    return { total: 0, pass: 0, attention: 0, fail: 0, na: 0, unchecked: 0, checked: 0 };
  }
  const counts: InspectionCounts = {
    total: form.items.length,
    pass: 0,
    attention: 0,
    fail: 0,
    na: 0,
    unchecked: 0,
    checked: 0,
  };
  for (const item of form.items) {
    if (item.status === 'pass') counts.pass += 1;
    else if (item.status === 'attention') counts.attention += 1;
    else if (item.status === 'fail') counts.fail += 1;
    else if (item.status === 'na') counts.na += 1;
    else counts.unchecked += 1;
  }
  counts.checked = counts.total - counts.unchecked;
  return counts;
}

export function getWorkOrderInspectionOverview(inspections: WorkOrderInspections) {
  const start = inspections.start;
  const end = inspections.end;
  const startCounts = summarizeInspection(start);
  const endCounts = summarizeInspection(end);
  const startDone = Boolean(start?.completed);
  const endDone = Boolean(end?.completed);
  const startStarted = Boolean(start && (start.completed || startCounts.checked > 0 || start.notes.trim() || start.photos.length > 0));
  const endStarted = Boolean(end && (end.completed || endCounts.checked > 0 || end.notes.trim() || end.photos.length > 0));
  const totalFails = startCounts.fail + endCounts.fail;
  const totalAttention = startCounts.attention + endCounts.attention;

  return {
    startDone,
    endDone,
    startStarted,
    endStarted,
    completedCount: (startDone ? 1 : 0) + (endDone ? 1 : 0),
    totalFails,
    totalAttention,
    startCounts,
    endCounts,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusPillHtml(status: InspectionItemStatus): string {
  switch (status) {
    case 'pass':
      return '<span class="pill pass">OK</span>';
    case 'attention':
      return '<span class="pill attn">Attention</span>';
    case 'fail':
      return '<span class="pill fail">Fail</span>';
    case 'na':
      return '<span class="pill na">N/A</span>';
    default:
      return '<span class="pill na">Unchecked</span>';
  }
}

export function buildInspectionReportHtml(params: {
  workOrderTitle: string;
  customer: string;
  vehicle: string;
  vin: string;
  inspections: WorkOrderInspections;
}): string {
  const { workOrderTitle, customer, vehicle, vin, inspections } = params;
  const renderSection = (title: string, form?: InspectionForm) => {
    if (!form) {
      return `<section class="card"><div class="card-head"><h2>${escapeHtml(title)}</h2><span class="pill na">Not Started</span></div><p class="muted" style="padding:14px 16px;margin:0;">No inspection recorded for this stage yet.</p></section>`;
    }
    const counts = summarizeInspection(form);
    const rows = form.items
      .map(
        (item) =>
          `<tr><td><div class="item-label">${escapeHtml(item.label)}</div>${item.note?.trim() ? `<div class="item-note">${escapeHtml(item.note.trim())}</div>` : ''}</td><td class="group">${escapeHtml(item.group)}</td><td class="status-col">${statusPillHtml(item.status)}</td></tr>`,
      )
      .join('');
    const photosHtml = form.photos.length
      ? `<div class="photos-wrap"><div class="subhead">Inspection Photos (${form.photos.length})</div><div class="photos">${form.photos
          .map(
            (p) =>
              `<figure><img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.name)}" /><figcaption>${escapeHtml(p.caption || p.name)}</figcaption></figure>`,
          )
          .join('')}</div></div>`
      : '';

    return `
      <section class="card">
        <div class="card-head">
          <div>
            <h2>${escapeHtml(title)}</h2>
            <div class="meta-line">
              Inspector: <strong>${escapeHtml(form.inspector || '—')}</strong>
              ${form.odometerOrHours ? ` · Reading: <strong>${escapeHtml(form.odometerOrHours)}</strong>` : ''}
              ${form.fuelLevel && form.fuelLevel !== 'N/A' ? ` · Fuel: <strong>${escapeHtml(form.fuelLevel)}</strong>` : ''}
              ${form.completedAt ? ` · Signed off: <strong>${escapeHtml(new Date(form.completedAt).toLocaleString())}</strong>` : ''}
            </div>
          </div>
          <span class="pill ${form.completed ? 'pass' : 'attn'}">${form.completed ? 'Signed Off' : 'In Progress'}</span>
        </div>
        ${form.warningLights?.trim() ? `<div class="banner"><strong>Warning Lights / Active Codes:</strong> ${escapeHtml(form.warningLights.trim())}</div>` : ''}
        <div class="summary-bar">
          <span><strong>${counts.pass}</strong> OK</span>
          <span><strong>${counts.attention}</strong> Attention</span>
          <span><strong>${counts.fail}</strong> Fail</span>
          <span><strong>${counts.na}</strong> N/A</span>
        </div>
        <table>
          <thead><tr><th>Checklist Item</th><th>Section</th><th style="text-align:right;">Result</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${form.notes?.trim() ? `<div class="notes-box"><strong>Notes:</strong><br/>${escapeHtml(form.notes.trim())}</div>` : ''}
        ${photosHtml}
      </section>
    `;
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>vEnt Auto Inspection Report — ${escapeHtml(workOrderTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 28px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1c1917; background: #faf8f5; }
    .wrap { max-width: 860px; margin: 0 auto; }
    .header { background: #ffffff; border: 1px solid #e7e2da; border-radius: 12px; overflow: hidden; margin-bottom: 18px; }
    .accent { height: 6px; background: linear-gradient(90deg, #e06314, #f59e0b); }
    .header-inner { padding: 22px 26px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .brand { font-size: 11px; font-weight: 700; letter-spacing: 0.2em; text-transform: uppercase; color: #e06314; }
    h1 { margin: 4px 0 4px; font-size: 22px; }
    h2 { margin: 0; font-size: 16px; }
    .muted { color: #78716c; font-size: 12px; }
    .card { background: #ffffff; border: 1px solid #e7e2da; border-radius: 12px; overflow: hidden; margin-bottom: 18px; page-break-inside: avoid; }
    .card-head { padding: 14px 18px; background: #f8f5f0; border-bottom: 1px solid #e7e2da; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .meta-line { font-size: 12px; color: #57534e; margin-top: 4px; }
    .banner { padding: 10px 18px; background: #fef3c7; border-bottom: 1px solid #fde68a; font-size: 12px; color: #92400e; }
    .summary-bar { display: flex; gap: 16px; padding: 8px 18px; font-size: 12px; border-bottom: 1px solid #ece7df; background: #fcfbf9; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th { text-align: left; padding: 8px 16px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; color: #78716c; border-bottom: 1px solid #ece7df; }
    td { padding: 8px 16px; border-bottom: 1px solid #f2eee8; vertical-align: top; }
    tr:last-child td { border-bottom: 0; }
    .item-label { font-weight: 500; }
    .item-note { font-size: 11.5px; color: #57534e; margin-top: 3px; }
    .group { color: #78716c; font-size: 11.5px; white-space: nowrap; }
    .status-col { text-align: right; white-space: nowrap; }
    .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
    .pill.pass { background: #dcfce7; color: #166534; }
    .pill.attn { background: #fef3c7; color: #92400e; }
    .pill.fail { background: #fee2e2; color: #991b1b; }
    .pill.na { background: #f3f4f6; color: #4b5563; }
    .notes-box { padding: 12px 18px; border-top: 1px solid #ece7df; background: #faf8f5; font-size: 12px; white-space: pre-wrap; }
    .photos-wrap { padding: 12px 18px 16px; border-top: 1px solid #ece7df; }
    .subhead { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c; margin-bottom: 8px; }
    .photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; }
    figure { margin: 0; border: 1px solid #e7e2da; border-radius: 8px; overflow: hidden; background: #fff; }
    figure img { width: 100%; height: 120px; object-fit: cover; display: block; }
    figcaption { padding: 6px 8px; font-size: 11px; color: #57534e; }
    @media print { body { padding: 0; background: #ffffff; } .card, .header { box-shadow: none; } }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div class="accent"></div>
      <div class="header-inner">
        <div>
          <div class="brand">vEnt Auto · Vallender Enterprises LLC</div>
          <h1>Work Order Inspection Report</h1>
          <div class="muted">${escapeHtml(workOrderTitle)}</div>
        </div>
        <div style="text-align:right;font-size:12px;line-height:1.6;">
          <div><strong>Customer:</strong> ${escapeHtml(customer || '—')}</div>
          <div><strong>Vehicle / Unit:</strong> ${escapeHtml(vehicle || '—')}${vin ? ` (${escapeHtml(vin)})` : ''}</div>
          <div><strong>Generated:</strong> ${escapeHtml(new Date().toLocaleDateString())}</div>
        </div>
      </div>
    </div>
    ${renderSection('Start Inspection (Pre-Work / Intake)', inspections.start)}
    ${renderSection('End Inspection (Post-Work / Quality & Release)', inspections.end)}
  </div>
</body>
</html>`;
}
