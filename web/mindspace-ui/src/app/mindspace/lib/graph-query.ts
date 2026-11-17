/** Shared by global/local graph filters and color groups. AND binds tighter than OR. */
export interface QueryDocument {
  label: string;
  path?: string;
  tags: readonly string[];
  content?: string;
}
export interface GraphQuery {
  error: string | null;
  matches: (document: QueryDocument) => boolean;
}
type Predicate = GraphQuery['matches'];
type Token = { kind: 'term' | 'or' | '(' | ')' | '-'; value: string; literal?: boolean };
const cache = new Map<string, GraphQuery>();

export function compileGraphQuery(query: string): GraphQuery {
  const cached = cache.get(query);
  if (cached) return cached;
  let result: GraphQuery;
  try {
    const tokens: Token[] = [];
    let i = 0;
    while (i < query.length) {
      if (/\s/.test(query[i])) { i++; continue; }
      const c = query[i];
      if (c === '(' || c === ')' || c === '-') {
        tokens.push({ kind: c, value: c }); i++; continue;
      }
      const literal = query[i] === '"';
      let value = '', quoted = false;
      while (i < query.length && !/[\s()]/.test(query[i])) {
        if (query[i] === '"') {
          quoted = true; i++;
          let closed = false;
          while (i < query.length) {
            if (query[i] === '"') { i++; closed = true; break; }
            if (query[i] === '\\' && /["\\]/.test(query[i + 1] ?? '')) i++;
            value += query[i++];
          }
          if (!closed) throw new Error('Close the quoted phrase with ".');
        } else value += query[i++];
      }
      if (!value) throw new Error('Enter a non-empty search term.');
      tokens.push({ kind: !quoted && /^or$/i.test(value) ? 'or' : 'term', value, literal });
      if (tokens.length > 256) throw new Error('Use fewer search terms.');
    }
    let at = 0;
    const unary = (depth: number): Predicate => {
      if (depth > 40) throw new Error('Use fewer nested groups.');
      const token = tokens[at++];
      if (!token) throw new Error('Enter a term after OR or -.');
      if (token.kind === '-') { const child = unary(depth + 1); return doc => !child(doc); }
      if (token.kind === '(') {
        const child = or(depth + 1);
        if (tokens[at++]?.kind !== ')') throw new Error('Close the group with ).');
        return child;
      }
      if (token.kind !== 'term') throw new Error('Expected a search term.');
      return term(token.value, token.literal);
    };
    const and = (depth: number): Predicate => {
      const children = [unary(depth)];
      while (at < tokens.length && tokens[at].kind !== 'or' && tokens[at].kind !== ')') children.push(unary(depth));
      return doc => children.every(child => child(doc));
    };
    const or = (depth: number): Predicate => {
      const children = [and(depth)];
      while (tokens[at]?.kind === 'or') { at++; children.push(and(depth)); }
      return doc => children.some(child => child(doc));
    };
    const matches = tokens.length ? or(0) : () => true;
    if (at !== tokens.length) throw new Error('Unexpected ).');
    result = { error: null, matches };
  } catch (error) {
    result = { error: error instanceof Error ? error.message : 'Invalid query.', matches: () => false };
  }
  if (cache.size >= 100) cache.clear();
  cache.set(query, result);
  return result;
}

function term(raw: string, literal = false): Predicate {
  const colon = literal ? -1 : raw.indexOf(':');
  const key = colon > 0 ? raw.slice(0, colon).toLowerCase() : '';
  const value = (key ? raw.slice(colon + 1) : raw).toLowerCase();
  if (key && !['tag', 'path', 'file', 'line', 'content'].includes(key)) throw new Error(`Unknown operator: ${key}:`);
  if (!value) throw new Error(`Enter a value after ${key}:`);
  const includes = (text?: string) => (text ?? '').toLowerCase().includes(value);
  if (key === 'tag') {
    const wanted = value.replace(/^#/, '');
    if (!wanted) throw new Error('Enter a tag after tag:.');
    return doc => doc.tags.some(tag => {
      const name = tag.replace(/^#/, '').toLowerCase();
      return name === wanted || name.startsWith(`${wanted}/`);
    });
  }
  if (key === 'path') return doc => includes(doc.path);
  if (key === 'file') return doc => includes(doc.path?.split('/').pop() ?? doc.label);
  if (key === 'content' || key === 'line') return doc => includes(doc.content);
  return doc => includes(doc.path?.split('/').pop() ?? doc.label) || includes(doc.content);
}
