import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeformationFrame } from './frame.ts'
import { deformedOf } from './source.ts'
import { KIND_MORPH, KIND_SKIN, KIND_WAVE, recordLayout } from './layout.ts'
import { animation } from '../../../../sdk-core/src/world/animation/engine.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { WaterSurface } from '../../../../sdk-core/src/fluids/waterSurface.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { IDENTITY_WORLD } from '../../session/host/matrixElements.ts'

/** A skinned, morphed placement on two bones, and a plane the waves carry, scaled by two. */
function scene() {
  const root = object.group(),
    hip = object.group(),
    knee = object.group()
  ;[hip.name, knee.name] = ['hip', 'knee']
  knee.position.set(0, 1, 0)
  root.add(hip.add(knee))
  root.updateMatrixWorld(true)
  const body = { skeleton: animation.skeleton([hip, knee]), morphTargetInfluences: [0.5] }
  const measured = { deformation: { joints: [0, 0.5, 0, 0.5, 0, 1.5, 0, 0.5], targets: [2] } }
  const water = new WaterSurface({
    level: 0,
    waves: [{ direction: [1, 0], wavelength: 10, amplitude: 0.5, steepness: 0.5 }],
  })
  const sea = { waves: water }
  const doubled = { elements: new Float64Array([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1]) }
  const placed = [
    deformedOf(body, measured, IDENTITY_WORLD),
    null,
    deformedOf(sea, undefined, doubled),
  ]
  return { root, knee, water, placed }
}

test('each deformed placement gets its record, moves when a source moves, and says how far', () => {
  const { root, knee, water, placed } = scene()
  const frame = createDeformationFrame(placed)
  assert.equal(frame.bases[1], 0, 'a placement that does not deform has no record')
  assert.equal(frame.update(), true, 'the first pose must be uploaded even without motion')
  const words = new Uint32Array(frame.block.buffer)
  assert.equal(words[frame.bases[0] - 1], KIND_SKIN | KIND_MORPH)
  assert.equal(words[frame.bases[2] - 1], KIND_WAVE)
  // At rest the skin moves nothing; the half-weighted target moves one unit, the waves at most
  // amplitude plus lateral amplitude, halved by the placement's scale.
  assert.equal(frame.reach[0], 1)
  const wave = water.waveModel
  assert.ok(Math.abs(frame.reach[2] - (wave.amplitude[0] + wave.lateral[0]) / 2) < 1e-12)
  knee.quaternion.setFromAxisAngle({ x: 0, y: 0, z: 1 }, HALF_PI)
  root.updateMatrixWorld(true)
  assert.equal(frame.update(), true)
  assert.deepEqual([...frame.moving], [1, 0, 0], 'the still sea does not move')
  const at = frame.bases[0] - 1 + recordLayout(placed[0]!.shape).palette
  // The knee's palette now turns a quarter about z; the last frame's kept it at rest.
  assert.ok(
    Math.abs(frame.block[at + 12] - 0) < 1e-6 && Math.abs(frame.block[at + 12 + 24] - 1) < 1e-6,
  )
  assert.ok(frame.reach[0] > 1)
})

test('an unchanged pose uploads its previous state once after movement stops', () => {
  const weights = [0]
  const placed = deformedOf(
    { morphTargetInfluences: weights },
    { deformation: { joints: [], targets: [2] } },
    IDENTITY_WORLD,
  )!
  const frame = createDeformationFrame([placed])
  assert.equal(frame.revision, 0)
  assert.equal(frame.update(), true)
  assert.equal(frame.moving[0], 0, 'initial pose has no artificial motion')
  assert.equal(frame.update(), false)
  const stillRevision = frame.revision
  frame.update()
  assert.equal(frame.revision, stillRevision, 'unchanged source keeps its revision')
  weights[0] = 1
  assert.equal(frame.update(), true)
  const at = recordLayout(placed.shape).weights
  assert.deepEqual([...frame.block.slice(at, at + 2)], [1, 0])
  assert.equal(frame.update(), true, 'previous positions settle on the GPU')
  assert.deepEqual([...frame.block.slice(at, at + 2)], [1, 1])
  assert.equal(frame.moving[0], 0)
  assert.equal(frame.update(), false, 'a settled pose sends nothing')
})

