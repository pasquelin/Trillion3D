// The translucent layers sorted per pixel (`sortedTranslucentPixels`) on a real device (`sortedLayersPage.ts`): three half-transparent
// panes, red, green and blue, crossed so that left of the middle the red one is the nearest, then the green, then the blue, and right
// of it the reverse; an opaque grey bar before their lower part; a world over black with nothing of the display chain that moves a
// colour.
//
//  - Opened with the panes, the image is the blend equation's in the order of depth at each pixel. Over black, each layer adds its
//    colour at its opacity times what the nearer ones let through: at 0.5 each, the nearest pane's channel holds 0.5 of its light, the
//    middle one's 0.25, the farthest one's 0.125, encoded as the display encodes them (sRGB: 188, 137, 99). The bar stands before the
//    panes: its grey alone, none of them collected behind it. The run-time switch off, the panes are blended in drawing order and the
//    image differs on one side at least: no one order is right on both.
//  - The panes brought after the first image at a still camera, the images read as the loop draws them. Once the panes show, every
//    image is the blended one or the sorted one, pixel for pixel, never another — no layer missing nor doubled —, and never the blended
//    one after the sorted one. One image alone is drawn for the buffers' landing (`sortedBuffers`), and the view then rests.
//  - Brought after the first image, then `world.awaitPages()`: the image it ends on is the sorted one.
//  - Beside a second view of another size, each view holds its own buffers: the main view sorts, both views rest, and the buffers land
//    once a view.
//  - Opened without the project switch, then the switch turned on at a still camera: every image drawn is blended (as opened, or as the
//    run-time switch off draws it) or sorted, pixel for pixel, never another nor blended after sorted, the last one sorted, and the view
//    rests; turned off, every image is blended from the first one on and the view rests; `awaitPages` ends on the blended image then, on
//    the sorted one once the switch is turned on again.
//
//   node bench/dawn/proofs.ts tests/gpu/blend/sorted-layers.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  publishAndVerify,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { linearToSrgb8 } from '../../../packages/math/src/color/color.ts'
import { PANES } from './sortedLayersPage.ts'

type Rgb = readonly number[]
type Samples = Record<'left' | 'right' | 'bar', Rgb>
interface Result extends PageProofResult {
  reading?: {
    sorted: { held: boolean; samples: Samples }
    blended: { held: boolean; samples: Samples }
    joined: {
      first: boolean
      rested: boolean
      images: { kind: string; samples: Samples }[]
      causes: { because: string | null; causes: string[] }[]
    }
    awaited: { first: boolean; kind: string; samples: Samples }
    twoViews: { rested: boolean; samples: Samples; sortedBuffers: number }
    toggled: {
      first: boolean
      plainIsBlended: boolean
      on: { images: string[]; rested: boolean }
      off: { images: string[]; rested: boolean }
      offAwaited: string
      onAwaited: { kind: string; samples: Samples }
    }
  }
}

/** The kinds of an image of the layers blended in drawing order: opened without the project switch, or with the run-time one off. */
const BLENDED = ['plain', 'blended']

/** The panes' colours, linear: each a primary of one channel. */
const RED = [1, 0, 0],
  GREEN = [0, 1, 0],
  BLUE = [0, 0, 1]

/** The layers `nearToFar` composed over black, each of the panes' opacity, as the display encodes the sum: a layer adds its colour
 *  times its opacity times what the nearer ones let through (`1 − opacity` each). */
function over(...nearToFar: Rgb[]) {
  const light = [0, 0, 0]
  let through = 1
  for (const colour of nearToFar) {
    for (let c = 0; c < 3; c++) light[c]! += through * PANES.opacity * colour[c]!
    through *= 1 - PANES.opacity
  }
  return light.map(linearToSrgb8)
}

/** The sorted image at each sample: by depth, red-green-blue left, blue-green-red right; the bar's grey, a byte as given. */
const SORTED: Samples = {
  left: over(RED, GREEN, BLUE),
  right: over(BLUE, GREEN, RED),
  bar: [PANES.bar >> 16, (PANES.bar >> 8) & 0xff, PANES.bar & 0xff],
}

