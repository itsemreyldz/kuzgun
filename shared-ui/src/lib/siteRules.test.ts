import { describe, expect, it } from 'vitest';
import { fits, hostFrom, ruleFor } from './siteRules';
import type { SiteRule } from './types';

const rule = (host: string, subdomains: boolean, space: string, over: Partial<SiteRule> = {}): SiteRule => ({ host, subdomains, space, container: '', exempt: false, ...over });

describe('site rules', () => {
  // The same cases as core-vault/src/site_rules/tests.rs.
  it('prefers the most exact rule, and an exemption stops the wider one', () => {
    const rules = [rule('example.com', true, 'work'), rule('mail.example.com', false, 'school'), rule('status.example.com', false, '', { exempt: true }), rule('exact.org', false, 'game')];
    const space = (url: string) => ruleFor(rules, url)?.space;
    expect(space('https://example.com/a?b=1')).toBe('work');
    expect(space('https://www.example.com/')).toBe('work');
    expect(space('https://a.b.example.com/')).toBe('work');
    expect(space('https://mail.example.com/')).toBe('school');
    expect(space('https://x.mail.example.com/')).toBe('work');
    expect(space('https://status.example.com/')).toBeUndefined();
    expect(space('https://exact.org/')).toBe('game');
    for (const other of ['https://sub.exact.org/', 'https://notexample.com/', 'https://example.com.evil.net/', 'https://evil.net/?u=example.com', 'file:///example.com', 'example.com']) {
      expect(space(other), other).toBeUndefined();
    }
  });

  it('asks only for what the rule names', () => {
    expect(fits(rule('a.com', false, 'work'), 'work', 'ws-work')).toBe(true);
    expect(fits(rule('a.com', false, 'work'), 'daily', '')).toBe(false);
    expect(fits(rule('a.com', false, '', { container: 'personal' }), 'game', 'personal')).toBe(true);
    expect(fits(rule('a.com', false, 'work', { container: 'personal' }), 'work', '')).toBe(false);
  });

  it('reads a host out of what was typed', () => {
    expect(hostFrom(' https://www.Example.com/a?b ')).toBe('example.com');
    expect(hostFrom('mail.example.com')).toBe('mail.example.com');
    for (const bad of ['', 'banka', 'iki kelime.com', 'http://']) expect(hostFrom(bad), bad).toBe('');
  });
});
