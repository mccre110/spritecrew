import { useEffect, useRef } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { XIcon } from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { Announcer } from './Confirm.jsx';

// Our dialogs open when they mount and close by calling onClose (the parent unmounts them), so Back, ✕ and Esc agree.
// On top of shadcn's Dialog and Sheet this adds what the app relies on:
// - focus goes back to where it was before the dialog opened (Radix only knows about DialogTrigger),
// - Esc inside an inline question (data-esc-local) answers that question instead of closing the dialog,
// - data-crew-modal, so toasts and the live region can find the dialog in front.
function useReturnFocus(returnFocus) {
  const before = useRef(typeof document !== 'undefined' ? document.activeElement : null);
  const back = () => {
    const el = returnFocus?.() || before.current;
    if (el?.isConnected && !el.disabled) el.focus({ preventScroll: true });
  };
  useEffect(
    () => () => {
      // After the dialog is gone; only when focus has nowhere better to be.
      setTimeout(() => {
        const a = document.activeElement;
        if (!a || a === document.body) back();
      }, 0);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return (e) => {
    e.preventDefault();
    back();
  };
}

// The dialog's name. Radix wires it up as the dialog's accessible name (aria-labelledby).
export function Title({ className, ...props }) {
  return <DialogPrimitive.Title className={cn('text-lg leading-tight font-semibold', className)} {...props} />;
}

const escLocal = (e) => e.target instanceof Element && !!e.target.closest('[data-esc-local]');

export function Modal({ onClose, className, children, closeLabel = 'Close', showClose = true, returnFocus, onEscapeKeyDown, ...props }) {
  const onCloseAutoFocus = useReturnFocus(returnFocus);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        data-crew-modal=""
        showCloseButton={false}
        aria-describedby={undefined}
        className={cn('max-h-[calc(100dvh-2rem)] overflow-y-auto', className)}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(e) => {
          if (escLocal(e)) return e.preventDefault();
          onEscapeKeyDown?.(e);
        }}
        {...props}
      >
        <Announcer />
        {children}
        {showClose && <CloseX label={closeLabel} />}
      </DialogContent>
    </Dialog>
  );
}

export function CloseX({ label = 'Close', className, onClick }) {
  const cls = cn(
    'absolute top-3 right-3 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
    className,
  );
  if (onClick)
    return (
      <button type="button" className={cls} aria-label={label} onClick={onClick}>
        <XIcon className="size-4" aria-hidden />
      </button>
    );
  return (
    <DialogPrimitive.Close className={cls} aria-label={label}>
      <XIcon className="size-4" aria-hidden />
    </DialogPrimitive.Close>
  );
}

// The right-hand panel (shadcn Sheet). A click on the dimmed page beside it closes it, as does Esc.
export function SidePanel({ onClose, className, children, returnFocus, onEscapeKeyDown, onPointerDownOutside, ...props }) {
  const onCloseAutoFocus = useReturnFocus(returnFocus);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        data-crew-modal=""
        side="right"
        showCloseButton={false}
        aria-describedby={undefined}
        className={cn('w-full gap-0 sm:max-w-[560px]', className)}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(e) => {
          if (escLocal(e)) return e.preventDefault();
          onEscapeKeyDown?.(e);
        }}
        onPointerDownOutside={onPointerDownOutside}
        {...props}
      >
        <Announcer />
        {children}
      </SheetContent>
    </Sheet>
  );
}
