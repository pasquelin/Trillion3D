import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { atlasOn } from '../../lighting/surfaceAtlas/frame.ts'
import { castersSettling } from '../prepare/castersSettling.ts'
import { cloudClock, probeInputsMoved } from './probeInputs.ts'
import { probeViewMoved } from './probeView.ts'

/** `cloudClock` read of the image: the sky word's clouds (`skyCode`, none while its code is absent), the surface atlas where it runs. */
const timedInputs = (rt: WebgpuPagesRuntime) =>
  cloudClock(
    skyCode()?.skyStateOf(rt)?.sky?.clouds,
    rt.surfaceAtlas && atlasOn(rt) ? rt.surfaceAtlas.settings : undefined,
    rt.lights.store,
  )

/** The pools of the bounce's probes — the world's, the translucent light volume's, the diffuse grid's — told where what they trace
 *  moved (`probeInputsMoved`), or the view they are traced for since its own last image (`probeViewMoved`). Both are read at each image:
 *  each keeps what it saw. */
export function followProbeInputs(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  probes: { inputsMoved(): void },
) {
  const viewMoved = probeViewMoved(rt.gpu, cam)
  const inputsMoved = probeInputsMoved(rt, rt.bounce.inputs, timedInputs(rt), castersSettling(rt))
  if (!viewMoved && !inputsMoved) return
  probes.inputsMoved()
  rt.bounce.translucency?.probes?.inputsMoved()
  rt.bounce.diffuseGrid?.probes?.inputsMoved()
}