test('a reused owner uploads and dirties shadows with equal previous/current poses and no TAA motion', () => {
  let owner = {},
    weights = [2]
  const mesh = {
    get sourceIdentity() {
      return owner
    },
    get morphTargetInfluences() {
      return weights
    },
  }
  const placed = deformedOf(mesh, { deformation: { joints: [], targets: [3] } }, IDENTITY_WORLD)!
  const frame = createDeformationFrame([placed])
  assert.equal(frame.update(), true)
  assert.equal(frame.moving[0], 0)
  assert.equal(frame.dirty[0], 1, 'initial shadows need the first deformed pose')
  assert.equal(frame.update(), false)
  assert.equal(frame.dirty[0], 0)
  owner = {}
  weights = [4]
  assert.equal(frame.pending(), true, 'a reused row cannot hold the old image')
  assert.equal(frame.update(), true)
  const at = recordLayout(placed.shape).weights
  assert.deepEqual([...frame.block.slice(at, at + 2)], [4, 4])
  assert.equal(frame.moving[0], 0, 'the replacement has no previous pose to reproject')
  assert.equal(frame.dirty[0], 1, 'shadows must forget the previous owner')
  assert.equal(frame.reach[0], 12)
  assert.equal(frame.update(), false)
  assert.equal(frame.pending(), false)
})

// The stage reads the block float by float: each record starts where the last one ends, no pad.
test('the records lie end to end in the block, none padded', () => {
  const { placed } = scene()
  const frame = createDeformationFrame(placed),
    [body, , sea] = placed.map((entry) => entry && recordLayout(entry.shape).floats)
  assert.equal(body! % 4, 2, 'a record whose length is no multiple of four')
  assert.deepEqual([frame.bases[0], frame.bases[2]], [1, 1 + body!])
  assert.equal(frame.block.length, body! + sea!)
})

/** A placement on one bone, morphed: its reach is its morph's times its palette's stretch. */
function morphedOnBone(joints: number[] = [0, 0, 0, 0]) {
  const bone = object.group()
  bone.updateMatrixWorld(true)
  const mesh = { skeleton: animation.skeleton([bone]), morphTargetInfluences: [1] }
  return {
    bone,
    mesh,
    placed: deformedOf(mesh, { deformation: { joints, targets: [1] } }, IDENTITY_WORLD)!,
  }
}

test('a resting record, its root parked by a class move, is walked by no frame; walked again, it is written cold', () => {
  const { bone, mesh, placed } = morphedOnBone()
  const frame = createDeformationFrame([placed])
  frame.update()
  mesh.morphTargetInfluences[0] = 2
  frame.update()
  assert.equal(frame.moving[0], 1, 'moving as it rests')
  frame.rest(0, true)
  assert.deepEqual([frame.moving[0], frame.dirty[0]], [0, 0], 'its flags down')
  const { skeleton } = mesh
  const palette = skeleton.palette.bind(skeleton)
  let palettes = 0
  skeleton.palette = (...args: Parameters<typeof palette>) => (palettes++, palette(...args))
  bone.scale.set(3, 1, 1)
  bone.updateMatrixWorld(true)
  mesh.morphTargetInfluences[0] = 3
  assert.equal(frame.pending(), false, 'nothing read stale: a still view holds')
  assert.equal(frame.update(), false, 'nothing written, nothing sent')
  assert.equal(palettes, 0, 'no palette written')
  const at = recordLayout(placed.shape).weights
  assert.deepEqual([...frame.block.slice(at, at + 2)], [2, 1], 'the record as it rested')
  frame.rest(0, false)
  assert.equal(frame.update(), true, 'written again, and sent')
  assert.equal(palettes, 1, 'its palette written once')
  assert.deepEqual(
    [...frame.block.slice(at, at + 2)],
    [3, 3],
    'cold: its pose the last frame’s too',
  )
  assert.deepEqual([frame.moving[0], frame.dirty[0]], [0, 1], 'no motion from where it rested')
})

