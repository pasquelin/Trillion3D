import { kernelRanks, packedList } from './hostRanks.fixture.ts'
import type { HostRetentionDelta } from './types.ts'

/** The pages a frame keeps, told to a streamer the way the engine tells them: as the rank delta
 *  from the last list to `held`, the ranks those of `urls` — a catalogue of a page a rank, `held`
 *  its cut. */
export function retained(
  streamer: { retainRanks(delta: HostRetentionDelta): unknown },
  urls: readonly string[],
) {
  const pages = urls.map((_, rank) => ({ requestIndex: rank }))
  const ranks = kernelRanks(urls.length, pages, [], urls)
  return (held: readonly string[]) => {
    const cut = held.map((url) => urls.indexOf(url)).filter((page) => page >= 0)
    const shown = packedList(ranks.shown, [])
    streamer.retainRanks(ranks.delta.retain(shown, packedList(ranks.cut, cut)))
  }
}
