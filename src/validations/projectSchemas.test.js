import { describe, expect, it } from 'vitest';
import { projectSchema } from './projectSchemas';

const validProject = {
  title: 'مشروع فيلا سكنية',
  description: 'مشروع سكني متكامل يتضمن أعمال البناء والتشطيبات',
  city: 'القاهرة',
  land_area_sqm: 400,
  floors_count: 2,
  construction_type: 'concrete_skeleton',
};

describe('projectSchema estimated_budget', () => {
  it('normalizes empty and whitespace-only budget to null', () => {
    expect(projectSchema.parse({ ...validProject, estimated_budget: '' }).estimated_budget).toBeNull();
    expect(projectSchema.parse({ ...validProject, estimated_budget: '   ' }).estimated_budget).toBeNull();
  });

  it('accepts positive numeric budgets', () => {
    expect(projectSchema.parse({ ...validProject, estimated_budget: '250000' }).estimated_budget).toBe(250000);
  });

  it('rejects negative, zero, and malformed budgets', () => {
    expect(projectSchema.safeParse({ ...validProject, estimated_budget: '-1' }).success).toBe(false);
    expect(projectSchema.safeParse({ ...validProject, estimated_budget: '0' }).success).toBe(false);
    expect(projectSchema.safeParse({ ...validProject, estimated_budget: 'not-a-number' }).success).toBe(false);
  });
});
