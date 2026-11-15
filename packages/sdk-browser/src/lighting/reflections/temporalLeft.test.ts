// The light a mover left while it stood (`temporalPixel`, run in JavaScript by `shaderRun`): its vectors told no motion, so no mark tells a
// history that holds it. On an image a pose moved, the movers' list holds the box each placement that moved stood in the image before and
// the one it stands in now (`../movers/moverListWgsl.ts`): a pixel whose lobe crossed the first and crosses none of the second keeps no
// history but the hit's it followed, a mirror's and a rough lobe's alike; a pixel whose lobe crosses neither box, or the box now, keeps its
// history as before, to the bit; an image whose list holds none of its movers reads none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { orthoView, runScope } from './temporalRun.fixture.ts'

/** The depth of the mirror, a plane z = 0 facing +z, in the last view. */
const DEPTH = 10
/** The view's word where the movers' list holds this image's movers (`reflectionMoversListed`). */
const LISTED = 16
type Box = { low: number[]; high: number[] }
/** A cube of half side 0.25 m centred at (`x`, 0, 5): on the lobe's axis, +z from the pixel's point, where `x` is 0. */
const cube = (x: number): Box => ({ low: [x - 0.25, -0.25, 4.75], high: [x + 0.25, 0.25, 5.25] })
const STILL = { known: true, shift: [0, 0, 0], moves: false }

interface Run {
  rough?: number
  word?: number
  before?: Box
  now?: Box
  mover?: boolean
  motion?: { known: boolean; shift: number[]; moves: boolean }
  reads?: number[][]
}

/** What the pixel (20, 10) stores, its lobe of roughness `rough` traced a ray a pixel, its point the origin seen along +z — its lobe's axis
 *  +z —, 5 m from the eye, a pixel spanning a thousandth of a radian there; its resolved light 0.5 in red, its ray's hit 20 m on, still unless
 *  `motion` says; every history texel of eleven images at 0.45, marked a mover's where `mover`; the movers' list of one cluster, its box
 *  `before` the image before and `now` this image, the view's word `word`, each corner the list gives counted in `reads`. */
function stored({
  rough = 0,
  word = LISTED,
  before = cube(0),
  now = cube(3),
  mover = false,
  motion = STILL,
  reads = [],
}: Run): Stored {
  const HISTORY = {}
  const read = (corner: number[]) => (reads.push(corner), corner)
  const last = { ...orthoView(false, DEPTH), eyeSpread: 0.001, spread: [4, 0, 0, 0] }
  return temporalPixelOf(rough, {
    ...runScope(HISTORY, last, word),
    textureLoad: (texture: object) =>
      texture === HISTORY ? [0.45, 1, 0, 11, DEPTH, mover] : [0, 0, 0, 0],
    historyMover: (t: unknown[]) => t[5],
    freshHit: () => 20,
    temporalHitMotion: () => motion,
    viewEyeDistance: () => 5,
    moverList: { held: [1, 0, 0, 0] },
    moverLowBefore: () => read(before.low),
    moverHighBefore: () => read(before.high),
    moverLow: () => read(now.low),
    moverHigh: () => read(now.high),
    temporalWindow: () => ({
      centre: [0.5, 0, 0],
      extent: [0.1, 0.1, 0.1],
      low: [0.4, -0.1, -0.1],
      high: [0.6, 0.1, 0.1],
    }),
  })
}

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} against ${b}`)
/** The history kept, its eleven images and this one. */
const kept = (pixel: Stored, what: string) => {
  assert.equal(pixel.count, 12, what)
  near(pixel.light[0]!, 0.45 + (0.5 - 0.45) / 12, what)
}

test('a mirror whose ray met the mover where it stood, the image before, and meets nothing of it now keeps none of the history it held of it, unmarked though it is: the image’s own light', () => {
  const left = stored({})
  assert.deepEqual([left.count, left.mover], [0, false])
  near(left.light[0]!, 0.5, 'the image’s own light')
  // A rough lobe the same.
  assert.equal(stored({ rough: 0.3 }).count, 0, 'a rough lobe')
})

test('a pixel whose lobe crosses neither box keeps its history to the bit, as an image whose list holds none, which reads none of it', () => {
  const reads: number[][] = []
  const unlisted = stored({ word: 0, reads })
  kept(unlisted, 'no list this image')
  assert.deepEqual(reads, [], 'nothing of the list read')
  assert.deepEqual(stored({ before: cube(3), now: cube(-3) }), unlisted, 'a mover elsewhere')
})

test('a pixel whose lobe crosses the box the mover stands in now still reflects it: its history is the marks’, kept here', () => {
  kept(stored({ before: cube(0), now: cube(0.1) }), 'the mover moved a tenth of its side')
})

test('a rough lobe’s light spans its lobe: a box a metre off its axis 5 m on was in it, not in a mirror’s ray', () => {
  // Roughness 0.3: its tangent 0.27, over 5.1 m 1.37 m, with the four pixels of the resolve's disc at 5 m, 2 cm.
  assert.equal(stored({ rough: 0.3, before: cube(1) }).count, 0, 'the rough lobe left it')
  kept(stored({ before: cube(1) }), 'the mirror never met it')
  kept(stored({ rough: 0.3, before: cube(2.5), now: cube(5) }), 'past the rough lobe')
})

test('the history of a hit followed where its own motion carried it is kept, though its lobe left the box the mover stood in', () => {
  // A lobe of roughness 0.2, whose followed history holds the setting's twelve images in motion (a true mirror's, two).
  const driven = { known: true, shift: [0.5, 0, 0], moves: true }
  assert.equal(stored({ rough: 0.2, motion: driven }).count, 12)
})
