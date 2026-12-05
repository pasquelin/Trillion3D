// The reference capture's proof that a truth is the mean of the light, the display drawn once over it
// (`referenceCapturePage.ts`): with no random term a reference is one plain frame, the bloom's halo
// too; a reference sample is drawn as a plain frame, the bounce on; a hard edge's pixel is the
// display of the light its samples see, not the mean of displayed images; a noisy wall's mean is the
// same at sixteen samples and at sixty-four.
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { sampleOffsets } from '../../../packages/sdk-browser/src/frame/reference/referenceSamples.ts'
import {
  fromUnorm8,
  linearToSrgb,
  linearToSrgb8,
  srgbToLinear,
} from '../../../packages/math/src/color/color.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { box, H, image, largest, luma, meanApart, shown, W } from './referenceReads.ts'
import {
  imprint,
  emitter,
  flat,
  held,
  LAMP,
  openWorld,
  pixelOf,
  SUN,
  wall,
} from './referenceWorld.ts'

type World = ReturnType<typeof createWorld>

/** The lamp's shadow on the wall (`emitter`, `LAMP`), the sun from `SUN`, cast along the sun to
 *  `z = 0`, in pixels: its box, `margin` pixels wider each way. */
function shadowBox(margin: number) {
  const [near, far] = [LAMP.z - LAMP.depth / 2, LAMP.z + LAMP.depth / 2]
  const corners = [-LAMP.half, LAMP.half].flatMap((x) =>
    [-LAMP.half, LAMP.half].flatMap((y) =>
      [near, far].map((z) => pixelOf(x - (SUN[0] * z) / SUN[2], y - (SUN[1] * z) / SUN[2], 0)),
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

/** The emitter's world at a fixed exposure, no traced reflection nor screen indirect light, no ambient
 *  occlusion, no dither, the bounce as `bounce` says. Off, no random term is left, its light direct
 *  alone; on, the view probes' gather is the one, its rays meeting the bright lamp a few at a time,
 *  each image its own. */
export const lampWorld = (bounce: boolean) => (world: World) => {
  emitter(world)
  world.bounce = bounce
  world.exposure = 1.8
  world.screenSpaceTracing = { reflectionTraceKind: 'off', globalIlluminationMethod: 'off' }
  world.ambientOcclusion = { ambientOcclusion: false }
  world.film = { quantizationDitheringBits: 32 }
}

/** The wall's regions away from any edge, the lamp's and its shadow's: the bloom's halo and the far
 *  wall. */
export function wallRegions() {
  const away = (p: number) => length2((p % W) + 0.5 - W / 2, Math.floor(p / W) + 0.5 - H / 2)
  const shadowed = shadowBox(2)
  return {
    halo: box(0, 0, W, H).filter((p) => away(p) > 5 && away(p) < 12 && !shadowed(p)),
    far: box(0, 0, W, H).filter((p) => away(p) > 24),
  }
}

/** The displays the direct point reads, each set over the one before: the whole display (the bloom,
 *  the local exposure, the tone curve), the bloom off, the local exposure off with the bloom back,
 *  and drawn flat. */
const DISPLAYS: [string, (world: World) => void][] = [
  ['whole', () => {}],
  ['bloomOff', (world) => void (world.bloom = { bloomQuality: 'off' })],
  [
    'localExposureOff',
    (world) => {
      world.bloom = { bloomQuality: null }
      world.exposureSettings = { localExposureHighlightContrast: 1, localExposureShadowContrast: 1 }
    },
  ],
  ['flat', (world) => flat(world)],
]

/** (4) The emitter with no random term (`lampWorld`, the bounce off), its lamp's edges on pixel boundaries: on the wall
 *  far from the lamp and in its halo away from any edge — the lamp's, its shadow's — a pixel's samples
 *  see the same light whatever their offset, so the reference is one plain frame: the one the view
 *  holds in reference mode, no temporal antialiasing, no dither (`truth`, the largest step and the
 *  mean apart). Beside it, the frame a world with the temporal antialiasing holds (`accumulated`, the
 *  mean apart): what the antialiasing itself changes. Each over the displays of `DISPLAYS`. */
export const direct = (open: typeof openWorld) =>
  (async () => {
    const lit = await open({ factor: 4 }, lampWorld(false))
    const taa = await open(undefined, lampWorld(false), { temporalAntialiasing: true })
    const regions = wallRegions()
    const truth: Record<string, unknown> = {},
      accumulated: Record<string, unknown> = {},
      light: Record<string, number> = {}
    for (const [name, display] of DISPLAYS) {
      for (const made of [lit, taa]) {
        display(made.world)
        made.held = (await held(made.world)) && made.held
      }
      const [plain, antialiased] = [await shown(lit), await shown(taa)]
      const reference = await image(lit)
      const read = (region: number[]) => ({
        largest: largest(reference, plain, region),
        mean: meanApart(reference, plain, region),
      })
      truth[name] = { halo: read(regions.halo), far: read(regions.far) }
      accumulated[name] = {
        halo: meanApart(reference, antialiased, regions.halo),
        far: meanApart(reference, antialiased, regions.far),
      }
      if (name === 'whole')
        for (const [at, pixels] of Object.entries(regions))
          light[at] = mean(pixels.map((p) => luma(plain, p)))
    }
    return { held: [lit.held, taa.held], light, truth, accumulated }
  })()

/** The light of `rgba`'s pixel `p`, linear: its three channels' mean. */
const lightAt = (rgba: Uint8Array, p: number) =>
  mean([0, 1, 2].map((c) => srgbToLinear(fromUnorm8(rgba[p * 4 + c]!))))
/** The mean light of `images` over `pixels`. */
const meanLight = (images: Uint8Array[], pixels: number[]) =>
  mean(images.flatMap((rgba) => pixels.map((p) => lightAt(rgba, p))))
/** Two lights apart in display steps, at their level. */
const stepsApart = (a: number, b: number) => 255 * (linearToSrgb(a) - linearToSrgb(b))

/** The plain frames the plain-mean point averages: a sample each of the reference's. */
const PLAIN = 16

/** (4d) The emitter with the bounce on (`lampWorld`), drawn flat: the reference of sixteen samples
 *  against the mean of sixteen plain frames of the same world — no temporal antialiasing, each drawn
 *  anew (`drawStill`) on its own noise index —, regional means of light on the halo and the far
 *  wall, in display steps: a reference sample is drawn as a plain frame is. Beside it, the frame the
 *  view holds, drawn on the noise's final phase, against the same mean. */
export const plainMean = (open: typeof openWorld) =>
  (async () => {
    const lit = await open({ factor: 4 }, lampWorld(true))
    flat(lit.world)
    lit.held = await held(lit.world)
    const one = await shown(lit)
    const reader = await lit.world.diagnostic.time.open({ drawStill: true })
    const [plain, noises] = [[] as Uint8Array[], new Set<number>()]
    for (let frame = 0; plain.length < PLAIN && frame < 4 * PLAIN; frame++) {
      lit.world.render()
      await sessionOf(lit.world).engine.flush({ image: false })
      const { shown: verdict, noise } = lit.frames.at(-1)!
      if (verdict !== 'drawn' && verdict !== 'noiseFinal') continue
      plain.push(await shown(lit))
      noises.add(noise)
    }
    reader.close()
    lit.held = (await held(lit.world)) && lit.held
    const reference = await image(lit)
    const [apart, heldApart] = [{} as Record<string, number>, {} as Record<string, number>]
    for (const [name, pixels] of Object.entries(wallRegions())) {
      const light = meanLight(plain, pixels)
      apart[name] = stepsApart(meanLight([reference], pixels), light)
      heldApart[name] = stepsApart(meanLight([one], pixels), light)
    }
    return { held: lit.held, frames: plain.length, noises: noises.size, apart, heldApart }
  })()

/** The imprint whose left edge the edge point reads, and its light. */
const EDGE = { x: 0.37, width: 1.5, height: 1.2, light: 1 }
/** The samples of a pixel the edge point's reference draws. */
const FACTOR = 4

/** (4b) A white imprint's straight left edge on black, under the tone curve at an exposure of one, no
 *  bloom nor local exposure — a display that reads each pixel alone —, and beside it a patch of the
 *  light the edge's pixel holds on the mean, its samples' share of the imprint (`sampleOffsets`): the
 *  edge's pixel in the reference against that patch, the display of the mean light, and against the
 *  linear mean of the displayed imprint and black, what accumulating after the tone curve gives. */
export const edge = (open: typeof openWorld) =>
  (async () => {
    // The imprint's front face, 5 mm before the plane: its edge's column and the samples it covers there.
    const edgeX = pixelOf(EDGE.x, 0, 0.005)[0]
    const column = Math.floor(edgeX)
    const seen =
      sampleOffsets(FACTOR).filter(({ x }) => column + 0.5 + x >= edgeX).length / FACTOR ** 2
    const [patchLeft, patchRight] = [-2.5, -1.5]
    const lit = await open({ factor: FACTOR }, (world: World) => {
      imprint(EDGE.x, 0, EDGE.width, EDGE.height, EDGE.light)(world)
      imprint(patchLeft, 0, patchRight - patchLeft, EDGE.height, EDGE.light * seen)(world)
      world.bounce = false
      // No dither: a row's edge pixel is the one display of its light, not one draw of the dither.
      world.film = { quantizationDitheringBits: 32 }
    })
    flat(lit.world, true)
    lit.held = await held(lit.world)
    const reference = await image(lit)
    // Rows well inside the imprint's height; columns well inside each flat region.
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
    const [imprintLight, black, patch] = [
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
      imprint: imprintLight,
      black,
      patch,
      edge: mean(edges),
      worst: maxOf(edges.map((e) => Math.abs(e - patch))),
      afterCurve: linearToSrgb8(seen * lin(imprintLight) + (1 - seen) * lin(black)),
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
