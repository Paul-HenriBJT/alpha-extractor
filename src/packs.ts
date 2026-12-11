import type { Source } from './types.ts'

// Ready-made sets of sources, each with the topics it stands for. A pack is only a starting point:
// any source can be added or removed, and an Extractor works with no pack at all.
export type Pack = { id: string; name: string; topics: string; sources: Source[] }

const rss = (name: string, url: string, feed_url: string): Source => ({
  key: `rss:${feed_url}`,
  kind: 'rss',
  name,
  url,
  feed_url,
})
const x = (handle: string): Source => ({
  key: `x:${handle.toLowerCase()}`,
  kind: 'x',
  name: `@${handle}`,
  url: `https://x.com/${handle}`,
})
const hn = (name: string, feed_url: string): Source => ({
  key: `hn:${feed_url}`,
  kind: 'hn',
  name,
  url: 'https://news.ycombinator.com/',
  feed_url,
})

export const PACKS: Pack[] = [
  {
    id: 'ai',
    name: 'AI',
    topics: 'new AI models and releases, AI research results, AI agents, AI tools for builders',
    sources: [
      x('karpathy'),
      x('simonw'),
      x('swyx'),
      x('emollick'),
      x('AnthropicAI'),
      x('OpenAI'),
      x('GoogleDeepMind'),
      rss('OpenAI News', 'https://openai.com/news/', 'https://openai.com/news/rss.xml'),
      rss('Google DeepMind', 'https://deepmind.google/blog/', 'https://deepmind.google/blog/rss.xml'),
      rss('Google AI', 'https://blog.google/technology/ai/', 'https://blog.google/technology/ai/rss/'),
      rss('Hugging Face', 'https://huggingface.co/blog', 'https://huggingface.co/blog/feed.xml'),
      rss('Simon Willison', 'https://simonwillison.net/', 'https://simonwillison.net/atom/everything/'),
      rss('Latent Space', 'https://www.latent.space/', 'https://www.latent.space/feed'),
      rss('Import AI', 'https://importai.substack.com/', 'https://importai.substack.com/feed'),
      rss('One Useful Thing', 'https://www.oneusefulthing.org/', 'https://www.oneusefulthing.org/feed'),
      rss('Interconnects', 'https://www.interconnects.ai/', 'https://www.interconnects.ai/feed'),
      rss('Understanding AI', 'https://www.understandingai.org/', 'https://www.understandingai.org/feed'),
      rss("Ben's Bites", 'https://www.bensbites.com/', 'https://www.bensbites.com/feed'),
      rss('MIT Technology Review AI', 'https://www.technologyreview.com/topic/artificial-intelligence/', 'https://www.technologyreview.com/topic/artificial-intelligence/feed'),
      rss('The Verge AI', 'https://www.theverge.com/ai-artificial-intelligence', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'),
      rss('Ars Technica AI', 'https://arstechnica.com/ai/', 'https://arstechnica.com/ai/feed/'),
      hn('Hacker News front page', 'https://hnrss.org/frontpage?points=100'),
    ],
  },
  {
    id: 'startups',
    name: 'Startups and VC',
    topics: 'funding rounds, new startups, venture capital moves, founder lessons, acquisitions',
    sources: [
      x('paulg'),
      x('garrytan'),
      x('pmarca'),
      x('levie'),
      x('ycombinator'),
      x('eladgil'),
      rss('TechCrunch Venture', 'https://techcrunch.com/category/venture/', 'https://techcrunch.com/category/venture/feed/'),
      rss('Crunchbase News', 'https://news.crunchbase.com/', 'https://news.crunchbase.com/feed/'),
      rss('StrictlyVC', 'https://www.strictlyvc.com/', 'https://www.strictlyvc.com/feed/'),
      rss('Sifted', 'https://sifted.eu/', 'https://sifted.eu/feed'),
      rss('EU-Startups', 'https://www.eu-startups.com/', 'https://www.eu-startups.com/feed/'),
      rss('Y Combinator blog', 'https://www.ycombinator.com/blog', 'https://www.ycombinator.com/blog/rss'),
      rss('Paul Graham essays', 'https://paulgraham.com/articles.html', 'https://paulgraham.com/rss.html'),
      rss('AVC', 'https://avc.xyz/', 'https://avc.xyz/feed'),
      rss('Tomasz Tunguz', 'https://tomtunguz.com/', 'https://tomtunguz.com/index.xml'),
      rss('SaaStr', 'https://www.saastr.com/', 'https://www.saastr.com/feed/'),
      rss("Lenny's Newsletter", 'https://www.lennysnewsletter.com/', 'https://www.lennysnewsletter.com/feed'),
      rss('Not Boring', 'https://www.notboring.co/', 'https://www.notboring.co/feed'),
      rss('Stratechery', 'https://stratechery.com/', 'https://stratechery.com/feed/'),
      rss('Techmeme', 'https://www.techmeme.com/', 'https://www.techmeme.com/feed.xml'),
      rss('Bloomberg Technology', 'https://www.bloomberg.com/technology', 'https://feeds.bloomberg.com/technology/news.rss'),
      hn('Show HN', 'https://hnrss.org/show?points=50'),
    ],
  },
  {
    id: 'dev',
    name: 'Developer tools',
    topics: 'new developer tools and launches, infrastructure, programming languages, engineering practice',
    sources: [
      x('rauchg'),
      x('levelsio'),
      x('github'),
      x('supabase'),
      x('vercel'),
      rss('GitHub blog', 'https://github.blog/', 'https://github.blog/feed/'),
      rss('Vercel', 'https://vercel.com/blog', 'https://vercel.com/atom'),
      rss('Cloudflare blog', 'https://blog.cloudflare.com/', 'https://blog.cloudflare.com/rss/'),
      rss('The Pragmatic Engineer', 'https://newsletter.pragmaticengineer.com/', 'https://newsletter.pragmaticengineer.com/feed'),
      rss('Changelog', 'https://changelog.com/', 'https://changelog.com/feed'),
      rss('Lobsters', 'https://lobste.rs/', 'https://lobste.rs/rss'),
      rss('Supabase blog', 'https://supabase.com/blog', 'https://supabase.com/rss.xml'),
      rss('TypeScript blog', 'https://devblogs.microsoft.com/typescript/', 'https://devblogs.microsoft.com/typescript/feed/'),
      rss('Rust blog', 'https://blog.rust-lang.org/', 'https://blog.rust-lang.org/feed.xml'),
      rss('InfoQ', 'https://www.infoq.com/', 'https://feed.infoq.com/'),
      rss('Martin Fowler', 'https://martinfowler.com/', 'https://martinfowler.com/feed.atom'),
      rss('Stack Overflow blog', 'https://stackoverflow.blog/', 'https://stackoverflow.blog/feed/'),
      hn('Show HN', 'https://hnrss.org/show?points=50'),
    ],
  },
]

export const DEFAULT_PACKS = ['ai', 'startups']

export function packSources(ids: string[]): Source[] {
  const seen = new Set<string>()
  const out: Source[] = []
  for (const p of PACKS) {
    if (!ids.includes(p.id)) continue
    for (const s of p.sources) {
      if (seen.has(s.key)) continue
      seen.add(s.key)
      out.push(s)
    }
  }
  return out
}

export function defaultFocus(ids: string[]): string {
  return PACKS.filter((p) => ids.includes(p.id))
    .map((p) => p.topics)
    .join('; ')
}
