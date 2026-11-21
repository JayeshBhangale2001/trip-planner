/** GFM treats an alias pipe as a column boundary unless it is escaped first. */
export function wikiTableRows(source: string): Array<[number, number]> {
  const lines = source.split('\n'),
    offsets: number[] = [];
  let offset = 0,
    fence = '',
    fenced = false;
  const hidden: boolean[] = [];
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length + 1;
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    hidden.push(fenced || !!mark);
    if (mark && (!fenced || (mark[0] === fence[0] && mark.length >= fence.length))) {
      fenced = !fenced;
      fence = fenced ? mark : '';
    }
  }
  const ranges: Array<[number, number]> = [];
  for (let i = 1; i < lines.length; i++) {
    if (hidden[i] || hidden[i - 1] || !lines[i - 1]!.includes('|')) continue;
    const cells = lines[i]!.trim()
      .replace(/^\||\|$/g, '')
      .split('|');
    if (!cells.every((cell) => /^\s*:?-{3,}:?\s*$/.test(cell))) continue;
    let end = i + 1;
    while (end < lines.length && !hidden[end] && lines[end]!.trim() && lines[end]!.includes('|'))
      end++;
    ranges.push([offsets[i - 1]!, end < lines.length ? offsets[end]! : source.length]);
    i = end - 1;
  }
  return ranges;
}
export function wikiTablePipes(source: string, escape: boolean): string {
  const ranges = wikiTableRows(source);
  return source.replace(/`+[^`\n]*`+|!?\[\[[^\[\]\n]+\]\]/g, (raw, index: number) => {
    if (raw.startsWith('`') || !ranges.some(([a, b]) => index >= a && index < b)) return raw;
    return escape ? raw.replace(/(?<!\\)\|/g, '\\|') : raw.replace(/\\\|/g, '|');
  });
}
