-- vEnt CRM Initial Cloudflare D1 Schema (SQLite)
-- Migrates the 7 active CRM tables from Taskade Genesis + media_objects metadata table.
-- Intentionally excludes Taskade internal scratchpad project s6MLBK3sdQcLT4oc.
--
-- Design notes:
-- - Original Taskade node UUIDs are preserved as TEXT PRIMARY KEY on every CRM table.
-- - No UNIQUE constraint on vehicles.vin (known duplicate 5Y2SP67879Z413464) or customers.title (known duplicate "Pramod").
-- - No strict FOREIGN KEY constraints on string-matched customer/vehicle columns or quotes.work_order_id (contains legacy test/orphaned refs).
-- - REAL is used for parts.stock (fractional quarts/fluids) and all currency/rate/numeric columns.
-- - Array/object fields store valid JSON strings.

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  status TEXT,
  notes TEXT,
  link TEXT,
  referral TEXT,
  labor_rate REAL,
  part_markup REAL,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_customers_status ON customers(status);
CREATE INDEX IF NOT EXISTS idx_customers_title ON customers(title);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  customer TEXT,
  customer_id TEXT,
  vin TEXT,
  make TEXT,
  model TEXT,
  year INTEGER,
  plate TEXT,
  color TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_vehicles_vin ON vehicles(vin);
CREATE INDEX IF NOT EXISTS idx_vehicles_customer ON vehicles(customer);
CREATE INDEX IF NOT EXISTS idx_vehicles_customer_id ON vehicles(customer_id);

CREATE TABLE IF NOT EXISTS work_orders (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  customer TEXT,
  customer_id TEXT,
  vehicle TEXT,
  vin TEXT,
  status TEXT,
  starred TEXT,
  description TEXT,
  date_created TEXT,
  target_date TEXT,
  start_date TEXT,
  due_date TEXT,
  planned_start_time TEXT,
  planned_end_time TEXT,
  labor TEXT NOT NULL DEFAULT '[]',
  parts TEXT NOT NULL DEFAULT '[]',
  adjustments TEXT NOT NULL DEFAULT '[]',
  payments TEXT NOT NULL DEFAULT '[]',
  attachments TEXT NOT NULL DEFAULT '[]',
  labor_rate REAL,
  part_markup REAL,
  labor_hours REAL,
  total REAL,
  technician TEXT,
  service_procedures TEXT,
  procedure_extract TEXT,
  ai_parts_review TEXT,
  note TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_work_orders_status ON work_orders(status);
CREATE INDEX IF NOT EXISTS idx_work_orders_customer ON work_orders(customer);
CREATE INDEX IF NOT EXISTS idx_work_orders_customer_id ON work_orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_vin ON work_orders(vin);

CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT,
  customer TEXT,
  customer_id TEXT,
  vehicle TEXT,
  description TEXT,
  work_order_id TEXT,
  quote_date TEXT,
  line_items TEXT NOT NULL DEFAULT '{"labor":[],"parts":[]}',
  labor_hours REAL,
  labor_rate REAL,
  labor_total REAL,
  parts_total REAL,
  part_markup REAL,
  total REAL,
  quote_link TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_quotes_work_order_id ON quotes(work_order_id);
CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status);
CREATE INDEX IF NOT EXISTS idx_quotes_customer_id ON quotes(customer_id);

CREATE TABLE IF NOT EXISTS parts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  part_name TEXT,
  part_number TEXT,
  category TEXT,
  supplier TEXT,
  cost REAL,
  retail_price REAL,
  stock REAL,
  reorder_point REAL,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_parts_category ON parts(category);

CREATE TABLE IF NOT EXISTS vendors (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  link TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_vendors_type ON vendors(type);

CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  default_labor_rate REAL,
  task_types TEXT,
  statuses TEXT NOT NULL DEFAULT '[]',
  prodemand_url TEXT,
  work_order_prompt TEXT,
  service_instructions_prompt TEXT,
  parts_list_prompt TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS media_objects (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  legacy_s3_key TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_objects_r2_key ON media_objects(r2_key);
