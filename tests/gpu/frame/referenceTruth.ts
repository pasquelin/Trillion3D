// The reference capture's proof that a truth is the mean of the light, the display drawn once over it
// (`referenceCapturePage.ts`): with no random term a reference is the frame the view holds, the bloom's
// halo too; a hard edge's pixel is the display of the light its samples see, not the mean of displayed
// images; a noisy wall's mean is the same at sixteen samples and at sixty-four.
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { sampleOffsets } from '../../../packages/sdk-browser/src/frame/reference/referenceSamples.ts'
import { fromUnorm8, linearToSrgb8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { box, H, image, largest, luma, meanApart, shown, W } from './referenceReads.ts'
import { card, emitter, flat, held, openWorld, pixelOf, SUN, wall } from './referenceWorld.ts'

type World = ReturnType<typeof createWorld>

/** The lamp's shadow on the wall (`emitter`: a 0.4 m square from 0.45 to 0.55 m before it, the sun
 *  from `SUN`), cast along the sun to `z = 0`, in pixels: its box, `margin` pixels wider each way. */
function shadowBox(margin: number) {
  const corners = [-0.2, 0.2].flatMap((x) =>
    [-0.2, 0.2].flatMap((y) =>
      [0.45, 0.55].map((z) => pixelOf(x - (SUN[0] * z) / SUN[2], y - (SUN[1] * z) / SUN[2], 0)),
    ),
  )
  const axis = (k: 0 | 1) => [
    minOf(corners.map((c) => c[k])) - margin,
    maxOf(corners.map((c) => c[k])) + margin,
  ]
  const [[x0, x1], [y0, y1]] = [axis(0), axis(1)]
  return (p: number) => {
    const [x, y] = [(p % W) + 0.5, Math.floor(p / W) + 0.5]
    return x > x0! && x < x1! && y > y0! && y < y1!
  }
}

/** (4) The emitter under a fixed exposure, the bloom and the tone curve, its light direct alone (no
 *  bounce, no traced reflection nor screen indirect light, no ambient occlusion): the reference
 *  against the frame the view holds, on the wall far from the emitter and in its halo, away from the
 *  edge of the lamp's shadow. */
export const direct = (open: typeof openWorld) =>
  (async () => {
    const lit = await open(
      { factor: 4 },
      (world) => {
        emitter(world)
        world.exposure = 1.8
        world.screenSpaceTracing = { reflectionMethod: 'off', globalIlluminationMethod: 'off' }
        world.ambientOcclusion = { ambientOcclusion: false }
      },
      { bounce: false },
    )
    const one = await shown(lit)
    const reference = await image(lit)
    const away = (p: number) => length2((p % W) + 0.5 - W / 2, Math.floor(p / W) + 0.5 - H / 2)
    const shadowed = shadowBox(2)
    const [halo, far] = [
      box(0, 0, W, H).filter((p) => away(p) > 5 && away(p) < 12 && !shadowed(p)),
      box(0, 0, W, H).filter((p) => away(p) > 24),
    ]
    return {
      held: lit.held,
      halo: { light: mean(halo.map((p) => luma(one, p))), largest: largest(reference, one, halo) },
      haloMean: meanApart(reference, one, halo),
      far: { light: mean(far.map((p) => luma(one, p))), largest: largest(reference, one, far) },
      farMean: meanApart(reference, one, far),
    }
  })()

/** The card whose left edge the edge point reads, and its light. */
const EDGE = { x: 0.37, width: 1.5, height: 1.2, light: 1 }
/** The samples of a pixel the edge point's reference draws. */
const FACTOR = 4

/** (4b) A white card's straight left edge on black, under the tone curve at an exposure of one, no
 *  bloom nor local exposure — a display that reads each pixel alone —, and beside it a patch of the
 *  light the edge's pixel holds on the mean, its samples' share of the card (`sampleOffsets`): the
 *  edge's pixel in the reference against that patch, the display of the mean light, and against the
 *  linear mean of the displayed card and black, what accumulating after the tone curve gives. */
export const edge = (open: typeof openWorld) =>
  (async () => {
    // The card's front face, 5 mm before the plane: its edge's column and the samples it covers there.
    const edgeX = pixelOf(EDGE.x, 0, 0.005)[0]
    const column = Math.floor(edgeX)
    const seen =
      sampleOffsets(FACTOR).filter(({ x }) => column + 0.5 + x >= edgeX).length / FACTOR ** 2
    const [patchLeft, patchRight] = [-2.5, -1.5]
    const lit = await open(
      { factor: FACTOR },
      (world: World) => {
        card(EDGE.x, 0, EDGE.width, EDGE.height, EDGE.light)(world)
        card(patchLeft, 0, patchRight - patchLeft, EDGE.height, EDGE.light * seen)(world)
      },
      { bounce: false },
    )
    flat(lit.world, true)
    lit.held = await held(lit.world)
    const reference = await image(lit)
    // Rows well inside the card's height; columns well inside each flat region.
    const [top, bottom] = [EDGE.height / 2, -EDGE.height / 2].map((y) =>
      Math.floor(pixelOf(EDGE.x, y, 0.005)[1]),
    )
    const rows = Array.from({ length: bottom! - top! - 3 }, (_, k) => top! + 2 + k)
    const columns = (from: number, to: number) => {
      const [a, b] = [pixelOf(from, 0, 0.005)[0], pixelOf(to, 0, 0.005)[0]]
      return Array.from(
        { length: Math.floor(b) - Math.ceil(a) - 3 },
        (_, k) => Math.ceil(a) + 2 + k,
      )
    }
    const red = (x: number, y: number) => reference[(y * W + x) * 4]!
    const region = (xs: number[]) => mean(rows.flatMap((y) => xs.map((x) => red(x, y))))
    const [cardLight, black, patch] = [
      region(columns(EDGE.x, EDGE.x + EDGE.width)),
      region([column - 4, column - 3]),
      region(columns(patchLeft, patchRight)),
    ]
    const edges = rows.map((y) => red(column, y))
    const lin = (byte: number) => srgbToLinear(fromUnorm8(Math.round(byte)))
    return {
      held: lit.held,
      seen,
      coverage: column + 1 - edgeX,
      card: cardLight,
      black,
      patch,
      edge: mean(edges),
      worst: maxOf(edges.map((e) => Math.abs(e - patch))),
      afterCurve: linearToSrgb8(seen * lin(cardLight) + (1 - seen) * lin(black)),
    }
  })()

/** (4c) The noisy wall of the samples' point (one shadow ray a soft sun, bounced light): references of
 *  sixteen and of sixty-four samples, each in a world opened afresh, their mean light over each
 *  quarter of the image. */
export const count = (open: typeof openWorld) =>
  (async () => {
    const noisy = { shadowRayCountDirectional: 1 }
    const [few, many] = [
      await open({ factor: 4 }, wall(3), noisy),
      await open({ factor: 8 }, wall(3), noisy),
    ]
    const [a, b] = [await image(few), await image(many)]
    const [midX, midY] = [W / 2, H / 2]
    const quarters = [
      box(8, 8, midX, midY),
      box(midX, 8, W - 8, midY),
      box(8, midY, midX, H - 8),
      box(midX, midY, W - 8, H - 8),
    ]
    const apart = quarters.map((q) => meanApart(a, b, q))
    return {
      held: [few.held, many.held],
      apart,
      worst: maxOf(apart.map(Math.abs)),
      light: quarters.map((q) => mean(q.map((p) => luma(b, p)))),
    }
  })()
