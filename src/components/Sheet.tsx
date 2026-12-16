import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

function useLockScroll(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
}

/** Drag the sheet down by its top area to close it; it springs back if you let go early. */
function useDragToClose(onClose: () => void) {
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ y: number; t: number } | null>(null);
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      start.current = { y: e.clientY, t: performance.now() };
      setDragging(true);
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current) setDy(Math.max(0, e.clientY - start.current.y));
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (!start.current) return;
      const dist = Math.max(0, e.clientY - start.current.y);
      const speed = dist / Math.max(1, performance.now() - start.current.t);
      start.current = null;
      setDragging(false);
      if (dist > 110 || speed > 0.6) {
        setDy(window.innerHeight);
        setTimeout(() => { onClose(); setDy(0); }, 220);
      } else setDy(0);
    },
  };
  const style = { transform: dy ? `translateY(${dy}px)` : undefined, transition: dragging ? 'none' : 'transform 320ms cubic-bezier(.3,1.25,.4,1)' };
  return { handlers: { ...handlers, onPointerCancel: handlers.onPointerUp }, style, dy };
}

/** Bottom sheet (replaces alert/confirm). */
export function BottomSheet({
  open, onClose, title, children, footer,
}: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useLockScroll(open);
  const drag = useDragToClose(onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[3px] animate-fade-in" style={{ opacity: drag.dy ? Math.max(0.2, 1 - drag.dy / 500) : undefined }} onClick={onClose} />
      <div className="relative bg-bg rounded-t-[32px] border-t border-line max-h-[90vh] flex flex-col animate-slide-up shadow-[0_-20px_60px_-20px_rgb(0_0_0/0.6)]" style={drag.style}>
        <div className="touch-none cursor-grab pt-2.5" {...drag.handlers}>
          <div className="mx-auto h-1.5 w-11 rounded-full bg-line" />
          {title && (
            <div className="flex items-center justify-between px-5 pt-3 pb-1">
              <h3 className="text-[20px] font-extrabold">{title}</h3>
              <button aria-label="Close" className="btn-ghost -mr-2" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
                <X size={22} />
              </button>
            </div>
          )}
          {!title && <div className="h-3" />}
        </div>
        <div className="overflow-y-auto px-5 pb-4 pt-2">{children}</div>
        {footer && <div className="px-5 pt-2" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' }}>{footer}</div>}
        {!footer && <div style={{ height: 'max(env(safe-area-inset-bottom), 12px)' }} />}
      </div>
    </div>,
    document.body,
  );
}

/** Full-screen modal with × top-left and centred title (Pocket "Add Transaction"). */
export function FullSheet({
  open, onClose, title, children, footer, right,
}: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; right?: ReactNode }) {
  useLockScroll(open);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 bg-bg flex flex-col animate-slide-up" role="dialog" aria-modal="true">
      <div className="pt-safe px-3 grid grid-cols-[48px_1fr_48px] items-center">
        <button aria-label="Close" className="btn-ghost" onClick={onClose}>
          <X size={26} strokeWidth={2.4} />
        </button>
        <h2 className="text-center text-[20px] font-extrabold truncate">{title}</h2>
        <div className="flex justify-end">{right}</div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-6 pt-3">{children}</div>
      {footer && (
        <div className="px-4 pt-3 border-t border-line bg-bg" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' }}>
          {footer}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Confirmation sheet (replaces window.confirm). */
export function ConfirmSheet({
  open, onClose, title, message, confirmLabel = 'Confirm', danger, onConfirm,
}: { open: boolean; onClose: () => void; title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void }) {
  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      {message && <div className="text-muted text-[15px] mb-5">{message}</div>}
      <button
        className={`btn-primary ${danger ? '!bg-danger' : ''}`}
        onClick={() => {
          onConfirm();
          onClose();
        }}
      >
        {confirmLabel}
      </button>
      <button className="w-full min-h-[48px] mt-2 font-semibold text-muted" onClick={onClose}>
        Cancel
      </button>
    </BottomSheet>
  );
}
