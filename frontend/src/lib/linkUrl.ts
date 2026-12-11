/** The address to show and copy for a link: its readable /s/{name} when it has one, else /r/{code}. */
export function linkShareUrl(link: { redirect_url: string | null; short_code: string | null; alias?: string | null }): string | null {
  const { redirect_url: url, short_code: code, alias } = link;
  if (!url || !code || !alias) return url;
  const tail = `/r/${code}`;
  return url.endsWith(tail) ? `${url.slice(0, -tail.length)}/s/${alias}` : url;
}
