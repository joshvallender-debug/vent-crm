-- Add structured Start & End inspection form JSON column to work_orders
ALTER TABLE work_orders ADD COLUMN inspections TEXT NOT NULL DEFAULT '{}';
