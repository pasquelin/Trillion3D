import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeformationFrame } from './frame.ts'
import { deformedOf } from './source.ts'
import { deformationRuntime, unitRoot } from './deformationRuntime.fixture.ts'
import { updateWebgpuDeformation } from './webgpuFrame.ts'
import { WaterSurface } from '../../../sdk-core/src/fluids/waterSurface.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import type { EngineCamera } from '../camera/engineCamera.ts'
import type { PageRec } from '../geometry/selection/types.ts'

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
  return { sea, rec, morph, worlds, frame, draw: () => updateWebgpuDeformation(rt, CAM) }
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

test('the sea’s last placement alone written anew bounds the group again', () => {
  const { rec, worlds, draw } = scene()
  draw()
  draw()
  const box = boxOf(rec)
  worlds[2].elements[12] = 100
  assert.equal(draw(), true)
  assert.notDeepEqual(boxOf(rec), box)
})

test('waves that move rewrite the boxes they bound', () => {
  const { sea, rec, draw } = scene()
  draw()
  draw()
  const box = boxOf(rec)
  sea.setTime(1.3)
  assert.equal(draw(), true)
  assert.notDeepEqual(boxOf(rec), box)
})
