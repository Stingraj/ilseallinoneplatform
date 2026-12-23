/** RFC 4180 CSV: quoted fields, doubled quotes, line breaks inside quotes, and the separators spreadsheets really use. */
export function parseCsv(text: string, limit = 50_000): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const firstLine = input.slice(0, input.search(/\r?\n|$/));
  const separator = [',', ';', '\t'].map((s) => [s, firstLine.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => { row.push(field); field = ''; if (row.some((cell) => cell.trim() !== '')) rows.push(row); row = []; };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (input[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === separator) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && input[i + 1] === '\n') i++; endRow(); if (rows.length > limit) return rows; }
    else field += c;
  }
  endRow();
  return rows;
}

/** Values that a spreadsheet would run as a formula are prefixed, so an exported contact cannot attack whoever opens the file. */
const cell = (value: unknown) => {
  let text = value === null || value === undefined ? '' : Array.isArray(value) ? value.join(', ') : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?\d+([.,]\d+)?$/.test(text) && !/^\+\d[\d ()-]+$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const toCsv = (rows: unknown[][]) => `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;

const GUESSES: [RegExp, string][] = [
  [/^e-?mail([ _-]?address)?$|^epost$/i, 'email'], [/^(first|given|for)[ _-]?name$|^fname$|^fornavn$|^vorname$|^pr[ée]nom$/i, 'first_name'], [/^(last|family)[ _-]?name$|^lname$|^surname$|^etternavn$|^nachname$/i, 'last_name'],
  [/^(full[ _-]?)?name$|^navn$/i, 'full_name'], [/^(phone|mobile|tel|telefon|sms)([ _-]?(number|phone))?$/i, 'phone'], [/^(birthday|birthdate|date of birth|dob|bursdag)$/i, 'birthday'], [/^country([ _-]?code)?$|^cc$/i, 'country'], [/^city$|^town$/i, 'city'],
  [/^(language|locale)$/i, 'language'], [/^tags?$/i, 'tags'],
];
export const guessColumn = (header: string): string => GUESSES.find(([pattern]) => pattern.test(header.trim()))?.[1] ?? '';
