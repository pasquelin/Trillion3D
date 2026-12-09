// The engine's depth at a reference (#1598): its opaque depth target (`Trillion3D opaque depth`,
// depth32float, reversed and infinite — `near / distance`, 0 at the sky), read back as the
// reference's last sample left it, at full 32-bit precision. No engine call hands a depth, and a
// picture of 8 bits would hold 256 depths: the bench keeps the targets of that label as the
// engine's devices make them and copies the newest of the picture's size, as the GPU proofs read
// targets (`tests/gpu/visibility/ownDepthPage.ts`). Made with `COPY_SRC` by the engine itself
// (`frame/prepare/targets.ts`): nothing of the target is changed by the read.
import { hookAfter, type Proto } from '../page/hook.ts'
import { readTexture } from '../../../tests/kit/device/computeReadback.ts'
import type { CaptureGpu } from './captureGpu.ts'

/** The label of the engine's opaque depth target, before its session's mark (`@t3d:n`). */
const DEPTH_LABEL = 'Trillion3D opaque depth'

/** The depth targets kept, the newest last: a few, the engine making one a render size. */
const KEPT = 8

/** The depth targets the engine's devices made since `watchDepth`, `null` before. */
let made: GPUTexture[] | null = null

/** Keeps the engine's depth targets as its devices make them, from now on: called before the page
 *  opens its session; once a process. */
export function watchDepth() {
  if (made) return
  const kept: GPUTexture[] = (made = [])
  hookAfter(GPUDevice.prototype as unknown as Proto, 'createTexture', (_, [given], texture) => {
    const { label } = given as GPUTextureDescriptor
    if (label?.split(' @')[0] !== DEPTH_LABEL) return
    kept.push(texture as GPUTexture)
    if (kept.length > KEPT) kept.shift()
  })
}

/**
 * The engine's reversed depth of each pixel of a `width × height` picture, rows top first: the
 * newest depth target of that size read back. Refused by name where none was watched or made.
 */
export async function readDepth(gpu: CaptureGpu, device: GPUDevice, width: number, height: number) {
  const texture = made?.findLast((each) => each.width === width && each.height === height)
  if (!texture)
    throw new Error(
      `BENCH_GHOST_DEPTH: no ${DEPTH_LABEL} of ${width}×${height} (made: ${made?.map((each) => `${each.width}×${each.height}`).join(', ') || 'none watched'})`,
    )
  // The copy is encoded in the read's synchronous part, so `quiet` keeps it uncounted.
  const rows = gpu.quiet(() =>
    readTexture(device, texture, 4, { width, height, aspect: 'depth-only' }),
  )
  return new Float32Array((await rows).buffer)
}
