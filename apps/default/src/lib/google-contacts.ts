const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwq-7MAuJ-tUvLlsGdC1bL8MtMDghLUspBjc2GjVBTy3NxK4Aag0PqpNcOdrlD9zn4T0A/exec';
const API_KEY = '(8{DZZ:J{uLg++d_k2ay#E0+:[@@QU2s';

interface ContactData {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
}

export interface SyncResult {
  ok: boolean;
  body: string;
}

async function postToScript(body: Record<string, unknown>): Promise<SyncResult> {
  const res = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    body: JSON.stringify({ apiKey: API_KEY, ...body }),
  });
  const text = await res.text();
  return { ok: res.ok, body: text };
}

export async function createContact(data: ContactData): Promise<SyncResult> {
  const payload: Record<string, unknown> = { name: data.name };
  if (data.phone) payload.phone = data.phone;
  if (data.email) payload.email = data.email;
  if (data.address) payload.address = data.address;

  return postToScript(payload);
}

export async function deleteContact(name: string): Promise<SyncResult> {
  return postToScript({
    action: 'delete',
    name,
  });
}

export async function searchContacts(query: string): Promise<SyncResult> {
  return postToScript({
    action: 'search',
    query,
  });
}
