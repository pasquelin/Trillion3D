// The shadow views' descent on stale data (#1618 I5): what no pyramid of the maps saw is seen.
// Split from `traversalSight.test.ts` by subject, as the bound on a test file's lines asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { descentBorn, descentOcclusion, keepDescentBorn } from './traversalPass.ts'
import { createPreviousPoses } from '../../../../geometry/dag/previousPoses.ts'
import { markDrawn, markEncoded } from '../../../../geometry/dag/bornMarks.ts'
import { commitSubmitted, dropSubmitted } from '../../../../gpu/core/frameRetire.ts'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { RecordTexture } from '../../../../gpu/core/recordTexture.ts'
import type { PagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { viewWord, VIEW_BLOCK_WORDS } from '../../../../geometry/dag/viewLayout.ts'
import {
  OCCLUSION_TREE_STALE,
  OCCLUSION_TWO_PASS,
} from '../../../../geometry/dag/shader/occlusionWgsl.ts'

/** `mark`'s pyramid encoded and submitted at the poses `k` holds now (`markEncoded`, `markDrawn`). */
function drawnAt(k: Parameters<typeof markEncoded>[0], mark: { bornFirst: number }) {
  const pending = { bornFirst: 0 }
  markEncoded(k, pending)
  markDrawn(mark, pending)
}

const LAYOUT = SUNS_LAYOUT

// A caster made since the image the maps' pyramid was built at (#1618 I5, the camera's rule,
// `bornSince`): no pyramid of that image saw it, so none culls it — seen in both passes, its box
// never tested; one made before is judged as ever. The block names the maps' first such rank
// (`descentBorn`); the camera's tree fitted late is the shadow views' too, with or without a pyramid.
test('a caster born after the map’s pyramid is never culled by it', () => {
  const descent = pagedShadowDescentWgsl(LAYOUT)
  const C = wgslConstants(descent)
  let pass = C.CUT_MAIN
  const read = { boxes: 0 }
  const hiddenEverywhere = () => (read.boxes++, true)
  const box = { center: [0, 0, 0], axes: [], cull: {}, high: [0, 0, 0, 1], low: [0, 0, 0] }
  const run = shaderRun<{ boxSight(lo: number[], hi: number[], w: number): number }>(
    descent,
    ['boxSight'],
    {
      ...C,
      cutView: { occlusion: C.OCCLUSION_TWO_PASS, bornFirst: 10, cameraWorld: [0, 0, 0] },
      cutPass: () => pass,
      ...{ descentMap: () => 3, pagedShadowHandleFromId: (id: number) => ({ id }) },
      descentHeld: { pd: { lightKind: 1 }, box, growth: 0 },
      pagedShadowRenderPrevShift: () => [0, 0, 0],
      pagedShadowRenderPrevStill: () => true,
      pagedShadowDescentHidden: hiddenEverywhere,
    },
  )
  for (pass of [C.CUT_MAIN, C.CUT_POST]) {
    read.boxes = 0
    assert.equal(run.boxSight([0, 0, 0], [1, 1, 1], 12), C.BOX_SEEN, `${pass}: born, seen`)
    assert.equal(read.boxes, 0, `${pass}: born, no pyramid read`)
  }
  pass = C.CUT_MAIN
  assert.equal(run.boxSight([0, 0, 0], [1, 1, 1], 9), C.BOX_OCCLUDED, 'made before: held')

  const W = viewWord
  const camera = new Uint32Array(VIEW_BLOCK_WORDS)
  camera[W('bornFirst')] = 10
  camera[W('occlusion')] = OCCLUSION_TWO_PASS | OCCLUSION_TREE_STALE
  const block = new Uint32Array(VIEW_BLOCK_WORDS)
  const occlusion = (twoPass: boolean, bornFirst: number) => {
    descentOcclusion(block, camera, twoPass, bornFirst)
    return [block[W('occlusion')], block[W('bornFirst')]]
  }
  const both = OCCLUSION_TWO_PASS | OCCLUSION_TREE_STALE
  assert.deepEqual(occlusion(true, 4), [both, 4], 'the maps’ own rank, not the camera’s')
  assert.deepEqual(occlusion(false, 0), [OCCLUSION_TREE_STALE, 0], 'no pyramid: the tree alone')
})

// The maps' pyramid is drawn at frames of its own: a side view drawn between two main images marks
// its own pyramid drawn, never the maps' (`BornMark`, since the frame that built their pyramid was
// submitted). A placement made after
// that frame and before the side view's image is one the pyramid never saw: the descent names it,
// and still does once the side view is drawn; a frame of the maps submitted counts from there.
test('a side view drawn between main images leaves the maps’ pyramid its own newborns', () => {
  const { device } = fakeDevice()
  const table = { copyTexels() {} } as unknown as RecordTexture
  const poses = createPreviousPoses(device, table, 8)
  const scene = { kept: poses.kept } as unknown as Parameters<typeof descentBorn>[1]
  const res = {
    occlusion: { born: { bornFirst: 0 }, copied: true },
  } as unknown as PagedShadowResources
  assert.equal(descentBorn(res, scene), 0, 'before the maps’ first pyramid: every placement')
  // The main image draws the maps' pyramid and is submitted.
  const main = device.createCommandEncoder()
  keepDescentBorn(main, res, scene)
  poses.drawn()
  commitSubmitted(main)
  assert.equal(descentBorn(res, scene), 8, 'none made since')
  // Two placements made, then a side view drawn: its pyramid's mark moves on, the maps' stays.
  const side = { bornFirst: 0 }
  poses.born(5, 2)
  poses.drawn()
  drawnAt(poses.kept, side)
  assert.equal(side.bornFirst, 8, 'the side view: none since its image')
  assert.equal(descentBorn(res, scene), 5, 'the maps: the two their pyramid never saw')
  // The next main image's pyramid sees them once submitted.
  const next = device.createCommandEncoder()
  keepDescentBorn(next, res, scene)
  commitSubmitted(next)
  assert.equal(descentBorn(res, scene), 8)
})

// The maps' pyramid sees the placements made before its frame was encoded: one made between that
// encode and the submit — a part held for its slot, the landed roots joined meanwhile — is one it
// never saw, and stays unseen once the frame is submitted.
test('a caster made between the maps’ pyramid’s encode and its submit is one it never saw', () => {
  const { device } = fakeDevice()
  const table = { copyTexels() {} } as unknown as RecordTexture
  const poses = createPreviousPoses(device, table, 8)
  const scene = { kept: poses.kept } as unknown as Parameters<typeof descentBorn>[1]
  const res = {
    occlusion: { born: { bornFirst: 0 }, copied: true },
  } as unknown as PagedShadowResources
  const main = device.createCommandEncoder()
  keepDescentBorn(main, res, scene)
  poses.born(6, 1)
  commitSubmitted(main)
  assert.equal(descentBorn(res, scene), 6)
})

// A set's commit holds no cut's kept poses: a frame encoded and not yet submitted lets go of the
// poses of a cut replaced meanwhile.
test('a frame awaiting its submit holds no kept poses of a cut let go', async () => {
  const { device } = fakeDevice()
  const table = { copyTexels() {} } as unknown as RecordTexture
  const res = {
    occlusion: { born: { bornFirst: 0 }, copied: true },
  } as unknown as PagedShadowResources
  const encoder = device.createCommandEncoder()
  const kept = (() => {
    const poses = createPreviousPoses(device, table, 8)
    keepDescentBorn(encoder, res, { kept: poses.kept } as unknown as Parameters<
      typeof descentBorn
    >[1])
    return new WeakRef(poses.kept)
  })()
  assert.ok(await collectUntil(() => !kept.deref()), 'the kept poses collected')
  commitSubmitted(encoder)
})

// A frame of the maps encoded then dropped unsubmitted lands nothing, and its pending mark leaves the
// kept poses as its encoder settles: no pooled record keeps one in their marks.
test('a maps’ frame dropped unsubmitted leaves no pending mark in the kept poses', () => {
  const { device } = fakeDevice()
  const table = { copyTexels() {} } as unknown as RecordTexture
  const poses = createPreviousPoses(device, table, 8)
  const scene = { kept: poses.kept } as unknown as Parameters<typeof descentBorn>[1]
  const res = {
    occlusion: { born: { bornFirst: 0 }, copied: true },
  } as unknown as PagedShadowResources
  const dropped = device.createCommandEncoder()
  keepDescentBorn(dropped, res, scene)
  assert.equal(poses.kept.marks.length, 1, 'its pending mark, from its encode')
  dropSubmitted(dropped)
  assert.equal(poses.kept.marks.length, 0, 'gone with its encoder')
  assert.equal(descentBorn(res, scene), 0, 'no pyramid drawn: every placement')
})

// A cut replaced between the maps' frame's encode and its submit carries the frame's pending mark
// (`adoptMarks`): the submit applies it in the cut that holds it now, the placements the growth
// added the ones the pyramid never saw.
test('a cut replaced while the maps’ frame waits for its submit takes its mark', () => {
  const { device } = fakeDevice()
  const table = { copyTexels() {} } as unknown as RecordTexture
  const older = createPreviousPoses(device, table, 8)
  const res = {
    occlusion: { born: { bornFirst: 0 }, copied: true },
  } as unknown as PagedShadowResources
  const scene = (kept: unknown) => ({ kept }) as unknown as Parameters<typeof descentBorn>[1]
  const main = device.createCommandEncoder()
  keepDescentBorn(main, res, scene(older.kept))
  // The cut grows over the older one's eight placements, two more behind them.
  const grown = createPreviousPoses(device, table, 10)
  grown.adopt({ kept: older.kept })
  commitSubmitted(main)
  assert.equal(descentBorn(res, scene(grown.kept)), 8, 'the two the growth added')
})
