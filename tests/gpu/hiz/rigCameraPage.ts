// A moved host rig on the real engine: the scene does not move, the view does. The camera is the
// child of a rig the host moves and walks nothing up; the engine's camera-pose contract must
// resolve the chain. The cut's occlusion projects its boxes each frame from the matrices the frame
// sends it, so what is left to prove is the rig resolution: two frames per pose — the one after the
// move and the one that does not move —, each compared byte for byte to a fresh engine placed at
// once at the same world pose.
import { Group } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { EngineDiagnostic } from '../../../packages/sdk-browser/src/diagnostic/events/types.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import { cameraFace } from '../../kit/device/sharedSceneProof.ts'
import { countsStep, image } from '../../kit/device/sceneImageProof.ts'
import { occluderEngine, onOccluderScene, slabPixels } from './occluderScene.ts'

/** Rig poses; the camera itself never changes its local pose. */
const POSES = [0, 0.35, 0.7, 1.05, 1.4]

/** Bytes that differ between two images. */
const differingBytes = (a: Uint8Array, b: Uint8Array) => {
  let n = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++
  return n
}

/** Draw calls the frame encoded: none on a held frame. */
const draws = (backend: Engine) => countsStep(backend, 'encode')?.drawCalls ?? null

/** A pose rendered by an engine that never saw another, its camera parentless: the witness. */
async function freshPose(
  device: GPUDevice,
  x: number,
  onDiagnostic: (e: EngineDiagnostic) => void,
) {
  const { backend, release } = occluderEngine(device, onDiagnostic)
  try {
    await backend.prepare()
    return (await image(backend, cameraFace(x))).pixels.slice()
  } finally {
    release()
  }
}

/** One rig pose: the clusters the moved and the still image drew, the draw calls each frame encoded, whether the still frame was held, the
 *  slab's pixels, and the bytes each frame differs from the witness on. */
interface RigStep {
  x: number
  clusters: number | null | undefined
  /** The clusters the still image after it drew: the same pose, the pyramid of the moved image. */
  clustersStill: number | null | undefined
  drawsMoved: number | null
  drawsStill: number | null
  stillHeld: boolean | null | undefined
  slab: number
  gapMoved: number
  gapStill: number
}

export function runRigCamera() {
  // The camera's one local pose, set once: the rig carries the whole move.
  const camera = cameraFace(0),
    rig = new Group()
  rig.add(camera)
  return onOccluderScene<RigStep>(
    { stageProfile: true },
    async (backend, device, onDiagnostic, steps) => {
      // A view's first image is a cut in ONE pass — it has no previous pyramid to test against — and
      // draws everything in the main pass (`visibility/passes/passes.ts`, `frame/render/cutPyramid.ts`):
      // fewer draw calls than every image after it. One image at the first pose, the rig not moved,
      // gives the view its pyramid, so that every pose below counts the same two-pass draws.
      await image(backend, camera)
      for (const x of POSES) {
        // The host writes the rig and nothing else: neither `updateMatrixWorld` nor the camera.
        rig.position.x = x
        const moved = await image(backend, camera)
        const drawsMoved = draws(backend)
        // Nothing moves any more: the image must stay the witness's, drawn, not held.
        const still = await image(backend, camera)
        const witness = await freshPose(device, x, onDiagnostic)
        steps.push({
          x,
          clusters: moved.metrics.clusters,
          clustersStill: still.metrics.clusters,
          drawsMoved,
          drawsStill: draws(backend),
          stillHeld: still.metrics.frameHeld,
          slab: slabPixels(moved.pixels),
          gapMoved: differingBytes(moved.pixels, witness),
          gapStill: differingBytes(still.pixels, witness),
        })
      }
    },
  )
}
