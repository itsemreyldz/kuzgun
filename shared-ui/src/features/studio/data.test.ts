import { describe, expect, it } from 'vitest';
import { jsonTable, markdownTables, numberColumns, numeric, parseCsv, toCsv, toJson } from './data';

describe('tables from files', () => {
  it('reads CSV with quotes, semicolons and line breaks in cells', () => {
    expect(parseCsv('﻿ad;not\r\n"Çay; demlik";"iki\nsatır ""tırnak"""\r\n')).toEqual([
      ['ad', 'not'],
      ['Çay; demlik', 'iki\nsatır "tırnak"'],
    ]);
    expect(parseCsv('a,b\n1,')).toEqual([['a', 'b'], ['1', '']]);
  });

  it('turns JSON lists into columns, also when wrapped', () => {
    const rows = [['ad', 'fiyat', 'ek'], ['Çay', '90', ''], ['Kahve', '', '{"g":250}']];
    const data = [{ ad: 'Çay', fiyat: 90 }, { ad: 'Kahve', ek: { g: 250 } }];
    expect(jsonTable(data)).toEqual(rows);
    expect(jsonTable({ toplam: 2, items: data })).toEqual(rows);
    expect(jsonTable({ a: 1 })).toEqual([['key', 'value'], ['a', '1']]);
    expect(jsonTable([1, 2])).toEqual([['#', 'value'], ['0', '1'], ['1', '2']]);
  });

  it('finds the tables of a Markdown file under their headings', () => {
    const text = '# Rapor\nyazı\n## Fiyatlar\n| ad | fiyat |\n|:---|---:|\n| Çay \\| demlik | 90 |\n\nson';
    expect(markdownTables(text)).toEqual([{ name: 'Fiyatlar', rows: [['ad', 'fiyat'], ['Çay | demlik', '90']] }]);
    expect(markdownTables('yalnız yazı')).toEqual([]);
  });

  it('knows numbers as they are written, and which columns hold them', () => {
    expect(['1.299,90 TL', '1,299.90', '%12', '1.250.000', '-3.5', '12 elma', ''].map(numeric)).toEqual([1299.9, 1299.9, 12, 1250000, -3.5, null, null]);
    expect(numberColumns([['ad', 'adet', 'boş'], ['a', '2', ''], ['b', '', '']])).toEqual([1]);
  });

  it('writes CSV that a spreadsheet will not run, and JSON by column name', () => {
    expect(toCsv([['a', 'b'], ['=1+1', '-5'], ['x,y', '@cmd']])).toBe("a,b\r\n'=1+1,-5\r\n\"x,y\",'@cmd");
    expect(JSON.parse(toJson([['ad', ''], ['Çay', '2']]))).toEqual([{ ad: 'Çay', 'column 2': '2' }]);
  });
});
