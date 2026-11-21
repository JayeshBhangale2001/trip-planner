import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';
export const PageTools = registerPlugin<{
  print(options: { name: string }): Promise<void>;
  exportMarkdown(options: { name: string; text: string }): Promise<void>;
  exportFile(options: { name: string; mimeType: string; base64: string }): Promise<void>;
}>('PageTools');
export const MAX_NATIVE_EXPORT_BYTES = 16 * 1024 * 1024;
/** Web download or the installed Android app's native export/share sheet. */
export async function exportFile(blob: Blob, name: string): Promise<void> {
  if (isNativeApp()) {
    if (blob.size > MAX_NATIVE_EXPORT_BYTES)
      throw Error(
        'Android file exports are limited to 16 MB. Use the website for larger vault backups.',
      );
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(Error('Could not read the file for export.'));
      reader.onload = () => {
        const result = String(reader.result ?? ''),
          comma = result.indexOf(',');
        if (comma < 0) reject(Error('Could not encode the export.'));
        else resolve(result.slice(comma + 1));
      };
      reader.readAsDataURL(blob);
    });
    await PageTools.exportFile({
      name,
      mimeType: (blob.type || 'application/octet-stream').split(';')[0]!,
      base64,
    });
    return;
  }
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