test('a morph’s reach follows the palette’s stretch: kept while it stands, measured when it is written', () => {
  const { bone, mesh, placed } = morphedOnBone()
  const frame = createDeformationFrame([placed])
  frame.update()
  assert.equal(frame.reach[0], 1, 'at rest the skin stretches nothing')
  mesh.morphTargetInfluences[0] = 2
  frame.update()
  assert.equal(frame.reach[0], 2, 'the weight moved, the palette stood')
  bone.scale.set(3, 1, 1)
  bone.updateMatrixWorld(true)
  frame.update()
  assert.ok(Math.abs(frame.reach[0] - 6) < 1e-5, `${frame.reach[0]}: the bone stretches by three`)
  mesh.morphTargetInfluences[0] = 1
  frame.update()
  assert.ok(Math.abs(frame.reach[0] - 3) < 1e-5, `${frame.reach[0]}: the stretch measured is kept`)
  bone.scale.set(1, 1, 1)
  bone.updateMatrixWorld(true)
  frame.update()
  assert.equal(frame.reach[0], 1)
})

/** `placed`'s skeleton made six bones, each stretched four times along x: longer than its record,
 *  it writes its palette over the block past it. */
function growPastRecord(placed: ReturnType<typeof morphedOnBone>['placed']) {
  const bones = Array.from({ length: 6 }, () => object.group())
  bones.forEach((bone) => {
    bone.scale.set(4, 1, 1)
    bone.updateMatrixWorld(true)
  })
  ;(placed.mesh as { skeleton: unknown }).skeleton = animation.skeleton(bones)
}

// A skeleton longer than its record writes over what follows: the neighbour's palette, which no
// input of its own moved, reads back as what the block holds, never a stretch kept from before.
test('a skeleton grown past its record leaves no kept stretch in the block it wrote over', () => {
  const { placed } = morphedOnBone()
  const next = morphedOnBone()
  const frame = createDeformationFrame([placed, next.placed])
  frame.update()
  assert.equal(frame.reach[1], 1)
  growPastRecord(placed)
  frame.update()
  assert.ok(frame.reach[1] > 1, `${frame.reach[1]}: its palette was written over`)
})

// The walk keeps the block's order: a record walked again after it rested is walked before the
// records that follow it in the block, so what it writes past its own is seen by them that frame.
test('a record walked again after it rested is walked in the block’s order: grown past its record, the record after it keeps no stretch it wrote over', () => {
  const { placed } = morphedOnBone()
  const next = morphedOnBone()
  const frame = createDeformationFrame([placed, next.placed])
  frame.update()
  frame.rest(0, true)
  frame.update()
  frame.rest(0, false)
  growPastRecord(placed)
  frame.update()
  assert.ok(frame.reach[1] > 1, `${frame.reach[1]}: its palette was written over that frame`)
})

const softOf = (
  nodes: number,
  version: number,
  lengths: { rest?: number; positions?: number; normals?: number } = {},
) => ({
  rest: new Float32Array((lengths.rest ?? nodes) * 3).fill(version),
  positions: new Float32Array((lengths.positions ?? nodes) * 3).fill(version + 0.5),
  normals: new Float32Array((lengths.normals ?? nodes) * 3).fill(version),
  indices: new Uint32Array(0),
  version,
  reach: 0,
})

// A palette's stretch is kept (`stretchOf`): what a soft source writes over it must drop that.
for (const lengths of [
  { rest: 8, positions: 8, normals: 8 },
  { rest: 8 },
  { positions: 16 },
  { normals: 8 },
])
  test(`a soft source grown past its record by ${Object.keys(lengths).join(', ')} leaves no kept stretch in the block it wrote over`, () => {
    const mesh = { softSource: softOf(3, 1) }
    const next = morphedOnBone()
    const filler = { morphTargetInfluences: [0] }
    const frame = createDeformationFrame([
      deformedOf(
        mesh,
        { deformation: { joints: [], targets: [], softVertices: 3 } },
        IDENTITY_WORLD,
      ),
      next.placed,
      deformedOf(
        filler,
        { deformation: { joints: [], targets: new Array(80).fill(1) } },
        IDENTITY_WORLD,
      ),
    ])
    frame.update()
    assert.equal(frame.reach[1], 1)
    mesh.softSource = softOf(3, 9, lengths)
    frame.update()
    assert.ok(frame.reach[1] > 1, `${frame.reach[1]}: its palette was written over`)
  })
