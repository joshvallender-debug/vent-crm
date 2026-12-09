# vEnt CRM — n8n Workflows

Sanitized, portable Git backups of all **11** live `[Vent-CRM]` workflows deployed to your self-hosted Docker n8n instance and tagged `vent-crm`.

> **Note:** Screenshot OCR (`read-client-message` / `01M6MFNETPY65K935BAG2NRBTK`) is handled natively inside Cloudflare Pages Functions (`functions/lib/flows.ts`) via Open WebUI Vision and is intentionally not duplicated in n8n.

---

## Workflow Inventory

| # | n8n Workflow ID | Workflow Name | Trigger / Webhook Path | Backup File | Credential Status | Expected Request Payload |
|---|---|---|---|---|---|---|
| 1 | `0iGrLjhUwclhpdVs` | `[Vent-CRM] Sync Customer to Google Contacts` | `POST /webhook/sync-customer-google` | `01-sync-customer-google.json` | **Link manually:** Google Contacts OAuth2 (`googleContactsOAuth2Api`) | `{ "name": "...", "phone": "...", "email": "...", "address": "..." }` |
| 2 | `BOuQtCfaEp8OBnix` | `[Vent-CRM] Sync Vendor to Google Contacts` | `POST /webhook/sync-vendor-google` | `02-sync-vendor-google.json` | **Link manually:** Google Contacts OAuth2 (`googleContactsOAuth2Api`) | `{ "name": "...", "phone": "...", "email": "...", "address": "...", "type": "parts\|service" }` |
| 3 | `J3RF1zKYyYFmGUxs` | `[Vent-CRM] Delete Customer from Google Contacts` | `POST /webhook/delete-customer-google` | `03-delete-customer-google.json` | **Link manually:** Google Contacts OAuth2 (`googleContactsOAuth2Api`) | `{ "contactName": "..." }` |
| 4 | `G61GZGfeg9RZXypt` | `[Vent-CRM] Delete Vendor from Google Contacts` | `POST /webhook/delete-vendor-google` | `04-delete-vendor-google.json` | **Link manually:** Google Contacts OAuth2 (`googleContactsOAuth2Api`) | `{ "contactName": "..." }` |
| 5 | `AEGA5NUvaHlaFvku` | `[Vent-CRM] Create Google Task from Work Order` | `POST /webhook/create-wo-google-task` | `05-create-wo-google-task.json` | **Pre-linked:** `Google Tasks account` (`googleTasksOAuth2Api`) | `{ "woTitle": "...", "taskType": "...", "customer?": "...", "vehicle?": "...", "dueDate?": "...", "notes?": "..." }` |
| 6 | `QEjsZ7K6oSQ0I2CV` | `[Vent-CRM] Sync Work Order Planned Date to Google Calendar` | `POST /webhook/sync-wo-calendar` | `06-sync-wo-calendar.json` | **Pre-linked:** `Google Calendar account` (`googleCalendarOAuth2Api`) | `{ "workOrderId": "...", "title": "...", "customer": "...", "vehicle": "...", "vin": "...", "status": "...", "startDate": "ISO", "dueDate": "ISO", "description": "..." }` |
| 7 | `rPk1Q2PjAbdHmmgI` | `[Vent-CRM] Email Work Order Analysis` | `POST /webhook/email-wo-analysis` | `07-email-wo-analysis.json` | **Pre-linked:** `Gmail account` (`gmailOAuth2`) | `{ "emailBody": "...", "subject?": "Analysis" }` |
| 8 | `4LzaTrEKxR9tWC54` | `[Vent-CRM] Process Service Procedure PDF` | `POST /webhook/process-service-procedure` | `08-process-service-procedure.json` | **Env vars only** (`VENT_CRM_*` + `OPENWEBUI_*`) | `multipart/form-data`: `workOrderId`, `vehicle`, `procedureName`, `procedureFile` (PDF) |
| 9 | `Yvwo3hQSKtVPCE1d` | `[Vent-CRM] Route XTooltech Diagnostic Attachments` | Gmail Trigger (`from:noreply@service.xtooltech.com has:attachment`, unread, every 5 min) | `09-route-xtooltech-attachments.json` | **Pre-linked:** `Gmail account` (`gmailOAuth2`) + `VENT_CRM_*` env vars | Polled Gmail message with PDF attachment |
| 10 | `I8FHVV2xkaCtyF95` | `[Vent-CRM] Sync Work Order Target Date to Google Tasks` | `POST /webhook/sync-wo-target-task` | `10-sync-wo-target-task.json` | **Pre-linked:** `Google Tasks account` (`googleTasksOAuth2Api`) | `{ "action": "upsert\|clear", "workOrderId": "...", "woTitle": "...", "customer": "...", "vehicle": "...", "status": "...", "targetDate": "YYYY-MM-DD" }` |
| 11 | `g7Ir3fJIQDnfIqPG` | `[Vent-CRM] Pull Target Date Updates from Google Tasks` | Schedule Trigger (every 2 min) | `11-pull-wo-target-tasks.json` | **Pre-linked:** `Google Tasks account` (`googleTasksOAuth2Api`) + `VENT_CRM_*` env vars | Polls Google Tasks (`vEnt — <WO> — target`) and PATCHes CRM with `X-Sync-Source: google-tasks` |

---

## Required Docker n8n Environment Variables

Add these environment variables to your n8n Docker container (`docker-compose.yml` or `.env` for n8n) and restart n8n before activating the workflows:

```dotenv
# Required for webhook authentication and CRM API writebacks
VENT_CRM_BASE_URL=https://crm.yourdomain.com
VENT_CRM_WEBHOOK_SECRET=replace-with-strong-shared-secret

# Email recipient for Work Order Analysis notifications (defaults to josh.vallender@gmail.com)
VENT_CRM_ALERT_EMAIL=josh.vallender@gmail.com

# Optional Google Tasks list ID (defaults to "@default")
# VENT_CRM_GOOGLE_TASKLIST_ID=@default

# Required for Workflow 8 (Process Service Procedure PDF)
OPENWEBUI_BASE_URL=https://chat.yourdomain.com
OPENWEBUI_API_KEY=replace-with-openwebui-api-key
OPENWEBUI_MODEL=replace-with-model-id

# Optional Cloudflare Access Service Token headers (required if CRM or Open WebUI sits behind Cloudflare Access)
CF_ACCESS_CLIENT_ID=your-service-token-client-id.access
CF_ACCESS_CLIENT_SECRET=your-service-token-client-secret

# Ensure n8n allows expressions to read $env.* (default in n8n unless explicitly blocked)
N8N_BLOCK_ENV_ACCESS_IN_NODE=false
```

---

## Activation Checklist in n8n UI

1. **Create 1 Google Contacts OAuth2 credential** in n8n (`Credentials` → `New` → `Google Contacts OAuth2 API`) using your Google Cloud OAuth client (with People API enabled) and link it to the Google Contacts nodes in Workflows **1–4** (`0iGrLjhUwclhpdVs`, `BOuQtCfaEp8OBnix`, `J3RF1zKYyYFmGUxs`, `G61GZGfeg9RZXypt`).
2. **Verify `Google Tasks account`, `Google Calendar account`, and `Gmail account`** credentials in Workflows **5, 6, 7, and 9** are still valid (reconnect OAuth if Google returned a 503/expired token).
3. **Set the Docker environment variables** listed above (ensuring `VENT_CRM_WEBHOOK_SECRET` matches `N8N_WEBHOOK_SECRET` in Cloudflare Pages).
4. **Activate** all 9 workflows in n8n once Cloudflare Pages is deployed and reachable at `VENT_CRM_BASE_URL`.
