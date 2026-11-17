import DOMPurify from 'dompurify';

export const TEXT_COLORS = [
  '#7c6aef',
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#0891b2',
  '#2563eb',
  '#db2777',
  '#737373',
];
export const BACKGROUND_COLORS = [
  '#ede9fe',
  '#fee2e2',
  '#ffedd5',
  '#fef9c3',
  '#dcfce7',
  '#cffafe',
  '#dbeafe',
  '#fce7f3',
];
export const FONTS = ['sans-serif', 'serif', 'monospace'];
export const FONT_SIZES = ['14px', '17px', '24px'];
const TAGS = [
  'p',
  'div',
  'span',
  'u',
  'sub',
  'sup',
  'strong',
  'em',
  's',
  'mark',
  'br',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'details',
  'summary',
  'a',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img',
  'figure',
  'figcaption',
];
export function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
export function safeEditorUrl(value: string): boolean {
  return (
    !/[\u0000-\u0020]/.test(value.replace(/ /g, '')) &&
    !/^(?:javascript|vbscript|data|file):/i.test(value.trim()) &&
    !value.trim().startsWith('//')
  );
}
/** Restrict HTML extensions to inert document markup and a finite formatting palette. */
export function sanitizeRichHtml(html: string): string {
  if (typeof document === 'undefined' || typeof DOMPurify.sanitize !== 'function')
    return escapeHtml(html);
  const cleaned = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: [
      'style',
      'href',
      'src',
      'alt',
      'title',
      'width',
      'open',
      'start',
      'checked',
      'data-type',
      'data-checked',
      'data-mindspace-columns',
      'data-mindspace-column',
      'data-mindspace-callout',
      'data-mindspace-title',
      'data-ms-inline',
      'data-ms-calculation',
      'data-ms-block',
      'data-ms-image',
      'data-toggle-body',
      'data-vault-media',
      'data-media-kind',
    ],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.:\-]|$))/i,
  });
  const template = document.createElement('template');
  template.innerHTML = cleaned;
  for (const el of template.content.querySelectorAll<HTMLElement>('[style]')) {
    const style = el.style;
    const accepted: Record<string, string> = {};
    if (['left', 'center', 'right', 'justify'].includes(style.textAlign))
      accepted['text-align'] = style.textAlign;
    if (FONTS.includes(style.fontFamily)) accepted['font-family'] = style.fontFamily;
    if (FONT_SIZES.includes(style.fontSize)) accepted['font-size'] = style.fontSize;
    for (const property of ['color', 'background-color']) {
      const value = style.getPropertyValue(property);
      const probe = document.createElement('span');
      const allowed = [...TEXT_COLORS, ...BACKGROUND_COLORS].some((color) => {
        probe.style.color = color;
        return probe.style.color === value;
      });
      if (allowed) accepted[property] = value;
    }
    el.removeAttribute('style');
    for (const [key, value] of Object.entries(accepted)) el.style.setProperty(key, value);
  }
  return template.innerHTML;
}

/** A styled heading is still indexed at its physical source line. */
export function pageHeading(line: string): { level: number; raw: string; html: boolean } | null {
  const markdown = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
  if (markdown) return { level: markdown[1].length, raw: markdown[2], html: false };
  const html = /^<h([1-6])\b[^>]*>(.*?)<\/h\1>\s*$/.exec(line.trim());
  if (!html) return null;
  const text = html[2]
    .replace(/<[^>]+>/g, '')
    .replace(
      /&(?:amp|lt|gt|quot|#39);/g,
      (entity) =>
        ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[entity]!,
    );
  return { level: Number(html[1]), raw: text, html: true };
}
