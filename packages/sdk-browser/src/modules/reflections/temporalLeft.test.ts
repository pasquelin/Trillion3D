// The light a mover left (`temporalPixel`, run in JavaScript by `shaderRun`): a history told it reflected a mover (`historyMover`) carries
// that mark while it is kept, so a mover that stops and stands keeps its light marked; on an image the mover may have moved — a ray round
// the pixel went through a place a mover left (`temporalLeftAround`, over the window the resolve told, `resolveLeft.test.ts`), or, where
// the list holds none, something moves by its vectors —, a marked history whose light holds no mover now is dropped, a mirror's and a
// rough lobe's alike, its lobe's tail as its axis. A history no mark tells is kept, held to the neighbourhood's box. The window: each
// resolved pixel staged with whether it was told so, in its luminance's sign, which its light is read without.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { hitScope, orthoView, runScope } from '../../lighting/reflections/temporalRun.fixture.ts'
import { REFLECTION_TEMPORAL_WINDOW_WGSL } from './temporalWindowWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'

/** The depth of the mirror, a plane z = 0 facing +z, in the last view. */
const DEPTH = 10
/** The view's words: the movers' list holds this image's movers (`reflectionMoversListed`); nothing in the image moves by itself. */
const LISTED = 16
const STILL_IMAGE = 2
const STILL = { known: true, shift: [0, 0, 0], moves: false }

interface Run {
  rough?: number
  word?: number
  /** Whether a ray round the pixel went through a place a mover left (`temporalLeftAround`). */
  left?: boolean
  mover?: boolean
  motion?: { known: boolean; shift: number[]; moves: boolean }
}

/** What the pixel (20, 10) stores, its lobe of roughness `rough` traced a ray a pixel, its point the origin seen along +z; its resolved
 *  light 0.5 in red, no mover's, its ray's hit 20 m on, still unless `motion` says; every history texel of eleven images at 0.45, marked a
 *  mover's where `mover`; the view's word `word`; and how many times the rays round it were asked. */
function stored({
  rough = 0,
  word = LISTED,
  left = true,
  mover = true,
  motion = STILL,
}: Run): Stored & { asked: number } {
  const HISTORY = {}
  let asked = 0
  const pixel = temporalPixelOf(rough, {
    ...runScope(HISTORY, orthoView(false, DEPTH), word),
    textureLoad: (texture: object) =>
      texture === HISTORY ? [0.45, 1, 0, 11, DEPTH, mover] : [0, 0, 0, 0],
    ...hitScope(motion),
    temporalLeftAround: () => (asked++, left),
  })
  return { ...pixel, asked }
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

test('a marked history is dropped where a ray round its pixel went through a place a mover left, its light holding no mover now: a mirror’s and a rough lobe’s alike, wherever the place lies off its lobe’s axis', () => {
  dropped(stored({}), 'a mirror')
  // Its axis grown by its 3r² cone missed the block a jump left 2.5 m aside: the tail's light was kept, a blue haze fifty images long.
  dropped(stored({ rough: 0.3 }), 'a rough lobe')
})

test('a history no mark tells is kept where a mover left, held to the box', () => {
  kept(stored({ mover: false }), false, 'a mirror')
  kept(stored({ mover: false, rough: 0.3 }), false, 'a rough lobe')
})

test('the mark lasts while the history does: kept where nothing moves, the rays round it never asked, and where the list holds movers no ray round it saw past', () => {
  const still = stored({ word: STILL_IMAGE })
  kept(still, true, 'nothing moves')
  assert.equal(still.asked, 0, 'nothing asked where the list is not this image’s')
  kept(stored({ left: false }), true, 'a mover elsewhere')
  kept(stored({ rough: 0.3, left: false }), true, 'a mover elsewhere, a rough lobe')
})

test('where the list holds no mover but something moves by its vectors — a skinned body’s limbs —, a marked history whose light holds no mover is dropped, as before, the rays round it never asked', () => {
  const pixel = stored({ word: 0, left: false })
  dropped(pixel, 'no list, something moving')
  assert.equal(pixel.asked, 0)
})

test('the history of a hit followed where its own motion carried it is kept, though rays round it went through the place its mover left', () => {
  // A lobe of roughness 0.2, whose followed history holds the setting's twelve images in motion.
  const driven = { known: true, shift: [0.5, 0, 0], moves: true }
  const pixel = stored({ rough: 0.2, motion: driven })
  assert.deepEqual([pixel.count, pixel.mover], [12, true])
})

/** The window's stage of the tile at (8, 8), the resolved pixel at (12, 12) told its ray went through a place a mover left where `told`,
 *  every resolved pixel's light (0.5, 0.25, 0.125), YCoCg read as the identity; with it the window's reads. */
function staged(told: boolean) {
  const texel = shaderRun<{ freshPack: (r: number[], hit: number, moves: boolean) => number[] }>(
    wgslModule(REFLECTION_TEXEL_WGSL),
    ['freshPack'],
    {},
  ).freshPack([0.5, 0.25, 0.125], 20, false)
  const temporalShared: number[][] = Array.from({ length: 144 }, () => [0, 0])
  const run = shaderRun<{
    temporalStage: (origin: number[], lane: number) => void
    temporalLeftAround: (local: number[]) => boolean
    temporalShare: (s: number[]) => number[]
  }>(
    wgslModule(REFLECTION_TEMPORAL_WINDOW_WGSL),
    ['temporalStage', 'temporalLeftAround', 'temporalShare'],
    {
      temporalShared,
      temporalIn: {},
      reflectionViewport: () => [64, 32],
      textureLoad: (_: object, at: number[]) =>
        told && at[0] === 12 && at[1] === 12 ? [texel[0]! | 0x8000, texel[1]!, 0, 0] : texel,
      reflectionDenoised: (c: number[]) => c,
      toYcocg: (c: number[]) => c,
    },
  )
  for (let lane = 0; lane < 64; lane++) run.temporalStage([8, 8], lane)
  return run
}

test('the window stages whether each resolved pixel was told a ray it weighed went through a place a mover left, its light read whole beside it; a pixel is told so by any of its window but its corners', () => {
  const told = staged(true)
  // The told pixel (12, 12) staged at (6, 6): its light as an untold one's.
  assert.deepEqual(told.temporalShare([6, 6]), staged(false).temporalShare([6, 6]))
  assert.deepEqual(told.temporalShare([6, 6]), [0.5, 0.25, 0.125, 1])
  // The pixel of the tile at `local` reads its window at local + 2 ± 2: (4, 4) its own, (6, 4) two to its right, (6, 6) the corner.
  assert.equal(told.temporalLeftAround([4, 4]), true, 'its own')
  assert.equal(told.temporalLeftAround([6, 4]), true, 'two aside')
  assert.equal(told.temporalLeftAround([5, 5]), true, 'diagonal')
  assert.equal(told.temporalLeftAround([6, 6]), false, 'a corner of its window')
  assert.equal(told.temporalLeftAround([7, 4]), false, 'past its window')
  assert.equal(staged(false).temporalLeftAround([4, 4]), false, 'none told')
})
