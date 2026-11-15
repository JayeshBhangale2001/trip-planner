import { basename, comparePaths, dirname } from './paths';

export interface TreeNode {
  name: string;
  path: string;
  kind: 'file' | 'folder';
  children: TreeNode[];
}

export function buildTree(entries: Array<{ path: string; kind: 'file' | 'folder' }>): TreeNode[] {
  const root: TreeNode = { name: '', path: '', kind: 'folder', children: [] };
  const folders = new Map<string, TreeNode>([['', root]]);
  const ensureFolder = (path: string): TreeNode => {
    if (!path) return root;
    const existing = folders.get(path);
    if (existing) return existing;
    const parent = ensureFolder(dirname(path));
    const node: TreeNode = { name: basename(path), path, kind: 'folder', children: [] };
    parent.children.push(node);
    folders.set(path, node);
    return node;
  };
  for (const entry of entries) {
    if (entry.kind === 'folder') ensureFolder(entry.path);
  }
  for (const entry of entries) {
    if (entry.kind !== 'file') continue;
    ensureFolder(dirname(entry.path)).children.push({
      name: basename(entry.path),
      path: entry.path,
      kind: 'file',
      children: []
    });
  }
  sortNodes(root.children);
  return root.children;
}

function sortNodes(nodes: TreeNode[]): void {
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    const aDot = a.name.startsWith('.') ? 1 : 0;
    const bDot = b.name.startsWith('.') ? 1 : 0;
    if (aDot !== bDot) return aDot - bDot;
    return comparePaths(a.name, b.name);
  });
  for (const node of nodes) sortNodes(node.children);
}
