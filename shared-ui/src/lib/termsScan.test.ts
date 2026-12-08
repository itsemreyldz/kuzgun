import { describe, expect, it } from 'vitest';
import { scanTerms } from './termsScan';

describe('terms check without a model', () => {
  it('quotes the sentences about sharing, renewal and fees', () => {
    const report = scanTerms(
      'Hoş geldiniz. Bilgileriniz iş ortaklarımızla paylaşılabilir. Üyelik her ay otomatik olarak yenilenir.\nİPTAL EDİLEN siparişte işlem ücreti kesilir.',
    ).split('\n\n');
    expect(report[0]).toContain('anahtar sözcük taraması');
    expect(report[1]).toBe('Veri paylaşımı: “Bilgileriniz iş ortaklarımızla paylaşılabilir.”');
    expect(report[2]).toBe('Otomatik yenileme ve iptal: “Üyelik her ay otomatik olarak yenilenir.”');
    expect(report[3]).toBe('Ek veya gizli ücret: “İPTAL EDİLEN siparişte işlem ücreti kesilir.”');
  });

  it('says so when a topic is not in the text, and reads other languages', () => {
    const report = scanTerms('We may share your data with advertisers. Das Abo verlängert sich um ein Jahr.');
    expect(report).toContain('Veri paylaşımı: “We may share your data');
    expect(report).toContain('Otomatik yenileme ve iptal: “Das Abo verlängert sich');
    expect(report).toContain('Ek veya gizli ücret: Metinde bulunamadı');
  });
});
