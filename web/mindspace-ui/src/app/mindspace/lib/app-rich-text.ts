/** Markdown values stay ordinary native text strings; never execute embedded content. */
export const RICH_TEXT_LIMIT = 10000;
export function richVisualHint(source: string): string | null {
  if (source.length > RICH_TEXT_LIMIT) return 'Use Source: this value exceeds 10,000 characters.';
  let fence = '',
    body = '';
  for (const line of source.split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) {
      fence = mark;
      continue;
    }
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark)
        fence = '';
      continue;
    }
    body += line + '\n';
  }
  if (fence) return 'Use Source to preserve an unfinished code fence.';
  // Conservative visual subset. Preview remains inert for every stored value.
  if (/^#{4,6}\s|^(?: *>){9}/m.test(body)) return 'Use Source to preserve advanced heading or nesting levels.';
  if (/<|\[\[|!\[|\$|\| |\|$|^ {4}|^\t|^ {0,3}\[.+?\]:|^---\s*$|\{\{|~~~/m.test(body))
    return 'Advanced Markdown stays in Source to preserve its original syntax.';
  return null;
}
export function richHasContent(source: string): boolean {
  return !!source
    .replace(/^\s*\d+[.)]\s*/gm, '')
    .replace(/\[[ xX]\]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[\s#*_~>`\-+.[\]()]/g, '')
    .trim();
}
export function safeRichLink(raw: string): boolean {
  const s = raw.trim();
  return (
    !!s &&
    !/[\x00-\x1f\x7f\\]/.test(s) &&
    !s.startsWith('//') &&
    (!/^[a-z][\w+.-]*:/i.test(s) || /^(https?:|mailto:|tel:)/i.test(s))
  );
}
