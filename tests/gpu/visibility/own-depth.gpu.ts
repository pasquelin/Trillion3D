// On a device without the 64-bit atomic maximum, the hardware raster writes its identifiers and the scene's depth itself. A slot of
// coplanar layer 0 draws with the stage that writes no depth (`VIS_OWN_DEPTH_FRAGMENT`, so the GPU rejects a hidden fragment before
// it runs): the opaque slots always, the cutout ones where no surface of the module moves its depth. The other slots — coplanar layers
// above 0, and the cutout slots of a module with a `pixelDepthOffset` — write their depth key. The rasterizer's own depth then
// stands for the key, the bits of the fragment's `position.z`: on Apple's GPU the two differ by one unit in the last place on
// 0.4–1.9 % of the pixels, whatever the pipeline. The contract, each scene of `ownDepthPage.ts` drawn with the stage and as before
// it (`kept`): the identifiers the hardware raster wrote and the visibility (both rasters merged) name the same triangles on every
// pixel; the scene's depth is the same word or one unit apart, never more (the count printed); a third world, drawn as the first,
// is the witness of what two worlds of one case share. The scenes: the posed world with overdraw, a cutout sheet and lines (coplanar
// layer 1 on the faces they outline), without and with a pushed sheet; with the software raster beside the hardware one; and a world
// built to tie where something separates the surfaces, the pushed sheet on a sheet of its plane, a strip cut by both rasters. Coplanar
// sheets of the software raster over hardware ones (`fight`) are measured, not held to it: the export gives a tie to the greater
// identifier, whose row the cull's atomic appends number, so two worlds drawn alike already differ there; it prints what two kept
// worlds, two dropped ones and a kept and a dropped one differ by. Two different surfaces laid exactly in one plane with nothing
// between them already fight before the stage, their winner per pixel unspecified: the second test measures them and holds only the
// share of their overlap the earlier slot wins alike with the stage and before it.
//
//   node bench/dawn/proofs.ts tests/gpu/visibility/own-depth.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { VIS_TRIANGLE_BITS } from '../../../packages/sdk-browser/src/visibility/visWords.ts'
import type { OwnDepthCase, OwnDepthReading } from './ownDepthPage.ts'
import type { OwnDepthScene } from './ownDepthScene.ts'

const SCENES = ['plain', 'offset', 'software', 'tie'] as const satisfies readonly OwnDepthScene[]
/** Each scene drawn as before the stage, with it, then as before again: the witness; then the sheets that fight, kept and dropped
 *  twice. */
const WORLDS: OwnDepthCase[] = [
  ...SCENES.flatMap((scene) => [true, false, true].map((kept) => ({ scene, kept }))),
  ...[true, false, true, false].map((kept) => ({ scene: 'fight' as const, kept })),
]
/** The fewest distinct identifiers the hardware raster must write: the wall's two triangles, the boxes' faces it sees, the sheets',
 *  the lines' segments; in `tie`, the wall's and the floor's two each and one of each coplanar sheet. */
const LEAST_IDS: Record<(typeof SCENES)[number], number> = {
  plain: 12,
  offset: 12,
  software: 12,
  tie: 6,
}
/** The fewest pixels the software raster must win where it draws: a scene of few would prove little of the merge. */
const LEAST_SOFTWARE = 2000
const TRIANGLE = (1 << VIS_TRIANGLE_BITS) - 1

/** The pixels where the identifiers `a` and `b` name other triangles, under the one-to-one renaming of their rows the pixels before
 *  them made (a row is the cluster's place in the list of visible clusters, which the cull's appends order), and the first of them. */
