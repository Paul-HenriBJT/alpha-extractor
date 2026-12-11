// The connectors that come with the Extractor. To add your own, see CONNECTORS.md.
import { readContext, recognise } from '../connect.ts'
import type { CheckResult, Connector, ReadContext } from '../connect.ts'
import type { Item, Source } from '../types.ts'
import { feed, hackerNews } from './feed.ts'
import { json } from './json.ts'
import { reddit } from './reddit.ts'
import { x } from './x.ts'

// The order matters when something is pasted: a handle or r/name is claimed first,
// and the feed connector takes any other address.
export const BUILT_IN: Connector[] = [x, reddit, json, feed, hackerNews]

// Turns what someone pasted into a Source. Connectors you add are asked first.
export function checkSource(input: string, extra: Connector[] = []): Promise<CheckResult> {
  return recognise(input, [...extra, ...BUILT_IN])
}

// Reads one source with the connector for its kind.
export async function readSource(source: Source, ctx: ReadContext = readContext()): Promise<Item[]> {
  const connector = BUILT_IN.find((c) => c.kind === source.kind)
  if (!connector) throw new Error(`no connector for "${source.kind}"`)
  return connector.read(source, ctx)
}

export { feed, hackerNews, json, reddit, x }
