import {
  APP_COMPONENTS,
  appSlotRowContext,
  type AppRowContext,
  appQueries,
  createAppResolver,
  validateAppComposition,
  type AppComposition,
  type AppNode,
} from './app-composition';
export type AppStructureEdit =
  | { kind: 'insert'; parent: string; slot: string; index?: number; node: AppNode }
  | { kind: 'move'; node: string; parent: string; slot: string; index?: number }
  | { kind: 'remove'; node: string }
  | { kind: 'bind-row'; node: string; property: string; field?: string }
  | { kind: 'layout'; node: string; columns?: number; mobileColumns?: number; gap?: number };
export interface AppStructureEntry {
  node: AppNode;
  screen: string;
  parent?: string;
  slot?: string;
  index: number;
  depth: number;
  descendants: number;
  rowQuery?: string;
  type: string;
  slots: string[];
}
export function appStructureIndex(app: AppComposition, files: Record<string, string>) {
  const result: AppStructureEntry[] = [];
  const resolve = createAppResolver(app, files, app.state, appQueries(app, files, app.state));
  const walk = (
    node: AppNode,
    screen: string,
    depth: number,
    index: number,
    parent?: string,
    slot?: string,
    row?: AppRowContext,
  ): number => {
    const r = resolve(node, false, row);
    const entry: AppStructureEntry = {
      node,
      screen,
      depth,
      index,
      parent,
      slot,
      descendants: 0,
      ...(row ? { rowQuery: row.query } : {}),
      type: r.type,
      slots: APP_COMPONENTS[r.type]?.slots ?? [],
    };
    result.push(entry);
    for (const [name, children] of Object.entries(node.slots ?? {}))
      children.forEach((child, i) => {
        entry.descendants +=
          1 + walk(child, screen, depth + 1, i, node.id, name, appSlotRowContext(r, name, row));
      });
    return entry.descendants;
  };
  app.screens.forEach((s) => walk(s.root, s.id, 0, 0));
  return result;
}
/** Pure edit, shared by preview and MCP. No action execution or data mutations. */
export function editAppStructure(
  source: string,
  files: Record<string, string>,
  edit: AppStructureEdit,
): AppComposition {
  const app = validateAppComposition(source, files);
  if (!edit || typeof edit !== 'object' || Array.isArray(edit))
    throw Error('Choose a structure edit.');
  const entries = appStructureIndex(app, files);
  const find = (id: string) => {
    const entry = entries.find((e) => e.node.id === id);
    if (!entry) throw Error('Component instance is unavailable.');
    return entry;
  };
  const detach = (entry: AppStructureEntry) => {
    if (!entry.parent) throw Error('Screen roots cannot be removed or moved.');
    find(entry.parent).node.slots![entry.slot!]!.splice(entry.index, 1);
  };
  const destination = (parent: string, slot: string) => {
    const target = find(parent);
    if (!target.slots.includes(slot)) throw Error('Choose a supported native component slot.');
    target.node.slots ??= {};
    return (target.node.slots[slot] ??= []);
  };
  const insert = (children: AppNode[], node: AppNode, index?: number) => {
    const at = index === undefined ? children.length : index;
    if (!Number.isInteger(at) || at < 0 || at > children.length)
      throw Error('Position is outside the destination slot.');
    children.splice(at, 0, node);
  };
  switch (edit.kind) {
    case 'insert':
      insert(destination(edit.parent, edit.slot), edit.node, edit.index);
      break;
    case 'move': {
      const entry = find(edit.node);
      const target = find(edit.parent);
      const subtree = entries.slice(
        entries.indexOf(entry),
        entries.indexOf(entry) + entry.descendants + 1,
      );
      if (subtree.includes(target)) throw Error('A component cannot move inside its own subtree.');
      const children = destination(edit.parent, edit.slot);
      detach(entry);
      insert(children, entry.node, edit.index);
      break;
    }
    case 'remove':
      detach(find(edit.node));
      break;
    case 'bind-row': {
      const entry = find(edit.node);
      if (!entry.rowQuery || !APP_COMPONENTS[entry.type]?.rowBindings?.includes(edit.property))
        throw Error('Choose a row-scoped presentation property.');
      if (edit.field) (entry.node.bindings ??= {})[edit.property] = { row: edit.field };
      else {
        const old = entry.node.bindings?.[edit.property];
        if (old && !('row' in old)) throw Error('This is not a row binding.');
        if (entry.node.bindings) delete entry.node.bindings[edit.property];
      }
      break;
    }
    case 'layout': {
      const entry = find(edit.node);
      const allowed =
        entry.type === 'ui.grid'
          ? ['columns', 'mobileColumns']
          : entry.type === 'ui.stack'
            ? ['gap']
            : [];
      const changes = Object.entries(edit).filter(([key]) => !['kind', 'node'].includes(key));
      if (!changes.length || changes.some(([key]) => !allowed.includes(key)))
        throw Error('Choose grid columns or stack spacing.');
      for (const [key, value] of changes) {
        if (typeof value !== 'number' || !Number.isFinite(value))
          throw Error('Layout values must be finite numbers.');
        if (entry.node.bindings?.[key])
          throw Error('Remove the ' + key + ' binding before setting a fixed layout override.');
        (entry.node.props ??= {})[key] = value;
      }
      break;
    }
    default:
      throw Error('Unknown structure edit.');
  }
  return validateAppComposition(JSON.stringify(app), files);
}
