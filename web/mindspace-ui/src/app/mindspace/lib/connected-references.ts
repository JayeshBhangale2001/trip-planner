/** Typed path migration for local vaults. Content and component source stay byte-for-byte intact. */
export function rewriteConnectedReferences(
  path: string,
  source: string,
  from: string,
  to: string,
): string {
  const app = /(^|\/)Mindspace\.app\.json$/i.test(path);
  if (!app && !/\.(mindpage|database|component-instance)\.json$/i.test(path)) return source;
  try {
    const d = JSON.parse(source);
    let changed = false;
    const next = (v: string) =>
      v === from ? to : v.startsWith(from + '/') ? to + v.slice(from.length) : v;
    const field = (obj: Record<string, unknown>, key: string) => {
      if (typeof obj[key] === 'string') {
        const old = obj[key] as string,
          v = next(old);
        if (v !== old) {
          obj[key] = v;
          changed = true;
        }
      }
    };
    const blocks = (list: unknown) => {
      if (!Array.isArray(list)) return;
      for (const b of list) {
        if (!b || typeof b !== 'object') continue;
        if (['image', 'link'].includes(b.type)) field(b, 'url');
        if (b.type === 'component') field(b, 'instancePath');
        blocks(b.children);
      }
    };
    if (app && d.kind === 'mindspace-app') {
      if (d.version === 1) {
        field(d, 'entries');
        field(d, 'goals');
      }
      if (d.version === 2 && d.queries && typeof d.queries === 'object')
        for (const q of Object.values(d.queries))
          if (q && typeof q === 'object') field(q as Record<string, unknown>, 'path');
      if (d.version === 2 && d.actions && typeof d.actions === 'object')
        for (const action of Object.values(d.actions) as any[])
          if (action?.kind === 'save-record' && Array.isArray(action.fields))
            for (const f of action.fields) if (f && typeof f === 'object') field(f, 'folder');
    } else if (path.toLowerCase().endsWith('.mindpage.json')) {
      if (d.bindings) for (const key of Object.keys(d.bindings)) field(d.bindings, key);
      for (const a of d.actions ?? []) field(a, 'target');
      blocks(d.blocks);
      blocks(d.trash);
    } else if (path.toLowerCase().endsWith('.component-instance.json')) {
      field(d, 'context');
    } else {
      const ids: string[] = [],
        fileIds: string[] = [];
      for (const p of d.properties ?? []) {
        field(p, 'database');
        if (p.action) field(p.action, 'page');
        if (p.type === 'document') ids.push(p.id);
        if (p.type === 'files') fileIds.push(p.id);
      }
      for (const row of [...(d.rows ?? []), ...(d.trashedRows ?? [])]) {
        field(row, 'page');
        if (row.values) {
          for (const id of ids) field(row.values, id);
          for (const id of fileIds)
            if (Array.isArray(row.values[id]))
              row.values[id] = row.values[id].map((path: unknown) => {
                if (typeof path !== 'string') return path;
                const rewritten = next(path);
                if (rewritten !== path) changed = true;
                return rewritten;
              });
        }
      }
    }
    return changed ? JSON.stringify(d, null, 2) + '\n' : source;
  } catch {
    return source;
  }
}
