/**
 * THE SHADOWS' CASTERS AT A COMPACTION OF THE SESSION'S RANKS (`../../../placement/ranks/rankMap.ts`),
 * between two images: the mobility follows the roots' renumbering in place (`mobilityRanks.ts`); on
 * the GPU the placements' buffer (`rootWords.ts`) — the words, the instances' state per view the GPU
 * wrote, the distances and the reaches — and the diff's memory of each placement (`castChanges.ts`)
 * are copied run by run into new buffers of the same room, submitted at once, the old ones retired
 * after the frame (`remadeByCopy`), as the reference's scene buffers follow a removal: what the
 * shadows cached of every placement that stays stays with it, and the room the ones let go leave is
 * unseen, so a root that joins there arrives as a new one. What the diff follows of the placements
 * between its runs follows them (`castDiffList.ts`). No page is staled. O(placements), once a
 * compaction.
 */
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { WebgpuLightState } from '../../../frame/backend/state/lights.ts'
import { remadeByCopy } from '../../../gpu/core/tableGrowth.ts'
import {
  copyRuns,
  holdRanks,
  keptBefore,
  runsWithin,
  type Renumbering,
} from '../../../placement/ranks/rankMap.ts'
import { renumberMoved } from '../../../placement/roots/rootMoves.ts'
import { ROOT_SECTION } from './rootWordsWgsl.ts'
import { CAST_STATE_WORDS, type CastChanges } from './castChanges.ts'

/** The sections of the placements' buffer, a word a placement each. */
const SECTIONS = Object.values(ROOT_SECTION)

/** The placements' buffer and the diff's memory at the placements `r` keeps, copied into new ones
 *  run by run, the count the placements' buffer holds written (see the module's note). */
function copyCasterTables(lights: WebgpuLightState, r: Renumbering) {
  const source = lights.mobilitySource,
    words = lights.rootWords,
    casts = lights.casts
  if (!source || !words) return
  const { device } = source
  // The buffer's own room, its sections' stride (`rootWordsLength`): the count lies after them.
  const room = (words.size / 4 - 1) / SECTIONS.length,
    placed = runsWithin(r, room)
  // The placements' buffer section by section; the diff's memory by the placements it holds.
  const [madeWords, madeState] = remadeByCopy(
    device,
    [words, casts?.state],
    (encoder, from, to, k) => {
      if (k)
        return copyRuns(encoder, from, to, runsWithin(r, casts!.stateRoots), CAST_STATE_WORDS * 4)
      for (const section of SECTIONS) copyRuns(encoder, from, to, placed, 4, section * room * 4)
    },
    'Trillion3D shadow casters compaction',
  )
  lights.rootWords = madeWords
  if (casts && madeState) casts.state = madeState
  source.count = lights.mobility.count
  device.queue.writeBuffer(madeWords!, words.size - 4, Uint32Array.of(source.count))
}

/** What the diff follows of the placements (`castDiffList.ts`) at the placements `r` keeps: the
 *  counts it and the state per view last followed, the placements their next walks owe. The frame's
 *  walk is empty between two images, taken by each. */
function renumberCastFollow(casts: CastChanges, r: Renumbering) {
  casts.followedRoots = keptBefore(r, casts.followedRoots)
  casts.stateFollowedRoots = keptBefore(r, casts.stateFollowedRoots)
  for (const list of [casts.named, casts.stateNamed]) renumberMoved(list, r)
}

/** The shadows' casters of `rt` follow every compaction of its ranks (see the module's note). */
export function holdCasterRanks({ layout, lights }: Pick<WebgpuPagesRuntime, 'layout' | 'lights'>) {
  holdRanks(layout, 'shadowCasters', ({ roots }) => {
    lights.mobility.renumber(roots)
    copyCasterTables(lights, roots)
    if (lights.casts) renumberCastFollow(lights.casts, roots)
  })
}
