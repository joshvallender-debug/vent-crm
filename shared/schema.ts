/**
 * Canonical schema map between Taskade Project IDs, D1 table names,
 * Taskade `@field` keys / display names, and D1 SQL column names.
 *
 * Shared single source of truth for Pages Functions (API layer),
 * frontend data adapters, and migration scripts.
 */

export type TableName =
  | 'customers'
  | 'vehicles'
  | 'work_orders'
  | 'quotes'
  | 'parts'
  | 'vendors'
  | 'settings';

export type ProjectKey =
  | 'customers'
  | 'vehicles'
  | 'workOrders'
  | 'quotes'
  | 'parts'
  | 'vendors'
  | 'settings';

export type FieldType = 'text' | 'number' | 'integer' | 'select' | 'datetime' | 'json';

export interface SelectOption {
  readonly id: string;
  readonly name: string;
  readonly color?: string;
}

export interface FieldMapping {
  /** Taskade attribute key (e.g. `@wostatus` or `note` for `/attributes/note`) */
  readonly taskadeKey: string;
  /** Full Taskade attribute path (e.g. `/attributes/@wostatus` or `/attributes/note`) */
  readonly taskadePath: string;
  /** D1 SQLite column name */
  readonly column: string;
  /** Taskade / UI display name (e.g. `Status`, `Target Date`) */
  readonly displayName: string;
  /** Logical field type */
  readonly type: FieldType;
  /** Select options when type === 'select' */
  readonly options?: readonly SelectOption[];
  /** Default valid JSON string when type === 'json' */
  readonly jsonDefault?: '[]' | '{}' | '{"labor":[],"parts":[]}';
}

export interface TableSchema {
  readonly projectId: string;
  readonly projectKey: ProjectKey;
  readonly table: TableName;
  readonly sectionTitle: string;
  readonly fields: readonly FieldMapping[];
}

export const PROJECT_IDS: Record<ProjectKey, string> = {
  customers: 'AzyqDjwcNMPvW55G',
  vehicles: 'thhikBpAY17WS3sY',
  workOrders: '1ZCUiJzLRkch2TbW',
  quotes: 'J6aTV1piv1mVkRLV',
  parts: 'T5T8sPZJhcbMLWKR',
  vendors: '3DGHBcJzG6hNH1pq',
  settings: '4Ff2AaroDJrhcffx',
};

