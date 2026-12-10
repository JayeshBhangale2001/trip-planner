/** Shared presentation for page commands, database views and property types. */
export function commandIcon(id: string): string {
  if (/^h[1-6]$/.test(id)) return 'heading';
  if (/^(row-|column-|table)/.test(id)) return 'table';
  if (/database/.test(id)) return 'database';
  return (
    (
      {
        paragraph: 'type',
        bold: 'bold',
        italic: 'italic',
        underline: 'underline',
        strike: 'strike',
        highlight: 'highlight',
        code: 'code',
        'code-block': 'code',
        bullet: 'list',
        numbered: 'ordered-list',
        task: 'task',
        quote: 'quote',
        callout: 'info',
        toggle: 'chevron-right',
        divider: 'minus',
        image: 'image',
        attachment: 'file',
        page: 'file-text',
        link: 'link',
        embed: 'copy',
        'new-page': 'plus',
        'block-ref': 'link',
        tag: 'hash',
        template: 'clipboard',
        properties: 'sliders',
        math: 'formula',
        'inline-math': 'formula',
        'inline-field': 'sliders',
        'inline-formula': 'formula',
        mermaid: 'workflow',
        columns: 'columns',
        toc: 'list-tree',
        date: 'calendar',
        time: 'clock',
        style: 'palette',
        clear: 'type',
        subscript: 'type',
        superscript: 'type',
        undo: 'undo',
        redo: 'redo',
        find: 'search',
        export: 'download',
        print: 'printer',
        'fitness-dashboard': 'heart',
        'trip-itinerary': 'map',
        'graph-view': 'network',
        'canvas-page': 'workflow',
      } as Record<string, string>
    )[id] ?? 'file-text'
  );
}
export function viewIcon(type: string): string {
  return (
    (
      {
        form: 'file-text',
        table: 'table',
        board: 'columns',
        list: 'list',
        gallery: 'group',
        calendar: 'calendar',
        timeline: 'timeline',
        chart: 'chart',
      } as Record<string, string>
    )[type] ?? 'table'
  );
}
export function propertyIcon(type: string): string {
  return (
    (
      {
        title: 'type',
        text: 'type',
        number: 'hash',
        select: 'circle',
        status: 'circle',
        'multi-select': 'list',
        date: 'calendar',
        checkbox: 'task',
        url: 'link',
        email: 'mail',
        phone: 'phone',
        files: 'file',
        relation: 'arrow-up-right',
        rollup: 'formula',
        formula: 'formula',
        created: 'clock',
        updated: 'clock',
        id: 'hash',
      } as Record<string, string>
    )[type] ?? 'type'
  );
}
export function statusTone(value: string): string {
  return /^(done|complete[d]?|finished|approved)$/i.test(value)
    ? 'green'
    : /progress|doing|active|started|review/i.test(value) && !/^not /i.test(value)
      ? 'blue'
      : /blocked|cancel|reject/i.test(value)
        ? 'red'
        : 'gray';
}

export function displayPageName(path: string): string {
  if(path.endsWith('.mindpage.json'))return path.slice(0,-14);
  return (path.split('/').at(-1) ?? path).replace(/\.(?:database\.json|md|canvas)$/i, '');
}
