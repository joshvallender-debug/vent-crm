import { useState } from 'react';
import { Check, ChevronsUpDown, Users, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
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

interface CustomerOption {
  id: string;
  name: string;
}

interface CustomerPickerProps {
  customers: CustomerOption[];
  value: string;
  onChange: (name: string) => void;
  excludeId?: string;
  placeholder?: string;
}

export default function CustomerPicker({
  customers,
  value,
  onChange,
  excludeId,
  placeholder = 'Referred by...',
}: CustomerPickerProps) {
  const [open, setOpen] = useState(false);

  const options = excludeId
    ? customers.filter((c) => c.id !== excludeId)
    : customers;

  const selectedName = value;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          {selectedName ? (
            <span className="flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-muted-foreground" />
              {selectedName}
            </span>
          ) : (
            <span className="text-muted-foreground">{placeholder}</span>
          )}
          {selectedName ? (
            <X
              className="ml-2 h-4 w-4 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
            />
          ) : (
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search customers..." />
          <CommandList>
            <CommandEmpty>No customers found</CommandEmpty>
            <CommandGroup>
              {options.map((c) => (
                <CommandItem
                  key={c.id}
                  value={c.name}
                  onSelect={(name) => {
                    onChange(name === selectedName ? '' : name);
                    setOpen(false);
                  }}
                >
                  <Check
                    className={cn(
                      'mr-2 h-4 w-4',
                      selectedName === c.name ? 'opacity-100' : 'opacity-0',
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
