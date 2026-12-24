import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { atlasOn } from '../../lighting/surfaceAtlas/frame.ts'
import { castersSettling } from '../prepare/castersSettling.ts'
import { cloudClock, probeInputsMoved } from './probeInputs.ts'

/** `cloudClock` read of the image: the sky word's clouds (`skyCode`, none while its code is absent), the surface atlas where it runs. */
const timedInputs = (rt: WebgpuPagesRuntime) =>
  cloudClock(
    skyCode()?.skyStateOf(rt)?.sky?.clouds,
    rt.surfaceAtlas && atlasOn(rt) ? rt.surfaceAtlas.settings : undefined,
    rt.lights.store,
  )

/** The pools of the bounce's probes — the world's, the translucent light volume's, the diffuse grid's — told where what they trace
 *  moved (`probeInputsMoved`). */
export function followProbeInputs(rt: WebgpuPagesRuntime, probes: { inputsMoved(): void }) {
  if (!probeInputsMoved(rt, rt.bounce.inputs, timedInputs(rt), castersSettling(rt))) return
  probes.inputsMoved()
  rt.bounce.translucency?.probes?.inputsMoved()
  rt.bounce.diffuseGrid?.probes?.inputsMoved()
}
