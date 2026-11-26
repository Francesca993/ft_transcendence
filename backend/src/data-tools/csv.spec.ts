import { CsvError, escapeFormula, parseCsv, unescapeFormula, writeCsv } from './csv.js';

describe('csv', () => {
  it('reads quoted commas, quotes and line breaks, with either line ending and a byte order mark', () => {
    const text = '﻿a,b\r\n"one, two","say ""hi"""\n"first\nsecond",\r\n';

    expect(parseCsv(text)).toEqual([
      ['a', 'b'],
      ['one, two', 'say "hi"'],
      ['first\nsecond', ''],
    ]);
  });

  it('skips blank lines and does not need a final line ending', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it.each(['a,"open', 'a,"closed" then more'])('refuses the malformed text %j', (text) => {
    expect(() => parseCsv(text)).toThrow(CsvError);
  });

  it('writes what it can read back unchanged', () => {
    const rows = [
      ['plain', 'with, comma', 'with "quotes"'],
      ['two\nlines', ' padded ', ''],
      ['\r\n', 'è ✓', 'a"b'],
    ];

    expect(parseCsv(writeCsv(rows))).toEqual(rows);
  });

  it.each(['=1+1', '+39', '-item', '@home', '\ttab', "'=kept", "''-kept"])('escapes %j and gives it back unchanged', (value) => {
    const escaped = escapeFormula(value);

    expect(escaped.startsWith("'")).toBe(true);
    expect(unescapeFormula(escaped)).toBe(value);
  });

  it.each(['', 'plain', "'quoted'", 'a=b'])('leaves %j as it is', (value) => {
    expect(escapeFormula(value)).toBe(value);
    expect(unescapeFormula(value)).toBe(value);
  });
});
