// The same physical camera (near 2.8, far 12) and a tilted transparent tile that crosses the near
// plane, while only the clip convention a host declares changes: none, then a `[0, 1]` clip range
// (`coordinateSystem`, a field a host camera may carry), then none again. The engine
// never reads it: it composes its own projection, in reversed depth and with an infinite far plane
// (`readCameraWorld`, `depthConvention.ts`). The image must stay identical pixel for pixel, and the
// held image stay held: nothing is left to recompute when the host declares its convention.
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { cameraFace, release, engine } from '../../kit/device/sharedSceneProof.ts'
import { image, redCount } from '../../kit/device/sceneImageProof.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { runPasses } from '../../kit/device/deviceProof.ts'
import { TILE, transformScene } from '../placement/transformScene.ts'

/** Frames rendered under each convention: enough for the image to be held. */
const FRAMES = 6
/** A clip convention a host may declare on its camera: the `[0, 1]` depth range, as a number. */
const DECLARED_CONVENTION = 2001

/**
 * One pass: the tilted tile with no declared convention until held, then under a
 * declared convention, then with the declaration removed. The physical view — position, look, near,
 * far, field — never moves.
 */
async function sequence(device: GPUDevice, events: unknown[]) {
  const scene = transformScene()
  const { backend, canvas } = engine(scene, device, (e) => events.push(e))
  const camera = cameraFace()
  camera.near = 2.8
  camera.far = 12
  camera.updateProjectionMatrix()
  const frames: { name: string; held: boolean | null | undefined }[] = []
  /** `FRAMES` frames under `convention` (none declared when absent), named by `phase`: the last
   *  one's pixels. */
  const under = async (phase: string, convention?: number) => {
    const declared = camera as unknown as { coordinateSystem?: number }
    if (convention === undefined) delete declared.coordinateSystem
    else declared.coordinateSystem = convention
    camera.updateProjectionMatrix()
    let pixels: Uint8Array | undefined
    for (let i = 0; i < FRAMES; i++) {
      const frame = await image(backend, camera)
      frames.push({ name: `${phase}-${i}`, held: frame.metrics.frameHeld })
      pixels = frame.pixels
    }
    if (!pixels) throw new Error('no frame was rendered')
    return pixels
  }
  try {
    await backend.prepare()
    // Tilted about y, the tile's corners leave the z = 0 plane: at near 2.8, one passes in front
    // of the camera's near plane rather than behind it.
    if (!backend.setTransform) throw new Error('the backend has no setTransform')
    backend.setTransform(TILE, new Float32Array(new Matrix4().makeRotationY(0.9).elements))
    const own = await under('own')
    const webgpu = await under('webgpu', DECLARED_CONVENTION)
    const back = await under('back')
    return {
      frames,
      red: redCount(own),
      toWebgpu: compareImages(own, webgpu).differentPixels,
      back: compareImages(own, back).differentPixels,
    }
  } finally {
    release(backend, canvas, scene)
  }
}

export function runConventionFlip() {
  return runPasses(sequence)
}
