import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import { X } from 'lucide-react';
import { cn } from './utils';
import { usePortalRoot } from './surface';
import { Button } from './primitives';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;
export function DialogContent({
  children,
  className,
  sheet = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & { sheet?: boolean }) {
  const container = usePortalRoot();
  if (!container) return null;
  return (
    <DialogPrimitive.Portal container={container}>
      <DialogPrimitive.Overlay className="ms-overlay" />
      <DialogPrimitive.Content
        {...props}
        className={cn('ms-dialog', sheet && 'ms-sheet', className)}
      >
        {children}
        <DialogPrimitive.Close asChild>
          <Button className="ms-dialog-close" variant="ghost" size="icon" aria-label="Close">
            <X size={18} />
          </Button>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export function PopoverContent({
  className,
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  const container = usePortalRoot();
  return (
    container && (
      <PopoverPrimitive.Portal container={container}>
        <PopoverPrimitive.Content
          {...props}
          sideOffset={sideOffset}
          className={cn('ms-popover', className)}
        />
      </PopoverPrimitive.Portal>
    )
  );
}
export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;
export function TooltipContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const container = usePortalRoot();
  return (
    container && (
      <TooltipPrimitive.Portal container={container}>
        <TooltipPrimitive.Content
          {...props}
          sideOffset={sideOffset}
          className={cn('ms-tooltip', className)}
        />
      </TooltipPrimitive.Portal>
    )
  );
}
export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownMenuTrigger = DropdownPrimitive.Trigger;
export function DropdownMenuContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof DropdownPrimitive.Content>) {
  const container = usePortalRoot();
  return (
    container && (
      <DropdownPrimitive.Portal container={container}>
        <DropdownPrimitive.Content
          {...props}
          sideOffset={sideOffset}
          className={cn('ms-popover ms-menu', className)}
        />
      </DropdownPrimitive.Portal>
    )
  );
}
export function DropdownMenuItem({
  className,
  ...props
}: React.ComponentProps<typeof DropdownPrimitive.Item>) {
  return <DropdownPrimitive.Item {...props} className={cn('ms-menu-item', className)} />;
}
