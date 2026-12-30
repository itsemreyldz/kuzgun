import { describe, expect, it } from 'vitest';
import { calculate, localAnswer, moneyAnswer, moneyQuery } from './answers';
import { HIDDEN, redact } from './redact';

describe('address bar answers', () => {
  it('does arithmetic without eval and leaves addresses alone', () => {
    expect(calculate('1250 * 1.18')).toBeCloseTo(1475);
    expect(calculate('(2+3)*4 - 10/4')).toBeCloseTo(17.5);
    expect(calculate('1,5*2')).toBe(3);
    expect(calculate('200*18%')).toBe(36);
    for (const not of ['192.168.1.1', '2026-12-07', 'a.com/b-c', '42', '1/0', '2+', '((1+2)', 'alert(1)', '-5'.repeat(1)]) {
      expect(calculate(not), not).toBeNull();
    }
    expect(calculate('('.repeat(5000) + '1+1')).toBeNull();
  });

  it('converts units and colours', () => {
    expect(localAnswer('250 km mil')?.text).toBe('250 km = 155,3428 mil');
    expect(localAnswer('100 c kaç f')?.copy).toBe('212');
    expect(localAnswer('2 GB mb')?.copy).toBe('2.048');
    expect(localAnswer('#00ffb4')?.copy).toBe('rgb(0, 255, 180)');
    expect(localAnswer('250 km kg')).toBeNull();
    expect(localAnswer('en iyi 5 film')).toBeNull();
  });

  it('answers money questions from the given rates only', () => {
    const query = moneyQuery('450 USD kaç TL')!;
    expect(query).toEqual({ amount: 450, from: 'USD', to: 'TRY' });
    expect(moneyQuery('50 dolar euro')).toEqual({ amount: 50, from: 'USD', to: 'EUR' });
    expect(moneyQuery('250 km mil')).toBeNull();
    const answer = moneyAnswer(query, { date: '12/04/2026', lira_per: { TRY: 1, USD: 40 } });
    expect(answer?.text).toBe('450 USD = 18.000 TRY');
    expect(answer?.note).toContain('12/04/2026');
    expect(moneyAnswer(moneyQuery('1 gbp tl')!, { date: '', lira_per: { TRY: 1 } })).toBeNull();
  });
});

describe('redaction', () => {
  it('hides contact details, account numbers and keys', () => {
    const input = [
      'ali.veli@example.com',
      'TR33 0006 1005 1978 6457 8413 26',
      '4111 1111 1111 1111',
      '+90 532 123 45 67',
      '0532 123 45 67',
      '10000000146',
      'sk-abcdefghijklmnop1234',
      'ghp_abcdefghijklmnopqrstuvwxyz0123',
    ].join('\n');
    const out = redact(input);
    expect(out.text.split('\n')).toEqual(Array(8).fill(HIDDEN));
    expect(out.count).toBe(8);
  });

  it('keeps ordinary numbers', () => {
    const plain = 'Sipariş 12345678901, 2026 yılında 1.250,50 TL; sürüm 4111 1111 1111 1112.';
    expect(redact(plain)).toEqual({ text: plain, count: 0 });
  });
});

it('reads the ways a conversion is written', () => {
  const said = (text: string) => localAnswer(text)?.text;
  expect(said('5 km → m')).toBe('5 km = 5.000 m');
  expect(said('5km -> m')).toBe('5 km = 5.000 m');
  expect(said('5 km to m')).toBe('5 km = 5.000 m');
  expect(said('2 dönüm m2')).toBe('2 dönüm = 2.000 m²');
  expect(said('12,5 × 4')).toBe('= 50');
  expect(said('5 kmm')).toBeUndefined();
  expect(moneyQuery('100 EUR → TRY')).toEqual({ amount: 100, from: 'EUR', to: 'TRY' });
});
