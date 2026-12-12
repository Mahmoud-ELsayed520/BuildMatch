import React from 'react';

export function PageHeader({ title, description, action }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="text-[32px] leading-[52px] font-bold text-foundation-text tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-base leading-[26px] text-foundation-secondary">{description}</p>}
      </div>
      {action && <div className="flex items-center gap-3">{action}</div>}
    </div>
  );
}
