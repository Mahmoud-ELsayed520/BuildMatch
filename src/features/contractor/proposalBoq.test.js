import { describe, it, expect } from 'vitest';
import {
  buildProposalPayload,
  calcBoqTotal,
  calcItemTotal,
  getDefaultProposalValues,
  getProposalErrorMessage,
  MAX_BOQ_QUANTITY,
  MAX_BOQ_UNIT_PRICE,
  MAX_PROPOSAL_TOTAL,
  SERVICE_UNAVAILABLE_CODE,
} from './proposalBoq';
import { proposalFormSchema } from './proposalFormSchema';

const validValues = () => ({
  ...getDefaultProposalValues(),
  proposed_duration_days: '60',
  scope_summary: 'تنفيذ أعمال الهيكل الخرساني كاملة بالعمالة والإشراف',
  payment_schedule_terms: '30% مقدم و70% على مراحل',
  boq_items: [
    { item_description: 'صب قواعد', quantity: '10', unit: 'م³', unit_price: '2500' },
    { item_description: 'حديد تسليح', quantity: '2.5', unit: 'طن', unit_price: '40000.5' },
  ],
});

describe('BOQ calculations', () => {
  it('calculates line and grand totals with 2-decimal rounding', () => {
    expect(calcItemTotal({ quantity: '10', unit_price: '2500' })).toBe(25000);
    expect(calcBoqTotal(validValues().boq_items)).toBe(125001.25);
    expect(calcBoqTotal([])).toBe(0);
  });
});

