import { createPersistentStore } from '@/lib/createPersistentStore';

interface WorkOrdersTableState {
  sortColumn: string | null;
  sortDirection: 'asc' | 'desc';
  statusFilter: string[];
  setSort: (column: string) => void;
  toggleStatusFilter: (status: string) => void;
  clearFilters: () => void;
}

export const useWorkOrdersTable = createPersistentStore<WorkOrdersTableState>(
  'auto-care:work-orders-v2',
  (set) => ({
    sortColumn: 'target',
    sortDirection: 'asc',
    statusFilter: [],
    setSort: (column) =>
      set((s) => {
        if (s.sortColumn === column) {
          const next = s.sortDirection === 'asc' ? 'desc' : 'asc';
          return { sortColumn: column, sortDirection: next };
        }
        return { sortColumn: column, sortDirection: 'asc' };
      }),
    toggleStatusFilter: (status) =>
      set((s) => {
        const next = new Set(s.statusFilter);
        if (next.has(status)) next.delete(status);
        else next.add(status);
        return { statusFilter: [...next] };
      }),
    clearFilters: () => set({ statusFilter: [], sortColumn: 'target', sortDirection: 'asc' }),
  }),
);
