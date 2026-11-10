// The page of the reference capture's proof (`reference-capture.gpu.ts`): each point drawn on
// generated scenes (`referenceWorld.ts`) and read back, the readings the proof bounds.
import { capture } from '../../../packages/sdk-browser/src/api/capture/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { fromUnorm8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { flipRows } from '../../kit/device/patternImage.ts'
import {
  card,
  covered,
  emitter,
  flat,
  addFloorMirror,
  held,
  mirrored,
  openWorld,
  pixelOf,
  SIZE,
  wall,
} from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'

const { width: W, height: H } = SIZE
/** The image of a world, top row first, as the object API's capture gives it. */
const image = async ({ world }: ProofWorld) => (await capture.buffer(world, SIZE)).data
/** The image the world shows, top row first: the engine's own read of it — in reference mode the
 *  session's capture is the reference's. */
const shown = async ({ world }: ProofWorld) => flipRows(await sessionOf(world).engine.capture(), W)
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
  maxOf(pixels.flatMap((p) => [0, 1, 2].map((c) => Math.abs(a[p * 4 + c]! - b[p * 4 + c]!))))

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

/** (1) The references of one still lit view in two worlds, and the views they hold: the pixels
 *  apart and by how much, and the hold. */
const twice = (open: typeof openWorld) =>
  (async () => {
    // Two worlds of one scene, each opened afresh as a truth's play opens its page; then the first's
    // second capture, its histories having taken the first's samples in.
    const [lit, again] = [await open({ factor: 4 }, wall()), await open({ factor: 4 }, wall())]
    // The view each world holds, before any capture, and the frames it drew to hold it.
    const [shownLit, shownAgain] = [await shown(lit), await shown(again)]
    const drawnBefore = [lit.frames.length, again.frames.length]
    const [first, other] = [await image(lit), await image(again)]
    const second = await image(lit)
    const all = box(0, 0, W, H)
    /** The pixels apart, and by how much at most. */
    const apart = (a: Uint8Array, b: Uint8Array) => [
      compareImages(a, b).differentPixels,
      largest(a, b, all),
    ]
    return {
      held: [lit.held, again.held],
      drawnBefore,
      apart: apart(first, other),
      shownApart: apart(shownLit, shownAgain),
      sameWorldApart: apart(first, second),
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
    const [before, read] = [soft.frames.length, soft.reads.length]
    const reference = await image(soft)
    // Each sample's own image, top row first, as the capture read it.
    const taken = soft.reads.slice(read).map((bottomUp) => flipRows(bottomUp, W))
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
      roughness: {
        one: roughness(one, band),
        samples: mean(taken.map((sample) => roughness(sample, band))),
        reference: roughness(reference, band),
      },
      // How far each pixel of the band moves from sample to sample: the noise each sample draws anew.
      spread: mean(
        band.map((p) => maxOf(taken.map((t) => luma(t, p))) - minOf(taken.map((t) => luma(t, p)))),
      ),
      reads: taken.length,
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
      out[`worst${turn}`] = maxOf(crossed.map((p) => Math.abs(light(p) / full - share(p))))
      out[`full${turn}`] = full
      out[`crossed${turn}`] = crossed.length
      out[`held${turn}`] = lit.held
    }
    return out
  })()

/** Past the idle hold of every held buffer (`HOLD_IDLE_MS`, `heldBuffers.ts`), with a margin. */
const RING_IDLE_MS = 1500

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
      // Every world draws the frames a reference of two samples a side draws, at its pace: the frame
      // the capture asks, the hold's, then four each read back. A readback ring keeps the most reads
      // its world ever had in flight together (`readbackRing.ts`), so the worlds are drawn alike.
      if (asked) await image(made)
      else
        for (let frame = 0; frame < 6; frame++) {
          made.world.invalidate()
          made.world.render()
          if (frame > 1) await sessionOf(made.world).engine.capture()
        }
      // Past the idle hold of the device's capture ring, which any capture's read takes and keeps a
      // second after its last (`heldReadback.ts`): what is left then is the capture's own.
      await new Promise((done) => setTimeout(done, RING_IDLE_MS))
      made.world.invalidate()
      made.held = (await held(made.world)) && made.held
      const { allocated, ...counts } = lastDrawn(made)
      // The bench's canvases are the harness's, one a world, never released: not the engine's. A
      // stand-in a world binds while a map it reads is not made yet (`standIns.ts`, a few bytes) is
      // there or not by when its first frames came, whatever the mode.
      const engine = Object.entries(allocated ?? {}).filter(
        ([label]) => label !== 'bench canvas' && !label.startsWith('Trillion3D empty '),
      )
      out[name] = { held: made.held, ...counts, allocated: Object.fromEntries(engine) }
    }
    return out
  })()

