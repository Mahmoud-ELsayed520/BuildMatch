import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { EGYPT_CITIES_BY_GOVERNORATE, normalizeArabic } from './egyptCities';

const NO_CITIES = [];

/**
 * BM-016: pick one or more cities (grouped by governorate, with search) for the discovery filter.
 * `selected` is an array of city names; `extraCities` are cities typed by landowners that are not in the list.
 */
export function CityMultiSelect({ selected, onChange, extraCities = NO_CITIES }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    searchRef.current?.focus();
    const closeOnOutsideClick = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const groups = useMemo(() => {
    const all = extraCities.length > 0
      ? [...EGYPT_CITIES_BY_GOVERNORATE, { governorate: 'مدن أخرى', cities: extraCities }]
      : EGYPT_CITIES_BY_GOVERNORATE;
    const search = normalizeArabic(query);
    if (!search) return all;
    return all
      .map((group) => ({ ...group, cities: group.cities.filter((city) => normalizeArabic(city).includes(search)) }))
      .filter((group) => group.cities.length > 0);
  }, [extraCities, query]);

  const toggleCity = (city) => {
    onChange(selected.includes(city) ? selected.filter((item) => item !== city) : [...selected, city]);
  };

  let triggerLabel = 'كل المدن';
  if (selected.length === 1) triggerLabel = selected[0];
  if (selected.length > 1) triggerLabel = `${selected.length} مدن محددة`;

  return (
    <div ref={rootRef} className="relative">
      <span id="city-filter-label" className="block text-sm font-medium text-gray-700 mb-1">المدينة</span>
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-labelledby="city-filter-label"
        onClick={() => setOpen((current) => !current)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
      >
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown className="w-4 h-4 shrink-0 text-gray-400" />
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-full min-w-[16rem] rounded-lg border border-gray-200 bg-white shadow-lg">
          <div className="p-2 border-b border-gray-100">
            <input
              ref={searchRef}
              type="search"
              aria-label="ابحث عن مدينة"
              placeholder="ابحث عن مدينة"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          <div role="group" aria-label="المدن" className="max-h-64 overflow-y-auto p-2">
            {groups.length === 0 ? (
              <p className="px-2 py-3 text-sm text-gray-500">لا توجد مدينة بهذا الاسم.</p>
            ) : (
              groups.map((group) => (
                <div key={group.governorate} className="mb-2">
                  <div className="px-1 mb-1 text-xs font-semibold text-gray-400">{group.governorate}</div>
                  {group.cities.map((city) => (
                    <label
                      key={`${group.governorate}-${city}`}
                      className="flex items-center gap-2 px-2 py-1 rounded text-sm text-gray-700 hover:bg-gray-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(city)}
                        onChange={() => toggleCity(city)}
                        className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                      />
                      {city}
                    </label>
                  ))}
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between p-2 border-t border-gray-100">
            <button
              type="button"
              disabled={selected.length === 0}
              onClick={() => onChange([])}
              className="text-xs text-gray-600 hover:text-gray-900 disabled:opacity-40"
            >
              مسح التحديد
            </button>
            <button type="button" onClick={() => setOpen(false)} className="text-xs font-semibold text-brand-700">تم</button>
          </div>
        </div>
      )}
    </div>
  );
}
