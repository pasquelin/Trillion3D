// The two cells' world (`cells.fixture.ts`) streamed with one cell loading at once, the eye on the
// far one: the load cap's tests, the slots' and the sources'.
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { PartitionFeed } from './sourceFeed.ts'
import { cutStandIn, io, noBudget, settled, sizedWhole, world } from './cells.fixture.ts'

/** The far cell, where the eye stands, and the near one 4 990 m off in a range of 6 000, the grids
 *  of the ranks `blocking` blocking on slow streaming, settled with one cell loading at once and
 *  `options` over it, `partition` handing its sources: its cells and the files it asked, each once,
 *  sorted. */
export async function farCell(
  blocking: readonly number[],
  options: Parameters<typeof resolveWorldStreaming>[0] = {},
  partition?: PartitionFeed,
) {
  const { cells, bytes } = await sizedWhole(world(0, null, [], [6000, 6000, 12000], blocking))
  const { port, asked } = io(bytes)
  port.streaming = resolveWorldStreaming({ worldStreamingMaxLoadingCells: 1, ...options })
  port.world = cutStandIn()
  if (partition) port.partition = partition
  await settled(cells, [5000, 0, 0], port, noBudget)
  return { cells, files: [...new Set(asked.map((url) => url.split('/').at(-1)))].sort() }
}
