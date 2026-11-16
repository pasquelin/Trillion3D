// The light a mover left (`temporalPixel`, run in JavaScript by `shaderRun`): a history told it reflected a mover (`historyMover`) carries
// that mark while it is kept, so a mover that stops and stands keeps its light marked; on an image the mover may have moved — the movers'
// list holds a box of the image before that crosses the pixel's lobe (`../movers/moverListWgsl.ts`), or, where the list holds none,
// something moves by its vectors —, a marked history whose light holds no mover now is dropped, a mirror's and a rough lobe's alike. A
// history no mark tells is kept, held to the neighbourhood's box: no restart, nor any read of the list, for a lobe whose tail grazed a
// mover's place (the young history's grain the restarts showed over a band of the plate at every place the block left).
import test from 'node:test'
import assert from 'node:assert/strict'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { hitScope, orthoView, runScope } from './temporalRun.fixture.ts'

/** The depth of the mirror, a plane z = 0 facing +z, in the last view. */
const DEPTH = 10
/** The view's words: the movers' list holds this image's movers (`reflectionMoversListed`); nothing in the image moves by itself. */
const LISTED = 16
const STILL_IMAGE = 2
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
 *  +z —, 5 m from the eye, a pixel spanning a thousandth of a radian there; its resolved light 0.5 in red, no mover's, its ray's hit 20 m on,
 *  still unless `motion` says; every history texel of eleven images at 0.45, marked a mover's where `mover`; the movers' list of one
 *  cluster, its box `before` the image before and `now` this image, the view's word `word`, each corner the list gives counted in `reads`. */
function stored({
  rough = 0,
  word = LISTED,
  before = cube(0),
  now = cube(3),
  mover = true,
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
    ...hitScope(motion),
    viewEyeDistance: () => 5,
    moverList: { held: [1, 0, 0, 0] },
    moverLowBefore: () => read(before.low),
    moverHighBefore: () => read(before.high),
    moverLow: () => read(now.low),
    moverHigh: () => read(now.high),
  })
}

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} against ${b}`)
/** The history kept, its eleven images and this one, its mark with it where it had one. */
const kept = (pixel: Stored, mover: boolean, what: string) => {
  assert.deepEqual([pixel.count, pixel.mover], [12, mover], what)
  near(pixel.light[0]!, 0.45 + (0.5 - 0.45) / 12, what)
}
/** The history dropped: the image's own light, no mark. */
const dropped = (pixel: Stored, what: string) => {
  assert.deepEqual([pixel.count, pixel.mover], [0, false], what)
  near(pixel.light[0]!, 0.5, what)
}

test('a marked history whose lobe crossed the mover’s box of the image before, its light holding no mover now, is dropped: the image’s own light', () => {
  dropped(stored({}), 'a mirror')
  dropped(stored({ rough: 0.3 }), 'a rough lobe')
})

test('a history no mark tells is kept where a mover left its lobe, held to the box, and reads nothing of the list', () => {
  const reads: number[][] = []
  kept(stored({ mover: false, reads }), false, 'a mirror')
  kept(stored({ mover: false, rough: 0.3 }), false, 'a rough lobe')
  assert.deepEqual(reads, [], 'nothing of the list read')
})

test('the mark lasts while the history does: kept and still told so on an image where nothing moves — the mover stopped, or stands —, and where only a mover whose box never crossed the lobe moved', () => {
  kept(stored({ word: STILL_IMAGE }), true, 'nothing moves')
  kept(stored({ before: cube(3), now: cube(-3) }), true, 'a mover elsewhere')
})

test('where the list holds no mover but something moves by its vectors — a skinned body’s limbs —, a marked history whose light holds no mover is dropped, as before', () => {
  const reads: number[][] = []
  dropped(stored({ word: 0, reads }), 'no list, something moving')
  assert.deepEqual(reads, [], 'nothing of the list read')
})

test('a rough lobe’s light spans its lobe: a box a metre off its axis 5 m on was in it, not in a mirror’s ray', () => {
  // Roughness 0.3: its tangent 0.27, over 5.1 m 1.37 m, with the four pixels of the resolve's disc at 5 m, 2 cm.
  dropped(stored({ rough: 0.3, before: cube(1) }), 'the rough lobe’s mover moved')
  kept(stored({ before: cube(1) }), true, 'the mirror never met it')
  kept(stored({ rough: 0.3, before: cube(2.5), now: cube(5) }), true, 'past the rough lobe')
})

test('the history of a hit followed where its own motion carried it is kept, though its mover moved', () => {
  // A lobe of roughness 0.2, whose followed history holds the setting's twelve images in motion (a true mirror's, two).
  const driven = { known: true, shift: [0.5, 0, 0], moves: true }
  const pixel = stored({ rough: 0.2, motion: driven })
  assert.deepEqual([pixel.count, pixel.mover], [12, true])
})
