/** CSP is placed before imported markup; the sandbox deliberately has an opaque origin. */
export const HTML_PREVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
export function sandboxedHtml(source: string): string {
  // Stop an imported document from overriding the restrictive policy or navigating itself.
  source = source.replace(/<meta\b[^>]*http-equiv\s*=\s*(['"]?)refresh\1[^>]*>/gi, '');
  return (
    '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
    HTML_PREVIEW_CSP +
    '"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    source
  );
}
