import { families } from '../../../session/host/families.ts'
import type { PartitionFeed } from '../../../geometry/partition/sourceFeed.ts'
import type { PartitionLife } from '../../../session/world/worldModules.ts'

/**
 * THE WORLD PARTITION MODULE'S LIFE IN A WORLD (`PartitionLife`), over the world's feed `feed`,
 * which every session the world opens reads at each frame: whether it runs (`PartitionFeed.running`,
 * which the page's calls on it read, written only once it stopped); its part `hlod` turned writes the feed's
 * word on the HLOD actors (`PartitionFeed.hlod`) and asks an image (`invalidate`) — off, that
 * image's frame lets go of every HLOD cell its partitions hold, as `hlodEnabled: false` does;
 * on, the setting decides again —, nothing where the word stands so already. The stop lets go of
 * what the page's partition holds (`releasePartition`, the family's where it arrived: no partition
 * came before it) — its sources, its grids' ranges, its cells' listeners — and turns the HLOD actors
 * off; the start takes nothing of the page's back, and turns them as the part says. A world being
 * disposed (`disposed`) turns nothing and lets go of nothing: its stop writes the module's word
 * alone, so the page's calls on its partition read it off and are refused as a world disposed's
 * (`refusePartitionOff`).
 */
export function createPartitionLife(
  feed: PartitionFeed,
  invalidate: () => void,
  disposed: () => boolean,
): PartitionLife {
  const turn = (hlod: boolean) => {
    if (disposed() || (feed.hlod !== false) === hlod) return
    feed.hlod = hlod
    invalidate()
  }
  return {
    start(hlod) {
      if (feed.running === false && !disposed()) feed.running = true
      turn(hlod)
    },
    stop() {
      feed.running = false
      if (disposed()) return
      families.partition.held()?.releasePartition(feed)
      turn(false)
    },
    hlod: turn,
  }
}
