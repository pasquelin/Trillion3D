// The loading mist (`loadingMist.ts`, #1677): it starts at the nearest box on its way past band one,
// eases toward it, draws back once nothing is on its way and then stands no more, so the fog pass
// binds its own program again and the image is the page's; off, in a capture or another view, none.
// Mutants, each red: the band left out of the search (the mist at the first image's own boxes); no
// drawing back (the mist cut at once); the switch never read; the mist eased twice in one image.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  loadingMistOf,
  MIST_GONE,
  MIST_OPACITY,
  MIST_SPAN,
  mistStands,
  mistStart,
  nearestArriving,
} from './loadingMist.ts'
import { heightFogWgsl } from '../../lighting/fog/fogPassWgsl.ts'
import { writeFogViewBlock } from '../../lighting/fog/viewBlock.ts'
import { FOG_VIEW_FLOATS, FOG_VIEW_SLOT } from '../../lighting/fog/viewSlots.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { encodeHeightFog } from './encodeHeightFog.ts'

const box = (x: number) => [x, -1, -1, x + 2, 1, 1]

/** The geometric error, metres, of the stand-in each box on its way is shown by (`arrivingOf`):
 *  fine, so band one holds it only within a few metres of the eye (`standInReach`). */
const FINE = 0.01

/** What a world says arrives, over the boxes `boxes` still on their way, each shown by a stand-in. */
const arrivingOf =
  (boxes: number[][]) => (holds?: (box: ArrayLike<number>, standIn?: number) => boolean) =>
    boxes.some((b) => !holds || holds(b, FINE))

test('the mist starts at the nearest box on its way past band one, none when none is', () => {
  const eye = [0, 0, 0]
  const near = nearestArriving(arrivingOf([box(800), box(100), box(30)]), eye, (b) => b[0] < 50)
  assert.ok(Math.abs(near - 100) / 100 < 1e-3, `${near}`)
  assert.equal(
    nearestArriving(arrivingOf([box(30)]), eye, (b) => b[0] < 50),
    Infinity,
  )
  assert.equal(nearestArriving(undefined, eye), Infinity)
})

test('the world is asked once an image, whatever lies on its way: each question walks it whole', () => {
  let asked = 0
  const arriving = arrivingOf([box(800), box(100)])
  const near = nearestArriving(
    (holds) => (asked++, arriving(holds)),
    [0, 0, 0],
    () => false,
  )
  assert.ok(Math.abs(near - 100) / 100 < 1e-3, `${near}`)
  assert.equal(asked, 1)
})

test('a box beside or behind the eye never sets the mist: only what the view can show does', () => {
  const eye = [0, 0, 0]
  // Beside the eye, 3 m away, still on its way; ahead, 200 m away.
  const beside = [-1, 3, -1, 1, 5, 1]
  const ahead = (b: ArrayLike<number>) => b[0] > 0
  const near = nearestArriving(arrivingOf([beside, box(200)]), eye, () => false, ahead)
  assert.ok(Math.abs(near - 200) / 200 < 1e-3, `${near}`)
  assert.equal(
    nearestArriving(arrivingOf([beside]), eye, () => false, ahead),
    Infinity,
  )
})

test('band one reads each box with its stand-in: a far box shown coarse sets the mist', () => {
  const eye = [0, 0, 0]
  const coarse = 0.5
  const arriving = (holds?: (box: ArrayLike<number>, standIn?: number) => boolean) =>
    !holds || holds(box(300), coarse)
  // Band one holds a box bare, never one shown coarse this far.
  const inBand = (_: ArrayLike<number>, standIn?: number) => standIn === undefined
  const near = nearestArriving(arriving, eye, inBand)
  assert.ok(Math.abs(near - 300) / 300 < 1e-3, `${near}`)
})

test('a thing on its way with no box known says nothing: the mist stays as it stands', () => {
  const eye = [0, 0, 0]
  const unknown = () => true
  assert.ok(Number.isNaN(nearestArriving(unknown, eye, () => false)))
  assert.equal(mistStart(undefined, NaN), undefined)
  assert.equal(mistStart(120, NaN), 120)
})

test('the mist eases toward the box, draws back once nothing arrives, then stands no more', () => {
  assert.equal(mistStart(undefined, 100), 100)
  const eased = mistStart(100, 200)!
  assert.ok(eased > 100 && eased < 200)
  let start: number | undefined = 100,
    images = 0
  while (start !== undefined && images < 200) {
    start = mistStart(start, Infinity)
    images++
  }
  assert.equal(start, undefined, 'gone')
  assert.ok(images > 10, `drawn back over ${images} images, not cut at once`)
  assert.equal(mistStart(undefined, Infinity), undefined)
})

/** The camera of the last image (`gate.cam`): at the origin, looking down +X — its world matrix's
 *  −Z —, in perspective (`perspective: 1`) or orthographic (`0`). */
const camOf = (perspective: number) => ({
  world: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1],
  eye: [0, 0, 0],
  perspective,
  fov: 60,
  aspect: 4 / 3,
})

