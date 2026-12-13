import { describe, expect, it } from 'vitest';
import { computeNumberFieldMinCh } from '../src/components/ui/NumberField';

describe('NumberField sizing helper', () => {
  it('enforces a minimum floor of 4ch', () => {
    expect(computeNumberFieldMinCh(0, 9, 0)).toBeGreaterThanOrEqual(4);
  });

  it('expands min-width to fit negative values, decimals, and units', () => {
    expect(computeNumberFieldMinCh(0.5, 5.0, 1, 'x')).toBeGreaterThanOrEqual(7);
    expect(computeNumberFieldMinCh(-999, 0, 0, 'pts')).toBeGreaterThanOrEqual(10);
    expect(computeNumberFieldMinCh(0, 9999, 0)).toBeGreaterThanOrEqual(6);
  });
});
