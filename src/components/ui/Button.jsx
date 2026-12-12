import React from 'react';
import { cn } from '../../utils/cn';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className,
  disabled,
  loading,
  ...props
}) {
  const baseStyles = 'inline-flex items-center justify-center rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

  const variants = {
    primary: 'bg-foundation-primary text-white hover:brightness-90 focus:ring-foundation-primary',
    secondary: 'bg-foundation-background text-foundation-text hover:bg-foundation-border focus:ring-foundation-active',
    outline: 'border border-foundation-border bg-foundation-surface text-foundation-text hover:bg-foundation-background focus:ring-foundation-active',
    danger: 'bg-foundation-danger text-white hover:brightness-90 focus:ring-foundation-danger',
    ghost: 'text-foundation-secondary hover:bg-foundation-background focus:ring-foundation-active',
  };

  const sizes = {
    sm: 'min-h-11 px-2.5 py-2 text-xs',
    md: 'min-h-12 px-5 py-2.5 text-base',
    lg: 'min-h-12 px-6 py-3 text-base',
  };

  return (
    <button
      className={cn(baseStyles, variants[variant], sizes[size], className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && (
        <svg
          className="animate-spin me-2 h-4 w-4 text-current"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v8H4z"
          />
        </svg>
      )}
      {children}
    </button>
  );
}