/** A runtime whose world has `boxes` on their way, its main view drawn at `frame` by a camera in
 *  perspective, or orthographic (`perspective: 0`). */
function rtOf(boxes: number[][], context: object = {}, perspective = 1) {
  const main = {}
  return {
    capture: { capturing: false },
    views: { main, active: main },
    run: { frame: 1, clearColor: 0x336699, gate: { cam: camOf(perspective) } },
    setup: { viewport: [800, 600] },
    context: { arriving: arrivingOf(boxes), ...context },
  } as unknown as WebgpuPagesRuntime & { run: { frame: number }; capture: { capturing: boolean } }
}

test('the mist of an image is its view block: start, full, opacity, the background; moved once an image', () => {
  const rt = rtOf([box(100)])
  const block = Array.from(loadingMistOf(rt, [0, 0, 0])!)
  assert.ok(Math.abs(block[0] - 100) < 0.1)
  assert.equal(block[1], block[0] * MIST_SPAN)
  assert.ok(Math.abs(block[2] - MIST_OPACITY) < 1e-6)
  assert.ok(block[4] > 0 && block[6] > block[4], 'the background, blue over red')
  assert.ok(mistStands(rt))
  Object.assign(rt.context, { arriving: arrivingOf([box(400)]) })
  assert.deepEqual(
    Array.from(loadingMistOf(rt, [0, 0, 0])!),
    block,
    'the same image: not eased again',
  )
  rt.run.frame++
  assert.ok(loadingMistOf(rt, [0, 0, 0])![0] > block[0], 'the next image: drawn back toward it')
  const out = writeFogViewBlock(new Float32Array(FOG_VIEW_FLOATS), undefined, {} as never, {
    perspective: true,
    eyeHeight: 0,
    fog: undefined,
    mist: loadingMistOf(rt, [0, 0, 0]),
  })
  assert.ok(out[FOG_VIEW_SLOT.mist * 4] > 100 && out[FOG_VIEW_SLOT.mistColour * 4 + 2] > 0)
})

test('off, in a capture, in another view, in reference mode, or once drawn back past its end, no mist stands', () => {
  const off = rtOf([box(100)], { loadingMist: false })
  assert.equal(loadingMistOf(off, [0, 0, 0]), undefined)
  assert.equal(mistStands(off), false)
  const reference = rtOf([box(100)], { reference: true, loadingMist: true })
  assert.equal(loadingMistOf(reference, [0, 0, 0]), undefined, 'whatever the switch')
  assert.equal(mistStands(reference), false)
  const captured = rtOf([box(100)])
  captured.capture.capturing = true
  assert.equal(loadingMistOf(captured, [0, 0, 0]), undefined)
  const loaded = rtOf([box(100)])
  loadingMistOf(loaded, [0, 0, 0])
  Object.assign(loaded.context, { arriving: arrivingOf([]) })
  let images = 0
  for (; mistStands(loaded) && images < 500; images++) {
    loaded.run.frame++
    loadingMistOf(loaded, [0, 0, 0])
  }
  assert.ok(!mistStands(loaded) && images > 1, 'it stands no more once past its end')
  assert.ok(MIST_GONE > 1e5)
})

test('an orthographic view, which has no band one, lays no mist: what is near is never veiled', () => {
  // A box on its way next to the eye: past band one in a view in perspective, so a mist starts there.
  assert.ok(loadingMistOf(rtOf([box(10)]), [0, 0, 0]), 'in perspective, a mist stands')
  const ortho = rtOf([box(10)], {}, 0)
  assert.equal(loadingMistOf(ortho, [0, 0, 0]), undefined, 'orthographic: none')
  assert.equal(mistStands(ortho), false)
})

test("the fog pass's own program reads nothing of the mist; its mist program lays it", () => {
  const own = wgslModule(heightFogWgsl(true))
  const mist = wgslModule(heightFogWgsl(true, true))
  assert.ok(!own.includes('loadingMistAt'))
  assert.ok(mist.includes('loadingMistAt'))
  assert.notEqual(own, mist)
})

test('while the mist stands, the fog pass is laid by its mist program even with no fog nor air; then by none', () => {
  const rt = rtOf([box(100)])
  const laid: boolean[] = []
  Object.assign(rt, {
    lights: { store: { unlit: false, environment: {} } },
    gpu: {
      hdrView: {},
      fogSphere: { plan: { count: 0 } },
      deferred: {
        usesContract: true,
        fog: (_: unknown, __: unknown, ___: boolean, mist: boolean) => laid.push(mist),
      },
    },
  })
  Object.assign(rt.run, { diagnostic: 'beauty' })
  loadingMistOf(rt, [0, 0, 0])
  encodeHeightFog(rt, {} as GPUCommandEncoder, false)
  rt.run.frame++
  encodeHeightFog(rt, {} as GPUCommandEncoder, false)
  assert.deepEqual(laid, [true], 'laid with the mist, then nothing once it is not worked out')
})