export const CRM_SCHEMAS: readonly TableSchema[] = [
  {
    projectId: PROJECT_IDS.customers,
    projectKey: 'customers',
    table: 'customers',
    sectionTitle: 'Customers',
    fields: [
      { taskadeKey: '@phone', taskadePath: '/attributes/@phone', column: 'phone', displayName: 'Phone', type: 'text' },
      { taskadeKey: '@email', taskadePath: '/attributes/@email', column: 'email', displayName: 'Email', type: 'text' },
      { taskadeKey: '@addr', taskadePath: '/attributes/@addr', column: 'address', displayName: 'Address', type: 'text' },
      {
        taskadeKey: '@status',
        taskadePath: '/attributes/@status',
        column: 'status',
        displayName: 'Status',
        type: 'select',
        options: [
          { id: 'active', name: 'Active', color: '#22c55e' },
          { id: 'lead', name: 'Lead', color: '#f59e0b' },
          { id: 'inactive', name: 'Inactive', color: '#6b7280' },
        ],
      },
      { taskadeKey: '@notes', taskadePath: '/attributes/@notes', column: 'notes', displayName: 'Notes', type: 'text' },
      { taskadeKey: '@link', taskadePath: '/attributes/@link', column: 'link', displayName: 'Link', type: 'text' },
      { taskadeKey: '@refrl', taskadePath: '/attributes/@refrl', column: 'referral', displayName: 'Referral', type: 'text' },
      { taskadeKey: '@labrate', taskadePath: '/attributes/@labrate', column: 'labor_rate', displayName: 'Labor Rate', type: 'number' },
      { taskadeKey: '@markup', taskadePath: '/attributes/@markup', column: 'part_markup', displayName: 'Part Markup', type: 'number' },
    ],
  },
  {
    projectId: PROJECT_IDS.vehicles,
    projectKey: 'vehicles',
    table: 'vehicles',
    sectionTitle: 'Vehicles',
    fields: [
      { taskadeKey: '@customer', taskadePath: '/attributes/@customer', column: 'customer', displayName: 'Customer', type: 'text' },
      { taskadeKey: '@vin', taskadePath: '/attributes/@vin', column: 'vin', displayName: 'VIN', type: 'text' },
      { taskadeKey: '@make', taskadePath: '/attributes/@make', column: 'make', displayName: 'Make', type: 'text' },
      { taskadeKey: '@model', taskadePath: '/attributes/@model', column: 'model', displayName: 'Model', type: 'text' },
      { taskadeKey: '@year', taskadePath: '/attributes/@year', column: 'year', displayName: 'Year', type: 'integer' },
      { taskadeKey: '@plate', taskadePath: '/attributes/@plate', column: 'plate', displayName: 'License Plate', type: 'text' },
      { taskadeKey: '@color', taskadePath: '/attributes/@color', column: 'color', displayName: 'Color', type: 'text' },
    ],
  },
  {
    projectId: PROJECT_IDS.workOrders,
    projectKey: 'workOrders',
    table: 'work_orders',
    sectionTitle: 'Work Orders',
    fields: [
      { taskadeKey: '@wocust', taskadePath: '/attributes/@wocust', column: 'customer', displayName: 'Customer', type: 'text' },
      { taskadeKey: '@woveh', taskadePath: '/attributes/@woveh', column: 'vehicle', displayName: 'Vehicle', type: 'text' },
      { taskadeKey: '@wovin', taskadePath: '/attributes/@wovin', column: 'vin', displayName: 'VIN', type: 'text' },
      {
        taskadeKey: '@wostatus',
        taskadePath: '/attributes/@wostatus',
        column: 'status',
        displayName: 'Status',
        type: 'select',
        options: [
          { id: 'quote_requested', name: 'Quote Requested', color: '#ef4444' },
          { id: 'quote_sent', name: 'Quote Sent', color: '#22c55e' },
          { id: 'waiting_parts', name: 'Waiting Parts', color: '#eab308' },
          { id: 'waiting_cust', name: 'Waiting on Cust', color: '#3b82f6' },
          { id: 'ready', name: 'Ready', color: '#f97316' },
          { id: 'in_progress', name: 'In Progress', color: '#ef4444' },
          { id: 'completed', name: 'Completed', color: '#22c55e' },
          { id: 'cancelled', name: 'Cancelled', color: '#f43f5e' },
          { id: 'awaiting_payment', name: 'Awaiting Payment', color: '#22c55e' },
          { id: 'quote_accepted', name: 'Quote accepted', color: '#ef4444' },
          { id: 'diagnose', name: 'Diagnose', color: '#a855f7' },
        ],
      },
      {
        taskadeKey: '@wostar',
        taskadePath: '/attributes/@wostar',
        column: 'starred',
        displayName: 'Starred',
        type: 'select',
        options: [
          { id: 'starred', name: 'Starred', color: '#F59E0B' },
          { id: 'unstarred', name: 'Not Starred', color: '#9CA3AF' },
        ],
      },
      { taskadeKey: '@wodesc', taskadePath: '/attributes/@wodesc', column: 'description', displayName: 'Description', type: 'text' },
      { taskadeKey: '@wocrea', taskadePath: '/attributes/@wocrea', column: 'date_created', displayName: 'Date Created', type: 'datetime' },
      { taskadeKey: '@tgtdt', taskadePath: '/attributes/@tgtdt', column: 'target_date', displayName: 'Target Date', type: 'datetime' },
      { taskadeKey: '@start', taskadePath: '/attributes/@start', column: 'start_date', displayName: 'Start Date', type: 'datetime' },
      { taskadeKey: '@due', taskadePath: '/attributes/@due', column: 'due_date', displayName: 'Due Date', type: 'datetime' },
      { taskadeKey: '@plstm', taskadePath: '/attributes/@plstm', column: 'planned_start_time', displayName: 'Planned Start Time', type: 'text' },
      { taskadeKey: '@plend', taskadePath: '/attributes/@plend', column: 'planned_end_time', displayName: 'Planned End Time', type: 'text' },
      { taskadeKey: '@wolabor', taskadePath: '/attributes/@wolabor', column: 'labor', displayName: 'Labor', type: 'json', jsonDefault: '[]' },
      { taskadeKey: '@woparts', taskadePath: '/attributes/@woparts', column: 'parts', displayName: 'Parts', type: 'json', jsonDefault: '[]' },
      { taskadeKey: '@woadj', taskadePath: '/attributes/@woadj', column: 'adjustments', displayName: 'Adjustments', type: 'json', jsonDefault: '[]' },
      { taskadeKey: '@paymt', taskadePath: '/attributes/@paymt', column: 'payments', displayName: 'Payments', type: 'json', jsonDefault: '[]' },
      { taskadeKey: '@woatt', taskadePath: '/attributes/@woatt', column: 'attachments', displayName: 'Attachments', type: 'json', jsonDefault: '[]' },
      { taskadeKey: '@wolr', taskadePath: '/attributes/@wolr', column: 'labor_rate', displayName: 'Labor Rate', type: 'number' },
      { taskadeKey: '@wopm', taskadePath: '/attributes/@wopm', column: 'part_markup', displayName: 'Part Markup', type: 'number' },
      { taskadeKey: '@wohours', taskadePath: '/attributes/@wohours', column: 'labor_hours', displayName: 'Labor Hours', type: 'number' },
      { taskadeKey: '@wototal', taskadePath: '/attributes/@wototal', column: 'total', displayName: 'Total', type: 'number' },
      { taskadeKey: '@tech', taskadePath: '/attributes/@tech', column: 'technician', displayName: 'Technician', type: 'text' },
      { taskadeKey: '@woproc', taskadePath: '/attributes/@woproc', column: 'service_procedures', displayName: 'Service Procedures', type: 'text' },
      { taskadeKey: '@woext', taskadePath: '/attributes/@woext', column: 'procedure_extract', displayName: 'Procedure Extract', type: 'text' },
      { taskadeKey: '@woai', taskadePath: '/attributes/@woai', column: 'ai_parts_review', displayName: 'AI Parts Review', type: 'text' },
      { taskadeKey: '@woinsp', taskadePath: '/attributes/@woinsp', column: 'inspections', displayName: 'Inspections', type: 'json', jsonDefault: '{}' },
      { taskadeKey: 'note', taskadePath: '/attributes/note', column: 'note', displayName: 'Note', type: 'text' },
    ],
  },
  {
    projectId: PROJECT_IDS.quotes,
    projectKey: 'quotes',
    table: 'quotes',
    sectionTitle: 'Quotes',
    fields: [
      {
        taskadeKey: '@qstatus',
        taskadePath: '/attributes/@qstatus',
        column: 'status',
        displayName: 'Status',
        type: 'select',
        options: [
          { id: 'draft', name: 'Draft', color: '#6b7280' },
          { id: 'sent', name: 'Sent', color: '#3b82f6' },
          { id: 'accepted', name: 'Accepted', color: '#22c55e' },
          { id: 'declined', name: 'Declined', color: '#ef4444' },
        ],
      },
      { taskadeKey: '@cust', taskadePath: '/attributes/@cust', column: 'customer', displayName: 'Customer', type: 'text' },
      { taskadeKey: '@vehicle', taskadePath: '/attributes/@vehicle', column: 'vehicle', displayName: 'Vehicle', type: 'text' },
      { taskadeKey: '@desc', taskadePath: '/attributes/@desc', column: 'description', displayName: 'Description', type: 'text' },
      { taskadeKey: '@qwo', taskadePath: '/attributes/@qwo', column: 'work_order_id', displayName: 'Work Order', type: 'text' },
      { taskadeKey: '@qdate', taskadePath: '/attributes/@qdate', column: 'quote_date', displayName: 'Date', type: 'datetime' },
      {
        taskadeKey: '@qitems',
        taskadePath: '/attributes/@qitems',
        column: 'line_items',
        displayName: 'Line Items',
        type: 'json',
        jsonDefault: '{"labor":[],"parts":[]}',
      },
      { taskadeKey: '@qlhrs', taskadePath: '/attributes/@qlhrs', column: 'labor_hours', displayName: 'Labor Hours', type: 'number' },
      { taskadeKey: '@qlrate', taskadePath: '/attributes/@qlrate', column: 'labor_rate', displayName: 'Labor Rate', type: 'number' },
      { taskadeKey: '@qlabor', taskadePath: '/attributes/@qlabor', column: 'labor_total', displayName: 'Labor', type: 'number' },
      { taskadeKey: '@qparts', taskadePath: '/attributes/@qparts', column: 'parts_total', displayName: 'Parts', type: 'number' },
      { taskadeKey: '@qpm', taskadePath: '/attributes/@qpm', column: 'part_markup', displayName: 'Part Markup', type: 'number' },
      { taskadeKey: '@total', taskadePath: '/attributes/@total', column: 'total', displayName: 'Total', type: 'number' },
      { taskadeKey: '@qlink', taskadePath: '/attributes/@qlink', column: 'quote_link', displayName: 'Quote Link', type: 'text' },
    ],
  },
  {
    projectId: PROJECT_IDS.parts,
    projectKey: 'parts',
    table: 'parts',
    sectionTitle: 'Parts Inventory',
    fields: [
      { taskadeKey: '@pname', taskadePath: '/attributes/@pname', column: 'part_name', displayName: 'Part Name', type: 'text' },
      { taskadeKey: '@pnum', taskadePath: '/attributes/@pnum', column: 'part_number', displayName: 'Part Number', type: 'text' },
      {
        taskadeKey: '@cat',
        taskadePath: '/attributes/@cat',
        column: 'category',
        displayName: 'Category',
        type: 'select',
        options: [
          { id: 'option-engine', name: 'Engine', color: '#ef4444' },
          { id: 'option-brakes', name: 'Brakes', color: '#f97316' },
          { id: 'option-suspension', name: 'Suspension', color: '#eab308' },
          { id: 'option-electrical', name: 'Electrical', color: '#3b82f6' },
          { id: 'option-body', name: 'Body', color: '#a855f7' },
          { id: 'option-interior', name: 'Interior', color: '#ec4899' },
          { id: 'option-fluids', name: 'Fluids', color: '#06b6d4' },
          { id: 'option-engoil', name: 'Engine Oil', color: '#84cc16' },
          { id: 'option-coolant', name: 'Coolant', color: '#14b8a6' },
          { id: 'option-filters', name: 'Filters', color: '#f59e0b' },
          { id: 'option-other', name: 'Other', color: '#6b7280' },
        ],
      },
      { taskadeKey: '@supplier', taskadePath: '/attributes/@supplier', column: 'supplier', displayName: 'Supplier', type: 'text' },
      { taskadeKey: '@cost', taskadePath: '/attributes/@cost', column: 'cost', displayName: 'Cost', type: 'number' },
      { taskadeKey: '@retail', taskadePath: '/attributes/@retail', column: 'retail_price', displayName: 'Retail Price', type: 'number' },
      { taskadeKey: '@stock', taskadePath: '/attributes/@stock', column: 'stock', displayName: 'Stock Qty', type: 'number' },
      { taskadeKey: '@reorder', taskadePath: '/attributes/@reorder', column: 'reorder_point', displayName: 'Reorder Point', type: 'number' },
    ],
  },
  {
    projectId: PROJECT_IDS.vendors,
    projectKey: 'vendors',
    table: 'vendors',
    sectionTitle: 'Vendors',
    fields: [
      {
        taskadeKey: '@vtype',
        taskadePath: '/attributes/@vtype',
        column: 'type',
        displayName: 'Type',
        type: 'select',
        options: [
          { id: 'parts', name: 'Parts Vendor', color: '#3B82F6' },
          { id: 'service', name: 'Service Vendor', color: '#10B981' },
        ],
      },
      { taskadeKey: '@vphone', taskadePath: '/attributes/@vphone', column: 'phone', displayName: 'Phone', type: 'text' },
      { taskadeKey: '@vemail', taskadePath: '/attributes/@vemail', column: 'email', displayName: 'Email', type: 'text' },
      { taskadeKey: '@vaddr', taskadePath: '/attributes/@vaddr', column: 'address', displayName: 'Address', type: 'text' },
      { taskadeKey: '@vnotes', taskadePath: '/attributes/@vnotes', column: 'notes', displayName: 'Notes', type: 'text' },
      { taskadeKey: '@vlink', taskadePath: '/attributes/@vlink', column: 'link', displayName: 'Link', type: 'text' },
    ],
  },
  {
    projectId: PROJECT_IDS.settings,
    projectKey: 'settings',
    table: 'settings',
    sectionTitle: 'Settings',
    fields: [
      { taskadeKey: '@labrt', taskadePath: '/attributes/@labrt', column: 'default_labor_rate', displayName: 'Default Labor Rate', type: 'number' },
      { taskadeKey: '@tsktp', taskadePath: '/attributes/@tsktp', column: 'task_types', displayName: 'Task Types', type: 'text' },
      { taskadeKey: '@stats', taskadePath: '/attributes/@stats', column: 'statuses', displayName: 'Statuses', type: 'json', jsonDefault: '[]' },
      { taskadeKey: '@pdurl', taskadePath: '/attributes/@pdurl', column: 'prodemand_url', displayName: 'ProDemand URL', type: 'text' },
      { taskadeKey: '@pmtxt', taskadePath: '/attributes/@pmtxt', column: 'work_order_prompt', displayName: 'Work Order Prompt', type: 'text' },
      { taskadeKey: '@svprm', taskadePath: '/attributes/@svprm', column: 'service_instructions_prompt', displayName: 'Service Instructions Prompt', type: 'text' },
      { taskadeKey: '@ptprm', taskadePath: '/attributes/@ptprm', column: 'parts_list_prompt', displayName: 'Parts List Prompt', type: 'text' },
    ],
  },
] as const;

