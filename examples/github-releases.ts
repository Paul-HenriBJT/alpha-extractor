// An example connector: the releases of a GitHub repository.
//
// To use it, name it in your extractor.json, then add a repository:
//   "connectors": ["./examples/github-releases.ts"]
//   ./extract add github.com/vercel/next.js
//
// A connector is one object. It recognises what was pasted, and it reads posts.
// GitHub answers 60 requests an hour without a key. Set GITHUB_TOKEN to get more.
import type { Connector } from '../src/connect.ts'
import { clean, get } from '../src/connectors/http.ts'

const REPO_RE = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/releases)?\/?$/

const githubReleases: Connector = {
  kind: 'github-releases',
  name: 'GitHub releases',
  about: 'The releases of a GitHub repository, as github.com/owner/name.',
  takes: 'The 10 latest releases: the name or tag, the link, the date, and the first 400 characters of the notes.',

  recognise: (input) => {
    const m = input.match(REPO_RE)
    if (!m) return null
    const repo = `${m[1]}/${m[2]}`
    return {
      key: `github-releases:${repo.toLowerCase()}`,
      kind: 'github-releases',
      name: `${repo} releases`,
      url: `https://github.com/${repo}/releases`,
      feed_url: `https://api.github.com/repos/${repo}/releases?per_page=10`,
    }
  },

  read: async (source, ctx) => {
    const token = ctx.env.GITHUB_TOKEN
    const res = await get(source.feed_url!, 10000, {
      Accept: 'application/vnd.github+json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    })
    if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`)
    const releases = (await res.json()) as any[]
    const repo = source.name.replace(/ releases$/, '')
    return releases
      .filter((r) => !r.draft)
      .map((r) => ({
        guid: String(r.id),
        title: clean(`${repo} ${r.name || r.tag_name}`, 220),
        url: r.html_url,
        snippet: clean(r.body ?? '', 400),
        published: new Date(r.published_at ?? r.created_at),
      }))
  },
}

export default githubReleases
