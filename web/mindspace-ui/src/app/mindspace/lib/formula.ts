/** A small, bounded expression interpreter. Never executes JavaScript or accesses globals. */
export type FormulaValue = string | number | boolean | null | FormulaValue[];
export interface FormulaContext {
  property: (name: string) => FormulaValue;
  now?: Date;
}
export type FormulaExpression = (
  | { kind: 'variable'; name: string }
  | { kind: 'value'; value: FormulaValue }
  | { kind: 'call'; name: string; args: FormulaExpression[] }
  | { kind: 'op'; name: string; args: FormulaExpression[] }
) & { position?: number };
type Expr = FormulaExpression;
const precedence: Record<string, number> = {
  or: 1,
  '||': 1,
  and: 2,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '>': 4,
  '<': 4,
  '>=': 4,
  '<=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
  '^': 7,
};
export class FormulaSyntaxError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
    this.name = 'FormulaSyntaxError';
  }
}
export function parseFormula(source: string): FormulaExpression {
  if (source.length > 4000) throw Error('Formula exceeds 4000 characters');
  const tokens: string[] = [];
  const raw = source.replace(/^\s*=?\s*/, '');
  let rest = raw.trimEnd(),
    position = source.length - raw.length;
  const positions: number[] = [];
  while (rest) {
    const match =
      /^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:\d+(?:\.\d*)?|\.\d+)|[A-Za-z_][\w]*|==|!=|>=|<=|&&|\|\||[+\-*/%^!<>()\[\],?:])/.exec(
        rest,
      );
    if (!match)
      throw new FormulaSyntaxError(`Unexpected syntax near ${rest.slice(0, 16)}`, position);
    tokens.push(match[0]);
    positions.push(position);
    const next = rest.slice(match[0].length);
    position += match[0].length + next.length - next.trimStart().length;
    rest = next.trimStart();
    if (tokens.length > 512) throw Error('Formula is too complex');
  }
  let cursor = 0;
  const fail = (message: string, index = cursor): never => {
    throw new FormulaSyntaxError(message, positions[index] ?? source.length);
  };
  const take = (s: string) => {
    if (tokens[cursor++] !== s) fail(`Expected ${s}`, cursor - 1);
  };
  const expression = (min = 0, depth = 0): Expr => {
    if (depth > 40) throw Error('Formula nesting limit reached');
    const start = cursor,
      token = tokens[cursor++];
    if (!token) throw new FormulaSyntaxError('Expected a value', source.length);
    let left: Expr;
    if (['-', '+', '!', 'not'].includes(token))
      left = { kind: 'op', name: `u${token}`, args: [expression(8, depth + 1)] };
    else if (token === '(') {
      left = expression(0, depth + 1);
      take(')');
    } else if (token === '[') {
      const args: FormulaExpression[] = [];
      if (tokens[cursor] !== ']') {
        do {
          args.push(expression(0, depth + 1));
        } while (tokens[cursor] === ',' && ++cursor);
      }
      take(']');
      left = { kind: 'call', name: 'list', args };
    } else if (/^["']/.test(token)) {
      let value: string;
      try {
        value = token.startsWith('"')
          ? JSON.parse(token)
          : token.slice(1, -1).replace(/\\(['\\])/g, '$1');
      } catch {
        throw new FormulaSyntaxError('Invalid quoted string', positions[start] ?? source.length);
      }
      left = { kind: 'value', value };
    } else if (/^[\d.]/.test(token)) left = { kind: 'value', value: Number(token) };
    else if (['true', 'false', 'null'].includes(token))
      left = { kind: 'value', value: token === 'null' ? null : token === 'true' };
    else if (['current', 'index'].includes(token) && tokens[cursor] !== '(')
      left = { kind: 'variable', name: token };
    else if (/^[A-Za-z_]/.test(token)) {
      if (tokens[cursor] !== '(') fail(`Use prop("${token}") to reference a field`, start);
      cursor++;
      const args: FormulaExpression[] = [];
      if (tokens[cursor] !== ')') {
        do {
          args.push(expression(0, depth + 1));
        } while (tokens[cursor] === ',' && ++cursor);
      }
      take(')');
      left = { kind: 'call', name: token, args };
    } else throw new FormulaSyntaxError(`Unexpected ${token}`, positions[start] ?? source.length);
    left = { ...left, position: positions[start] ?? 0 };
    while (cursor < tokens.length && (precedence[tokens[cursor]!] ?? -1) >= min) {
      const name = tokens[cursor++]!,
        p = precedence[name]!;
      left = { kind: 'op', name, args: [left, expression(p + (name === '^' ? 0 : 1), depth + 1)] };
    }
    if (min === 0 && tokens[cursor] === '?') {
      cursor++;
      const yes = expression(0, depth + 1);
      take(':');
      left = { kind: 'call', name: 'if', args: [left, yes, expression(0, depth + 1)] };
    }
    return left;
  };
  const ast = expression();
  if (cursor !== tokens.length) fail(`Unexpected ${tokens[cursor]}`);
  return ast;
}
export function formula(source: string, context: FormulaContext): FormulaValue {
  const ast = parseFormula(source);
  let steps = 0;
  let binding: { current: FormulaValue; index: number } | null = null;
  const evaluate = (node: Expr): FormulaValue => {
    if (++steps > 1024) throw Error('Formula calculation limit reached');
    if (node.kind === 'value') return node.value;
    if (node.kind === 'variable') {
      if (!binding) throw Error(`${node.name} is only available inside list functions`);
      return node.name === 'index' ? binding.index : binding.current;
    }
    const name = node.name,
      a = node.args;
    const arg = (i: number) => (a[i] ? evaluate(a[i]!) : null);
    if (['map', 'filter', 'find', 'some', 'every'].includes(name)) {
      const input = arg(0);
      if (!Array.isArray(input) || !a[1]) throw Error(`${name} requires a list and an expression`);
      const test = (current: FormulaValue, index: number): FormulaValue => {
        const parent = binding;
        binding = { current, index };
        try {
          return evaluate(a[1]!);
        } finally {
          binding = parent;
        }
      };
      if (name === 'map') return input.map(test);
      if (name === 'filter') return input.filter((v, i) => Boolean(test(v, i)));
      if (name === 'find') return input.find((v, i) => Boolean(test(v, i))) ?? null;
      if (name === 'some') return input.some((v, i) => Boolean(test(v, i)));
      return input.every((v, i) => Boolean(test(v, i)));
    }
    if (name === 'if') return arg(0) ? arg(1) : arg(2);
    if (name === 'ifs') {
      for (let i = 0; i < a.length - 1; i += 2) if (arg(i)) return arg(i + 1);
      return a.length % 2 ? arg(a.length - 1) : null;
    }
    if (['and', '&&'].includes(name)) return Boolean(arg(0)) && Boolean(arg(1));
    if (['or', '||'].includes(name)) return Boolean(arg(0)) || Boolean(arg(1));
    const values = a.map(evaluate),
      x = values[0] ?? null,
      y = values[1] ?? null;
    const n = (v: FormulaValue): number => {
      const result = Number(v);
      if (!Number.isFinite(result)) throw Error('Expected a finite number');
      return result;
    };
    const text = (v: FormulaValue) => formatFormula(v);
    const list = (v: FormulaValue) => (Array.isArray(v) ? v : [v]);
    const nums = () =>
      values
        .flatMap((v) => list(v))
        .filter((v) => v !== null && v !== '')
        .map(n);
    if (node.kind === 'op') {
      if (name === 'u-' || name === 'u+') return name === 'u-' ? -n(x) : n(x);
      if (name === 'u!' || name === 'unot') return !x;
      if (name === '+')
        return typeof x === 'string' || typeof y === 'string' ? text(x) + text(y) : n(x) + n(y);
      if (name === '-') return n(x) - n(y);
      if (name === '*') return n(x) * n(y);
      if (name === '/' || name === '%') {
        if (!n(y)) throw Error('Division by zero');
        return name === '/' ? n(x) / n(y) : n(x) % n(y);
      }
      if (name === '^') return n(x) ** n(y);
      if (name === '==') return JSON.stringify(x) === JSON.stringify(y);
      if (name === '!=') return JSON.stringify(x) !== JSON.stringify(y);
      const cmp =
        typeof x === 'number' && typeof y === 'number' ? x - y : text(x).localeCompare(text(y));
      return name === '>' ? cmp > 0 : name === '<' ? cmp < 0 : name === '>=' ? cmp >= 0 : cmp <= 0;
    }
    if (name === 'prop') return context.property(text(x));
    if (name === 'empty') return x === null || x === '' || (Array.isArray(x) && !x.length);
    if (name === 'not') return !x;
    if (name === 'format') return text(x);
    if (name === 'toNumber') return n(x);
    if (name === 'concat') return values.map(text).join('');
    if (name === 'lower') return text(x).toLowerCase();
    if (name === 'upper') return text(x).toUpperCase();
    if (name === 'trim') return text(x).trim();
    if (name === 'length') return Array.isArray(x) ? x.length : text(x).length;
    if (name === 'contains')
      return Array.isArray(x)
        ? x.some((v) => JSON.stringify(v) === JSON.stringify(y))
        : text(x).includes(text(y));
    if (name === 'startsWith') return text(x).startsWith(text(y));
    if (name === 'endsWith') return text(x).endsWith(text(y));
    if (name === 'substring' || name === 'slice')
      return Array.isArray(x)
        ? x.slice(n(y), values[2] == null ? undefined : n(values[2]))
        : text(x).slice(n(y), values[2] == null ? undefined : n(values[2]));
    if (name === 'replace' || name === 'replaceAll')
      return name === 'replace'
        ? text(x).replace(text(y), text(values[2] ?? ''))
        : text(x)
            .split(text(y))
            .join(text(values[2] ?? ''));
    if (name === 'split') return text(x).split(text(y));
    if (name === 'join') return list(x).map(text).join(text(y));
    if (name === 'list') return values;
    if (name === 'unique')
      return list(x).filter(
        (v, i, all) => all.findIndex((t) => JSON.stringify(t) === JSON.stringify(v)) === i,
      );
    if (name === 'reverse') return [...list(x)].reverse();
    if (name === 'flat') return list(x).flat();
    if (name === 'sort')
      return [...list(x)].sort((a, b) =>
        typeof a === 'number' && typeof b === 'number'
          ? a - b
          : text(a).localeCompare(text(b), undefined, { numeric: true }),
      );
    if (name === 'first') return list(x)[0] ?? null;
    if (name === 'last') return list(x).at(-1) ?? null;
    if (name === 'at') return list(x).at(n(y)) ?? null;
    if (name === 'sum') return nums().reduce((s, v) => s + v, 0);
    if (name === 'mean' || name === 'average') {
      const ns = nums();
      return ns.length ? ns.reduce((s, v) => s + v, 0) / ns.length : 0;
    }
    if (name === 'min' || name === 'max') {
      const ns = nums();
      return ns.length ? Math[name](...ns) : 0;
    }
    if (['abs', 'ceil', 'floor', 'sqrt'].includes(name)) return Math[name as 'abs'](n(x));
    if (name === 'round') {
      const factor = 10 ** Math.max(-10, Math.min(10, y === null ? 0 : n(y)));
      return Math.round(n(x) * factor) / factor;
    }
    if (name === 'pow') return n(x) ** n(y);
    const date = (v: FormulaValue) => {
      const d = new Date(text(v));
      if (!Number.isFinite(d.getTime())) throw Error('Invalid date');
      return d;
    };
    if (name === 'now') return (context.now ?? new Date()).toISOString();
    if (name === 'today') return (context.now ?? new Date()).toISOString().slice(0, 10);
    if (name === 'parseDate') return date(x).toISOString();
    if (name === 'timestamp') return date(x).getTime();
    if (name === 'fromTimestamp') return new Date(n(x)).toISOString();
    if (name === 'year') return date(x).getUTCFullYear();
    if (name === 'month') return date(x).getUTCMonth() + 1;
    if (name === 'day') return date(x).getUTCDay();
    if (name === 'date') return date(x).getUTCDate();
    if (name === 'formatDate') {
      const d = date(x),
        fmt = text(y) || 'YYYY-MM-DD';
      const parts: Record<string, string> = {
        YYYY: String(d.getUTCFullYear()),
        MM: String(d.getUTCMonth() + 1).padStart(2, '0'),
        DD: String(d.getUTCDate()).padStart(2, '0'),
        HH: String(d.getUTCHours()).padStart(2, '0'),
        mm: String(d.getUTCMinutes()).padStart(2, '0'),
      };
      return fmt.replace(/YYYY|MM|DD|HH|mm/g, (t) => parts[t]!);
    }
    if (name === 'dateAdd' || name === 'dateSubtract') {
      const d = date(x),
        amount = n(y) * (name === 'dateSubtract' ? -1 : 1),
        unit = text(values[2] ?? 'days');
      if (unit === 'months') d.setUTCMonth(d.getUTCMonth() + amount);
      else if (unit === 'years') d.setUTCFullYear(d.getUTCFullYear() + amount);
      else d.setTime(d.getTime() + amount * unitMs(unit));
      return d.toISOString();
    }
    if (name === 'dateBetween') {
      const unit = text(values[2] ?? 'days');
      const d = date(x),
        e = date(y);
      if (unit === 'months' || unit === 'years') {
        const months =
          (d.getUTCFullYear() - e.getUTCFullYear()) * 12 + d.getUTCMonth() - e.getUTCMonth();
        return unit === 'years' ? Math.trunc(months / 12) : months;
      }
      return Math.trunc((d.getTime() - e.getTime()) / unitMs(unit));
    }
    throw Error(`Unknown function: ${name}`);
  };
  const result = evaluate(ast);
  if (typeof result === 'number' && !Number.isFinite(result))
    throw Error('Result is not a finite number');
  if (formatFormula(result).length > 100_000) throw Error('Result is too large');
  return result;
}
function unitMs(unit: string): number {
  const units: Record<string, number> = {
    milliseconds: 1,
    seconds: 1000,
    minutes: 60000,
    hours: 3600000,
    days: 86400000,
    weeks: 604800000,
  };
  if (!units[unit]) throw Error(`Unknown date unit: ${unit}`);
  return units[unit]!;
}
export function formatFormula(value: FormulaValue): string {
  return Array.isArray(value)
    ? value.map(formatFormula).join(', ')
    : value === null
      ? ''
      : String(value);
}

/** Shared completion catalog; no separate parser or regex-based dependency guessing. */
export const FORMULA_FUNCTIONS = [
  'prop',
  'if',
  'ifs',
  'and',
  'or',
  'not',
  'empty',
  'format',
  'toNumber',
  'concat',
  'lower',
  'upper',
  'trim',
  'length',
  'contains',
  'startsWith',
  'endsWith',
  'substring',
  'slice',
  'replace',
  'replaceAll',
  'split',
  'join',
  'list',
  'unique',
  'reverse',
  'flat',
  'sort',
  'first',
  'last',
  'at',
  'sum',
  'mean',
  'average',
  'min',
  'max',
  'abs',
  'ceil',
  'floor',
  'sqrt',
  'round',
  'pow',
  'now',
  'today',
  'parseDate',
  'timestamp',
  'fromTimestamp',
  'year',
  'month',
  'day',
  'date',
  'formatDate',
  'dateAdd',
  'dateSubtract',
  'dateBetween',
  'map',
  'filter',
  'find',
  'some',
  'every',
] as const;
export interface FormulaInspection {
  syntaxValid: boolean;
  dependencies: { name: string; position: number }[];
  dynamicDependencies: boolean;
  functions: string[];
  unknownFunctions: string[];
  clock: boolean;
  error?: string;
  position?: number;
}
export function inspectFormula(source: string): FormulaInspection {
  const base: FormulaInspection = {
    syntaxValid: true,
    dependencies: [],
    dynamicDependencies: false,
    functions: [],
    unknownFunctions: [],
    clock: false,
  };
  try {
    const tree = parseFormula(source),
      calls = new Set<string>(),
      deps = new Map<string, number>();
    const walk = (node: FormulaExpression): void => {
      if (node.kind === 'value' || node.kind === 'variable') return;
      if (node.kind === 'call') {
        calls.add(node.name);
        if (node.name === 'prop') {
          const key = node.args[0];
          if (key?.kind === 'value' && typeof key.value === 'string')
            deps.set(key.value, node.position ?? 0);
          else base.dynamicDependencies = true;
        }
      }
      node.args.forEach(walk);
    };
    walk(tree);
    base.dependencies = [...deps].map(([name, position]) => ({ name, position }));
    base.functions = [...calls].sort();
    base.unknownFunctions = base.functions.filter(
      (name) => !FORMULA_FUNCTIONS.includes(name as (typeof FORMULA_FUNCTIONS)[number]),
    );
    base.clock = calls.has('now') || calls.has('today');
    return base;
  } catch (error) {
    return {
      ...base,
      syntaxValid: false,
      error: (error as Error).message,
      position: error instanceof FormulaSyntaxError ? error.position : undefined,
    };
  }
}

/** Document/database clock snapshot; callers can still supply an explicit precise context.now. */
export const formulaClockNow = () => new Date(Math.floor(Date.now() / 60000) * 60000);