/** Whether `seen` is `want` within `slack` steps on every channel. */
const within = (seen: Rgb, want: Rgb, slack: number) =>
  want.every((value, c) => Math.abs(seen[c]! - value) <= slack)

/** The samples of an image are the sorted image's: the blend equation's, a step or four of the display's rounding aside. */
function assertSorted(samples: Samples, what: string) {
  for (const name of ['left', 'right', 'bar'] as const)
    assert.ok(
      within(samples[name], SORTED[name], 4),
      `${what}, ${name}: ${samples[name]} where the blend by depth gives ${SORTED[name]}`,
    )
}

test('translucent layers sorted per pixel draw the blend by depth, and layers brought later swap from the blend to it once', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'sortedLayersPage.ts'),
    'sortedLayers',
  )) as Result
  const reading = result.reading
  const summary = reading && {
    sorted: reading.sorted,
    blended: reading.blended,
    joined: { ...reading.joined, images: reading.joined.images.map(({ kind }) => kind) },
    awaited: reading.awaited,
    twoViews: reading.twoViews,
    toggled: reading.toggled,
    expected: SORTED,
  }
  publishAndVerify({ ...result, passes: summary })
  const { sorted, blended, joined, awaited, twoViews, toggled } = reading!
  assert.ok(sorted.held && blended.held, 'both opened worlds hold')
  assertSorted(sorted.samples, 'opened sorted')
  assert.ok(
    !within(blended.samples.left, SORTED.left, 8) ||
      !within(blended.samples.right, SORTED.right, 8),
    `blended in drawing order, both sides read as sorted: ${JSON.stringify(blended.samples)}`,
  )
  assert.ok(
    joined.first && joined.rested,
    'the world joined by the panes held before them, and rests after',
  )
  const kinds = joined.images.map(({ kind }) => kind)
  const from = kinds.findIndex((kind) => kind === 'blended' || kind === 'sorted')
  const shown = kinds.slice(from)
  assert.ok(from >= 0 && shown.at(-1) === 'sorted', `the panes never showed sorted: ${kinds}`)
  assert.ok(
    shown.every(
      (kind, at) =>
        kind === 'sorted' || (kind === 'blended' && !shown.slice(0, at).includes('sorted')),
    ),
    `an image once the panes showed is neither the blended nor the sorted one, or blended after sorted: ${kinds}`,
  )
  const landings = joined.causes.filter(({ causes }) => causes.includes('sortedBuffers')).length
  assert.equal(
    landings,
    1,
    `images drawn for the buffers' landing: ${JSON.stringify(joined.causes)}`,
  )
  assert.ok(
    awaited.first && awaited.kind === 'sorted',
    `awaitPages ended on the ${awaited.kind} image`,
  )
  assertSorted(awaited.samples, 'awaited')
  assert.ok(twoViews.rested, 'beside a second view of another size, the views never rest')
  assertSorted(twoViews.samples, 'beside a second view')
  assert.ok(
    twoViews.sortedBuffers <= 2,
    `buffers landing ${twoViews.sortedBuffers} times for two views`,
  )
  const { on, off } = toggled
  assert.ok(toggled.first, 'the world opened without the project switch holds')
  assert.ok(
    on.rested && on.images.at(-1) === 'sorted',
    `the switch turned on at a still camera never showed the layers sorted and rested: ${on.images}`,
  )
  assert.ok(
    on.images.every(
      (kind, at) =>
        kind === 'sorted' || (BLENDED.includes(kind) && !on.images.slice(0, at).includes('sorted')),
    ),
    `an image once the switch was turned on is neither blended nor sorted, or blended after sorted: ${on.images}`,
  )
  assert.ok(
    off.rested && off.images.length > 0 && off.images.every((kind) => BLENDED.includes(kind)),
    `the switch turned off: an image not blended, or no rest: ${off.images}`,
  )
  assert.ok(BLENDED.includes(toggled.offAwaited), `off, awaitPages ended on ${toggled.offAwaited}`)
  assert.equal(
    toggled.onAwaited.kind,
    'sorted',
    `on again, awaitPages ended on ${toggled.onAwaited.kind}`,
  )
  assertSorted(toggled.onAwaited.samples, 'turned on, awaited')
})
