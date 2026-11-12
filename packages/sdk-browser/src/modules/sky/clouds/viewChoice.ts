import type { CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import type { CloudSetup } from './cloudModes.ts'
import type { CloudTraceKey } from './traceExtraLayout.ts'
import type { CloudViewFrame } from './viewGroups.ts'
import type { CloudViewPrograms } from './viewPrograms.ts'
import { cloudProgramsReady } from './viewResolve.ts'

/** What an image of a view's clouds is drawn with: the part, the programs of the air's shape, the
 *  setup and the key, and the options of the passes beside the trace — the haze laid by a pass of
 *  its own (`hazed`), the corners the empty-space table reads (`corners`) —; and what this image
 *  hands them, written over the set it is drawn with (`cloudDrawnWith`): the shadow maps, the sun's
 *  shadow channel, the lamps' tile lists (none where the image lists no lamp). One record an image. */
export interface CloudDrawn {
  readonly part: CloudPart
  readonly programs: CloudViewPrograms
  readonly setup: CloudSetup
  readonly key: CloudTraceKey
  readonly hazed: boolean
  readonly corners: boolean
  maps: CloudViewFrame['hazeMaps']['maps']
  channel: number
  tileLights: GPUBuffer | undefined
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
 * same air's programs, the same kind of trace (`direct`), and its lamps' grid still given
 * (`tileLights`) —: the old key's programs, given this image's maps, channel and lamps, swapped for
 * the new ones as they land; else none, the image without its clouds. Never a frame held for them,
 * nor a still view drawn while they compile: their landing draws every view again
 * (`cloudViewProgramsOf`'s `settled`), and so does a refused one's retry.
 */
export function cloudDrawnWith(
  last: CloudDrawnLast,
  wanted: CloudDrawn,
  water: boolean,
): CloudDrawn | undefined {
  const { programs, setup, key, hazed, corners, tileLights } = wanted
  if (cloudProgramsReady(programs, setup, key, hazed, corners, water))
    return (last.drawnWith = wanted)
  const held = last.drawnWith
  if (
    held?.programs !== programs ||
    held.setup.direct !== setup.direct ||
    (!tileLights && held.key.localLights)
  )
    return undefined
  held.maps = wanted.maps
  held.channel = wanted.channel
  held.tileLights = tileLights
  return held
}
