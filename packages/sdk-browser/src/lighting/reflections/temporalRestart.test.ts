// The history a restart wrote (`temporalPixel`, run in JavaScript by `shaderRun`), #1598: a pixel that kept no history this image writes
// its own light with a count of none — the last filter's youngest (`bilateralTop`) — yet that history holds the image it was written on.
// The next image blends it in as one image: its fresh light at a half, at rest and in motion alike. Counted as none, the fresh light was
// taken whole and the image the pixel restarted on dropped — behind a fast mover, whose lobes leave its box image after image, its
// block's jitter pixel showed one image's rays and its neighbours four fifths of the last: a grain. A longer history counts as it did.
// Mutant: `chosen=max(select(fromHit.count,fromSurface.count,surfaceChosen),1.0)` as
// `chosen=select(fromHit.count,fromSurface.count,surfaceChosen)` in `temporalWgsl.ts`, red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { orthoView, runScope } from './temporalRun.fixture.ts'

const DEPTH = 10
/** The rough metal's lobe of the rough chart (`bench/kit/charts/rough-reflection.ts`). */
const ROUGH = 0.3

/** What a lobe of `ROUGH` stores, its resolved light 0.5 in red, from a history of 0.45 counting `count` images, its hit still: read at
 *  rest, a still view's one texel, or between texels where the view `moved` half a texel. */
function next(count: number, moved: boolean): Stored {
  const HISTORY = {}
  return temporalPixelOf(ROUGH, {
    ...runScope(HISTORY, orthoView(moved, DEPTH)),
    textureLoad: (texture: object) =>
      texture === HISTORY ? [0.45, 1, 0.45 ** 2, count, DEPTH, false] : [0, 0, 0, 0],
    historyMover: (t: unknown[]) => t[5],
    freshHit: () => 20,
    temporalHitMotion: () => ({ known: true, shift: [0, 0, 0], moves: false }),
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

test('the history a restart wrote, counting none, is one image of the next: the fresh light blended in at a half, at rest and in motion', () => {
  for (const moved of [false, true]) {
    const what = moved ? 'in motion' : 'at rest'
    const pixel = next(0, moved)
    assert.equal(pixel.count, 2, what)
    near(pixel.light[0]!, (0.45 + 0.5) / 2, what)
  }
})

test('a history of more images counts as it did: eleven and this one', () => {
  for (const moved of [false, true]) {
    const pixel = next(11, moved)
    assert.equal(pixel.count, 12, moved ? 'in motion' : 'at rest')
    near(pixel.light[0]!, 0.45 + (0.5 - 0.45) / 12, moved ? 'in motion' : 'at rest')
  }
})
