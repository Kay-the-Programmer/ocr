/**
 * Turning what is written in a stock book into values.
 *
 * Text that cannot be read is handed back as it was, never replaced with a
 * guess or a zero: validation then shows it to the user. `unclear` marks a
 * value that was changed on the way (a letter read as a digit) or could be
 * read two ways.
 */
export interface Read {
  value: string;
  unclear: boolean;
  /** "24 bottles" in a quantity column. */
  unit?: string;
}

const BLANK = /^[\s\-–—_.*"'’/\\|]*$|^(nil|n\/?a|none|null)$/i;
const CURRENCY = /^(zmw|zmk|kwacha|zk|k|usd|us\$|\$|£|€|₦|r|ksh|ugx|tzs|mwk)[.\s]*(?=[\d(OolISB])/i;
const LOOKALIKE: Record<string, string> = { O: '0', o: '0', l: '1', I: '1', '|': '1', S: '5', B: '8' };

export function readNumber(raw: string): Read {
  const original = raw.trim();
  if (BLANK.test(original)) return { value: '', unclear: false };

  let text = original.replace(CURRENCY, '').replace(/\s*\/[=\-]$/, '').replace(/\s*(zmw|kwacha)$/i, '').trim();
  let unit: string | undefined;
  const withUnit = /^([\d.,\s]*\d)\s*([a-z]{2,})\.?$/i.exec(text);
  if (withUnit) {
    text = withUnit[1];
    unit = withUnit[2].toLowerCase();
  }

  let unclear = false;
  if (/\d/.test(text) && /[OolIS|B]/.test(text) && /^[-\d.,\sOolIS|B]+$/.test(text)) {
    text = text.replace(/[OolIS|B]/g, (c) => LOOKALIKE[c]);
    unclear = true;
  }

  const negative = /^-|^\(.*\)$/.test(text);
  text = text.replace(/^-\s*|^\(|\)$/g, '');
  if (/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(text)) text = text.replace(/ /g, '');
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(text)) return { value: original, unclear: true };

  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    // Whichever comes last is the decimal point.
    text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (comma >= 0) {
    if (/^\d{1,3}(,\d{3})+$/.test(text)) text = text.replace(/,/g, '');
    else if (/^\d*,\d{1,2}$/.test(text)) {
      text = text.replace(',', '.');
      unclear = true;
    } else return { value: original, unclear: true };
  } else if (/^\d{1,3}(\.\d{3}){2,}$/.test(text)) {
    text = text.replace(/\./g, '');
  } else if (/^[1-9]\d{0,2}\.\d{3}$/.test(text)) {
    unclear = true; // 1.250 may be 1250
  }
  if (!/^\d*\.?\d*$/.test(text)) return { value: original, unclear: true };
  const n = Number(text);
  if (!Number.isFinite(n)) return { value: original, unclear: true };
  return { value: `${negative && n !== 0 ? '-' : ''}${n}`, unclear, unit };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function isoDay(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  const real = date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  return real && y >= 2000 && y < 2100 ? date.toISOString().slice(0, 10) : null;
}

/** Day comes before month, as in Zambia. A month alone means its last day. */
export function readDate(raw: string): Read {
  const text = raw.trim();
  if (BLANK.test(text)) return { value: '', unclear: false };
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const month = (m: string) => (/^\d+$/.test(m) ? Number(m) : MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1);
  const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

  let found: string | null = null;
  let unclear = false;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text))) {
    found = isoDay(Number(m[1]), Number(m[2]), Number(m[3]));
  } else if ((m = /^(\d{1,2})[-/. ]+(\d{1,2}|[a-z]{3,9})[-/., ]+(\d{4}|\d{2})$/i.exec(text))) {
    found = isoDay(year(m[3]), month(m[2]), Number(m[1]));
    if (!found && /^\d+$/.test(m[2])) {
      found = isoDay(year(m[3]), Number(m[1]), Number(m[2])); // 03/25/2027 can only be month first
      unclear = true;
    }
  } else if ((m = /^(\d{1,2}|[a-z]{3,9})[-/., ]+(\d{4}|\d{2})$/i.exec(text))) {
    const [y, mo] = [year(m[2]), month(m[1])];
    if (mo >= 1 && mo <= 12) found = isoDay(y, mo, lastDay(y, mo));
    unclear = true;
  }
  return found ? { value: found, unclear } : { value: text, unclear: true };
}

export function readBarcode(raw: string): Read {
  const text = raw.trim();
  if (BLANK.test(text)) return { value: '', unclear: false };
  const joined = text.replace(/[\s-]+/g, '');
  if (/^\d+$/.test(joined)) return { value: joined, unclear: false };
  const digits = joined.replace(/[OolIS|B]/g, (c) => LOOKALIKE[c]);
  if (/^\d{8,14}$/.test(digits)) return { value: digits, unclear: true };
  return { value: joined, unclear: false };
}

export function readText(raw: string): Read {
  const text = raw.replace(/\s+/g, ' ').replace(/^[|_\s]+|[|_\s]+$/g, '').trim();
  return { value: /^[-–—.*"'’]*$/.test(text) ? '' : text, unclear: false };
}

/** Is the last digit of an EAN/UPC right? A wrong one nearly always means a misread. */
export function barcodeCheckDigitOk(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return true; // the shop's own code: nothing to check
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** For comparing names: case, punctuation and spacing do not make a new product. */
export function nameKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d)\s+(kg|g|mg|l|lt|ltr|ml|cl|m|cm|mm|pcs|pc)\b/g, '$1$2')
    .replace(/[^\p{L}\p{N}.%]+/gu, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = next;
  }
  return prev[b.length];
}
