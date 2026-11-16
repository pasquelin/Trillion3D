import type { ResolvedHeightFog } from '../../../../sdk-core/src/scene/core/fogHeight.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { sceneMedium, sceneShownFog } from './fogSettings.ts'

/**
 * THE VOLUME OBJECTS NO FOG SHOWS, named: a mesh wearing a volume material (`material.volume`) and
 * an object a host declares (`addFogVolume`) add to the medium of the fog's volume and are seen
 * nowhere else. Where the scene holds some and its fog builds no volume, the session says why on
 * `volume-without-volumetric-fog` (a warning), once while it lasts: said again only after the
 * objects or the volume came and went. It costs a count and a test a frame, no GPU work.
 */

/** @internal The reasons, by what is missing. */
export const VOLUME_UNSEEN = {
  noFog: 'the scene has no height fog (the sky module’s heightFog)',
  noVolume: 'its height fog has no volume (heightFog.volumetric)',
  turnedOff:
    'the run builds no volume (the fog module, fogEnabled, volumetricFogQuality, or a volume reaching nowhere)',
} as const

/** @internal Why the objects of the volume are seen nowhere under the scene's height fog `fog`,
 *  which builds a volume or not (`builds`): none where it builds one. */
export function volumeUnseenReason(fog: ResolvedHeightFog | undefined, builds: boolean) {
  if (builds) return undefined
  if (!fog) return VOLUME_UNSEEN.noFog
  return fog.volumetric ? VOLUME_UNSEEN.turnedOff : VOLUME_UNSEEN.noVolume
}

/** The runtimes whose objects are said to be unseen, until they are seen or gone. */
const said = new WeakSet<object>()

/** Says, once while it lasts, that the scene's volume objects are seen nowhere: it holds some and
 *  its fog builds no volume. Read at a frame's entry; nothing is read of the fog while it holds
 *  none. */
export function noticeVolumesUnseen(rt: WebgpuPagesRuntime) {
  const objects = rt.context.sceneVolumes?.count ?? 0
  const fog = objects ? sceneShownFog(rt) : undefined
  const reason = objects ? volumeUnseenReason(fog, !!fog && !!sceneMedium(rt, fog)) : undefined
  if (!reason) return void said.delete(rt)
  if (said.has(rt)) return
  said.add(rt)
  rt.diag.engineDiagnostic(
    'volume-without-volumetric-fog',
    `${objects} volume object(s) add to a fog volume the scene does not build: ${reason}`,
    { kind: 'warning', objects, reason },
  )
}
