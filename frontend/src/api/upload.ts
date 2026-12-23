import { t } from '../i18n';

/** The content of a chosen file, as the API takes uploads. */
export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      resolve(text.slice(text.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error(t('Could not read the file.')));
    reader.readAsDataURL(file);
  });
}
