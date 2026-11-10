// The page of the reference capture's proof (`reference-capture.gpu.ts`): each point drawn on
// generated scenes (`referenceWorld.ts`) and read back, the readings the proof bounds.
import { capture } from '../../../packages/sdk-browser/src/api/capture/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { fromUnorm8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import {
  card,
  DISTANCE,
  emitter,
  flat,
  FOV,
  held,
  openWorld,
  SIZE,
  wall,
} from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'

const { width: W, height: H } = SIZE
/** The image of a world, top row first, as the object API's capture gives it. */
const image = async ({ world }: ProofWorld) => (await capture.buffer(world, SIZE)).data
/** The image the world shows, top row first: the engine's own capture, bottom row first, turned. */
async function shown({ world }: ProofWorld) {
  const bottomUp = await sessionOf(world).capture()
  const out = new Uint8Array(bottomUp.length)
  for (let row = 0; row < H; row++)
    out.set(bottomUp.subarray((H - 1 - row) * W * 4, (H - row) * W * 4), row * W * 4)
  return out
}
const luma = (rgba: Uint8Array, at: number) =>
  (rgba[at * 4]! + rgba[at * 4 + 1]! + rgba[at * 4 + 2]!) / 3
/** The pixels of a rectangle of the image, top-left `x0, y0` to `x1, y1` excluded. */
const box = (x0: number, y0: number, x1: number, y1: number) => {
  const at: number[] = []
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) at.push(y * W + x)
  return at
}
/** The largest channel difference of two images over `pixels`. */
const largest = (a: Uint8Array, b: Uint8Array, pixels: number[]) =>
  Math.max(...pixels.flatMap((p) => [0, 1, 2].map((c) => Math.abs(a[p * 4 + c]! - b[p * 4 + c]!))))
const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length

/** Runs `point` on worlds it opens and closes, its readings or its error. */
async function reading<T>(point: (open: typeof openWorld) => Promise<T>) {
  const worlds: ProofWorld[] = []
  const opened: typeof openWorld = async (...args) => {
    const made = await openWorld(...args)
    worlds.push(made)
    return made
  }
  try {
    return await point(opened)
  } catch (error) {
    return { error: String(error), details: (error as { details?: unknown }).details ?? null }
  } finally {
    for (const { close } of worlds) close()
  }
}

/** (1) Two captures of one still lit view: the pixels apart, and the hold. */
const twice = (open: typeof openWorld) =>
  (async () => {
    const lit = await open({ factor: 4 }, wall())
    const [first, second] = [await image(lit), await image(lit)]
    return {
      held: lit.held,
      apart: compareImages(first, second).differentPixels,
      last: lit.world.reference?.last,
    }
  })()

/** The roughness of `rgba` over `pixels`: the mean distance of a pixel's luma from its four
 *  neighbours' mean — noise is what a penumbra's smooth ramp does not have. */
const roughness = (rgba: Uint8Array, pixels: number[]) =>
  mean(
    pixels.map((p) =>
      Math.abs(
        luma(rgba, p) -
          (luma(rgba, p - 1) + luma(rgba, p + 1) + luma(rgba, p - W) + luma(rgba, p + W)) / 4,
      ),
    ),
  )

/** (2) and (3): one ray a soft shadow: each sample's noise index, motion and camera; the penumbra's
 *  roughness in one frame and in the reference. */
