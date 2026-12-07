import { describe, expect, it } from 'vitest';
import { clampCenter, pickSegment, ringPositions } from './radial';
import { DUCK_SEARCH, GOOGLE_SEARCH, hostOf, isSearchUrl, normalizeInput, searchBase, titleFor } from './url';
import { MIN_PASSWORD_LENGTH, passwordStrength } from './password';
import { contrastRatio, isHexColor, PRESETS, readableOn } from './color';
import { toCmdError } from './bridge';

describe('radial geometry', () => {
  it('places items clockwise from 12 o’clock', () => {
    expect(ringPositions(4, 100)).toEqual([
      { x: 0, y: -100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
      { x: -100, y: 0 },
    ]);
    expect(ringPositions(0, 100)).toEqual([]);
  });

  it('picks the segment under the pointer and cancels in the dead zone', () => {
    expect(pickSegment(0, -50, 4, 20)).toBe(0);
    expect(pickSegment(50, 0, 4, 20)).toBe(1);
    expect(pickSegment(0, 50, 4, 20)).toBe(2);
    expect(pickSegment(-50, 0, 4, 20)).toBe(3);
    expect(pickSegment(-1, -60, 4, 20)).toBe(0); // just left of 12 o'clock wraps correctly
    expect(pickSegment(5, 5, 4, 20)).toBe(-1);
    expect(pickSegment(10, 10, 0, 0)).toBe(-1);
  });

  it('keeps the ring inside the viewport', () => {
    expect(clampCenter({ x: 5, y: 5 }, 100, 10, 800, 600)).toEqual({ x: 110, y: 110 });
    expect(clampCenter({ x: 790, y: 590 }, 100, 10, 800, 600)).toEqual({ x: 690, y: 490 });
    expect(clampCenter({ x: 400, y: 300 }, 100, 10, 800, 600)).toEqual({ x: 400, y: 300 });
    // viewport smaller than the ring: still returns something finite
    expect(Number.isFinite(clampCenter({ x: 0, y: 0 }, 100, 10, 50, 50).x)).toBe(true);
  });
});

describe('address bar input', () => {
  it('turns domains and URLs into http(s) URLs', () => {
    expect(normalizeInput('kuzgun.com')).toBe('https://kuzgun.com/');
    expect(normalizeInput('  example.com/path?x=1 ')).toBe('https://example.com/path?x=1');
    expect(normalizeInput('kuzgun.com:8080')).toBe('https://kuzgun.com:8080/');
    expect(normalizeInput('https://a.b/x?y=1')).toBe('https://a.b/x?y=1');
    expect(normalizeInput('localhost:3000')).toBe('http://localhost:3000/');
    expect(normalizeInput('192.168.1.1')).toBe('http://192.168.1.1/');
  });

  it('searches for everything else and never navigates to other schemes', () => {
    expect(normalizeInput('hello world')).toBe(GOOGLE_SEARCH + 'hello%20world');
    expect(normalizeInput('foo')).toBe(GOOGLE_SEARCH + 'foo');
    for (const evil of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<b>x</b>', 'mailto:a@b.co']) {
      expect(normalizeInput(evil)).toBe(GOOGLE_SEARCH + encodeURIComponent(evil));
    }
    expect(normalizeInput('')).toBeNull();
    expect(normalizeInput('   ')).toBeNull();
    expect(normalizeInput('http://')).toBeNull();
  });

  it('uses DuckDuckGo when KUZGUN Search is switched off', () => {
    expect(normalizeInput('a b', searchBase(false))).toBe(DUCK_SEARCH + 'a%20b');
    expect(searchBase(true)).toBe(GOOGLE_SEARCH);
    expect(isSearchUrl(DUCK_SEARCH + 'x')).toBe(true);
    expect(isSearchUrl('https://example.com/')).toBe(false);
  });

  it('extracts hosts and titles', () => {
    expect(hostOf('https://www.kuzgun.com/a')).toBe('www.kuzgun.com');
    expect(hostOf('nonsense')).toBe('');
    expect(titleFor('https://www.kuzgun.com/a')).toBe('kuzgun.com');
    expect(titleFor('nonsense')).toBe('nonsense');
  });
});

describe('password strength', () => {
  it('rejects short, repetitive and common passwords', () => {
    expect(passwordStrength('short1!').hint).toBe('too_short');
    expect(passwordStrength('a'.repeat(MIN_PASSWORD_LENGTH + 5)).hint).toBe('repetitive');
    expect(passwordStrength('abcabcabcabc').hint).toBe('repetitive');
    expect(passwordStrength('password1234').hint).toBe('common');
    expect(passwordStrength('short1!').ok).toBe(false);
  });

  it('accepts and ranks real passphrases', () => {
    const phrase = passwordStrength('correct horse battery staple');
    expect(phrase.ok).toBe(true);
    expect(phrase.score).toBe(4);
    const mid = passwordStrength('Tr0ub4dor&3xyz');
    expect(mid.ok).toBe(true);
    expect(mid.score).toBeGreaterThanOrEqual(3);
    expect(passwordStrength('abcdefghij').ok).toBe(false); // lowercase-only 10 chars is weak
  });

  it('counts unicode characters, not UTF-16 units', () => {
    expect(passwordStrength('🔥'.repeat(5)).hint).toBe('too_short');
  });
});

describe('colour helpers', () => {
  it('computes WCAG contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 0);
    expect(contrastRatio('#123456', '#123456')).toBeCloseTo(1, 5);
    for (const p of PRESETS) expect(contrastRatio(p.accent, '#09090B')).toBeGreaterThanOrEqual(4.5);
  });

  it('validates hex and picks readable text', () => {
    expect(isHexColor('#00FFB4')).toBe(true);
    for (const bad of ['00FFB4', '#00FFB', '#GGGGGG', '', 'red']) expect(isHexColor(bad)).toBe(false);
    expect(readableOn('#00FFB4')).toBe('#000000');
    expect(readableOn('#101010')).toBe('#ffffff');
  });
});

describe('bridge error normalisation', () => {
  it('keeps structured errors and wraps the rest', () => {
    expect(toCmdError({ code: 'wrong_password', message: 'x' })).toEqual({ code: 'wrong_password', message: 'x' });
    expect(toCmdError('boom')).toEqual({ code: 'internal', message: 'boom' });
    expect(toCmdError(undefined).code).toBe('internal');
    expect(toCmdError(new Error('e')).code).toBe('internal');
  });
});
