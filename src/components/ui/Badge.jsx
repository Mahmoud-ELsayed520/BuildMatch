import React from 'react';
import { cn } from '../../utils/cn';

export function Badge({ children, variant = 'default', className }) {
  const variants = {
    default: 'bg-foundation-background text-foundation-secondary',
    success: 'border border-foundation-success-tint bg-foundation-success-tint text-foundation-success-text',
    warning: 'border border-foundation-review-tint bg-foundation-review-tint text-foundation-review-text',
    danger: 'border border-foundation-danger-tint bg-foundation-danger-tint text-foundation-danger',
    brand: 'border border-foundation-active-tint bg-foundation-active-tint text-foundation-primary',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-lg px-3 py-1 text-xs font-medium',
        variants[variant],
        className
      )}
    >
      {children}
    </span>
  );
}