const samples = (open: typeof openWorld) =>
  (async () => {
    const soft = await open({ factor: 4 }, wall(3), { shadowRayCountDirectional: 1 })
    const one = await shown(soft)
    const before = soft.frames.length
    const reference = await image(soft)
    const lent = soft.frames.slice(before).filter((f) => f.lent)
    const drawn = lent.filter((f) => ['drawn', 'noiseFinal', 'swapped'].includes(f.verdict!))
    const still = soft.frames[before - 1]!
    // The penumbra: pixels of the reference neither lit nor shadowed, away from the image's border.
    const band = box(1, 1, W - 1, H - 1).filter(
      (p) => luma(reference, p) > 40 && luma(reference, p) < 150,
    )
    return {
      held: soft.held,
      waited: lent.length - drawn.length,
      samples: drawn.map(({ noise, verdict, because, lent }) => ({
        noise,
        verdict,
        because,
        lent,
      })),
      views: [...new Set(drawn.map((f) => f.view))],
      stillView: still.view,
      cameraMoved: drawn.some((f) => f.camera.some((v, i) => !Object.is(v, still.camera[i]))),
      motion: drawn.map((f) => f.motion),
      band: band.length,
      roughness: { one: roughness(one, band), reference: roughness(reference, band) },
    }
  })()

/** (3) A flat lit wall at one sample a pixel and at sixteen: the largest difference inside it. */
const flatWall = (open: typeof openWorld) =>
  (async () => {
    const [one, sixteen] = [
      await open({ factor: 1 }, wall(0, false)),
      await open({ factor: 4 }, wall(0, false)),
    ]
    const [a, b] = [await image(one), await image(sixteen)]
    const inside = box(8, 8, W - 8, H - 8)
    return {
      held: [one.held, sixteen.held],
      largest: largest(a, b, inside),
      meanApart: mean(inside.map((p) => luma(a, p) - luma(b, p))),
    }
  })()

/** (4) A bright emitter under the automatic exposure and the bloom: the reference against the frame
 *  the view shows, on the far wall and around the emitter. */
const bloom = (open: typeof openWorld) =>
  (async () => {
    const lit = await open({ factor: 4 }, emitter)
    const one = await shown(lit)
    const reference = await image(lit)
    const centre = [W / 2, H / 2]
    const ring = box(0, 0, W, H).filter((p) => {
      const d = length2((p % W) + 0.5 - centre[0]!, Math.floor(p / W) + 0.5 - centre[1]!)
      return d > 5 && d < 9
    })
    const far = box(0, 0, 10, 10)
    return {
      held: lit.held,
      ring: mean(ring.map((p) => luma(reference, p))),
      far: mean(far.map((p) => luma(reference, p))),
      farApart: largest(reference, one, far),
      farMeanApart: mean(far.map((p) => luma(reference, p) - luma(one, p))),
      ringOne: mean(ring.map((p) => luma(one, p))),
    }
  })()

/** Where the plane's point `(x, y)` at depth `z` lands, in pixels from the image's top-left corner. */
function pixelOf(x: number, y: number, z: number) {
  const half = (DISTANCE - z) * perspectiveSlope(FOV)
  return [((x / (half * (W / H)) + 1) / 2) * W, (1 - (y / half + 1) / 2) * H] as const
}

/** The area of the pixel `(px, py)` inside the convex polygon `corners` (pixels). */
function covered(corners: (readonly [number, number])[], px: number, py: number) {
  let poly: number[][] = [
    [px, py],
    [px + 1, py],
    [px + 1, py + 1],
    [px, py + 1],
  ]
  for (let i = 0; i < corners.length; i++) {
    const [a, b] = [corners[i]!, corners[(i + 1) % corners.length]!]
    const side = (p: number[]) => (b[0] - a[0]) * (p[1]! - a[1]) - (b[1] - a[1]) * (p[0]! - a[0])
    const sign = Math.sign(side(corners[(i + 2) % corners.length]! as unknown as number[]))
    const next: number[][] = []
    for (let k = 0; k < poly.length; k++) {
      const [p, q] = [poly[k]!, poly[(k + 1) % poly.length]!]
      const [sp, sq] = [side(p) * sign, side(q) * sign]
      if (sp >= 0) next.push(p)
      if (sp >= 0 !== sq >= 0) next.push(p.map((v, c) => v + (sp / (sp - sq)) * (q[c]! - v)))
    }
    poly = next
  }
  return (
    Math.abs(
      poly.reduce(
        (s, p, k) =>
          s + p[0]! * poly[(k + 1) % poly.length]![1]! - poly[(k + 1) % poly.length]![0]! * p[1]!,
        0,
      ),
    ) / 2
  )
}

