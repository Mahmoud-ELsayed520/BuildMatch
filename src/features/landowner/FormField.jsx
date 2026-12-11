import React from 'react';

export function FormField({ id, label, error, children }) {
  return (
    <div>
      <div className={`rounded-lg border bg-white px-5 py-3 focus-within:ring-2 focus-within:ring-blue-900 ${error ? 'border-red-400' : 'border-slate-200'}`}>
        <label htmlFor={id} className="block text-xs text-slate-600">
          {label}
        </label>
        {children}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
