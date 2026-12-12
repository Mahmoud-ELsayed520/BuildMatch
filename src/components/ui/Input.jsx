import React, { forwardRef, useId } from 'react';
import { cn } from '../../utils/cn';

export const Input = forwardRef(function Input(
  { label, error, helperText, className, id, ...props },
  ref
) {
  const generatedId = useId();
  const inputId = id || props.name || generatedId;
  const messageId = `${inputId}-${error ? 'error' : 'helper'}`;
  const describedBy = [props['aria-describedby'], error || helperText ? messageId : null]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="mb-1 block text-sm font-medium leading-5 text-foundation-secondary">
          {label}
        </label>
      )}
      <input
        id={inputId}
        ref={ref}
        className={cn(
          'min-h-12 w-full rounded-[4px] border bg-foundation-surface px-4 py-3 text-base leading-[26px] placeholder:text-foundation-pending focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-foundation-active focus-visible:border-foundation-active transition-colors',
          error ? 'border-foundation-danger focus-visible:ring-foundation-danger' : 'border-foundation-border',
          className
        )}
        {...props}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={describedBy}
      />
      {error && <p id={messageId} className="mt-1 text-xs font-medium text-foundation-danger">{error}</p>}
      {!error && helperText && <p id={messageId} className="mt-1 text-xs text-foundation-secondary">{helperText}</p>}
    </div>
  );
});
