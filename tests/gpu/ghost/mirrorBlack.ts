// Black on a mirror (#1598): a ray of the reflections that leaves the screen goes on into the scene,
// and one that meets nothing there in a room without a sky comes back black
// (`reflectionEnvironment`, `lighting/reflections/field.ts`). The owner saw it on the mirror's chart
// at rest — under the block, at the pillar's foot, at the near corners —, where the engine's
// reference draws the room and the block. So the proof of a chart whose mirror declares its places
// (`GhostDressed.mirrorPlaces`, `bench/kit/charts/reflection.ts`) counts, by place, the pixels the
// live image draws black where the truth image draws something: none is right.
import type { ChartBox, ChartPose } from '../../../bench/kit/charts/chart.ts'
import { coverOf, type Screen } from './wake.ts'

/** Black, in display levels: no channel above it. The room's darkest lit grey, its background
 *  (`#5e5e5e`, 94), is far above it. */
const BLACK = 8

const isBlack = (image: Uint8Array, i: number) =>
  image[i]! <= BLACK && image[i + 1]! <= BLACK && image[i + 2]! <= BLACK

/** For each of `places` seen at `pose`, the pixels `live` draws black and `reference` does not. */
export function blackByPlace(
  live: Uint8Array,
  reference: Uint8Array,
  screen: Screen,
  pose: ChartPose,
  places: Readonly<Record<string, ChartBox>>,
) {
  const counts: Record<string, number> = {}
  for (const [name, box] of Object.entries(places)) {
    const mask = coverOf(screen, pose, [box])
    let black = 0
    for (let p = 0; p < mask.length; p++)
      if (mask[p] && isBlack(live, 4 * p) && !isBlack(reference, 4 * p)) black++
    counts[name] = black
  }
  return counts
}
