import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PackageDetailsModal } from './PackageDetailsModal';

describe('PackageDetailsModal', () => {
  it('offers project reporting to the contractor viewing a published package', () => {
    render(
      <PackageDetailsModal
        item={{
          id: 'package-1',
          title: 'أعمال الأساسات',
          category: 'masonry',
          description: 'وصف الحزمة',
          scope_of_work: 'نطاق العمل',
          status: 'open',
          project: {
            id: 'project-1',
            title: 'مشروع سكني',
            city: 'القاهرة',
          },
        }}
        isOpen
        onClose={() => {}}
        applyState="ready"
        onApply={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'الإبلاغ عن المشروع' })).toBeInTheDocument();
  });
});
