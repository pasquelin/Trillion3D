// The word the world gives a session of its sky, kept for the sky's code (`giveSky`, `skyGiven`),
// and the code once its family arrived (`skyCode`): the renderer reaches them through the door
// (`./engine.ts`), the code's life reads the word kept here (`./life.ts`).
import type { ResolvedSky } from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { families } from '../../session/host/families.ts'
import type { SceneCaptureHost } from './skyLight/captureScene.ts'

/** The sky's code once its family arrived, none before: read by what the family holds, never by an
 *  ask — a read starts no fetch. Allocation-free. */
export const skyCode = () => families.sky.held()

/** The word a session was last given of its sky (`Engine.applySky`), with the engine that draws the
 *  scene aside for its captured sky light, rewritten in place. */
interface GivenSky {
  sky: ResolvedSky | undefined
  scene: SceneCaptureHost
}

const given = new WeakMap<WebgpuPagesRuntime, GivenSky>()

/**
 * The world's sky for the session `rt` (`Engine.applySky`): the module's resolved parts, none when
 * the module is off, and the engine `scene` that draws the scene aside for a captured sky light —
 * kept, and taken by the sky's code at once where it arrived (`applySkyToRuntime`), as before it
 * moved. While it is absent nothing of the sky is drawn — no source is set, the image of a world
 * whose sky module is off —, and the code takes the word it finds kept at each frame's entry once
 * it arrived (`PassSlotCode.ask`): after the first image, its parts shown together once every one
 * is ready (`skyShown`), their programs asked off the frame meanwhile.
 */
export function giveSky(
  rt: WebgpuPagesRuntime,
  sky: ResolvedSky | undefined,
  scene: SceneCaptureHost,
) {
  const kept = given.get(rt)
  if (kept) {
    kept.sky = sky
    kept.scene = scene
  } else given.set(rt, { sky, scene })
  skyCode()?.applySkyToRuntime(rt, sky, scene)
}

/** The word the session `rt` was last given of its sky (`giveSky`), none before any. */
export const skyGiven = (rt: WebgpuPagesRuntime) => given.get(rt)