export const TABLE_BY_PROJECT_ID: Record<string, TableSchema> = Object.fromEntries(
  CRM_SCHEMAS.map((schema) => [schema.projectId, schema]),
);

export const TABLE_BY_NAME: Record<TableName, TableSchema> = Object.fromEntries(
  CRM_SCHEMAS.map((schema) => [schema.table, schema]),
) as Record<TableName, TableSchema>;

export const PROJECT_ID_TO_TABLE: Record<string, TableName> = Object.fromEntries(
  CRM_SCHEMAS.map((schema) => [schema.projectId, schema.table]),
);

export function getTableByProjectId(projectId: string): TableSchema | undefined {
  return TABLE_BY_PROJECT_ID[projectId];
}

export function getTableByName(table: TableName): TableSchema {
  return TABLE_BY_NAME[table];
}

/**
 * Resolves any key format used by the UI or Taskade API (`'/text'`, `'content'`,
 * `'/attributes/@key'`, `'@key'`, Display Name, or D1 column name) to a FieldMapping
 * or `'title'`.
 */
export function resolveFieldMapping(
  schema: TableSchema,
  inputKey: string,
): FieldMapping | 'title' | undefined {
  if (inputKey === '/text' || inputKey === 'content' || inputKey === 'title') {
    return 'title';
  }
  const trimmed = inputKey.trim();
  const normalized = trimmed.toLowerCase();
  return schema.fields.find(
    (field) =>
      field.taskadePath === trimmed ||
      field.taskadeKey === trimmed ||
      field.column === trimmed ||
      field.displayName.toLowerCase() === normalized,
  );
}

/**
 * Normalizes a select field write value (accepting either option ID or display label)
 * to its canonical option ID.
 */
export function resolveSelectOptionId(field: FieldMapping, rawValue: string): string {
  if (!field.options?.length) return rawValue;
  const trimmed = rawValue.trim();
  const lower = trimmed.toLowerCase();
  const match = field.options.find(
    (opt) =>
      opt.id.toLowerCase() === lower ||
      opt.name.toLowerCase() === lower ||
      opt.name.toLowerCase().replace(/\s+/g, '_') === lower,
  );
  return match ? match.id : trimmed;
}

export function getSelectOptionLabel(
  field: FieldMapping,
  optionId: string | null | undefined,
): string | undefined {
  if (!optionId || !field.options?.length) return undefined;
  return field.options.find((opt) => opt.id === optionId)?.name;
}
