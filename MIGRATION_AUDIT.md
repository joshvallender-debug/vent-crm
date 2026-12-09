# vEnt CRM (`vent-crm`) — Phase 1 Technical Migration Audit

- **Repository:** `https://github.com/joshvallender-debug/vent-crm.git`
- **Audited Branch:** `taskade-export-1796776641132` (`60635740d22ee0afbbdb31aced80bbede66cafdd`)
- **Export Manifest (`manifest.json`):** Version `1.1`, `sourceEnvironment: "production"`, `exportedAt: "2026-12-09T00:37:21.409Z"`, `spaceId: "o4yba3b8vxyrf2e9"`, `name: "vEnt"`, `rowScoping: [{ appId: "default", enabled: false }]`
- **Target Stack:** Cloudflare Pages + Pages Functions + Cloudflare D1 + Cloudflare R2 (or D1 BLOB fallback), self-hosted Docker n8n, Open WebUI.
- **Audit Scope:** Strictly read-only inspection of all files in `apps/default/`, `projects/`, `automations/`, `media/`, and `agents/`.

---

## 1. Build, Tooling & Taskade Dependencies

### Repository Structure & Missing Standard Tooling
`apps/default/` is an exported **Taskade Genesis Base Template v2** (`@taskade/parade-base-template-v2`, v2.5.46). Taskade's cloud builder injects build configs at compile time, so the export **does not include**:
- `index.html`
- `vite.config.ts`
- `tsconfig.json` / `tsconfig.node.json`
- `tailwind.config.ts` / `tailwind.config.js`
- `postcss.config.js`
- `scripts/build.mjs` (referenced in `apps/default/package.json` scripts `"build": "node scripts/build.mjs"` and `"dev": "node scripts/build.mjs"`)
- `public/` directory

All of these must be created at the repository root in Phase 2 for a clean standalone Vite + React 18 + TypeScript + Tailwind CSS v3 build targeting Cloudflare Pages (`dist/`).

### Taskade / Genesis-Specific Packages to Remove
From `apps/default/package.json`:

| Package | Section | Version | Actually Imported in `src/`? | Action |
|---|---|---|---|---|
| `@taskade/genesis-client` | `dependencies` | `*` | **No** (0 imports) | Remove |
| `@taskade/parade-shared` | `devDependencies` | `*` | **Yes** (`src/lib/genesis.tsx:5`) | Remove & replace `genesis.tsx` error/section wrappers |
| `@taskade/parade-template-utils` | `devDependencies` | `*` | **No** (0 imports) | Remove |
| `oidc-client-ts` | `dependencies` | `^3.4.1` | Only in `src/lib/genesis-auth.tsx` (unused by `App.tsx`) | Optional remove once Cloudflare Access replaces Taskade OIDC |
| `react-oidc-context` | `dependencies` | `^3.3.0` | Only in `src/lib/genesis-auth.tsx` & `src/lib/gateway-auth.tsx` | Optional remove once Cloudflare Access replaces Taskade OIDC |

### Build & Config Details Required for Standalone Vite + Tailwind Build
1. **Packages to add as `devDependencies`:** `vite`, `@vitejs/plugin-react` (or `@vitejs/plugin-react-swc`), `wrangler`, `@cloudflare/workers-types`.
2. **Transitive `@shikijs/*` imports:** `src/lib/shiki.ts` imports `@shikijs/core`, `@shikijs/engine-javascript`, `@shikijs/themes/github-dark`, `@shikijs/themes/github-light` directly (currently satisfied transitively via `shiki: ^4.0.2`). Keep `shiki` installed (or add explicit `@shikijs/*` deps if using strict package managers like pnpm). Note `shiki.ts` also dynamically imports grammars from `https://esm.sh/@shikijs/langs@4.0.2/${lang}.mjs`.
3. **Path Alias:** `@/` resolves to `<src>/` (used across virtually all imports in `src/`). Configure in both `vite.config.ts` (`resolve.alias: { '@': path.resolve(__dirname, 'src') }`) and `tsconfig.json` (`"paths": { "@/*": ["./src/*"] }`).
4. **`.jsx` Extension Imports in `src/main.tsx`:** Lines 9–10 import `./App.jsx` and `./lib/genesis.jsx` even though the actual files are `.tsx`. Vite resolves `.jsx` → `.tsx` only if configured or if updated to extensionless `./App` and `./lib/genesis` (TypeScript `moduleResolution: "bundler"` expects extensionless or matching extensions).
5. **Tailwind CSS v3 (`tailwindcss: ^3.4.19`, `tailwindcss-animate: ^1.0.7`):**
   - `darkMode: ['class']` (matched to `next-themes` `attribute="class"` in `main.tsx`).
   - Semantic HSL color tokens defined in `src/index.css` (`:root` and `.dark`): `background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`, `chart-1`..`chart-5`, plus `sidebar` tokens (`--sidebar`, `--sidebar-foreground`, `--sidebar-primary`, `--sidebar-accent`, `--sidebar-border`, `--sidebar-ring`) and `borderRadius` (`--radius`).
   - Font tokens (`src/lib/genesis-fonts.ts` + `docs/02_theming.md`): `--font-sans`, `--font-display`, `--font-mono` backed by `@fontsource-variable/*`.
   - Include `tailwindcss-animate` plugin.
   - Note: `src/styles/genesis-base.css` is **not** currently imported in `src/main.tsx` (only `./index.css` is imported).
6. **Taskade Runtime Plumbing to Strip or Stub:**
   - `src/lib/theme-bridge.ts`: `postMessage` bridge for the Taskade editor (`TASKADE_THEME_*`). Safe to remove from `main.tsx`.
   - `src/main.tsx` `getThemeStorageKey()`: inspects `director-preview-access-token` cookie/sessionStorage; simplify to `'theme'` (note `main.tsx` defaults `ThemeProvider` to `defaultTheme="dark"`).
   - `src/lib/genesis.tsx`: uses `window.__TASKADE_APP_LIFECYCLE_LOGGER__`, `window.__TASKADE_APP_READY__`, `window.__TASKADE_SIGN_IN_GATE__`, `window.__TASKADE_SIGN_IN_SCREEN__`, `window.__TASKADE_AUTH_ENTRY__`, and beacons errors to `/api/taskade/telemetry/errors`. Replace with a clean React ErrorBoundary + `<GenesisSection>` + `<GenesisNotFound>` without `@taskade/parade-shared`.
   - `src/lib/gateway-auth.tsx`: monkey-patches global `window.fetch` and `XMLHttpRequest` to inject Taskade OIDC `id_token` on `/api/taskade/*`. Remove in Phase 2 so it never interferes with Cloudflare Access cookies or `/api/*` fetches.
   - `.taskade/branding.json`: Taskade-only metadata (`pageTitle: "Taskade"` — `App.tsx` overrides `document.title = 'vEnt Auto'`). Set `<title>vEnt Auto</title>` in `index.html`.

---

## 2. Database Schema Map (Cloudflare D1)

