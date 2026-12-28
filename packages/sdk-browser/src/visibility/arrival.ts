import { wgslBlock, type WgslDecl } from '../../../math/src/wgsl/decl.ts'
import { blueNoiseWgsl } from '../gpu/noise/blueNoiseWgsl.ts'
import type { MaskSet } from '../materials/graph/maskProgram.ts'
import { graphFrameWgsl } from './shader/graphFrameWgsl.ts'

/**
 * THE DITHER OF A ROW THAT ARRIVES (`loadingDither`, `world.loadingDisplay`): a mesh whose root
 * cluster lands after the first image appears over `ARRIVAL_SECONDS` in a screen-space dither — its
 * pixels kept where the image's blue noise lies under the share of the time gone — instead of at
 * once, the temporal pass smoothing the noise into a fade.
 *
 * A finer cluster that lands with its root, or while the root's dither runs, takes the root's stamp:
 * a near mesh draws it in the root's place, at the same share of the time.
 *
 * The host stamps the cluster's record as its page becomes resident (`ClusterInfo.arrival`,
 * `../geometry/cluster/clusterResidency.ts`, `arrivalWord`) and clears the stamp once the time is
 * gone (`ARRIVAL_HELD_SECONDS`). The decode turns a stamped row into a cutout one (`FLAG_MASK`) and
 * carries the stamp in its marks (`PageInfo.marks`, above the placement's marks): the bins give it
 * the cutout slots, and the camera's rasters cut it by `arrivalKept` in their cutout test
 * (`maskKeepWgsl`, `arrives`). An opaque row (`ARRIVAL_OPAQUE`) is kept whole past the dither; a
 * cutout one is cut by its own mask after it. Every other pass (the shadows, the dicing) keeps an
 * opaque row whole and cuts a cutout one by its mask alone.
 *
 * Cost: no pixel's once nothing arrives. No record is stamped: an opaque row is drawn by the opaque
 * slots, whose cutout test is compiled out (`MASKED`), and a cutout row's test meets one branch on a
 * word it read already, never taken; the decode reads one word more a cluster. While a row arrives it
 * is drawn as a cutout one, and the view draws on till its stamp is cleared (`arrivalDither`,
 * `../frame/loop/everyImage.ts`).
 */

/** Seconds a row that arrives takes to appear whole.
 *  @internal */
export const ARRIVAL_SECONDS = 0.2
/** Seconds after its stamp a record's stamp is cleared: the dither's time and a margin of a few
 *  images, the stamp taken an image before the raster reads it. */
export const ARRIVAL_HELD_SECONDS = ARRIVAL_SECONDS + 0.1
/** A stamped row's mark, above the placement's marks (`PLACEMENT_PAGE_MARKS`, bits 0 to 9). */
export const ARRIVAL_MARK = 1 << 10
/** The row's surface is opaque: past the dither, it is kept whole. */
export const ARRIVAL_OPAQUE = 1 << 11
/** Where the stamp's time lies in the word, and its steps a second.
 *  @internal */
export const ARRIVAL_SHIFT = 12
/** @internal */
export const ARRIVAL_TICKS = 128
/** The stamp's time wraps at this many steps (20 bits): about two hours and a quarter.
 *  @internal */
export const ARRIVAL_WRAP = 2 ** (32 - ARRIVAL_SHIFT)

/** The stamp of a row arriving at `seconds` on the image's own clock (`GraphClocks.realTime`), its
 *  surface a cutout one (`masked`) or not. Never zero. */
export const arrivalWord = (seconds: number, masked: boolean) =>
  (((Math.floor(seconds * ARRIVAL_TICKS) % ARRIVAL_WRAP) << ARRIVAL_SHIFT) |
    ARRIVAL_MARK |
    (masked ? 0 : ARRIVAL_OPAQUE)) >>>
  0

/** The share of a row stamped `word` shown at `seconds`, as `arrivalKept` reads it: zero for a stamp
 *  ahead of the clock (taken an image early), one once `ARRIVAL_SECONDS` are gone.
 *  @internal */
export function arrivalShare(word: number, seconds: number) {
  let age = ((seconds * ARRIVAL_TICKS) % ARRIVAL_WRAP) - (word >>> ARRIVAL_SHIFT)
  if (age < 0) age += ARRIVAL_WRAP
  if (age > ARRIVAL_WRAP / 2) return 0
  return Math.min(age / (ARRIVAL_SECONDS * ARRIVAL_TICKS), 1)
}

/**
 * `arrivalKept(marks, pixel)`: whether a row whose marks are `marks` keeps the camera's pixel
 * `pixel` — every pixel of one not stamped, and where the image shows no dither (`graphFrame.arrive.x`
 * zero: the switch off, a capture, a view other than the page's), the blue noise not bound, or the
 * pixel not known. In a module that has the blue noise at `masks.noise`, as `maskDitherWgsl`.
 */
export const arrivalWgsl = (masks: MaskSet): WgslDecl =>
  wgslBlock(
    `arrivalWgsl(${masks.frame}, ${masks.noise})`,
    [graphFrameWgsl(masks.frame), blueNoiseWgsl(0, masks.noise!, true)],
    `fn arrivalKept(marks:u32,pixel:vec2f)->bool{
 if(marks<${ARRIVAL_MARK}u||pixel.x<0.0||graphFrame.arrive.x==0.0||graphFrame.eye.w==0.0){return true;}
 var age=(graphFrame.clock.y*${ARRIVAL_TICKS}.0)%${ARRIVAL_WRAP}.0-f32(marks>>${ARRIVAL_SHIFT}u);
 if(age<0.0){age+=${ARRIVAL_WRAP}.0;}
 if(age>${ARRIVAL_WRAP / 2}.0){return false;}
 let share=age/${ARRIVAL_SECONDS * ARRIVAL_TICKS};
 return share>=1.0||blueNoiseScalar(vec2u(pixel),graphFrame.frame)<share;
}`,
  )
