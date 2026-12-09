import { runFlow } from '@/lib/genesis-flows';

const SYNC_FLOWS = {
  customer: 'sync-customer-google',
  vendor: 'sync-vendor-google',
} as const;

const DELETE_FLOWS = {
  customer: 'delete-customer-google',
  vendor: 'delete-vendor-google',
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
    await runFlow(SYNC_FLOWS[type], {
      name: data.name,
      phone: data.phone || '',
      email: data.email || '',
      address: data.address || '',
    });
    return true;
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
