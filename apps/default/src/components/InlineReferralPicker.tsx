import { useState } from 'react';
import { Check, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { updateNode } from '@/lib/genesis-data';
import { PROJECTS } from '@/config';

interface CustomerOption {
  id: string;
  name: string;
}

interface InlineReferralPickerProps {
  customers: CustomerOption[];
  currentReferral: string;
  customerId: string;
  onUpdated: () => void;
}

export default function InlineReferralPicker({
  customers,
  currentReferral,
  customerId,
  onUpdated,
}: InlineReferralPickerProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const options = customers.filter((c) => c.id !== customerId);
  const hasReferral = currentReferral.length > 0;

  const handleSelect = async (name: string) => {
    const newName = name === currentReferral ? '' : name;
    setSaving(true);
    try {
      await updateNode(PROJECTS.customers, customerId, { Referral: newName });
      onUpdated();
    } catch {
      // ignore
    } finally {
      setSaving(false);
      setOpen(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-1 text-xs',
            hasReferral
              ? 'text-primary hover:underline'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Users className="h-3 w-3" />
          {saving
            ? 'saving...'
            : hasReferral
              ? `referred by ${currentReferral}`
              : 'add referral'}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search customers..." />
          <CommandList>
            <CommandEmpty>No customers found</CommandEmpty>
            <CommandGroup>
              {options.map((c) => (
                <CommandItem
                  key={c.id}
                  value={c.name}
                  onSelect={(name) => handleSelect(name)}
                >
                  <Check
                    className={cn(
                      'mr-2 h-4 w-4',
                      currentReferral === c.name ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  {c.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
