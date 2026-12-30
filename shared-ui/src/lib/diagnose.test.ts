import { describe, expect, it } from 'vitest';
import { diagnose, hasOwnRules, noRules, type Known } from './diagnose';
import type { TabError } from './types';

const know = (code: TabError['code'] | null, over: Partial<Known> = {}): Known => ({
  tab: { url: 'https://shop.example/', error: code ? { code, url: 'https://shop.example/' } : null },
  online: true,
  blocked: 0,
  guarded: true,
  refused: [],
  ...over,
});
const verdicts = (k: Known) => Object.fromEntries(diagnose(k).map((f) => [f.area, f.verdict]));

describe('why a page did not open', () => {
  it('names one area as the cause, and only when it is known', () => {
    const wanted: [TabError['code'], string][] = [
      ['dns', 'connection'],
      ['connect', 'connection'],
      ['timeout', 'connection'],
      ['offline', 'connection'],
      ['tunnel', 'connection'],
      ['insecure', 'connection'],
      ['certificate', 'certificate'],
      ['focus', 'permission'],
      ['lookalike', 'permission'],
      ['blocked', 'filter'],
      ['engine', 'engine'],
      ['crashed', 'engine'],
      ['frozen', 'engine'],
    ];
    for (const [code, area] of wanted) {
      const causes = diagnose(know(code)).filter((f) => f.verdict === 'cause').map((f) => f.area);
      expect(causes, code).toEqual([area]);
    }
  });

  it('says that nothing certain was found, and never vouches for the engine', () => {
    expect(verdicts(know(null))).toEqual({ connection: 'fine', certificate: 'fine', permission: 'fine', filter: 'fine', engine: 'unknown' });
    expect(verdicts(know(null, { blocked: 3, refused: ['camera'] }))).toMatchObject({ permission: 'maybe', filter: 'maybe' });
    // What was blocked while the Shield was on is no reason once it is off here.
    expect(verdicts(know(null, { blocked: 3, guarded: false })).filter).toBe('fine');
  });

  it('claims nothing about a certificate that was never seen', () => {
    expect(verdicts(know('dns')).certificate).toBe('unknown');
    expect(verdicts(know('blocked'))).toMatchObject({ connection: 'unknown', certificate: 'unknown' });
  });

  it('knows a site the user changed from one left alone', () => {
    const plain = { host: 'a.example', hidden: [], font_scale: 0, font: '' as const, video_speed: 0, video_quality: '', volume_wheel: false, focus: false, dark: false, css: '', js: '' };
    expect(hasOwnRules(plain)).toBe(false);
    const changed = { ...plain, hidden: ['.x'], dark: true };
    expect(hasOwnRules(changed)).toBe(true);
    expect(noRules(changed)).toEqual(plain);
  });
});
