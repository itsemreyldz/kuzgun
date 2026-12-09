import { describe, expect, it } from 'vitest';
import { BOOST_STEP, MAX_VOLUME, clampVolume } from './volume';

describe('the loudness of a tab', () => {
  it('goes from silent to three times what the page asks for, in whole percents', () => {
    expect(MAX_VOLUME).toBe(300);
    expect(clampVolume(300)).toBe(300);
    expect(clampVolume(301)).toBe(300);
    expect(clampVolume(5000)).toBe(300);
    expect(clampVolume(-4)).toBe(0);
    expect(clampVolume(12.6)).toBe(13);
  });

  it('is never a broken number', () => {
    expect(clampVolume(Number.NaN)).toBe(100);
    expect(clampVolume(Number.POSITIVE_INFINITY)).toBe(100);
  });

  it('moves in steps that reach 100 and 300 exactly', () => {
    expect(100 % BOOST_STEP).toBe(0);
    expect(MAX_VOLUME % BOOST_STEP).toBe(0);
  });
});
