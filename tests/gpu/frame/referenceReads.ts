// What the reference capture's proof reads of a world (`referenceCapturePage.ts`): its reference, the
// view it shows, and the pixels of either.
import { capture } from '../../../packages/sdk-browser/src/api/capture/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { flipRows } from '../../kit/device/patternImage.ts'
import { SIZE, type ProofWorld } from './referenceWorld.ts'

export const { width: W, height: H } = SIZE
/** The image of a world, top row first, as the object API's capture gives it. */
export const image = async ({ world }: ProofWorld) => (await capture.buffer(world, SIZE)).data
/** The image the world shows, top row first: the engine's own read of it — in reference mode the
 *  session's capture is the reference's. */
export const shown = async ({ world }: ProofWorld) =>
  flipRows(await sessionOf(world).engine.capture(), W)
export const luma = (rgba: Uint8Array, at: number) =>
  (rgba[at * 4]! + rgba[at * 4 + 1]! + rgba[at * 4 + 2]!) / 3
/** The pixels of a rectangle of the image, top-left `x0, y0` to `x1, y1` excluded. */
export const box = (x0: number, y0: number, x1: number, y1: number) => {
  const at: number[] = []
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) at.push(y * W + x)
  return at
}
/** The largest channel difference of two images over `pixels`. */
export const largest = (a: Uint8Array, b: Uint8Array, pixels: number[]) =>
  maxOf(pixels.flatMap((p) => [0, 1, 2].map((c) => Math.abs(a[p * 4 + c]! - b[p * 4 + c]!))))
/** The mean difference of two images' luma over `pixels`, `a` minus `b`. */
export const meanApart = (a: Uint8Array, b: Uint8Array, pixels: number[]) =>
  mean(pixels.map((p) => luma(a, p) - luma(b, p)))
/** The pixels two whole images differ by, and by how much at most. */
export const apart = (a: Uint8Array, b: Uint8Array) => [
  compareImages(a, b).differentPixels,
  largest(a, b, box(0, 0, W, H)),
]
