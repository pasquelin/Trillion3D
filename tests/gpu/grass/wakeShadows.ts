// The blades' shadows the grass-wake proof's page reads (`wakePage.ts`): what each variety's shadows
// counted at the image drawn last, read back from the engine's runtime of the world the page opens,
// and the shadows' resolution bias that image was drawn at.
import {
  BLADE_SHADOW_COUNTERS,
  BLADE_SHADOW_WORD,
  bladeShadowCastOf,
  bladeShadowCasts,
  bladeShadowDemandOf,
  bladeShadowKeys,
} from '../../../packages/sdk-browser/src/modules/terrain/kit.fixture.ts'
import { readWords } from '../../kit/device/computeReadback.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'

/** What the blades' shadows of one variety counted at an image (`BLADE_SHADOW_WORD`): the pages
 *  listed in the moving pose, those the room refused, and the cells and items the moving ones
 *  asked, their one word read as its two fields (`demand`, `bladeShadowDemandOf`). */
export type ShadowCounts = Record<Exclude<keyof typeof BLADE_SHADOW_WORD, 'demand'>, number> & {
  demand: { cells: number; items: number }
}

/** The shadows' resolution bias at an image, in levels: the page pool's (`pool`, the pressure the
 *  pool's feedback raises, `PagedShadowCacheManager.pressureBias`) and the memory grant's
 *  (`memory`, the halvings of a pool made smaller than asked). Either one moves every map's level,
 *  so the pages the blades and their wake are drawn in: the proof reads its images at one bias. */
export type ShadowBias = { pool: number; memory: number }

/** The shadows' casts counted before the frame drawn last (`bladeShadowCasts`): a variety's
 *  counters stamped past it were written at that frame. */
let castsBefore = 0

/** Counts the casts before the frame about to be drawn (`castsBefore`). */
export function markCasts() {
  castsBefore = bladeShadowCasts()
}

/** The engine's runtime of the world the page opens (`keepWorldRuntime`): what the shadows'
 *  counters are read back from. */
export const runtime = keepWorldRuntime()

/** What each variety's shadows counted at the image drawn last (`drawn`), its counters copied
 *  back (`readWords`) once the image landed where that image's pass wrote them (`castAt`); none
 *  counted where the pass did not run for it at that image — its counters then hold an older
 *  image's. Their lists are found, never asked, so the read keeps none alive. */
export async function shadowCounts(): Promise<ShadowCounts[]> {
  const rt = runtime(),
    device = rt?.gpu.device
  if (!rt || !device) throw new Error('the world opened no runtime to read the shadows from')
  const counts: ShadowCounts[] = []
  for (const key of bladeShadowKeys(rt.gpu)) {
    const cast = bladeShadowCastOf(rt.gpu, key)
    const words =
      cast && cast.castAt > castsBefore
        ? await readWords(device, cast.counters, 4 * BLADE_SHADOW_COUNTERS)
        : new Uint32Array(BLADE_SHADOW_COUNTERS)
    const named = Object.entries(BLADE_SHADOW_WORD).map(([name, at]) => [name, words[at]!])
    const [cells, items] = bladeShadowDemandOf(words[BLADE_SHADOW_WORD.demand]!)
    counts.push({ ...Object.fromEntries(named), demand: { cells, items } } as ShadowCounts)
  }
  return counts
}

/** The shadows' resolution bias the image drawn last was drawn at (`ShadowBias`). */
export function shadowBias(): ShadowBias {
  const lights = runtime()?.lights
  return {
    pool: lights?.pagedShadow?.state.cache.pressureBias ?? NaN,
    memory: lights?.memory.bias ?? NaN,
  }
}
