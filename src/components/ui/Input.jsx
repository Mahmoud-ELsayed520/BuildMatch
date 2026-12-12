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
        <label htmlFor={inputId} className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}
      <input
        id={inputId}
        ref={ref}
        className={cn(
          'w-full px-3 py-2 text-sm leading-[23px] border rounded-[4px] shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-foundation-primary focus:border-foundation-primary transition-colors',
          error ? 'border-foundation-danger focus:ring-foundation-danger' : 'border-foundation-border',
          className
        )}
        {...props}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={describedBy}
      />
      {error && <p id={messageId} className="mt-1 text-xs text-red-600 font-medium">{error}</p>}
      {!error && helperText && <p id={messageId} className="mt-1 text-xs text-gray-500">{helperText}</p>}
    </div>
  );
});
