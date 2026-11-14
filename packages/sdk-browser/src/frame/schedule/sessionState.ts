import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { CameraPose } from '../../../../sdk-core/src/contracts/base.ts'
import type { DiagnosticMode } from '../../../../sdk-core/src/diagnostic/views.ts'
import type { PreparedExplorer } from '../../session/prepare.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { HlodCellView } from '../../geometry/hlod/hlodCellView.ts'

/** Puts `camera` on `pose`: its position, optics and aim (`target`, written with the pose's
 *  point, which is also the camera's `viewTarget`), its matrices composed; it then draws from no
 *  page camera (`ViewCamera.drawnFrom`). The one way a session's camera, or a view of its own,
 *  takes a pose. */
export function poseCamera(camera: ViewCamera, pose: CameraPose, target: Vector3) {
  camera.drawnFrom = undefined
  camera.position.fromArray(pose.position)
  camera.fov = pose.fov
  camera.near = pose.near
  camera.far = pose.far
  camera.lookAt(target.fromArray(pose.target))
  camera.updateProjectionMatrix()
  camera.setViewTarget(target)
  camera.updateMatrixWorld()
}

/** The mutable state of one session; every service reads and writes this same object. */
export type SessionState = {
  disposed: boolean
  diagnostic: DiagnosticMode
  /** The HLOD cell the view shows alone or over the rest (`world.diagnostic.hlodCell`), none by
   *  default: read by every frame's partitions (`../../scene/drive/partitionFrame.ts`). */
  hlodCell: HlodCellView | null
  /** Frames drawn since the session opened: the frame number its diagnostics carry. */
  frame: number
  /** Whether its frames draw their image (`MeasuredWorldOptions.drawing`): false, each is lived
   *  without one (`MeasuredWorld.live`), and counts no frame. */
  drawing: boolean
  loaded: number
  pageBytesRead: number
}

export function createSessionState(
  prepared: PreparedExplorer,
  drawing: boolean,
  signal?: AbortSignal,
) {
  const { camera, center } = prepared
  // What the session read before its first frame — the pages it preloads among them — its queue
  // counted.
  const { loaded, bytesRead } = prepared.pageSources.streamer.stats()
  const state: SessionState = {
    disposed: false,
    diagnostic: 'beauty',
    hlodCell: null,
    frame: 0,
    drawing,
    loaded,
    pageBytesRead: bytesRead,
  }
  /** What the session owns beside its engine — controls, listeners —, disposed with it. */
  const ownedControls: { dispose(): void }[] = []
  const lookAtTarget = center.clone()
  const check = () => {
    if (state.disposed) throw new Error('MeasuredWorld disposed')
    signal?.throwIfAborted()
  }
  const setPose = (pose: CameraPose) => poseCamera(camera, pose, lookAtTarget)
  return { state, ownedControls, lookAtTarget, check, setPose }
}
