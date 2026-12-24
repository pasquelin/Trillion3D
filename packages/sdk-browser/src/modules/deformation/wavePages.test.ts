import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeformationFrame } from './frame.ts'
import { deformedOf } from './source.ts'
import { deformationRuntime, unitRoot } from './deformationRuntime.fixture.ts'
import { updateWebgpuDeformation } from './webgpuFrame.ts'
import { restDeformation } from './rest.ts'
import { WaterSurface } from '../../../../sdk-core/src/fluids/waterSurface.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import type { PageRec } from '../../geometry/selection/types.ts'

const CAM = { eye: [0, 0, 0] } as unknown as EngineCamera
const boxOf = (rec: PageRec) => [...rec.moved!.min, ...rec.moved!.max]

/** Three placements of one sea on shared pages, and one placement a morph moves. */
function scene() {
  const sea = new WaterSurface({
    level: 0,
    waves: [{ direction: [1, 0], wavelength: 10, amplitude: 0.5, steepness: 0.5 }],
  })
  const worlds = [new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()]
  const rec = { min: [-1, -1, -1], max: [1, 1, 1], packedRank: 0 } as unknown as PageRec
  const morph = { morphTargetInfluences: [0.5] }
  const placed = [
    ...worlds.slice(0, 3).map((world) => deformedOf({ waves: sea }, undefined, world)),
    deformedOf(morph, { deformation: { joints: [], targets: [2] } }, worlds[3]),
  ]
  const frame = createDeformationFrame(placed)
  // One list for the three: a group is the placements of one list of pages.
  const pages = [rec]
  const roots = worlds.map((world, i) => {
    const root = unitRoot(world, i < 3 ? rec : ({ ...rec } as PageRec))
    return i < 3 ? Object.assign(root, { pages }) : root
  })
  const { rt } = deformationRuntime(worlds[0], frame, roots)
  return { sea, rec, morph, worlds, frame, roots, rt, draw: () => updateWebgpuDeformation(rt, CAM) }
}

test('a sea’s pages are bounded where its waves carry them, the frame it first draws', () => {
  const { rec, draw } = scene()
  assert.equal(draw(), true)
  assert.ok(rec.moved, 'the first frame writes every record')
})

test('a frame nothing moved keeps the sea’s boxes, and writes none', () => {
  const { rec, draw } = scene()
  draw()
  draw()
  const kept = rec.moved
  assert.equal(draw(), false)
  assert.equal(rec.moved, kept)
})

test('a frame another record moved leaves a sea that stands alone', () => {
  const { rec, morph, frame, draw } = scene()
  draw()
  draw()
  const box = boxOf(rec)
  morph.morphTargetInfluences[0] = 1
  assert.equal(draw(), true)
  assert.deepEqual([...frame.dirty.subarray(0, 3)], [0, 0, 0])
  assert.deepEqual(boxOf(rec), box)
})

type Scene = ReturnType<typeof scene>

for (const [name, move] of [
  [
    'the sea’s last placement alone written anew bounds the group again',
    ({ worlds }: Scene) => void (worlds[2].elements[12] = 100),
  ],
  ['waves that move rewrite the boxes they bound', ({ sea }: Scene) => void sea.setTime(1.3)],
] as const)
  test(name, () => {
    const held = scene()
    held.draw()
    held.draw()
    const box = boxOf(held.rec)
    move(held)
    assert.equal(held.draw(), true)
    assert.notDeepEqual(boxOf(held.rec), box)
  })

test('a compaction of the ranks has the groups found again, the roots’ count the same', () => {
  const { rec, sea, roots, rt, draw } = scene()
  draw()
  draw()
  const box = boxOf(rec)
  // The first sea placement's root now stands on pages of its own, the count kept: what a compaction
  // that let a root go and a join behind it leave (`compactSession`), the ranks' epoch moved.
  roots[0].pages = [{ ...rec } as PageRec]
  rt.layout.ranksEpoch++
  sea.setTime(1.3)
  assert.equal(draw(), true)
  assert.notDeepEqual(boxOf(rec), box, 'the pages the two others share bounded where they are now')
})

for (const [name, release] of [
  [
    'a sea’s pages that no longer qualify as the groups are found again give their boxes back',
    // A coarser level now: no frame bounds the set, found again as a compaction moved the ranks.
    ({ rec, rt, draw }: Scene) => {
      Object.assign(rec, { level: 1 })
      rt.layout.ranksEpoch++
      draw()
    },
  ],
  [
    'the deformation stopped, the sea’s pages are bounded by their rest box again',
    ({ rt }: Scene) => {
      Object.assign(rt.setup, { deformationBlocks: [] })
      restDeformation(rt)
    },
  ],
] as const)
  test(name, () => {
    const held = scene()
    held.draw()
    assert.ok(held.rec.moved, 'the waves bound them')
    release(held)
    assert.equal(held.rec.moved, undefined, 'no frame bounds them')
  })

test('the transparents’ records are sent again as the water is set again, not as its waves run', () => {
  const { sea, morph, rt, draw } = scene(),
    { blendState } = rt,
    noted = () => {
      const { from } = blendState.keyMoved
      blendState.keyMoved.from = Infinity
      return from === 0
    }
  draw()
  assert.ok(!noted(), 'no transparent, no record')
  blendState.blendGpu.push({} as BlendGpuItem)
  sea._declare({
    level: 0,
    waves: [{ direction: [1, 0], wavelength: 10, amplitude: 0.4, steepness: 0.5 }],
  })
  draw()
  assert.ok(noted(), 'lower waves')
  sea.setTime(1.3)
  morph.morphTargetInfluences[0] = 1
  draw()
  assert.ok(!noted(), 'nothing an image, whatever the clock or a morph moves')
  morph.morphTargetInfluences[0] = 0
  draw()
  noted()
  morph.morphTargetInfluences[0] = 1
  draw()
  assert.ok(!noted(), 'nor a morph that starts again from its rest')
  sea._declare({
    level: 0,
    waves: [{ direction: [1, 0], wavelength: 10, amplitude: 0.9, steepness: 0.5 }],
  })
  draw()
  assert.ok(noted(), 'higher waves, as many')
})

test('the transparents’ records are sent again once, as a soft body’s source first moves it', () => {
  const world = new Matrix4(),
    rec = { min: [-1, -1, -1], max: [1, 1, 1], packedRank: 0 } as unknown as PageRec,
    softSource = {
      rest: new Float32Array(9),
      positions: new Float32Array(9),
      normals: new Float32Array(9),
      indices: new Uint32Array(0),
      version: 1,
      reach: 0,
    },
    mesh: { softSource?: typeof softSource } = {},
    kinds = { deformation: { joints: [], targets: [], softVertices: 3 } },
    frame = createDeformationFrame([deformedOf(mesh, kinds, world)]),
    { rt } = deformationRuntime(world, frame, [unitRoot(world, rec)]),
    { keyMoved } = rt.blendState,
    notedAt = (reach: number) => {
      Object.assign(softSource, { version: softSource.version + 1, reach })
      keyMoved.from = Infinity
      updateWebgpuDeformation(rt, CAM)
      return keyMoved.from === 0
    }
  rt.blendState.blendGpu.push({} as BlendGpuItem)
  updateWebgpuDeformation(rt, CAM)
  mesh.softSource = softSource
  assert.ok(!notedAt(0), 'joined, not moved')
  assert.ok(notedAt(0.5), 'its box holds it no more')
  assert.ok(!notedAt(0.8), 'and is said so once')
})