/** (5) A white card's edges, straight and turned: the light each edge pixel holds against the share
 *  of it the card covers. */
const edges = (open: typeof openWorld) =>
  (async () => {
    const out: Record<string, number | boolean> = {}
    for (const turn of [0, 20]) {
      const [x, width, height] = [0.37, 1.5, 1.2]
      const lit = await open({ factor: 4 }, card(x, turn, width, height))
      flat(lit.world)
      lit.held = await held(lit.world)
      const reference = await image(lit)
      const t = turn * DEG2RAD,
        z = 0.005
      const [u, v] = [
        [Math.cos(t), Math.sin(t)],
        [-Math.sin(t), Math.cos(t)],
      ]
      const corners = [
        [0, -0.5],
        [1, -0.5],
        [1, 0.5],
        [0, 0.5],
      ].map(([a, b]) =>
        pixelOf(
          x + a! * width * u[0]! + b! * height * v[0]!,
          a! * width * u[1]! + b! * height * v[1]!,
          z,
        ),
      )
      // The light of a pixel the card covers whole, and each pixel an edge crosses: a pixel that holds a
      // corner is two edges, which no edge's bound reads.
      const light = (p: number) => srgbToLinear(fromUnorm8(reference[p * 4]!))
      const share = (p: number) => covered(corners, p % W, Math.floor(p / W))
      const inside = box(0, 0, W, H).filter((p) => share(p) === 1)
      const full = mean(inside.map(light))
      const cornered = (p: number) =>
        corners.some(([cx, cy]) => Math.floor(cx) === p % W && Math.floor(cy) === Math.floor(p / W))
      const crossed = box(0, 0, W, H).filter((p) => share(p) > 0 && share(p) < 1 && !cornered(p))
      out[`worst${turn}`] = Math.max(...crossed.map((p) => Math.abs(light(p) / full - share(p))))
      out[`full${turn}`] = full
      out[`crossed${turn}`] = crossed.length
      out[`held${turn}`] = lit.held
    }
    return out
  })()

/** The counts and the ledger of the last image a world drew before it held. */
const lastDrawn = ({ frames }: ProofWorld) => {
  const drawn = frames.filter((f) => f.verdict === 'drawn' || f.verdict === 'noiseFinal').at(-1)!
  return { drawCalls: drawn.drawCalls, dispatches: drawn.dispatches, allocated: drawn.allocated }
}

/** (6) The mode off, and a world never given it: a frame's draws, dispatches and target ledger, each
 *  world's image taken once and its view drawn again; and a world in reference mode after its
 *  capture, for what the capture leaves. */
const off = (open: typeof openWorld) =>
  (async () => {
    const out: Record<string, unknown> = {}
    // A first world makes what the device keeps for every world after it (the shared stand-ins).
    await open(undefined, wall())
    for (const [name, asked] of [
      ['never', undefined],
      ['off', false],
      ['after', { factor: 2 }],
    ] as const) {
      const made = await open(asked, wall())
      // A new image, then its capture, which reads it back: the engine's own, or the reference.
      made.world.invalidate()
      made.held = (await held(made.world)) && made.held
      await (asked ? image(made) : sessionOf(made.world).capture())
      made.world.invalidate()
      made.held = (await held(made.world)) && made.held
      const { allocated, ...counts } = lastDrawn(made)
      // The bench's canvases are the harness's, one a world, never released: not the engine's.
      const engine = Object.entries(allocated ?? {}).filter(([label]) => label !== 'bench canvas')
      out[name] = { held: made.held, ...counts, allocated: Object.fromEntries(engine) }
    }
    return out
  })()

/** Every point's readings. */
export async function run() {
  return {
    twice: await reading(twice),
    samples: await reading(samples),
    flatWall: await reading(flatWall),
    bloom: await reading(bloom),
    edges: await reading(edges),
    off: await reading(off),
  }
}
