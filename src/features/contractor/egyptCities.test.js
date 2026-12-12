import { describe, it, expect } from 'vitest';
import { ALL_EGYPT_CITIES, EGYPT_CITIES_BY_GOVERNORATE, cityMatches, extractUnlistedCities, normalizeArabic } from './egyptCities';

describe('egyptCities', () => {
  it('covers all 27 governorates with no duplicate city names', () => {
    expect(EGYPT_CITIES_BY_GOVERNORATE).toHaveLength(27);
    expect(new Set(ALL_EGYPT_CITIES).size).toBe(ALL_EGYPT_CITIES.length);
  });

  it('normalizes Arabic spelling variants', () => {
    expect(normalizeArabic('الإسكندرية')).toBe(normalizeArabic('الاسكندريه'));
  });

  it('matches typed, English and sub-area names', () => {
    expect(cityMatches('Cairo', 'القاهرة')).toBe(true);
    expect(cityMatches('الاسكندريه', 'الإسكندرية')).toBe(true);
    expect(cityMatches('القاهرة الجديدة', 'القاهرة')).toBe(true);
    expect(cityMatches('الجيزة', 'القاهرة')).toBe(false);
  });

  it('does not match inside other words', () => {
    expect(cityMatches('القناطر الخيرية', 'قنا')).toBe(false);
  });

  it('lists cities that are not in the official list', () => {
    const items = [{ project: { city: 'القاهرة' } }, { project: { city: 'مدينة وهمية' } }];
    expect(extractUnlistedCities(items)).toEqual(['مدينة وهمية']);
  });
});
