import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not(:disabled)',
  'input:not([type="hidden"]):not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"]):not(:disabled)',
].join(',');

function getVisibleFocusableElements(dialog) {
  if (!dialog) return [];

  return Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.tabIndex < 0 || element.getAttribute('aria-disabled') === 'true') return false;
    if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;

    const style = window.getComputedStyle(element);
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && style.visibility !== 'collapse'
      && style.opacity !== '0'
      && element.getClientRects().length > 0;
  });
}

export function Modal({ isOpen, onClose, title, children, className, closeDisabled = false }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  const titleId = useId();
  const hasTitle = title !== null && title !== undefined && title !== '';

  closeRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    if (!isOpen) return undefined;

    const previouslyFocused = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.focus();

    const containFocus = (target) => {
      if (dialog && target instanceof Node && !dialog.contains(target)) dialog.focus();
    };

    const handleFocusIn = (event) => containFocus(event.target);
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (!closeDisabledRef.current) closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;

      const focusable = getVisibleFocusableElements(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active) || !focusable.includes(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || active === dialog)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) previouslyFocused.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        disabled={closeDisabled}
        className="fixed inset-0 h-full w-full cursor-default bg-black/50 transition-opacity disabled:cursor-default"
        onClick={() => { if (!closeDisabled) onClose?.(); }}
      />
      <div className="flex min-h-full items-center justify-center p-4">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={hasTitle ? titleId : undefined}
          aria-label={hasTitle ? undefined : 'نافذة حوارية'}
          tabIndex={-1}
          className={cn(
            'relative w-full max-w-lg transform overflow-hidden rounded-xl bg-foundation-surface p-6 text-left shadow-xl transition-all',
            className
          )}
        >
          <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
            <h3 id={titleId} className="text-[20px] leading-[32px] font-semibold text-foundation-text">{title}</h3>
            <button
              type="button"
              aria-label="إغلاق النافذة"
              disabled={closeDisabled}
              onClick={() => { if (!closeDisabled) onClose?.(); }}
              className="text-gray-400 hover:text-gray-500 rounded-lg p-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div>{children}</div>
        </div>
      </div>
    </div>
  );
}
