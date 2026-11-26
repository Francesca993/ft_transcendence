export class CsvError extends Error {}

export function parseCsv(input: string): string[][] {
  const text = input.startsWith('﻿') ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    const next = text[index + 1];
    if (quoted) {
      if (char !== '"') {
        field += char;
      } else if (next === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = false;
        if (next !== undefined && next !== ',' && next !== '\r' && next !== '\n') {
          throw new CsvError('a closing quote is followed by more text');
        }
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      endField();
    } else if (char === '\n') {
      endRow();
    } else if (char === '\r' && next === '\n') {
      endRow();
      index += 1;
    } else {
      field += char;
    }
  }

  if (quoted) throw new CsvError('a quoted field is never closed');
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

const quote = (value: string) => (/[",\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

export const writeCsv = (rows: string[][]) => rows.map((row) => `${row.map(quote).join(',')}\r\n`).join('');

export const escapeFormula = (value: string) => (/^'*[=+\-@\t\r]/.test(value) ? `'${value}` : value);

export const unescapeFormula = (value: string) => (/^'+[=+\-@\t\r]/.test(value) ? value.slice(1) : value);
