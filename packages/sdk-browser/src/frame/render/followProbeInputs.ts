import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { atlasOn } from '../../lighting/surfaceAtlas/frame.ts'
import { casterMovesSeen, castersSettling } from '../prepare/castersSettling.ts'
import { cloudClock, probeInputsMoved } from './probeInputs.ts'
import { probeViewChange, VIEW_MOVED, VIEW_TURNED } from './probeView.ts'
import { viewKey } from '../backend/state/viewKey.ts'

/** `cloudClock` read of the image: the sky word's clouds (`skyCode`, none while its code is absent), the surface atlas where it runs. */
const timedInputs = (rt: WebgpuPagesRuntime) =>
  cloudClock(
    skyCode()?.skyStateOf(rt)?.sky?.clouds,
    rt.surfaceAtlas && atlasOn(rt) ? rt.surfaceAtlas.settings : undefined,
    rt.lights.store,
  )

/** The three pools of the bounce's probes: the world's, the translucent light volume's, the diffuse grid's. */
type FollowedPool = {
  inputsMoved(): void
  viewDrawn(view: object, moved: boolean, turned: boolean): void
}

/** `pool` told of an image drawn for `view`: what the view did (`change`), then whether the world moved. */
function tell(pool: FollowedPool | undefined, view: object, change: number, worldMoved: boolean) {
  if (!pool) return
  pool.viewDrawn(view, (change & VIEW_MOVED) !== 0, (change & VIEW_TURNED) !== 0)
  if (worldMoved) pool.inputsMoved()
}

/** Every pool told of the image: what the view it is drawn for did since its own last image (`probeViewChange`), and whether what the traces
 *  read moved (`probeInputsMoved`). Both are read at each image: each keeps what it saw. */
export function followProbeInputs(rt: WebgpuPagesRuntime, cam: EngineCamera, probes: FollowedPool) {
  const change = probeViewChange(rt.gpu, cam),
    worldMoved = probeInputsMoved(
      rt,
      rt.bounce.inputs,
      timedInputs(rt),
      castersSettling(rt),
      casterMovesSeen(rt),
    ),
    view = viewKey(rt.gpu)
  tell(probes, view, change, worldMoved)
  tell(rt.bounce.translucency?.probes, view, change, worldMoved)
  tell(rt.bounce.diffuseGrid?.probes, view, change, worldMoved)
}
