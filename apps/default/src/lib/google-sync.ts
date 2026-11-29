import { runFlow } from '@/lib/genesis-flows';

const SYNC_FLOWS = {
  customer: '01KY07QN2YFK2BV4C10BT4V253',
  vendor: '01KY07SHR16PKKYMEZ9NC8PX8F',
} as const;

const DELETE_FLOWS = {
  customer: '01KXZTM9VM0VHYZS0DJD0AQRVW',
  vendor: '01KXZTM9BZSMMME78MJFFBTJM0',
} as const;

interface ContactPayload {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
}

async function syncContact(
  type: keyof typeof SYNC_FLOWS,
  data: ContactPayload,
): Promise<boolean> {
  try {
    const res = await fetch(`/api/taskade/forms/${SYNC_FLOWS[type]}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: data.name,
        phone: data.phone || '',
        email: data.email || '',
        address: data.address || '',
      }),
    });
    const json = await res.json();
    return json.ok === true;
  } catch {
    return false;
  }
}

export async function syncCustomer(data: ContactPayload): Promise<boolean> {
  return syncContact('customer', data);
}

export async function syncVendor(data: ContactPayload): Promise<boolean> {
  return syncContact('vendor', data);
}

export async function syncDeleteCustomer(name: string): Promise<boolean> {
  try {
    await runFlow(DELETE_FLOWS.customer, { contactName: name });
    return true;
  } catch {
    return false;
  }
}

export async function syncDeleteVendor(name: string): Promise<boolean> {
  try {
    await runFlow(DELETE_FLOWS.vendor, { contactName: name });
    return true;
  } catch {
    return false;
  }
}
