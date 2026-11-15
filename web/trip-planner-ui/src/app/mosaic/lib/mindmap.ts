import { splitFrontmatter } from './frontmatter';

export interface MindNode {
  id: string;
  text: string;
  children: MindNode[];
}

export function buildMindMap(markdown: string, title: string): MindNode {
  const body = splitFrontmatter(markdown).body;
  const lines = body.split(/\r?\n/);
  const items: Array<{ level: number; text: string }> = [];
  let fence = false;
  for (const line of lines) {
    if (/^(```|~~~)/.test(line.trim())) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{1,6})[ \t]+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      items.push({ level: heading[1]?.length ?? 1, text: plain(heading[2] ?? '') });
      continue;
    }
    const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
    if (item) items.push({ level: 100 + Math.floor((item[1]?.length ?? 0) / 2), text: plain(item[2] ?? '') });
  }
  const root: MindNode = { id: 'root', text: title, children: [] };
  if (items[0]?.level === 1) {
    root.text = items[0].text || title;
    items.shift();
  }
  const stack: Array<{ level: number; node: MindNode }> = [{ level: 0, node: root }];
  let count = 0;
  for (const item of items) {
    if (!item.text) continue;
    while (stack.length > 1 && stack[stack.length - 1]!.level >= item.level) stack.pop();
    const node: MindNode = { id: `n${count++}`, text: item.text, children: [] };
    stack[stack.length - 1]!.node.children.push(node);
    stack.push({ level: item.level, node });
  }
  return root;
}

function plain(text: string): string {
  return text
    .replace(/^\[[ xX]\]\s*/, '')
    .replace(/(!?)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_raw, _bang: string, target: string, alias?: string) => alias || target.trim())
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~`=]/g, '')
    .trim();
}