describe('proposalFormSchema', () => {
  it('accepts a complete proposal and converts numbers', () => {
    const result = proposalFormSchema.safeParse(validValues());
    expect(result.success).toBe(true);
    expect(result.data.boq_items[0].quantity).toBe(10);
    expect(result.data.proposed_duration_days).toBe(60);
  });

  it('requires at least one BOQ item', () => {
    expect(proposalFormSchema.safeParse({ ...validValues(), boq_items: [] }).success).toBe(false);
  });

  it('rejects empty, zero or negative amounts', () => {
    const bad = (patch) => ({ ...validValues(), boq_items: [{ item_description: 'بند', quantity: '1', unit: 'م²', unit_price: '5', ...patch }] });
    expect(proposalFormSchema.safeParse(bad({ unit_price: '' })).success).toBe(false);
    expect(proposalFormSchema.safeParse(bad({ quantity: '0' })).success).toBe(false);
    expect(proposalFormSchema.safeParse(bad({ unit_price: '-1' })).success).toBe(false);
  });

  it('rejects BOQ quantity or unit price precision the database would round', () => {
    const bad = (patch) => ({ ...validValues(), boq_items: [{ item_description: 'بند', quantity: '1', unit: 'م²', unit_price: '5', ...patch }] });
    expect(proposalFormSchema.safeParse(bad({ quantity: '1.005' })).success).toBe(false);
    expect(proposalFormSchema.safeParse(bad({ unit_price: '5.001' })).success).toBe(false);
  });

  it('uses the same inclusive quantity, price and total maxima as the database', () => {
    const withItems = (items) => ({ ...validValues(), boq_items: items.map((item) => ({
      item_description: 'Valid BOQ line', unit: 'item', ...item,
    })) });

    expect(proposalFormSchema.safeParse(withItems([{ quantity: 0.01, unit_price: 1 }])).success).toBe(true);
    expect(proposalFormSchema.safeParse(withItems([{ quantity: 1, unit_price: 0.01 }])).success).toBe(true);
    expect(proposalFormSchema.safeParse(withItems([{ quantity: MAX_BOQ_QUANTITY, unit_price: 1 }])).success).toBe(true);
    expect(proposalFormSchema.safeParse(withItems([{ quantity: MAX_BOQ_QUANTITY + 0.01, unit_price: 1 }])).success).toBe(false);
    expect(proposalFormSchema.safeParse(withItems([{ quantity: MAX_BOQ_QUANTITY + 0.001, unit_price: 1 }])).success).toBe(false);

    expect(proposalFormSchema.safeParse(withItems([{ quantity: 1, unit_price: MAX_BOQ_UNIT_PRICE }])).success).toBe(true);
    expect(proposalFormSchema.safeParse(withItems([{ quantity: 1, unit_price: MAX_BOQ_UNIT_PRICE + 0.01 }])).success).toBe(false);
    expect(proposalFormSchema.safeParse(withItems([{ quantity: 1, unit_price: MAX_BOQ_UNIT_PRICE + 0.001 }])).success).toBe(false);

    const maxTotal = [
      { quantity: MAX_BOQ_QUANTITY, unit_price: 10000 },
      { quantity: 1, unit_price: 9999 },
    ];
    expect(calcBoqTotal(maxTotal)).toBe(MAX_PROPOSAL_TOTAL);
    expect(proposalFormSchema.safeParse(withItems(maxTotal)).success).toBe(true);
    expect(proposalFormSchema.safeParse(withItems([
      { quantity: MAX_BOQ_QUANTITY, unit_price: 10000 },
      { quantity: 1, unit_price: 9999.01 },
    ])).success).toBe(false);
  });

  it('matches PostgreSQL half-cent rounding and rejects precision beyond cents', () => {
    expect(calcItemTotal({ quantity: 0.01, unit_price: 0.5 })).toBe(0.01);
    expect(proposalFormSchema.safeParse({
      ...validValues(),
      boq_items: [{ item_description: 'Small line', quantity: '0.01', unit: 'item', unit_price: '0.5' }],
    }).success).toBe(true);
    expect(proposalFormSchema.safeParse({
      ...validValues(),
      boq_items: [{ item_description: 'Precise line', quantity: '1', unit: 'item', unit_price: '0.005' }],
    }).success).toBe(false);
  });

  it('matches PostgreSQL numeric precision for tiny excess digits and trailing zeros', () => {
    const withItemPrice = (unit_price) => ({
      ...validValues(),
      boq_items: [{ item_description: 'Precision boundary', quantity: '1.00', unit: 'item', unit_price }],
    });

    expect(proposalFormSchema.safeParse(withItemPrice('1.23')).success).toBe(true);
    expect(proposalFormSchema.safeParse(withItemPrice('1.2300')).success).toBe(true);
    expect(proposalFormSchema.safeParse(withItemPrice('1.00000000005')).success).toBe(false);
    expect(proposalFormSchema.safeParse(withItemPrice('1.001')).success).toBe(false);
  });

  it('rejects a proposal whose BOQ total is zero', () => {
    const values = { ...validValues(), boq_items: [{ item_description: 'بند مجاني', quantity: '1', unit: 'م²', unit_price: '0' }] };
    expect(proposalFormSchema.safeParse(values).success).toBe(false);
  });

  it('rejects a non-integer or empty duration and short texts', () => {
    expect(proposalFormSchema.safeParse({ ...validValues(), proposed_duration_days: '' }).success).toBe(false);
    expect(proposalFormSchema.safeParse({ ...validValues(), proposed_duration_days: '2.5' }).success).toBe(false);
    expect(proposalFormSchema.safeParse({ ...validValues(), scope_summary: 'قصير' }).success).toBe(false);
  });
});

describe('buildProposalPayload', () => {
  it('derives the total from the BOQ and nulls empty optional fields', () => {
    const parsed = proposalFormSchema.parse(validValues());
    const { proposal, items } = buildProposalPayload(parsed);
    expect(proposal.total_price).toBe(125001.25);
    expect(proposal.included_materials).toBeNull();
    expect(proposal.notes).toBeNull();
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ quantity: 10, unit_price: 2500, total_price: 25000 });
  });
});

describe('getProposalErrorMessage', () => {
  it('words known database errors for proposals', () => {
    expect(getProposalErrorMessage({ code: '23505' })).toContain('عرض قائم');
    expect(getProposalErrorMessage({ code: '42501' })).toContain('موثق');
    expect(getProposalErrorMessage({ code: SERVICE_UNAVAILABLE_CODE })).toContain('قائد المشروع');
    expect(getProposalErrorMessage({ code: 'PGRST202' })).toContain('قائد المشروع');
  });
});
