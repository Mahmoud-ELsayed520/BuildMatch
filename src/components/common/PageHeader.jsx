import React from 'react';

export function PageHeader({ title, description, action }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-6 mb-6 border-b border-gray-200 gap-4">
      <div>
        <h1 className="text-[32px] leading-[52px] font-bold text-foundation-text tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-base leading-[26px] text-foundation-secondary">{description}</p>}
      </div>
      {action && <div className="flex items-center gap-3">{action}</div>}
    </div>
  );
}
