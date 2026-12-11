// How every connector asks the outside world: one user agent, a time limit, no cache.
export const USER_AGENT = 'Mozilla/5.0 (compatible; AlphaExtract/1.0; +https://alpha-extract.nanocorp.app)'

export async function get(url: string, timeoutMs = 9000, headers: Record<string, string> = {}) {
  return fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  })
}

// Strips markup from a title or a text and cuts it to length.
export function clean(html: string, max = 400): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '-')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}
