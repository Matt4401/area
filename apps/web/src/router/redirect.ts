export const HOME_PATH = '/workflows';

/**
 * Where to go after signing in: only a path inside the app, never another
 * origin (`//evil.test`, `/\evil.test`, `https://…`), to avoid an open redirect.
 */
export function safeRedirect(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return HOME_PATH;
  if (value.startsWith('//') || value.startsWith('/\\')) return HOME_PATH;
  return value;
}
