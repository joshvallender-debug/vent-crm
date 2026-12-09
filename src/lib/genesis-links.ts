/**
 * Returns the parsed URL when `value` is an absolute `http:` or `https:` URL, and `undefined`
 * for every other value. React 18 renders a `javascript:` href as it is.
 */
export function safeHref(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
}