/** The pixels row `y` of `rgba` ramps over: its light between 5 % and 95 % of the row's brightest. */
function ramp(rgba: Uint8Array, y: number) {
  const light = (p: number) => srgbToLinear(fromUnorm8(rgba[p * 4]!))
  const row = box(0, y, W, y + 1)
  const full = maxOf(row.map(light))
  return row.filter((p) => light(p) > 0.05 * full && light(p) < 0.95 * full).length
}

/** (7) A white card on a mirror floor: its edge reflected in the floor against the same edge seen
 *  directly, in the reference and in the frame the view shows, the most pixels a row ramps over. */
const mirror = (open: typeof openWorld) =>
  (async () => {
    // No bounced light: nothing is lit but the card, which emits.
    const lit = await open({ factor: 4 }, mirrored(0.37), { bounce: false })
    addFloorMirror(lit.world)
    flat(lit.world)
    lit.held = await held(lit.world)
    const one = await shown(lit)
    const reference = await image(lit)
    // Rows of the card seen directly (y from −0.8 to 0.5 m) and of its reflection (−1.2 to −1.6 m).
    const rows = (heights: number[]) => heights.map((y) => Math.floor(pixelOf(0.37, y, 0)[1]))
    const [direct, reflected] = [rows([-0.8, -0.5, 0, 0.5]), rows([-1.2, -1.4, -1.6])]
    const widest = (rgba: Uint8Array, at: number[]) => maxOf(at.map((y) => ramp(rgba, y)))
    return {
      held: lit.held,
      rows: { direct, reflected },
      reference: { direct: widest(reference, direct), reflected: widest(reference, reflected) },
      shown: { direct: widest(one, direct), reflected: widest(one, reflected) },
      // The reflection is drawn: its rows hold the card's light.
      reflectedLight: maxOf(
        box(0, reflected[0]!, W, reflected[0]! + 1).map((p) => luma(reference, p)),
      ),
    }
  })()

/** (8) One still lit view: its reference with the meter settled, and with the meter caught
 *  mid-adaptation (its bias moved two stops, its speed slowed), against two settled worlds'
 *  references and held views (the A/A bound). */
const exposure = (open: typeof openWorld) =>
  (async () => {
    const lit = (world: ReturnType<typeof createWorld>, more: object) => (
      wall()(world),
      (world.exposureSettings = { exposureBias: 0, ...more })
    )
    const settled = async () => {
      // The meter quick: settled within the hold.
      const made = await open({ factor: 4 }, (world) => lit(world, {}))
      made.world.exposureSettings = { exposureBias: 2, exposureSpeedUp: 64, exposureSpeedDown: 64 }
      made.held = await held(made.world)
      return made
    }
    const [a, b] = [await settled(), await settled()]
    const caught = await open({ factor: 4 }, (world) => lit(world, {}))
    caught.world.exposureSettings = {
      exposureBias: 2,
      exposureSpeedUp: 0.01,
      exposureSpeedDown: 0.01,
    }
    // A few frames show the new settings; the meter, slowed, is still on its way to them.
    for (let frame = 0; frame < 4; frame++) {
      caught.world.render()
      await sessionOf(caught.world).engine.flush({ image: false })
    }
    const adapting = caught.frames.at(-1)!.adapting
    const [shownA, shownB] = [await shown(a), await shown(b)]
    const [refA, refB, refCaught] = [await image(a), await image(b), await image(caught)]
    const all = box(0, 0, W, H)
    const apart = (x: Uint8Array, y: Uint8Array) => [
      compareImages(x, y).differentPixels,
      largest(x, y, all),
    ]
    return {
      held: [a.held, b.held, caught.held],
      adapting,
      caught: apart(refA, refCaught),
      references: apart(refA, refB),
      views: apart(shownA, shownB),
      meanApart: mean(all.map((p) => luma(refA, p) - luma(refCaught, p))),
    }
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
    mirror: await reading(mirror),
    exposure: await reading(exposure),
  }
}