function renamed(a: Uint32Array, b: Uint32Array, width: number) {
  const there = new Map<number, number>(),
    back = new Map<number, number>()
  let count = 0,
    at = ''
  for (let i = 0; i < a.length; i++) {
    const [ra, rb] = [a[i] >>> VIS_TRIANGLE_BITS, b[i] >>> VIS_TRIANGLE_BITS]
    const same =
      (a[i] & TRIANGLE) === (b[i] & TRIANGLE) &&
      (a[i] === 0) === (b[i] === 0) &&
      (there.get(ra) ?? rb) === rb &&
      (back.get(rb) ?? ra) === ra
    if (same) {
      there.set(ra, rb)
      back.set(rb, ra)
    } else if (count++ === 0) at = `(${i % width},${Math.floor(i / width)}) ${a[i]} ≠ ${b[i]}`
  }
  return { count, at }
}

/** The depth words of `b` against `a`: the pixels one unit apart (`b` the farther, the nearer), and those further apart. */
function depthSteps(a: Uint32Array, b: Uint32Array) {
  const steps = { farther: 0, nearer: 0, more: 0, largest: 0 }
  for (let i = 0; i < a.length; i++) {
    const step = b[i] - a[i]
    if (step === -1) steps.farther++
    else if (step === 1) steps.nearer++
    else if (step !== 0) steps.more++
    steps.largest = Math.max(steps.largest, Math.abs(step))
  }
  return steps
}

/** The distinct non-zero words of `words`. */
const distinct = (words: Uint32Array) => new Set(words.filter((w) => w !== 0)).size
/** The pixels the software raster won: drawn, and not the hardware raster's identifier. */
const software = ({ ids, visibility }: OwnDepthReading) =>
  visibility.reduce((n, id, i) => n + (id !== 0 && id !== ids[i] ? 1 : 0), 0)
/** What `b` read against `a`: the pixels whose hardware identifiers, and whose visibility, name other triangles; the depth's steps. */
const compare = (a: OwnDepthReading, b: OwnDepthReading) => ({
  ids: renamed(a.ids, b.ids, a.size[0]),
  visibility: renamed(a.visibility, b.visibility, a.size[0]),
  depth: depthSteps(a.depth, b.depth),
})
/** The page that opens the worlds. */
const ownDepthPage = async () =>
  (await loadPage(
    resolve(import.meta.dirname, 'ownDepthPage.ts'),
    'visibilityOwnDepth',
  )) as typeof import('./ownDepthPage.ts')
/** The page that measures two sheets of one plane, on the worlds the first opens. */
const coplanarPage = async () =>
  (await loadPage(
    resolve(import.meta.dirname, 'ownDepthCoplanarPage.ts'),
    'visibilityOwnDepthCoplanar',
  )) as typeof import('./ownDepthCoplanarPage.ts')

