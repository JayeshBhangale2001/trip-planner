export interface GraphGroup {
  id: string;
  query: string;
  color: string;
}

export interface GraphSections {
  filters: boolean;
  groups: boolean;
  display: boolean;
  forces: boolean;
  local: boolean;
}

export interface GraphSettings {
  query: string;
  showTags: boolean;
  showAttachments: boolean;
  existingFilesOnly: boolean;
  showOrphans: boolean;
  groups: GraphGroup[];
  arrows: boolean;
  textFade: number;
  nodeSize: number;
  linkThickness: number;
  centerForce: number;
  repelForce: number;
  linkForce: number;
  linkDistance: number;
  depth: number;
  incoming: boolean;
  outgoing: boolean;
  neighborLinks: boolean;
  sections: GraphSections;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;

export function defaultGraphSettings(): GraphSettings {
  return {
    query: '',
    showTags: false,
    showAttachments: false,
    existingFilesOnly: false,
    showOrphans: true,
    groups: [],
    arrows: false,
    textFade: 0.42,
    nodeSize: 1,
    linkThickness: 1,
    centerForce: 0.42,
    repelForce: 0.55,
    linkForce: 0.45,
    linkDistance: 130,
    depth: 1,
    incoming: true,
    outgoing: true,
    neighborLinks: true,
    sections: { filters: true, groups: true, display: true, forces: true, local: true }
  };
}

export function graphStorageKey(vaultName: string): string {
  return `mindspace-graph:${vaultName}`;
}

export function parseGraphSettings(raw: string | null): GraphSettings {
  const defaults = defaultGraphSettings();
  if (!raw) return defaults;
  try {
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== 'object') return defaults;
    return normalizeGraphSettings(data);
  } catch {
    return defaults;
  }
}

export function normalizeGraphSettings(data: unknown): GraphSettings {
  const defaults = defaultGraphSettings();
  const record = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  return {
    query: textOf(record['query'], defaults.query, 400),
    showTags: boolOf(record['showTags'], defaults.showTags),
    showAttachments: boolOf(record['showAttachments'], defaults.showAttachments),
    existingFilesOnly: boolOf(record['existingFilesOnly'], defaults.existingFilesOnly),
    showOrphans: boolOf(record['showOrphans'], defaults.showOrphans),
    groups: groupsOf(record['groups']),
    arrows: boolOf(record['arrows'], defaults.arrows),
    textFade: clamp(numberOf(record['textFade'], defaults.textFade), 0, 1),
    nodeSize: clamp(numberOf(record['nodeSize'], defaults.nodeSize), 0.4, 2.8),
    linkThickness: clamp(numberOf(record['linkThickness'], defaults.linkThickness), 0.2, 5),
    centerForce: clamp(numberOf(record['centerForce'], defaults.centerForce), 0, 1),
    repelForce: clamp(numberOf(record['repelForce'], defaults.repelForce), 0, 1),
    linkForce: clamp(numberOf(record['linkForce'], defaults.linkForce), 0, 1),
    linkDistance: clamp(numberOf(record['linkDistance'], defaults.linkDistance), 30, 320),
    depth: Math.round(clamp(numberOf(record['depth'], defaults.depth), 1, 5)),
    incoming: boolOf(record['incoming'], defaults.incoming),
    outgoing: boolOf(record['outgoing'], defaults.outgoing),
    neighborLinks: boolOf(record['neighborLinks'], defaults.neighborLinks),
    sections: sectionsOf(record['sections'], defaults.sections)
  };
}

function groupsOf(value: unknown): GraphGroup[] {
  if (!Array.isArray(value)) return [];
  const groups: GraphGroup[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const query = textOf(record['query'], '', 240);
    const color = typeof record['color'] === 'string' && COLOR.test(record['color']) ? record['color'].toLowerCase() : '#a78bfa';
    const id = typeof record['id'] === 'string' && record['id'].trim() ? record['id'].slice(0, 40) : `group-${groups.length}`;
    groups.push({ id, query, color });
    if (groups.length >= 20) break;
  }
  return groups;
}

function sectionsOf(value: unknown, defaults: GraphSections): GraphSections {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    filters: boolOf(record['filters'], defaults.filters),
    groups: boolOf(record['groups'], defaults.groups),
    display: boolOf(record['display'], defaults.display),
    forces: boolOf(record['forces'], defaults.forces),
    local: boolOf(record['local'], defaults.local)
  };
}

function textOf(value: unknown, fallback: string, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : fallback;
}

function boolOf(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function numberOf(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
