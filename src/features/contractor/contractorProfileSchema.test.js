import { describe, it, expect } from 'vitest';
import { contractorProfileSchema } from './contractorProfileSchema';

const valid = {
  business_name: 'شركة الأهرام للمقاولات',
  bio: '',
  years_of_experience: '12',
  specializations: ['concrete_skeleton'],
};

describe('contractorProfileSchema', () => {
  it('accepts valid data and converts years to a number', () => {
    const result = contractorProfileSchema.safeParse(valid);
    expect(result.success).toBe(true);
    expect(result.data.years_of_experience).toBe(12);
  });

  it('rejects a too-short business name', () => {
    expect(contractorProfileSchema.safeParse({ ...valid, business_name: 'أ' }).success).toBe(false);
  });

  it('rejects negative or decimal years of experience', () => {
    expect(contractorProfileSchema.safeParse({ ...valid, years_of_experience: -1 }).success).toBe(false);
    expect(contractorProfileSchema.safeParse({ ...valid, years_of_experience: 2.5 }).success).toBe(false);
  });

  it('requires at least one valid specialization', () => {
    expect(contractorProfileSchema.safeParse({ ...valid, specializations: [] }).success).toBe(false);
    expect(contractorProfileSchema.safeParse({ ...valid, specializations: ['not_a_category'] }).success).toBe(false);
  });
});
