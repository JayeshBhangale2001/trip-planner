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
        document: 'file-text',
        button: 'workflow',
      } as Record<string, string>
    )[type] ?? 'type'
  );
}
/** Human (Notion) labels for stored view-type keys. Stored keys never change; UI never shows raw slugs. */
export function viewLabel(type: string): string {
  return (
    (
      {
        table: 'Table',
        board: 'Board',
        list: 'List',
        gallery: 'Gallery',
        calendar: 'Calendar',
        timeline: 'Timeline',
        chart: 'Chart',
        form: 'Form',
        map: 'Map',
        dashboard: 'Dashboard',
      } as Record<string, string>
    )[type] ?? type
  );
}
/** Human (Notion) labels for stored property-type keys. */
export function propertyLabel(type: string): string {
  return (
    (
      {
        document: 'Connected page',
        button: 'Button',
        title: 'Title',
        text: 'Text',
        number: 'Number',
        select: 'Select',
        'multi-select': 'Multi-select',
        status: 'Status',
        date: 'Date',
        checkbox: 'Checkbox',
        url: 'URL',
        email: 'Email',
        phone: 'Phone number',
        files: 'Files & media',
        relation: 'Relation',
        rollup: 'Rollup',
        formula: 'Formula',
        created: 'Created time',
        updated: 'Last edited time',
        id: 'Unique ID',
      } as Record<string, string>
    )[type] ?? type
  );
}
/** One-line picker descriptions (M-01); shown under the Type select in the property editor. */
export function propertyDescription(type: string): string {
  return (
    (
      {
        document: 'Each record holds an editable connected page.',
        button: 'Runs a configured page action for the record.',
        title: 'The record name; also its page title.',
        text: 'Free text, short or long.',
        number: 'A number with a display format (stored value is unchanged).',
        select: 'Choose one option from a list.',
        'multi-select': 'Choose several options from a list.',
        status: 'A status in To-do, In Progress or Complete.',
        date: 'A date or date range.',
        checkbox: 'True or false.',
        url: 'A web link, opened in a new tab.',
        email: 'An email address.',
        phone: 'A phone number.',
        files: 'Attached files or media links.',
        relation: 'Link records from another database.',
        rollup: 'Read-only calculation over linked records.',
        formula: 'Read-only calculated value.',
        created: 'When the record was created. Read-only.',
        updated: 'When the record was last edited. Read-only.',
        id: 'A unique sequential ID per record. Read-only.',
      } as Record<string, string>
    )[type] ?? ''
  );
}
/** Human labels for the number display-format slugs (stored values are full precision). */
export function numberFormatLabel(format: string): string {
  return (
    (
      {
        number: 'Number',
        number_with_commas: 'Number with commas',
        percent: 'Percent',
        dollar: 'Dollar ($)',
        australian_dollar: 'Australian dollar',
        canadian_dollar: 'Canadian dollar',
        singapore_dollar: 'Singapore dollar',
        euro: 'Euro (€)',
        pound: 'Pound (£)',
        yen: 'Yen (¥)',
        rupee: 'Rupee (₹)',
        pakistani_rupee: 'Pakistani rupee',
        won: 'Won (₩)',
        yuan: 'Yuan (¥)',
        ruble: 'Ruble (₽)',
        bitcoin: 'Bitcoin (₿)',
      } as Record<string, string>
    )[format] ?? format.replaceAll('_', ' ')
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