### Config vs. Exported `projects/*.json` Overview
- `apps/default/src/config.ts` declares **7 CRM projects** in `PROJECTS` (`customers`, `vehicles`, `quotes`, `parts`, `workOrders`, `vendors`, `settings`).
- `apps/default/src/config/projects.ts` is an **older subset** declaring only 5 projects (`PROJECT_IDS`: customers, vehicles, quotes, parts, workOrders) and is **not imported anywhere** in `src/`.
- `projects/` contains **8 JSON files**: the 7 CRM tables plus `s6MLBK3sdQcLT4oc.json` (**Taskade's internal `TASKS.md` build/agent scratchpad** — 1.70 MB, 1,254 nested nodes up to depth 7, **0 references anywhere in `src/`, `automations/`, or `agents/`**). **Do NOT migrate `s6MLBK3sdQcLT4oc.json` to D1.**

### High-Level D1 Table Inventory

| Project ID | Proposed D1 Table | Source Section Title | Record Count | Defined Fields | Populated Fields | Migrate to D1? |
|---|---|---|---:|---:|---:|---|
| `AzyqDjwcNMPvW55G` | `customers` | Customers | 56 | 9 | 9 | **Yes** |
| `thhikBpAY17WS3sY` | `vehicles` | Vehicles | 94 | 7 | 2 (`@customer`, `@vin`) | **Yes** |
| `1ZCUiJzLRkch2TbW` | `work_orders` | Work Orders | 129 | 25 | 18 | **Yes** |
| `J6aTV1piv1mVkRLV` | `quotes` | Quotes | 61 | 14 | 13 | **Yes** |
| `T5T8sPZJhcbMLWKR` | `parts` | Parts Inventory | 23 | 8 | 8 | **Yes** |
| `3DGHBcJzG6hNH1pq` | `vendors` | Vendors | 16 | 6 | 6 | **Yes** |
| `4Ff2AaroDJrhcffx` | `settings` | Settings | 1 | 7 | 7 | **Yes** |
| `s6MLBK3sdQcLT4oc` | *(none)* | `TASKS.md` | 1,254 (nested) | 0 | 0 | **No (Drop — internal Taskade log)** |

> **Note on `Communications`:** There is **no** separate Communications project. `src/pages/Communications.tsx` reads `PROJECTS.workOrders` (`1ZCUiJzLRkch2TbW`) and attempts to read/write `/attributes/note`. Zero existing Work Order rows currently contain a `note` attribute (`0/129`), so adding a nullable `note TEXT` column on `work_orders` preserves full compatibility if `Communications.tsx` is ever routed.

> **Common Columns for All 7 D1 Tables:** Every Taskade row has `id TEXT PRIMARY KEY` (UUID), `title TEXT NOT NULL` (from `node.text.ops`, exposed by the UI as `/text` and `content`), `completed INTEGER NOT NULL DEFAULT 0` (all 380 CRM rows are currently `false`), `sort_order INTEGER NOT NULL DEFAULT 0`, `created_at TEXT`, `updated_at TEXT`.

---

### Detailed Per-Project Field Maps

#### 1. `customers` (`AzyqDjwcNMPvW55G.json`) — 56 records
- Node `title` = Customer Name (e.g., `"Amir On Time Auto"`, `"Gopi"`).

| Taskade Key | Display Name | Taskade Type | Populated | Inferred SQLite Type | Nested/JSON? | Notes / Options |
|---|---|---|---:|---|---|---|
| `/text` | *(node title)* | string | 56 | `TEXT NOT NULL` | No | Customer name |
| `@phone` | `Phone` | string | 56 | `TEXT` | No | Often empty string; contains Unicode BiDi marks `U+202A`/`U+202C` on some rows |
| `@email` | `Email` | string | 22 (all `""`) | `TEXT` | No | Max non-empty length = 0 across current export |
| `@addr` | `Address` | string | 27 | `TEXT` | No | Max len 47 |
| `@status` | `Status` | Select | 56 | `TEXT` | No | Options: `active` ("Active"), `lead` ("Lead"), `inactive` ("Inactive"). Observed: `active`, `lead` |
| `@notes` | `Notes` | string | 41 | `TEXT` | No | Max len 63 (e.g. `"Import - vEnt Contact"`) |
| `@link` | `Link` | string | 22 | `TEXT` | No | Facebook Messenger / external profile URLs (max len 57) |
| `@refrl` | `Referral` | string | 35 | `TEXT` | No | Self-referencing customer name string (21 non-empty) |
| `@labrate` | `Labor Rate` | number (USD) | 3 | `REAL` | No | Custom per-customer labor rate override (e.g. `70`) |
| `@markup` | `Part Markup` | number (%) | 3 | `REAL` | No | Custom per-customer markup % override (e.g. `15`) |

#### 2. `vehicles` (`thhikBpAY17WS3sY.json`) — 94 records
- Node `title` = Vehicle display string (e.g. `"2016 TERRAIN FWD"`, `"2023 MAZDA CX-50 2.5 S Preferred Plus"`).

| Taskade Key | Display Name | Taskade Type | Populated | Inferred SQLite Type | Nested/JSON? | Notes |
|---|---|---|---:|---|---|---|
| `/text` | *(node title)* | string | 94 | `TEXT NOT NULL` | No | Year/Make/Model/Trim combined title (max len 37) |
| `@customer` | `Customer` | string | 94 | `TEXT` | No | Customer name string (links to `customers.title`) |
| `@vin` | `VIN` | string | 82 | `TEXT` | No | 17-char VIN; **NOT unique** (duplicate VIN `5Y2SP67879Z413464` on 2 rows) |
| `@make` | `Make` | string | 0 | `TEXT` | No | Defined in schema & written by `NewJob.tsx` |
| `@model` | `Model` | string | 0 | `TEXT` | No | Defined in schema & written by `NewJob.tsx` |
| `@year` | `Year` | number | 0 | `INTEGER` | No | Defined in schema & written by `NewJob.tsx` |
| `@plate` | `License Plate` | string | 0 | `TEXT` | No | Defined in schema & written by `NewJob.tsx` |
| `@color` | `Color` | string | 0 | `TEXT` | No | Defined in schema & written by `NewJob.tsx` |

#### 3. `work_orders` (`1ZCUiJzLRkch2TbW.json`) — 129 records
- Node `title` = Job title (e.g. `"Timing and Heads"`, `"Brakes"`, `"Intake & TPMS"`).

| Taskade Key | Display Name | Taskade Type | Populated | Inferred SQLite Type | Nested/JSON? | Notes / Options |
|---|---|---|---:|---|---|---|
| `/text` | *(node title)* | string | 129 | `TEXT NOT NULL` | No | Work order title (duplicates expected, e.g. `"Timing"` ×6) |
| `@wocust` | `Customer` | string | 129 | `TEXT` | No | Often formatted as `"Name (Phone)"` with BiDi chars |
| `@woveh` | `Vehicle` | string | 129 | `TEXT` | No | Vehicle title string |
| `@wovin` | `VIN` | string | 53 | `TEXT` | No | 17-char VIN |
| `@wostatus` | `Status` | Select | 129 | `TEXT` | No | 11 options: `quote_requested`, `quote_sent`, `waiting_parts`, `waiting_cust`, `ready`, `in_progress`, `completed`, `cancelled`, `awaiting_payment`, `quote_accepted`, `diagnose` |
| `@wostar` | `Starred` | Select | 33 | `TEXT` | No | Options: `starred` ("Starred"), `unstarred` ("Not Starred") |
| `@wodesc` | `Description` | string | 126 | `TEXT` | No | Freeform job notes (max len 624) |
| `@wocrea` | `Date Created` | DateTime | 125 | `TEXT` | No | **Mixed formats:** 121 `{type:"DateTime", dateTime:{date,time,timezone}}` objects + 4 raw ISO strings |
| `@tgtdt` | `Target Date` | DateTime | 42 | `TEXT` | No | Stored as ISO date/datetime string in D1 |
| `@start` | `Start Date` | DateTime | 2 | `TEXT` | No | Used by Google Calendar sync trigger |
| `@due` | `Due Date` | DateTime | 2 | `TEXT` | No | Used by Google Calendar sync trigger |
| `@plstm` | `Planned Start Time` | string | 0 | `TEXT` | No | Defined in schema |
| `@plend` | `Planned End Time` | string | 0 | `TEXT` | No | Defined in schema |
| `@wolabor` | `Labor` | string | 125 (77 JSON) | `TEXT` (JSON) | **Yes** | JSON array: `[{"desc": string, "hours": number}]` (others `""`) |
| `@woparts` | `Parts` | string | 125 (76 JSON) | `TEXT` (JSON) | **Yes** | JSON array: `[{"desc": string, "pn": string, "cost": number}]` (max len 865) |
| `@woadj` | `Adjustments` | string | 85 (39 JSON) | `TEXT` (JSON) | **Yes** | JSON array: `[{"desc": string, "cost": number}]` (negative allowed, e.g. rounding) |
| `@paymt` | `Payments` | string | 106 (19 JSON) | `TEXT` (JSON) | **Yes** | JSON array: `[{"desc": string, "amount": number}]` |
| `@woatt` | `Attachments` | string | 1 (1 JSON) | `TEXT` (JSON) | **Yes** | JSON array: `[{"name": string, "url": string, "mimeType": string, "size": number}]` |
| `@wolr` | `Labor Rate` | number | 29 | `REAL` | No | Per-WO labor rate override (e.g. `70`) |
| `@wopm` | `Part Markup` | number | 19 | `REAL` | No | Per-WO markup % override (e.g. `15`, `20`) |
| `@wohours` | `Labor Hours` | number | 4 | `REAL` | No | Legacy summary hours |
| `@wototal` | `Total` | number | 0 | `REAL` | No | Defined in schema (UI computes totals dynamically from JSON arrays) |
| `@tech` | `Technician` | string | 0 | `TEXT` | No | Defined in schema |
| `@woproc` | `Service Procedures` | string | 0 | `TEXT` | No | Written by `Process Service Procedure` flow |
| `@woext` | `Procedure Extract` | string | 0 | `TEXT` | No | Extracted PDF text written by `Process Service Procedure` flow |
| `@woai` | `AI Parts Review` | string | 0 | `TEXT` | No | AI parts JSON written by `Process Service Procedure` flow |
| `/attributes/note` | *(implicit)* | string | 0 | `TEXT` | No | Read/written by `Communications.tsx` (add `note TEXT` column for compatibility) |

#### 4. `quotes` (`J6aTV1piv1mVkRLV.json`) — 61 records
- Node `title` = Quote title (e.g., `"Belt, Oil Leak, Inspection"`, `"Quote for Engine Mount"`).

| Taskade Key | Display Name | Taskade Type | Populated | Inferred SQLite Type | Nested/JSON? | Notes / Options |
|---|---|---|---:|---|---|---|
| `/text` | *(node title)* | string | 61 | `TEXT NOT NULL` | No | Quote title |
| `@qstatus` | `Status` | Select | 61 | `TEXT` | No | Options: `draft`, `sent`, `accepted`, `declined` (observed: `draft`, `sent`, `accepted`) |
| `@cust` | `Customer` | string | 61 | `TEXT` | No | Customer name string |
| `@vehicle` | `Vehicle` | string | 61 | `TEXT` | No | Vehicle title string |
| `@desc` | `Description` | string | 23 | `TEXT` | No | Max len 78 |
| `@qwo` | `Work Order` | string | 58 | `TEXT` | No | Work Order UUID (`work_orders.id`) |
| `@qdate` | `Date` | DateTime | 58 | `TEXT` | No | ISO date string |
| `@qitems` | `Line Items` | string | 58 (58 JSON) | `TEXT` (JSON) | **Yes** | JSON object: `{"labor":[{"desc","hours"}],"parts":[{"desc","pn","cost"}]}` (max len 276) |
| `@qlhrs` | `Labor Hours` | number | 58 | `REAL` | No | Includes float artifacts (max len 18, e.g. repeating decimals) |
| `@qlrate` | `Labor Rate` | number | 58 | `REAL` | No | e.g. `80`, `100` |
| `@qlabor` | `Labor` | number | 58 | `REAL` | No | Computed labor total |
| `@qparts` | `Parts` | number | 58 | `REAL` | No | Computed parts total |
| `@qpm` | `Part Markup` | number | 58 | `REAL` | No | **Edge case:** test row has `0.3`, real rows have `20`, `25`, `30` |
| `@total` | `Total` | number | 61 | `REAL` | No | Grand total |
| `@qlink` | `Quote Link` | string | 0 | `TEXT` | No | Defined in schema (ideal column for storing signed public quote URL/token) |

#### 5. `parts` (`T5T8sPZJhcbMLWKR.json`) — 23 records
- Node `title` = Part Name (mirrors `@pname`).

| Taskade Key | Display Name | Taskade Type | Populated | Inferred SQLite Type | Nested/JSON? | Notes / Options |
|---|---|---|---:|---|---|---|
| `/text` | *(node title)* | string | 23 | `TEXT NOT NULL` | No | Mirrors `@pname` |
| `@pname` | `Part Name` | string | 23 | `TEXT` | No | Max len 23 |
| `@pnum` | `Part Number` | string | 23 | `TEXT` | No | Often holds multi-sentence vehicle fitment notes (max len 731 on `GM TPMS`) |
| `@cat` | `Category` | Select | 23 | `TEXT` | No | 11 options: `option-engine`, `option-brakes`, `option-suspension`, `option-electrical`, `option-body`, `option-interior`, `option-fluids`, `option-engoil`, `option-coolant`, `option-filters`, `option-other` |
| `@supplier` | `Supplier` | string | 23 | `TEXT` | No | e.g. `"AMAZ B0CJM1PM8H"` |
| `@cost` | `Cost` | number | 15 | `REAL` | No | Unit cost |
| `@retail` | `Retail Price` | number | 1 | `REAL` | No | Only 1 row populated (`16.99`) |
| `@stock` | `Stock Qty` | number | 23 | `REAL` | No | **Fractional quantities** (e.g. `3.5`, `2.6` quarts of oil/fluid — must be `REAL`, not `INTEGER`) |
| `@reorder` | `Reorder Point` | number | 18 | `REAL` | No | Low-stock threshold |

#### 6. `vendors` (`3DGHBcJzG6hNH1pq.json`) — 16 records
- Node `title` = Vendor Name (e.g., `"Bill"`, `"Chris Paint"`).

| Taskade Key | Display Name | Taskade Type | Populated | Inferred SQLite Type | Nested/JSON? | Notes / Options |
|---|---|---|---:|---|---|---|
| `/text` | *(node title)* | string | 16 | `TEXT NOT NULL` | No | Vendor name |
| `@vtype` | `Type` | Select | 16 | `TEXT` | No | Options: `parts` ("Parts Vendor"), `service` ("Service Vendor") |
| `@vphone` | `Phone` | string | 16 | `TEXT` | No | Max len 16 |
| `@vemail` | `Email` | string | 9 (all `""`) | `TEXT` | No | Currently empty |
| `@vaddr` | `Address` | string | 12 | `TEXT` | No | Max len 49 |
| `@vnotes` | `Notes` | string | 16 | `TEXT` | No | Max len 20 (e.g. `"Moved from Customers"`) |
| `@vlink` | `Link` | string | 9 | `TEXT` | No | URL (max len 52) |

#### 7. `settings` (`4Ff2AaroDJrhcffx.json`) — 1 singleton record (`7d3c5b2a-1e4f-48db-a8c2-6f9d1e3b5a7c`, `"App Configuration"`)

| Taskade Key | Display Name | Taskade Type | Populated | Inferred SQLite Type | Nested/JSON? | Notes |
|---|---|---|---:|---|---|---|
| `/text` | *(node title)* | string | 1 | `TEXT NOT NULL` | No | `"App Configuration"` |
| `@labrt` | `Default Labor Rate` | number | 1 | `REAL` | No | Current value: `80` |
| `@tsktp` | `Task Types` | string | 1 | `TEXT` | No | CSV string: `"Complete Work, Order Parts, Quote, Reach Out, Pack"` |
| `@stats` | `Statuses` | string | 1 | `TEXT` (JSON) | **Yes** | JSON array of `{key, label, color}` status definitions (661 chars) |
| `@pdurl` | `ProDemand URL` | string | 1 (`""`) | `TEXT` | No | External repair manual base URL |
| `@pmtxt` | `Work Order Prompt` | string | 1 | `TEXT` | No | 362-char prompt template (not currently exposed in `stores/settings.ts`) |
| `@svprm` | `Service Instructions Prompt` | string | 1 (`""`) | `TEXT` | No | Prompt for Email Work Order Analysis (Service Instructions) |
| `@ptprm` | `Parts List Prompt` | string | 1 | `TEXT` | No | 1,112-char prompt for Email Work Order Analysis (Parts List) |

---

### Relationships & Data Integrity Edge Cases
Because Taskade Genesis lacks enforced foreign keys, **nearly all relationships are string-matched by display name** (only `quotes.@qwo` stores a real UUID):

1. **`vehicles.@customer` → `customers.title`**: 91/94 exact matches. 3 misses (`Bill` — moved to `vendors`; `Mark Spencer`; `David Sun`).
2. **`work_orders.@wocust` → `customers.title`**: 53/129 exact matches; **76/129 store `"Name (Phone)"`** (e.g. `"Pramod (‪(669) 294-5865‬)"`, `"Chris/Cee (734-751-6331)"`) to disambiguate duplicate customer names! Pages (`CustomerInvoice.tsx`, `CustomerBalanceReport.tsx`, `Dashboard.tsx`) normalize with:
   - Strip Unicode BiDi control characters `[\u200e\u200f\u202a-\u202e\u2066-\u2069]`
   - Strip trailing ` (<phone>)` pattern
   - **Implication for D1:** Do **not** enforce strict SQL `FOREIGN KEY` constraints on `customer` or `vehicle` string columns during initial seed; keep the exact string columns so UI pages work unchanged, and optionally add nullable `customer_id`/`vehicle_id` helper columns later.
3. **`work_orders.@woveh` → `vehicles.title`**: 127/129 exact matches. 2 misses (`"Box Truck"`, `"2019 EQUINOX AWD LT"`).
4. **`quotes.@qwo` → `work_orders.id`**: 56/58 valid UUID links. 2 misses: test row `"test-wo-id"` and orphaned copy `"86fcc642-152e-4bff-b816-3237d0291fe3"`.
5. **`customers.@refrl` → `customers.title`**: 18/21 exact matches (3 non-exact: `"Sudharsan"`, `"Pramod Gopi"`, `"Bart"`).
6. **Duplicate Entities:**
   - Two distinct `customers` named `"Pramod"` (`6fefb382-...` phone `9894085100` vs. `617cde95-...` phone `‪(669) 294-5865‬`).
   - Two `vehicles` named `"2009 Pontiac Vibe"` sharing the **exact same VIN** `5Y2SP67879Z413464` (under `Adithya Kotgirwar` and `Sunil`).
7. **Test / Duplicate Quote Clutter:** `quotes` contains 4 sample/test records (`John's Auto`, `Maria Rodriguez`, `James Chen`, `David Patel`) plus 31 near-duplicate quotes for `"Belt, Oil Leak, Inspection"` (18 titled `"Quote for Belt, Oil Leak, Inspection"` + 13 titled `"Belt, Oil Leak, Inspection"`).
8. **Mixed Type Normalization Needed in Seed Script:**
   - `work_orders.@wocrea`: 121 Taskade `DateTime` objects vs. 4 raw ISO strings.
   - `quotes.@qpm`: `0.3` on test row vs. `20`/`25`/`30` on real rows.
   - `parts.@stock`: floats (`3.5`, `2.6`).

---

## 3. Data & Adapter Surface Area

To migrate **without rewriting any UI pages**, our drop-in client adapters + Cloudflare Pages Functions (`/api/*`) must preserve the exact exported symbols and wire contract below.

### 1. `@/lib/genesis-data` (`src/lib/genesis-data/*`)
**Imported by:** All 12 active/existing pages (`Dashboard`, `Customers`, `Vehicles`, `WorkOrders`, `PartsInventory`, `Vendors`, `Quotes`, `QuotePreview`, `CustomerBalanceReport`, `CustomerInvoice`, `NewJob`, `Communications`), `InlineReferralPicker.tsx`, `stores/settings.ts`, and `components/blocks/*/fromNodes.ts`.

**Required Exports & Signatures:**
- `export interface GenesisNode { id: string; fieldValues: Record<string, string>; parentId: string | null; content?: string; createdAt?: string; selectLabels?: Record<string, string>; }`
- `export type NewNodeFields = Record<string, string | number | boolean> & { parentId?: string };`
- `export type WriteResult = { id: string | null; ignoredKeys: string[] };`
- `export type NodesIfChanged = { changed: false; etag: string | null } | { changed: true; etag: string | null; nodes: GenesisNode[] };`
- `getNodes(projectId: string, options?: ClientOptions): Promise<GenesisNode[]>`
- `getNodesIfChanged(projectId: string, etag: string | null, options?: ClientOptions): Promise<NodesIfChanged>`
- `createNode(projectId: string, fields: NewNodeFields, options?: ClientOptions): Promise<WriteResult>`
- `updateNode(projectId: string, nodeId: string, fields: Record<string, string | number | boolean | null>, options?: ClientOptions): Promise<WriteResult>`
- `deleteNode(projectId: string, nodeId: string, options?: ClientOptions): Promise<void>`
- `getFieldValue(node: GenesisNode, ...fieldKeys: string[]): string | null`
- `getFieldLabel(node: GenesisNode, ...fieldKeys: string[]): string | null`
- `getFieldNumber(node: GenesisNode, ...fieldKeys: string[]): number | null`
- `getTitle(node: GenesisNode, ...titleFieldKeys: string[]): string | null`
- `isFieldOption(node: GenesisNode, fieldKey: string, ...options: string[]): boolean`
- `uploadFile(file: File, options?: UploadFileOptions): Promise<UploadedFile>` *(keep exported even though `WorkOrders.tsx` currently calls `gatewayRequest('/media')` directly)*
- `createLiveNodes(projectId: string, options?: LiveNodesOptions): LiveNodes`

**CRITICAL `GenesisNode` Serialization Contract for `/api/projects/:projectId/nodes`:**
Pages read and write keys in **four** formats interchangeably:
1. **Display Name** (e.g. `Status`, `Customer`, `Target Date`, `Part Name`, `Task Types`)
2. **Taskade Path** (e.g. `/attributes/@wostatus`, `/attributes/@qwo`, `/attributes/@qitems`, `/attributes/@start`, `/attributes/note`)
3. **Bare Field Key** (e.g. `@qitems` — `fields.ts` maps `@key` → `/attributes/@key`)
4. **Node Title** (`fieldValues['/text']` AND `node.content` — `WorkOrders.tsx`, `Customers.tsx`, `Vehicles.tsx`, `Vendors.tsx`, `PartsInventory.tsx`, `Quotes.tsx`, `QuotePreview.tsx` all read/write `'/text'`)

Therefore, the Pages Function returning `GenesisNode[]` **MUST**:
- Populate `content` with `row.title`, AND set `fieldValues['/text'] = row.title`.
- Emit every column under **both** its Display Name (`fieldValues['Status'] = optionIdOrLabel`) AND its Taskade attribute path (`fieldValues['/attributes/@wostatus'] = optionId`).
  - **Subtle Select-field behavior verified in UI:** Pages check `getFieldValue(row, '/attributes/@wostatus') ?? getFieldValue(row, 'Status')` and expect option IDs (`in_progress`, `completed`, `quote_requested`, `option-fluids`, `active`, `service`) on `/attributes/@key`, and normalize Display Name values (`replace(/\s+/g, '_').toLowerCase()`). Emitting the option ID on `/attributes/@key` (and option name in `selectLabels` + display name or option ID consistently) matches Taskade's exact contract.
- Accept writes (`POST`/`PATCH`) keyed by **any** of Display Name, `@key`, `/attributes/@key`, `/text`, or `/attributes/note`, normalizing Select inputs by either option ID or display label!

### 2. `@/hooks/use-live-nodes` (`src/hooks/use-live-nodes.ts`)
- **Imported by:** Currently **0 pages/components** (pages use one-shot `getNodes` in `useEffect`).
- **Exports to preserve:** `useLiveNodes(projectId, options?)`, `UseLiveNodesOptions`, `UseLiveNodesResult` (backed by `createLiveNodes` + ETag `If-None-Match` on `GET /api/projects/:id/nodes`).

### 3. `@/lib/genesis-flows` (`src/lib/genesis-flows/*`)
**Imported by:** `WorkOrders.tsx` (`runFlow`, `submitForm`), `NewJob.tsx` (`runFlow`), `google-sync.ts` (`runFlow`).

**Required Exports & Signatures:**
- `runFlow(flowId: string, input?: Record<string, unknown>, options?: FlowRunOptions): Promise<{ flowRunId?: string; output?: FlowOutput }>`
- `submitForm(flowId: string, values: Record<string, unknown>, options?: FlowRunOptions): Promise<{ flowRunId?: string; ignoredKeys: string[] }>`
- `getFlowRuns`, `getFlowApprovals` (unused by pages; can return empty stubs)
- `FlowRunFailedError`, `FlowRequestError`, `FlowOutput`, `FlowRunOptions`, `FlowRunStatus`, `FlowRunSummary`, `FlowRunsPage`, `FlowApproval`
- **Important:** `buildFlowBody` sends `multipart/form-data` whenever any input value is a `File`/`Blob` (used by `NewJob.tsx` for `readClientMessageScreenshot` and `WorkOrders.tsx` for `processServiceProcedure`), and JSON otherwise. Our `/api/flows/:flowId/run` Pages Function must accept both `application/json` and `multipart/form-data` and dispatch to D1-native logic or n8n webhooks!

### 4. `@/lib/genesis-gateway` & `@/lib/genesis.tsx`
- **`@/lib/genesis-gateway`** — imported by `WorkOrders.tsx` (`gatewayRequest`), `genesis-data/*`, `genesis-flows/*`, `agent-chat/v2/client.ts`.
  - **Direct UI call in `WorkOrders.tsx:425`:** `gatewayRequest<{ ok: boolean; payload?: { url?: string } }>('/media', { method: 'POST', body })` (FormData with `file`).
  - **Key change:** Point base path from `/api/taskade${path}` to `/api${path}` (or keep `/api/taskade/*` aliased to Cloudflare Pages Functions during transition).
  - Preserve exports: `gatewayRequest`, `gatewayGetIfChanged`, `isEmptyString`, `GatewayInvalidFieldsError`, `hasPendingGatewayRequests`, `whenGatewayIdle`, `ClientOptions`, `GatewayResponse`, `GatewayInvalidField`.
- **`@/lib/genesis.tsx`** — imported by `main.tsx` (`GenesisRoot`) and `App.tsx` (`GenesisSection`).
  - Preserve exports: `GenesisRoot`, `GenesisSection`, `GenesisNotFound`, `reportGenesisError`, `getGenesisErrorId`, `getGenesisAppLifecycleLogger`, `GenesisErrorCode` — strip `@taskade/parade-shared` and Taskade telemetry beacons.

### 5. `@/stores/*`
- **`src/stores/settings.ts`** (`useSettingsStore`, `DEFAULT_STATUSES`, `StatusDef`, `AppSettings`): Pure Zustand store calling `getNodes(PROJECTS.settings)` and `updateNode(PROJECTS.settings, id, next)`. Works **unchanged** once `genesis-data` points to D1!
- **`src/stores/work-orders.ts`** (`useWorkOrdersTable`): Pure `localStorage`-persisted Zustand store via `createPersistentStore.ts`. **Zero Taskade dependencies — works unchanged.**

### 6. Hardcoded Taskade URLs Inside UI Pages (Must Patch in Phase 2/3)
Even with drop-in adapters, **3 lines in existing UI code** hardcode `taskade.com` and must be updated:
1. `apps/default/src/pages/NewJob.tsx:264`: `if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'files.taskade.com')` — will reject `/api/media/...` URLs from screenshot extraction unless updated to allow same-origin `/api/media/` (or configured R2/Pages origin).
2. `apps/default/src/pages/WorkOrders.tsx:2312`: `{attachment.url.startsWith('https://files.taskade.com/') ? (` — renders attachment as a clickable link ONLY if URL starts with `https://files.taskade.com/`. Update to accept `/api/media/` and `https://`.
3. `apps/default/src/components/blocks/agent-chat/FloatingAgentChat.tsx:258`: `"Open hosted chat"` fallback points to `https://www.taskade.com/a/${publicAgentId}` — remove or point to self-hosted Open WebUI URL.

---

## 4. Automations & Google Sync Triage

### Key Findings on `google-contacts.ts` & `google-sync.ts`
- **`apps/default/src/lib/google-contacts.ts`** is **dead code (0 imports anywhere in `src/`)**. **SECURITY WARNING:** It contains a hardcoded Google Apps Script URL (`.../AKfycbwq-7MAuJ-tUvLlsGdC1bL8MtMDghLUspBjc2GjVBTy3NxK4Aag0PqpNcOdrlD9zn4T0A/exec`) AND a plaintext `API_KEY = '(8{DZZ:J{uLg++d_k2ay#E0+:[@@QU2s'` exposed in client source! Delete this file in Phase 2 and rotate the Apps Script key (or replace Apps Script completely with native Google Contacts OAuth in n8n).
- **`apps/default/src/lib/google-sync.ts`** IS actively imported by `Customers.tsx` and `Vendors.tsx`:
  - `syncCustomer` / `syncVendor` currently bypass `submitForm` and call raw `fetch('/api/taskade/forms/${SYNC_FLOWS[type]}/run', ...)`! Update `google-sync.ts` to call `/api/flows/...` (or `submitForm`/`runFlow`).
  - `syncDeleteCustomer` / `syncDeleteVendor` call `runFlow(DELETE_FLOWS[type], { contactName: name })`.
- **Scrubbed Secrets in Export:** All Google Contacts HTTP automations in `automations/` have `"body": ""` with `"scrubbedSecretInputKeys": ["body"]` because Taskade stripped the JSON body containing the Apps Script API key during export. They all point to a second Apps Script deployment (`.../AKfycbyE6cSDmJJRemoH9BpFvKGSl9I-muoTLKe_jrQP0pRsBGVvkjbp1JIXU21upU4cDa1PrA/exec`).

### Complete Triage of All 17 Automations (`automations/*.json`)

| Filename / ID | Automation Name | Called by `src/`? | Trigger | Actions | Recommended Target | Rationale |
|---|---|---|---|---|---|---|
| `01KY07QN2YFK2BV4C10BT4V253` | Sync Customer to Google | **Yes** (`google-sync.ts`) | Form (`name`, `email`, `phone`, `address`) | HTTP POST → Google Apps Script (scrubbed body) | **`n8n-Workflow`** | Consolidate into a single n8n webhook workflow using native Google Contacts node (upsert by name/phone). |
| `01KY07SHR16PKKYMEZ9NC8PX8F` | Sync Vendor to Google | **Yes** (`google-sync.ts`) | Form (`name`, `email`, `phone`, `address`) | HTTP POST → Google Apps Script (scrubbed body) | **`n8n-Workflow`** | Same consolidated n8n Google Contacts upsert workflow (with `"Vendor"` label/group). |
| `01KXZTM9VM0VHYZS0DJD0AQRVW` | Delete Customer → Google Contact | **Yes** (`google-sync.ts`) | Manual (`contactName`) | HTTP POST → Google Apps Script (scrubbed body) | **`n8n-Workflow`** | Single n8n Google Contacts delete webhook. |
| `01KXZTM9BZSMMME78MJFFBTJM0` | Delete Vendor → Google Contact | **Yes** (`google-sync.ts`) | Manual (`contactName`) | HTTP POST → Google Apps Script (scrubbed body) | **`n8n-Workflow`** | Same consolidated n8n Google Contacts delete webhook. |
| `01KXZSH21AMD7VGZV7T0ZJWNV8` | New Customer → Google Contact | No (`trigValid: false`) | Taskade `task.added` on Customers | HTTP POST → Google Apps Script | **`Drop/Obsolete`** | Superseded by explicit `syncCustomer` call in `Customers.tsx` (or trigger n8n from D1 `POST /customers` handler). |
| `01KXZSGY2R0Q745085K4F55TMP` | New Vendor → Google Contact | No (`trigValid: false`) | Taskade `task.added` on Vendors | HTTP POST → Google Apps Script | **`Drop/Obsolete`** | Superseded by explicit `syncVendor` call in `Vendors.tsx`. |
| `01KXZVJ25DK1VW543DAH2F5G0X` | Customer Edited → Sync Google Contact | No (`trigValid: false`) | Taskade `@phone` updated on Customers | `task.get` + HTTP POST → Apps Script | **`Drop/Obsolete`** | Superseded by explicit `syncCustomer` call on customer edit. |
| `01KXZVJ2NEM5SECN46S4JQDE4K` | Vendor Edited → Sync Google Contact | No (`trigValid: false`) | Taskade `@vphone` updated on Vendors | `task.get` + HTTP POST → Apps Script | **`Drop/Obsolete`** | Superseded by explicit `syncVendor` call on vendor edit. |
| `01KXZTR48YACXT5HZ7T5HYKDDA` | Search Google Contacts | No | Manual | HTTP POST → Apps Script (search) | **`Drop/Obsolete`** | Unused legacy test flow; CRM searches D1 directly. |
| `01KY04CWM04TTCSKJ186HMQNRF` | Google Contacts Proxy | No | Webhook | Generic HTTP forward → Apps Script + HTTP response | **`Drop/Obsolete`** | Unused Taskade CORS proxy workaround. |
| `01KYJRJXGD5201AD567YRA934J` | Create Google Task from WO | **Yes** (`WorkOrders.tsx`, `config.ts`) | Manual (`woTitle`, `taskType`) | `googletasks.createTask` (`"vEnt — {{woTitle}} — {{taskType}}"`) | **`n8n-Workflow`** | External Google Tasks OAuth integration via n8n webhook. |
| `01KYTHFQHWTGF568N0379ANE3J` | Sync Planned Date to Google Calendar | No (`trigValid: false`) | Taskade `@start` updated on Work Orders | `googlecalendar.createEvent` (`nodeText`, `@start`, `@due`) | **`n8n-Workflow`** | Trigger n8n webhook from D1 `PATCH /work-orders/:id` whenever `@start` changes (if Calendar sync is still desired). |
| `01KZ73BFXQE6A5KGEH8FTSWR6E` | Process Service Procedure for Work Order | **Yes** (`WorkOrders.tsx`, `config.ts`) | Form (`workOrderId`, `vehicle`, `procedureName`, `procedureFile`) | 1. `pdf.convertToText` → 2. `web.search` → 3. `ai.ask` (`gpt-5.4` JSON parts array) → 4. `task.attachFile` → 5. Update WO `@woai`, `@woext`, `@woproc`, `@woparts` | **`n8n-Workflow`** *(+ D1 writeback)* | Heavy multi-step PDF OCR + web search + LLM pipeline (runs async in background, then updates D1 via Pages Function API or direct callback). |
| `01KZRWDTCE1W8CBHFZC5KXYPKW` | Route XTooltech Attachments to Work Orders | No (`trigValid: false`, incomplete) | Gmail `new_email_received` | Loop attachments → Branch `from` contains `noreply@service.xtooltech.com` → `pdf.convertToText` (no save step yet) | **`n8n-Workflow`** | Scheduled/triggered Gmail monitor in n8n; add VIN/customer matching + D1/R2 attachment upload step if needed. |
| `01M5635W340EK0KREGHH8RVHPQ` | Save Work Order Attachment | No | Form (`workOrderId`, `file`) | Taskade `task.attachFile` | **`Drop/Obsolete`** | Replaced by direct `POST /api/media` + `PATCH /api/projects/:id/nodes/:id` (`D1-Native` + R2). |
| `01M6MFNETPY65K935BAG2NRBTK` | Read Client Message Screenshot | **Yes** (`NewJob.tsx`, `config.ts`) | Webhook (`screenshot` file upload) | 1. `pdf.convertToText` (OCR) → 2. `ai.ask` (13 structured job fields) → 3. HTTP JSON response (+ `screenshot_url`) | **`n8n-Workflow`** or **`D1-Native` + Open WebUI Vision** | Synchronous UI call (`NewJob.tsx` awaits response). Can run directly inside a Pages Function (save image to R2 → call Open WebUI vision model → return JSON + `/api/media/<id>`) OR proxy through n8n webhook. |
| `01M6YV44YWGCZ42P8BGTC611Q4` | Email Work Order Analysis | **Yes** (`WorkOrders.tsx`, `config.ts`) | Manual (`emailBody`) | `notify.email` to `josh.vallender@gmail.com` (subject: `"Analysis"`) | **`n8n-Workflow`** | External email delivery via n8n Gmail/SMTP node (or Cloudflare Email Routing/Resend). |

> **Summary Counts:** **9 `n8n-Workflow`** (can be consolidated into ~6 clean n8n workflows: Google Contacts Upsert/Delete, Google Tasks, Google Calendar, Email Analysis, Process Service Procedure, XTooltech Gmail Router, plus optional Screenshot OCR), **0 pure `D1-Native`-only automations** (though Screenshot OCR and Attachment Save are great candidates to handle in Pages Functions directly), and **8 `Drop/Obsolete`**.

---

## 5. Media & File Uploads

### Exported `media/` Inventory
- **Total Media Folders:** `19` (19 payload files + 19 `metadata.json` files)
- **Total Payload Size:** `2,232,386 bytes` (**2.13 MB**); largest single file is `336,514 bytes` (~329 KB)
- **File Types:** `18` × `image/png` (screenshots from July–Nov 2026), `1` × `text/plain` (`Josh's List vEnt.txt`, 27,741 bytes)
- **Storage Recommendation:** **Cloudflare R2** (with metadata row in a `media` D1 table) is strongly recommended over D1 BLOB storage because `upload.ts` and `WorkOrders.tsx` allow uploads up to **10 MB** (PDF service manuals, high-res photos), which exceeds D1's practical row/query size limits. All 19 existing files (2.13 MB) will fit effortlessly in R2's free tier (10 GB).

### `media/<mediaId>/metadata.json` Structure
```json
{
  "kind": "image",
  "name": "Screenshot 2026-11-04 191151.png",
  "description": "",
  "fileDesc": {
    "id": "space-files/f9c5ccd7-891d-451d-9d4d-ab58fc37e68c",
    "size": 22684,
    "userID": 6999506,
    "ownerID": "space:o4yba3b8vxyrf2e9",
    "spaceID": "o4yba3b8vxyrf2e9",
    "mimetype": "image/png",
    "extension": "png",
    "namespace": "production",
    "s3KeyOriginal": "space-files/f9c5ccd7-891d-451d-9d4d-ab58fc37e68c/original/Screenshot 2026-11-04 191151.png"
  }
}
```

### Critical URL Rewrite Finding
- Only **1 of the 19** exported media files is referenced in `projects/*.json`:
  - **Work Order:** `a5aa90b4-0472-4855-9e4c-58dd84f0872e` (`"Intake & TPMS"`, in `1ZCUiJzLRkch2TbW.json`)
  - **Field:** `@woatt` (JSON string array):
    `[{"name":"Screenshot 2026-11-04 191151.png","url":"https://files.taskade.com/space-files/f9c5ccd7-891d-451d-9d4d-ab58fc37e68c/original/Screenshot%202026-11-04%20191151.png","mimeType":"image/png","size":22684}]`
- **ID Mismatch Warning:** The Taskade URL uses **`fileDesc.id` (`f9c5ccd7-891d-451d-9d4d-ab58fc37e68c`)**, NOT the `media/` folder UUID (`cd21c524-9bfa-4d18-b631-3f74e117bdbd`)!
- **Migration Rewrite Rule:** Build a lookup table from every `media/<folderId>/metadata.json` mapping `fileDesc.s3KeyOriginal` (both raw and URL-encoded) and `fileDesc.id` → `/api/media/<folderId>`, then rewrite any matching `https://files.taskade.com/...` URLs inside `projects/*.json` during the D1 seed.

### Client Upload Contract (`upload.ts` & `WorkOrders.tsx`)
- `src/lib/genesis-data/upload.ts`: resizes large JPEG/HEIC (>2 MB, max edge 2560px), enforces 10 MB cap, sends `POST /media` (`multipart/form-data`, field name `file`), expects `{ ok: true, payload: { url, mediaId, name, mimetype, size } }`.
- `src/pages/WorkOrders.tsx:422-433`: bypasses `uploadFile` and sends `gatewayRequest('/media', { method: 'POST', body })` directly with `FormData` field `file`, expecting `{ ok: true, payload: { url: "/api/media/<id>" } }` (allowed extensions: images, PDF, DOCX, XLSX, PPTX; max 10 MB).
- Therefore, implementing **`POST /api/media`** (upload to R2 + record in `media` D1 table, returning `{ ok: true, payload: { url: '/api/media/' + id, mediaId: id, name, mimetype, size } }`) and **`GET /api/media/:id`** (stream from R2 with `Content-Type` & `Content-Disposition`) satisfies **both** `uploadFile()` and `WorkOrders.tsx`!

---

## 6. AI Assistant Integration (Open WebUI)

### Agent Definition (`agents/01KXVQ8MQ583XC3XJBZCHBE9WS.json`)
- **Name:** `AutoCare Service Advisor`
- **Agent IDs (`src/config.ts`):** `AGENT_ID = '01KXVQ8MQ583XC3XJBZCHBE9WS'`, `PUBLIC_AGENT_ID = '01KXVQ8MQWZBYSQD5Z2EX378XP'`
- **Introduction:** *"Hey there! I'm your AutoCare service advisor. Need help finding a customer, checking inventory, or creating a work order?"*
- **System Prompt (`description`) Summary:**
  - Role: Intelligent auto repair shop assistant ("Always be direct and practical - this is a working shop, not a dealership").
  - Capabilities: Finding customers, vehicles, and work order history; checking parts inventory and low stock; creating/managing work orders with labor & parts; looking up vendors; generating/tracking quotes; providing shop performance insights (check Work Orders and Parts Inventory first).
- **Conversation Starters (4 chips):**
  1. `Check inventory` → *"Show me which parts are low on stock right now"*
  2. `Find a customer` → *"Look up a customer by name or phone number"*
  3. `Active work orders` → *"What work orders are in progress right now?"*
  4. `Shop overview` → *"Give me a quick summary of the shop today - active orders, pending quotes, and low stock"*
- **Attached Knowledge Projects (`addToKnowledgeProjectVariables` — 6 tables):**
  - `1ZCUiJzLRkch2TbW` (`work_orders`), `3DGHBcJzG6hNH1pq` (`vendors`), `AzyqDjwcNMPvW55G` (`customers`), `J6aTV1piv1mVkRLV` (`quotes`), `T5T8sPZJhcbMLWKR` (`parts`), `thhikBpAY17WS3sY` (`vehicles`). *(Only `settings` is excluded.)*
- **Toolbox (1 Tool):**
  - `task.create` (`@taskade/automade-internalpiece-taskade`, `approvalMode: "approve-required"`, `allowPublic: true`) — lets the agent propose creating a record (e.g., a Work Order) with inline Approve/Deny confirmation in `AIAssistantPanel`.

### UI Invocation & Streaming Protocol (`FloatingAgentChat.tsx`, `AIAssistantPanel.tsx`, `src/lib/agent-chat/v2/*`)
- Mounted globally in `src/components/Layout.tsx:117`: `<FloatingAgentChat agentId={AGENT_ID} publicAgentId={PUBLIC_AGENT_ID} />`.
- Uses **Vercel AI SDK v6 (`ai@^6.0.330`, `@ai-sdk/react@^3.0.333`)** with `DefaultChatTransport` (`createAgentChat.ts`).
- **Exact HTTP Endpoints Called by `agent-chat/v2`:**
  1. `GET /api/taskade/agents/:agentId/public-profile` → returns `AgentPublicProfile` (`name`, `introduction`, `conversationStarters`, `preferences`). Can be served statically from a Pages Function using the extracted JSON metadata above!
  2. `POST /api/taskade/agents/:agentId/public-conversations` → returns `{ ok: true, conversationId, nonce }`. Store conversation metadata in a D1 `agent_conversations` table (or ephemeral ULID).
  3. `POST /api/taskade/agents/:agentId/public-conversations/:conversationId/chat` → receives JSON `{ messages: UIMessage[], history: UIMessage[] }` (max 6 messages total).
  4. **Expected Response Stream Format:** **Vercel AI SDK v6 UI Message Stream SSE** (`Content-Type: text/event-stream`, header `x-vercel-ai-ui-message-stream: v1`), emitting JSON SSE frames (`start`, `text-start`, `text-delta`, `text-end`, `reasoning-*`, `tool-input-available`, `tool-output-available`, `finish`, `data: [DONE]`).

### Bridging to Open WebUI
- Open WebUI exposes an OpenAI-compatible `POST /api/chat/completions` endpoint (standard OpenAI SSE chunks `choices[0].delta.content`), **not** Vercel AI SDK UI Message Stream directly.
- **Recommended Bridge Architecture (Cloudflare Pages Function):**
  1. Receive `{ messages, history }` from `FloatingAgentChat`.
  2. Query a compact live shop context snapshot from D1 (or expose OpenAI function-calling tools for `search_customers`, `search_work_orders`, `check_low_stock`, `create_work_order`) — **note:** with only 380 total CRM records (~150 KB raw, ~25 KB summarized), live D1 queries or tool calls keep answers 100% real-time without stale RAG embeddings.
  3. Forward to Open WebUI (`OPEN_WEBUI_URL/api/chat/completions` with `Authorization: Bearer <OPEN_WEBUI_API_KEY>` and configured model ID, via Cloudflare Tunnel if Open WebUI is self-hosted on LAN).
  4. Transform Open WebUI's SSE stream into Vercel AI SDK v6 UI Message Stream SSE (`text-start` → `text-delta` → `text-end` → `finish`) so `FloatingAgentChat` + `AIAssistantPanel` work with **zero UI rewrite**!

---

## 7. Routing & Authentication

### Current Authentication State (`genesis-auth.tsx`, `gateway-auth.tsx`, `App.tsx`)
- **`App.tsx` does NOT wrap the app in `<GenesisAuth>`**, and `manifest.json` has `rowScoping: [{ appId: "default", enabled: false }]`.
- `src/lib/genesis-auth.tsx` (763 lines, Taskade OIDC via `oidc-client-ts` + `react-oidc-context`) and `src/lib/gateway-auth.tsx` (392 lines, global `fetch`/`XHR` interceptor injecting `Authorization: Bearer <id_token>`) are template plumbing imported by `main.tsx` and `genesis.tsx`, currently inert.
- **Migration Plan:** Replace all Taskade auth plumbing with **Cloudflare Access (Zero Trust)** protecting the entire staff CRM domain (and `/api/*` except explicit `/api/public/*` routes), validating the `Cf-Access-Jwt-Assertion` header inside Pages Functions middleware (`functions/api/_middleware.ts`).

### Complete Route Classification

| Route Path | Page Component (`src/pages/`) | Currently Routed in `App.tsx`? | Classification | Security / Migration Notes |
|---|---|---|---|---|
| `/` | `Dashboard.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. Loads customers, vehicles, work orders. |
| `/customers` | `Customers.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. Triggers Google Contacts sync. |
| `/vehicles` | `Vehicles.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. |
| `/work-orders` | `WorkOrders.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. Triggers uploads, Google Tasks, Email Analysis, Service Procedure. |
| `/parts` | `PartsInventory.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. |
| `/vendors` | `Vendors.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. Triggers Google Contacts sync. |
| `/settings` | `Settings.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. Edits singleton D1 `settings` row. |
| `/balances` | `CustomerBalanceReport.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. Links to `/invoices?customer=<id>`. |
| `/invoices` | `CustomerInvoice.tsx` | **Yes** | **Internal Staff CRM** *(today)* → **Add separate Public Link if sharing** | **Important:** Currently renders inside `<Layout>` with a dropdown of **all customers** and calls `getNodes(customers)` + `getNodes(workOrders)`! Keep `/invoices` staff-only (for print/PDF), and if customer-facing invoice links are needed, add `/public/invoice/:token` outside `<Layout>` backed by an HMAC-signed `GET /api/public/invoice?token=...` endpoint returning only that single customer's invoice. |
| `/new-job` | `NewJob.tsx` | **Yes** | **Internal Staff CRM** | Behind Cloudflare Access. Calls screenshot OCR flow. |
| `*` | `<Navigate to="/" replace />` | **Yes** | Fallback | Redirects unknown routes to `/`. |
| *(unrouted)* | `QuotePreview.tsx` | **No** | **Candidate Customer-Facing Public Link** (or Staff Preview) | Uses `useParams<{ id }>()` but currently fetches **all** quotes and work orders via `getNodes`! Must **never** be exposed publicly as-is. Either keep internal (`/quotes/:id`) behind Cloudflare Access OR create `/public/quote/:token` outside `<Layout>` backed by an HMAC-signed `GET /api/public/quote?token=...` endpoint returning only that single quote + line items. |
| *(unrouted)* | `Quotes.tsx` | **No** | **Internal Staff CRM** (Unrouted) | Full quotes list/creator page exists in `src/pages/Quotes.tsx` (not linked in sidebar). Decide whether to wire `/quotes` in Phase 2 or archive. |
| *(unrouted)* | `Communications.tsx` | **No** | **Internal Staff CRM** (Unrouted) | Logs communication notes to Work Orders `/attributes/note` (not linked in sidebar). Decide whether to wire `/communications` or archive. |
| *(unrouted)* | `HomePage.tsx` | **No** | **Drop/Obsolete** | Unused Taskade Genesis placeholder page. |

---

## 8. Blockers, Surprises & Pre-Phase-2 Decisions

### Security & Technical Surprises Found
1. **Plaintext API Key in Repo (`apps/default/src/lib/google-contacts.ts`):** Dead file contains a hardcoded Google Apps Script URL and `API_KEY`. Remove file in Phase 2 and rotate the Apps Script secret (or retire Apps Script in favor of native Google OAuth in n8n).
2. **Taskade Scrubbed Automation Bodies:** All Google Contacts HTTP automations had their JSON `body` scrubbed (`"scrubbedSecretInputKeys": ["body"]`), and two different Apps Script URLs exist between `google-contacts.ts` and `automations/*.json`.
3. **Hardcoded `files.taskade.com` Guards in 2 UI Pages:** `NewJob.tsx:264` and `WorkOrders.tsx:2312` explicitly require `https://files.taskade.com/` URLs. Both require 1-line patches to accept `/api/media/<id>`.
4. **Media URL vs. Folder UUID Mismatch:** `WorkOrders` `@woatt` references `fileDesc.id` (`space-files/f9c5ccd7-...`), NOT the folder name `cd21c524-...`. Seed script must map via `metadata.json -> fileDesc.s3KeyOriginal`.
5. **1.7 MB Non-CRM Export File (`s6MLBK3sdQcLT4oc.json`):** Contains Taskade's internal `TASKS.md` build history, not CRM data. Exclude from D1.
6. **String-Based Foreign Keys & Duplicates:** `work_orders.@wocust` embeds `"Name (Phone)"` with invisible Unicode BiDi characters, two distinct customers share the name `"Pramod"`, and two vehicles share the same VIN (`5Y2SP67879Z413464`). D1 schema must not put `UNIQUE` on `customers.title` or `vehicles.vin`, nor strict `FOREIGN KEY` constraints on string-name reference columns.
7. **Unrouted Pages & Data Exposure Risk on Public Links:** `QuotePreview.tsx`, `Quotes.tsx`, and `Communications.tsx` exist in `src/pages/` but are not routed in `App.tsx`. Both `CustomerInvoice.tsx` and `QuotePreview.tsx` currently download the entire `customers`/`workOrders`/`quotes` tables client-side, so customer-facing public sharing requires dedicated single-record HMAC-signed `/api/public/*` endpoints and routes outside `<Layout>`.

### Decisions Needed Before Phase 2
1. **Repo Branch & Restructure Strategy:** Should Phase 2 work on a new branch (e.g. `cloudflare-migration`) branched from `taskade-export-1796776641132`, moving `apps/default/src` to root `src/` and archiving raw Taskade export JSONs under `archive/taskade-export/` (or keeping `projects/`/`media/` for repeatable D1/R2 seed scripts)?
2. **Media Storage:** Confirm **Cloudflare R2** (recommended for 10 MB PDFs/photos) vs. D1 BLOB fallback.
3. **Google Contacts Sync:** Replace the Google Apps Script webhooks with **native Google Contacts OAuth inside n8n** (recommended, retires the leaked Apps Script key), or keep calling the Apps Script from n8n with a rotated key?
4. **Customer-Facing Public Links:** Do you want live customer-facing HMAC-signed public routes (`/public/quote/:token` and `/public/invoice/:token`) in Phase 2/3, or are invoices/quotes strictly staff-printed PDFs behind Cloudflare Access for now?
5. **Unrouted Pages (`Quotes.tsx`, `QuotePreview.tsx`, `Communications.tsx`):** Should we wire `/quotes`, `/quotes/:id`, and `/communications` into `App.tsx`, or keep the exact current 10-route sidebar?
6. **Self-Hosted Connectivity (n8n & Open WebUI):** Are your Docker n8n and Open WebUI instances already reachable from Cloudflare Workers via **Cloudflare Tunnel** (with a Cloudflare Access Service Token or Bearer API key), so Pages Functions can call them securely?
7. **Clean Seed vs. Exact Seed:** Should the D1 seed script import all 61 quotes verbatim (including the 4 sample quotes and 31 duplicate `"Belt, Oil Leak, Inspection"` drafts), or preserve everything verbatim first and let you clean up inside the migrated UI?
