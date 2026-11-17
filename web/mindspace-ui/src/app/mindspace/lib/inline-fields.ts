import { parseFrontmatter } from './frontmatter';
import { formula, type FormulaValue } from './formula';
/** Only top-level field lines outside fenced code/comments are interpreted. Source stays unchanged. */
export function inlineFields(source: string): {
  values: Record<string, FormulaValue>;
  expressions: Map<string, string>;
} {
  const { data, body } = parseFrontmatter(source);
  const values: Record<string, FormulaValue> = Object.assign(Object.create(null), data);
  const expressions = new Map<string, string>();
  const plain = body
    .replace(/(?:^|\n)\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\s*\1[^\n]*(?=\n|$)/g, '\n')
    .replace(/%%[\s\S]*?%%|<!--[\s\S]*?-->/g, '');
  for (const line of plain.split(/\r?\n/)) {
    const match = /^([\p{L}\p{N}_][\p{L}\p{N}_ -]{0,79})::[ \t]*(.*)$/u.exec(line);
    if (!match) continue;
    const name = match[1]!.trim(),
      text = match[2]!.trim().replace(/\\([\\`*_[\]{}()#+.!|>~-])/g, '$1');
    expressions.delete(name);
    if (text.startsWith('=')) {
      expressions.set(name, text.slice(1).trim());
      delete values[name];
    } else {
      let value: FormulaValue = text;
      try {
        const parsed: unknown = JSON.parse(text);
        if (
          parsed === null ||
          ['string', 'number', 'boolean'].includes(typeof parsed) ||
          (Array.isArray(parsed) &&
            parsed.every((v) => v === null || ['string', 'number', 'boolean'].includes(typeof v)))
        )
          value = parsed as FormulaValue;
      } catch {
        /* ordinary text */
      }
      values[name] = value;
    }
  }
  return { values, expressions };
}
export function inlineCalculator(source: string) {
  const { values, expressions } = inlineFields(source);
  const visiting = new Set<string>();
  const property = (name: string): FormulaValue => {
    if (Object.hasOwn(values, name)) return values[name]!;
    const expr = expressions.get(name);
    if (expr === undefined) throw Error(`Unknown field: ${name}`);
    if (visiting.has(name) || visiting.size > 30) throw Error('Circular inline field calculation');
    visiting.add(name);
    try {
      return (values[name] = formula(expr, { property }));
    } finally {
      visiting.delete(name);
    }
  };
  return {
    property,
    evaluate: (expr: string) => formula(expr, { property }),
    names: [...new Set([...Object.keys(values), ...expressions.keys()])],
  };
}
