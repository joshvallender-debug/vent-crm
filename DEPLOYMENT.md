# vEnt CRM (`vent-crm`) — Production Cutover Runbook

Step-by-step guide to deploy `vent-crm` to **Cloudflare Pages + D1 + R2**, lock it down with **Cloudflare Access**, and activate the **9 self-hosted Docker n8n workflows**.

> **Pre-flight Safety Check:** Never commit `_migration_source/`, `seed*.sql`, or `.dev.vars` to Git. All three are excluded in `.gitignore`. Keep the original `taskade-export-1796776641132` branch untouched as an immutable archive.

---

## 1. Remote Cloudflare D1 & R2 Setup

Run these commands from the repository root (`vent-crm/`) on the machine that has `_migration_source/` locally.

### 1.1 Authenticate Wrangler
```powershell
npx wrangler login
npx wrangler whoami
```

### 1.2 Create Remote D1 Database & Update `wrangler.toml`
```powershell
npx wrangler d1 create vent-crm-db
```
Copy the returned `database_id` UUID from the output and replace the placeholder in `wrangler.toml`:
```toml
[[d1_databases]]
binding = "DB"
database_name = "vent-crm-db"
database_id = "<PASTE-REAL-D1-DATABASE-UUID-HERE>"
migrations_dir = "migrations"
```

### 1.3 Apply Schema Migration to Remote D1
```powershell
npx wrangler d1 migrations apply vent-crm-db --remote
```

### 1.4 Generate & Seed All 380 CRM Records Remotely
```powershell
node scripts/generate-d1-seed.mjs
npx wrangler d1 execute vent-crm-db --remote --file=seed.sql
```

### 1.5 Create Remote R2 Bucket & Upload All 19 Media Objects
```powershell
npx wrangler r2 bucket create vent-crm-media
node scripts/upload-r2-media.mjs --remote
```
> `upload-r2-media.mjs --remote` uploads all 19 files (`2,232,386` bytes) to `vent-crm-media`, writes `seed-media.sql`, and automatically populates the remote D1 `media_objects` table. If you ever run it with `--skip-d1`, load the manifest manually via:
> ```powershell
> npx wrangler d1 execute vent-crm-db --remote --file=seed-media.sql
> ```

### 1.6 Verify Remote D1 Row Counts (Must Match 380 CRM Rows + 19 Media Objects)
```powershell
npx wrangler d1 execute vent-crm-db --remote --command "SELECT (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM vehicles) AS vehicles, (SELECT COUNT(*) FROM work_orders) AS work_orders, (SELECT COUNT(*) FROM quotes) AS quotes, (SELECT COUNT(*) FROM parts) AS parts, (SELECT COUNT(*) FROM vendors) AS vendors, (SELECT COUNT(*) FROM settings) AS settings, (SELECT COUNT(*) FROM media_objects) AS media_objects;"
```
Expected result:
- `customers`: `56`
- `vehicles`: `94`
- `work_orders`: `129`
- `quotes`: `61`
- `parts`: `23`
- `vendors`: `16`
- `settings`: `1`
- `media_objects`: `19`

Verify the rewritten Work Order attachment pointer:
```powershell
npx wrangler d1 execute vent-crm-db --remote --command "SELECT id, title, attachments FROM work_orders WHERE attachments != '[]';"
```
Expected: Work Order `a5aa90b4-0472-4855-9e4c-58dd84f0872e` (`Intake & TPMS`) referencing `/api/media/cd21c524-9bfa-4d18-b631-3f74e117bdbd`.

---

## 2. Cloudflare Pages Project Setup

1. Commit and push `cloudflare-migration` (or merge into `main` after review):
   ```powershell
   git status
   git add -A
   git commit -m "Complete Cloudflare Pages + D1 + R2 + n8n migration"
   git push -u origin cloudflare-migration
   ```
