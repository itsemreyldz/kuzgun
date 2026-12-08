// A small calculator: + - * / ^ % and brackets, with a comma or a point for decimals.
// Parsed by hand; nothing typed is ever run as code.

const TOKEN = /\s*(\d+(?:[.,]\d+)?|[-+*/^%()×÷])/y;

function tokens(text: string): string[] | null {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  let end = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    out.push(m[1] === '×' ? '*' : m[1] === '÷' ? '/' : m[1]!.replace(',', '.'));
    end = TOKEN.lastIndex;
  }
  return text.slice(end).trim() ? null : out;
}

/** The value of `text`, or null when it is not a sum. A lone number is not a sum. */
export function calculate(text: string): number | null {
  const list = text.length > 200 ? null : tokens(text);
  if (!list || list.length < 2 || !list.some((t) => /^[-+*/^%]$/.test(t))) return null;
  let at = 0;
  const take = (t: string) => (list[at] === t ? (at++, true) : false);

  const sum = (): number => {
    let value = product();
    for (;;) {
      if (take('+')) value += product();
      else if (take('-')) value -= product();
      else return value;
    }
  };
  const product = (): number => {
    let value = signed();
    for (;;) {
      if (take('*')) value *= signed();
      else if (take('/')) value /= signed();
      else return value;
    }
  };
  const signed = (): number => (take('-') ? -signed() : take('+') ? signed() : power());
  const power = (): number => {
    const base = percent();
    return take('^') ? base ** signed() : base;
  };
  const percent = (): number => {
    let value = atom();
    while (take('%')) value /= 100;
    return value;
  };
  const atom = (): number => {
    if (take('(')) {
      const value = sum();
      return take(')') ? value : NaN;
    }
    const t = list[at++];
    return t !== undefined && /^\d/.test(t) ? Number(t) : NaN;
  };

  const value = sum();
  return at === list.length && Number.isFinite(value) ? value : null;
}

/** For reading: up to ten significant decimals, without trailing noise. */
export const written = (value: number): string => String(Number(value.toPrecision(12)));
