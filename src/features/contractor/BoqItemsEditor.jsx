import React from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { Plus, Trash2 } from 'lucide-react';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { formatCurrency } from '../../utils/formatters';
import { BOQ_UNITS, calcBoqTotal, calcItemTotal, getEmptyBoqItem, MAX_BOQ_ITEMS } from './proposalBoq';

const selectClass = 'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500';

/** BM-017: editable BOQ (bill of quantities) table; the line totals and grand total are computed. */
export function BoqItemsEditor({ control, register, errors }) {
  const { fields, append, remove } = useFieldArray({ control, name: 'boq_items' });
  const items = useWatch({ control, name: 'boq_items' }) || [];
  const rootError = errors.boq_items?.message || errors.boq_items?.root?.message;

  return (
    <fieldset className="space-y-3">
      <legend className="block text-sm font-semibold text-gray-800 mb-1">جدول الكميات (BOQ)</legend>

      <ul aria-label="بنود جدول الكميات" className="space-y-3">
        {fields.map((field, index) => {
          const itemErrors = errors.boq_items?.[index];
          return (
            <li key={field.id} className="rounded-lg border border-gray-200 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-500">بند {index + 1}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`حذف البند ${index + 1}`}
                  disabled={fields.length === 1}
                  onClick={() => remove(index)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>

              <Input
                label="وصف البند"
                placeholder="مثال: صب قواعد خرسانة مسلحة"
                error={itemErrors?.item_description?.message}
                {...register(`boq_items.${index}.item_description`)}
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-start">
                <Input
                  label="الكمية"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  error={itemErrors?.quantity?.message}
                  {...register(`boq_items.${index}.quantity`)}
                />
                <div>
                  <label htmlFor={`boq-unit-${index}`} className="block text-sm font-medium text-gray-700 mb-1">الوحدة</label>
                  <select id={`boq-unit-${index}`} className={selectClass} {...register(`boq_items.${index}.unit`)}>
                    {BOQ_UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                  </select>
                  {itemErrors?.unit && <p className="mt-1 text-xs text-red-600 font-medium">{itemErrors.unit.message}</p>}
                </div>
                <Input
                  label="سعر الوحدة (ج.م)"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  error={itemErrors?.unit_price?.message}
                  {...register(`boq_items.${index}.unit_price`)}
                />
                <div>
                  <div className="block text-sm font-medium text-gray-700 mb-1">الإجمالي</div>
                  <div className="px-3 py-2 text-sm font-semibold text-gray-900 bg-gray-50 rounded-lg" aria-live="polite">
                    {formatCurrency(calcItemTotal(items[index]))}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {rootError && <p role="alert" className="text-xs text-red-600 font-medium">{rootError}</p>}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={fields.length >= MAX_BOQ_ITEMS}
          onClick={() => append(getEmptyBoqItem())}
        >
          <Plus className="w-4 h-4 ml-1" />
          إضافة بند
        </Button>
        <div className="text-sm text-gray-700">
          إجمالي العرض (يُحسب تلقائياً):{' '}
          <span className="font-bold text-brand-700">{formatCurrency(calcBoqTotal(items))}</span>
        </div>
      </div>
    </fieldset>
  );
}