2. In the **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**:
   - **Repository:** `joshvallender-debug/vent-crm`
   - **Production branch:** `cloudflare-migration` (or `main` once merged)
   - **Framework preset:** `None` (or `Vite`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Under **Settings → Functions → Bindings** (Production & Preview as needed):
   - **D1 database binding:** Variable name `DB` → `vent-crm-db`
   - **R2 bucket binding:** Variable name `MEDIA_BUCKET` → `vent-crm-media`
4. Under **Settings → Environment Variables (Production)**, configure:

| Variable Name | Type | Required | Description |
|---|---|---|---|
| `N8N_BASE_URL` | Plaintext | Yes | HTTPS Cloudflare Tunnel URL for Docker n8n (e.g. `https://n8n.yourdomain.com`, no trailing slash) |
| `N8N_WEBHOOK_SECRET` | **Secret** | Yes | Strong random shared secret (32+ bytes hex). Must match `VENT_CRM_WEBHOOK_SECRET` in Docker n8n |
| `OPENWEBUI_BASE_URL` | Plaintext | Yes | HTTPS Cloudflare Tunnel URL for Open WebUI (e.g. `https://chat.yourdomain.com`, no trailing slash) |
| `OPENWEBUI_API_KEY` | **Secret** | Yes | Open WebUI Bearer API key |
| `OPENWEBUI_MODEL` | Plaintext | Yes | Default chat/analysis model ID in Open WebUI |
| `OPENWEBUI_VISION_MODEL` | Plaintext | Optional | Vision-capable model ID for New Job screenshot OCR (falls back to `OPENWEBUI_MODEL`) |
| `CF_ACCESS_TEAM_DOMAIN` | Plaintext | Yes (Prod) | Cloudflare Zero Trust team domain (e.g. `https://your-team.cloudflareaccess.com`) |
| `CF_ACCESS_AUD` | Plaintext | Yes (Prod) | Application Audience (`AUD`) tag of the CRM Access Application |
| `CF_ACCESS_CLIENT_ID` | **Secret** | Optional | Service Token Client ID if n8n or Open WebUI tunnel is behind Cloudflare Access |
| `CF_ACCESS_CLIENT_SECRET` | **Secret** | Optional | Service Token Client Secret paired with `CF_ACCESS_CLIENT_ID` |

> **Important:** Do **NOT** set `ENVIRONMENT=development` or `DEV_AUTH_EMAIL` in Production! Leaving `ENVIRONMENT` unset guarantees strict `401 Unauthorized` enforcement on non-localhost requests.

5. Attach your custom domain (e.g. `crm.yourdomain.com`) under **Pages → Custom domains**.

---

## 3. Cloudflare Access & Service Tokens

### 3.1 Protect the Staff CRM Application
1. Go to **Cloudflare Zero Trust → Access → Applications → Add an application → Self-hosted**.
2. **Application name:** `vEnt Auto CRM`
3. **Application domain:** `crm.yourdomain.com` (leave Path blank to cover `/` and `/api/*`).
4. **Policy 1 (Staff Humans):**
   - Action: `Allow`
   - Include: `Emails` → add your staff email(s) (e.g. `josh.vallender@gmail.com`).
5. Copy the **Application Audience (AUD) Tag** and your **Team Domain** (`https://<team>.cloudflareaccess.com`) into Cloudflare Pages Production environment variables (`CF_ACCESS_AUD`, `CF_ACCESS_TEAM_DOMAIN`).

### 3.2 Configure a Service Token for Server-to-Server Calls
1. Go to **Cloudflare Zero Trust → Access → Service Auth → Service Tokens → Create Service Token**.
2. Name it `vent-crm-automation` and save the generated `CF-Access-Client-Id` and `CF-Access-Client-Secret`.
3. Add a **Service Auth** policy (`Action: Service Auth`, Include: `Service Token = vent-crm-automation`) to:
   - The **vEnt Auto CRM** Access Application (so Docker n8n can call `POST /api/media` and `GET/PATCH /api/records/*` with `X-Webhook-Secret` + Service Token headers).
   - Your **n8n** and **Open WebUI** Access Applications (if those tunnels are Access-protected) so Cloudflare Pages Functions can call them server-to-server.
4. Set `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` in **both**:
   - Cloudflare Pages Production secrets
   - Your Docker n8n container environment (see [n8n-workflows/README.md](n8n-workflows/README.md)).

### 3.3 Configure & Activate Docker n8n Workflows
1. Add the environment variables from [n8n-workflows/README.md](n8n-workflows/README.md) (`VENT_CRM_BASE_URL`, `VENT_CRM_WEBHOOK_SECRET`, `VENT_CRM_ALERT_EMAIL`, `OPENWEBUI_*`, `CF_ACCESS_*`) to your n8n Docker Compose file and restart n8n.
2. In the n8n UI, create a **Google Contacts OAuth2 API** credential and link it to Workflows **1–4** (`Sync/Delete Customer/Vendor to Google Contacts`).
3. Verify the pre-linked **Google Tasks**, **Google Calendar**, and **Gmail** credentials on Workflows **5, 6, 7, and 9**.
4. Toggle all **9** `[Vent-CRM]` workflows (tagged `vent-crm`) to **Active**.

---

## 4. End-to-End Post-Deploy Verification Checklist

Run through each check against `https://crm.yourdomain.com`:

- [ ] **Unauthenticated API Rejection:** From a terminal without Cloudflare Access cookies or `X-Webhook-Secret`, confirm `curl -i https://crm.yourdomain.com/api/records/customers` is blocked (Cloudflare Access redirect or `401 Unauthorized`).
- [ ] **Staff Login & Identity:** Open `https://crm.yourdomain.com` in a browser, complete Cloudflare Access login, and verify `GET /api/auth/me` returns your email with `authMethod: "cloudflare-access"` and `role: "admin"`.
- [ ] **D1 Reads Across Pages:** Open Dashboard, Customers (`56`), Vehicles (`94`), Work Orders (`129`), Parts Inventory (`23`), Vendors (`16`), Balances, Invoices, and Settings (`$80/hr` default labor rate). Confirm all data renders cleanly with no console errors.
- [ ] **D1 Write Round-Trip:** Create a temporary test Work Order, edit its status and description, confirm changes persist across a full browser reload, then delete the test Work Order.
- [ ] **R2 Existing Attachment Preview:** Open Work Order **Intake & TPMS** (`a5aa90b4-0472-4855-9e4c-58dd84f0872e`) and click its saved attachment (`Screenshot 2026-11-04 191151.png`) → confirm `/api/media/cd21c524-9bfa-4d18-b631-3f74e117bdbd` opens cleanly (`200 OK`, `image/png`).
- [ ] **R2 New Upload:** Upload a test image via **Save Only** on a test Work Order, verify the clickable link opens from `/api/media/<new-id>`, then delete the test Work Order.
- [ ] **AI Assistant Streaming:** Click the floating **AutoCare Service Advisor** chat launcher, click **"Shop overview"**, and verify tokens stream smoothly from Open WebUI with live shop counts/low-stock parts from D1.
- [ ] **New Job Vision OCR:** Navigate to `/new-job`, upload a client message screenshot, confirm the 13 extracted fields populate and `screenshot_url` resolves under `/api/media/<id>`.
- [ ] **Live n8n Webhook Test:** Trigger one non-destructive n8n action from the UI (e.g., **Create Google Task** on a Work Order, or edit a test Customer to trigger **Sync Customer to Google Contacts**), then confirm a green execution in n8n **Executions** and the resulting Google Task/Contact.
- [ ] **Calendar Sync Hook:** Set a Planned Start Date (`@start`) on a test Work Order and verify `[Vent-CRM] Sync Work Order Planned Date to Google Calendar` fires automatically and creates/updates the event in Google Calendar.
- [ ] **Retire Legacy Apps Script:** Once Google Contacts OAuth sync in n8n is confirmed working, disable/delete the legacy Google Apps Script deployment whose key was previously exposed in `google-contacts.ts`.
