/** Only same-app paths are allowed as a post-login target ("/x", never "//host" or "/\\host"). */
export function safeRedirect(value: unknown, fallback = '/institutes'): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return fallback;
  }
  return value;
}
