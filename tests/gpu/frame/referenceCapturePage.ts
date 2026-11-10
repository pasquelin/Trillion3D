// The page of the reference capture's proof (`reference-capture.gpu.ts`): each point drawn on
// generated scenes (`referenceWorld.ts`) and read back, the readings the proof bounds.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { fromUnorm8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { flipRows } from '../../kit/device/patternImage.ts'
import { box, H, image, largest, luma, shown, W } from './referenceReads.ts'
import { exposure, mirror } from './referenceLight.ts'
import { card, covered, emitter, flat, held, openWorld, pixelOf, wall } from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'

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
    const heldExposure = lit.frames.at(-1)!.exposure
    const reference = await image(lit)
    const centre = [W / 2, H / 2]
    const ring = box(0, 0, W, H).filter((p) => {
      const d = length2((p % W) + 0.5 - centre[0]!, Math.floor(p / W) + 0.5 - centre[1]!)
      return d > 5 && d < 9
    })
    const far = box(0, 0, 10, 10)
    // Where the far wall's gap arises: the exposure read back before the capture and at its last
    // sample; the same wall with the bloom off, and drawn flat (an exposure of one, no curve).
    const farGap = async (look: (world: ProofWorld['world']) => void) => {
      const other = await open({ factor: 4 }, emitter)
      look(other.world)
      other.held = await held(other.world)
      const [plain, truth] = [await shown(other), await image(other)]
      return mean(far.map((p) => luma(truth, p) - luma(plain, p)))
    }
    return {
      held: lit.held,
      ring: mean(ring.map((p) => luma(reference, p))),
      far: mean(far.map((p) => luma(reference, p))),
      farApart: largest(reference, one, far),
      farMeanApart: mean(far.map((p) => luma(reference, p) - luma(one, p))),
      ringOne: mean(ring.map((p) => luma(one, p))),
      stages: {
        exposure: [heldExposure, lit.frames.at(-1)!.exposure],
        bloomOff: await farGap((world) => void (world.bloom = { bloomQuality: 'off' })),
        flat: await farGap(flat),
      },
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