test('the layer-0 slots drawn without a depth output name the same triangles on every pixel, the depth within one unit', async () => {
  const page = await ownDepthPage()
  const errors: string[] = []
  const readings: OwnDepthReading[] = await runOnDawn(page.run, WORLDS, errors)
  assert.deepEqual(errors, [])
  readings.forEach((reading, k) => {
    assert.deepEqual(reading.errors, [], `world ${k}: the devices raised errors`)
    assert.equal(reading.wide, false, `world ${k}: the device has the 64-bit word`)
  })
  SCENES.forEach((scene, k) => {
    const [kept, dropped, witness] = readings.slice(3 * k, 3 * k + 3)
    const compared = { dropped: compare(kept, dropped), witness: compare(kept, witness) }
    console.log(
      JSON.stringify({
        scene,
        size: kept.size,
        distinctHardwareIds: distinct(kept.ids),
        softwarePixels: [software(kept), software(dropped)],
        ownDepth: dropped.ownDepth,
        ...compared,
      }),
    )
    // The own-depth stages are made where they should be, and only there: none in a world drawn as before; the cutout one nowhere a
    // surface of the module moves its depth.
    for (const before of [kept, witness])
      assert.deepEqual(before.ownDepth, { opaque: 0, cutout: 0 })
    assert.ok(dropped.ownDepth.opaque > 0, `${scene}: ${JSON.stringify(dropped.ownDepth)}`)
    const moves = scene === 'offset' || scene === 'tie'
    assert.equal(
      dropped.ownDepth.cutout > 0,
      !moves,
      `${scene}: ${JSON.stringify(dropped.ownDepth)}`,
    )
    assert.ok(
      distinct(kept.ids) >= LEAST_IDS[scene],
      `${scene}: ${distinct(kept.ids)} distinct identifiers`,
    )
    if (scene === 'software')
      assert.ok(
        software(dropped) >= LEAST_SOFTWARE,
        `${scene}: ${software(dropped)} software pixels`,
      )
    assert.deepEqual(kept.size, dropped.size)
    const { ids, visibility, depth } = compared.dropped
    assert.equal(
      ids.count,
      0,
      `${scene}: the hardware identifiers name other triangles, first ${ids.at}`,
    )
    assert.equal(
      visibility.count,
      0,
      `${scene}: the visibility names other triangles, first ${visibility.at}`,
    )
    assert.equal(
      depth.more,
      0,
      `${scene}: the depth moves by more than one unit (largest ${depth.largest})`,
    )
    assert.equal(depth.nearer, 0, `${scene}: the rasterizer's depth nearer than the stage's`)
  })
  const [kept, dropped, keptAgain, droppedAgain] = readings.slice(3 * SCENES.length)
  console.log(
    JSON.stringify({
      scene: 'fight',
      softwarePixels: [kept, dropped, keptAgain, droppedAgain].map(software),
      keptKept: compare(kept, keptAgain),
      droppedDropped: compare(dropped, droppedAgain),
      keptDropped: compare(kept, dropped),
    }),
  )
  assert.ok(software(dropped) >= LEAST_SOFTWARE, `fight: ${software(dropped)} software pixels`)
})

/** How far apart the shares of the overlap the earlier slot wins may lie, with the stage and before it: one in a hundred (measured,
 *  under one in a thousand). */
const SHARE_MARGIN = 0.01

// Two different surfaces laid exactly in one plane, in two slots (the earlier one-sided, the later two-sided): over the pixels both
// cover, how many the earlier slot wins, and how many change winner between two sub-pixel offsets of the camera — nearly square-on
// (tilt 0.2, 0.4 rad) and oblique (30°, 20°), as before the stage and with it, printed. They fight before the stage (a sub-pixel move
// changes most winners), so no pixel is held: only the share the earlier slot wins, alike with the stage and before it.
test('two coplanar surfaces fight alike with the stage and before it: the earlier slot’s share of their overlap', async () => {
  const page = await coplanarPage()
  const tilts = { tie: [0.2, 0.4], 'tie-oblique': [0.52, 0.35] } as const
  const cases = Object.values(tilts).flatMap((tilt) =>
    [true, false].map((kept) => ({ tilt: [...tilt] as [number, number], kept })),
  )
  const errors: string[] = []
  const out: Uint8Array[][] = await runOnDawn(page.coplanarRun, cases, errors)
  assert.deepEqual(errors, [])
  const shares = cases.map(({ kept }, k) => {
    const [a, b] = out[k]
    let overlap = 0,
      earlier = 0,
      changed = 0
    for (let i = 0; i < a.length; i++) {
      if (a[i]) overlap++
      if (a[i] === 1) earlier++
      if (a[i] && b[i] && a[i] !== b[i]) changed++
    }
    const world = Object.keys(tilts)[k >> 1]
    console.log(
      JSON.stringify({ world, path: kept ? 'kept' : 'dropped', overlap, earlier, changed }),
    )
    return earlier / overlap
  })
  Object.keys(tilts).forEach((world, w) => {
    const [kept, dropped] = shares.slice(2 * w, 2 * w + 2)
    assert.ok(
      Math.abs(kept - dropped) <= SHARE_MARGIN,
      `${world}: the earlier slot wins ${kept} of the overlap before the stage, ${dropped} with it`,
    )
  })
})
