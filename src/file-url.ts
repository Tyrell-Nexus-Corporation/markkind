// Eligibility for local preview, not evidence that a file contains Markdown.
export function isLocalFileTab(value: string): boolean {
  const url = new URL(value);
  return url.protocol === 'file:' && !url.host && !url.hash && !url.pathname.endsWith('/');
}
