import type { CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import type { CloudSetup } from './cloudModes.ts'
import type { CloudTraceKey } from './traceExtraLayout.ts'
import type { CloudViewPrograms } from './viewPrograms.ts'
import { cloudProgramsReady } from './viewResolve.ts'

/** What an image of a view's clouds is drawn with: the part, the programs of the air's shape, the
 *  setup and the key, and the options of the passes beside the trace — the haze laid by a pass of
 *  its own (`hazed`), the corners the empty-space table reads (`corners`). */
export interface CloudDrawn {
  readonly part: CloudPart
  readonly programs: CloudViewPrograms
  readonly setup: CloudSetup
  readonly key: CloudTraceKey
  readonly hazed: boolean
  readonly corners: boolean
}

/** What a view keeps of the clouds it drew (`CloudViewGpu.last`): what its last image that drew
 *  them drew them with. */
interface CloudDrawnLast {
  drawnWith?: CloudDrawn
}

/**
 * What the view's image draws its clouds with: `wanted`, once every program it needs is compiled
 * (`cloudProgramsReady`, `water` making the composition behind the single-layer water ahead); while
 * one made after the session's first image compiles — clouds that appear, a quality or a sun's
 * shadow that makes another key —, what the view last drew them with, where it still serves — the
 * same air's programs, the same kind of trace (`direct`), and its lamps' grid still given (`tiles`)
 * —: the old key's programs, swapped for the new ones as they land; else none, the image without its
 * clouds. Never a frame held for them, nor a still view drawn while they compile: their landing
 * draws every view again (`cloudViewProgramsOf`'s `settled`), and so does a refused one's retry.
 */
export function cloudDrawnWith(
  last: CloudDrawnLast,
  wanted: CloudDrawn,
  water: boolean,
  tiles: boolean,
): CloudDrawn | undefined {
  const { programs, setup, key, hazed, corners } = wanted
  if (cloudProgramsReady(programs, setup, key, hazed, corners, water))
    return (last.drawnWith = wanted)
  const held = last.drawnWith
  const serves =
    held?.programs === programs &&
    held.setup.direct === setup.direct &&
    (tiles || !held.key.localLights)
  return serves ? held : undefined
}
