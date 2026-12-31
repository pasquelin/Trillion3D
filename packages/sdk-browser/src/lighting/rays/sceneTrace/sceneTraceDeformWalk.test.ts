// #1867, a ray against a mesh that deforms (`sceneTraceDeformWgsl.ts`, the shipped `stEnter` run in JavaScript over the words the scene
// trace's resources write, the mesh posed by the shipped kernels of `tracedMeshesWgsl.ts`): the tree is built over the rest pose, and the
// trace meets each triangle and each box where the placement's pose puts them. A skinned pole bent by its upper joint is met where the pose puts it and no more where it
// stood at rest; a sphere a morph target stretches, the same. Mutants, each red: the corners read at rest; the boxes left at rest (the
// walk passes the deformed triangles by); the targets applied after the joints; the weights not renormalised.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { DEG2RAD } from '../../../../../math/src/constants.ts'
import { SCENE_BLOCK_WORDS } from './sceneTraceWgsl.ts'
import { TRACED_MATERIAL_WORDS } from './materialWords.ts'
import { cast, IDENTITY, shifted } from './sceneTraceDeform.fixture.ts'
import { boundsReach, TRACED_MESH_WGSL } from '../../../modules/deformation/kit.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { deformationVertexWords } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'

/** A pole two metres high (y from -1 to 1), 10 cm in radius, skinned by two joints: the lower one's weight falling and the upper
 *  one's rising with the height. */
function pole() {
  const g = geometry.cylinder(0.1, 0.1, 2, 8, 8)
  const { count } = g.attributes.position
  const joints = new Uint16Array(4 * count),
    weights = new Float32Array(4 * count)
  for (let v = 0; v < count; v++) {
    const up = (g.attributes.position.getComponent(v, 1) + 1) / 2
    joints.set([0, 1, 0, 0], 4 * v)
    // Weights summing to two: the blend renormalises them.
    weights.set([2 * (1 - up), 2 * up, 0, 0], 4 * v)
  }
  g.setAttribute('skinIndex', new BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  return g
}

test('a ray meets a skinned pole where its bent pose puts it, and no more where it stood at rest', (t) => {
  // The upper joint carries its vertices 3 m along x: at 90 cm up the pole leans 2.85 m over (95 % of the upper joint).
  const bent = { palette: [...IDENTITY, ...shifted(3)], weights: [] }
  const atRest = [0, 0.9, -5]
  const rest = cast(t, pole(), undefined, atRest, [0, 0, 1])
  assert.ok(rest.hit, 'at rest the ray meets it')
  assert.ok(Math.abs(rest.distance - 4.9) < 1e-3, `${rest.distance}`)
  assert.equal(cast(t, pole(), bent, atRest, [0, 0, 1]).hit, false, 'bent, where it stood is empty')
  const met = cast(t, pole(), bent, [2.85, 0.9, -5], [0, 0, 1])
  assert.ok(met.hit, 'bent, it is met where its pose puts it')
  assert.ok(Math.abs(met.distance - 4.9) < 2e-2, `${met.distance}`)
  // Its normal is the deformed triangle's: across the leaning pole, whose axis the upper joint's 3 m over its 2 m turn to (1.5, 1, 0) —
  // tilted along y, where the rest pole's normals lie flat.
  const [x, y, z] = met.normal
  const length = Math.hypot(x, y, z)
  assert.ok(Math.abs(1.5 * x + y) / length < 0.05, `across the leaning axis: ${met.normal}`)
  assert.ok(Math.abs(y) / length > 0.3, `tilted: ${met.normal}`)
  // Below the bend the lower joint holds it near its rest place.
  assert.ok(cast(t, pole(), bent, [0.15, -0.9, -5], [0, 0, 1]).hit, 'its foot stays')
})

/** A bar 4 m along x whose half past the origin a second joint turns. */
function turnstile() {
  const g = geometry.box(4, 0.1, 0.1, 16, 1, 1)
  const at = g.attributes.position
  const joints = new Uint32Array(4 * at.count),
    weights = new Float32Array(4 * at.count)
  for (let v = 0; v < at.count; v++) {
    joints[4 * v] = at.getComponent(v, 0) > 0 ? 1 : 0
    weights[4 * v] = 1
  }
  g.setAttribute('skinIndex', new BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  return g
}

// The rays walk the placement tree by blocks of eight: the block's box joins what the culling wrote of its members. Mutants, each red: the box of
// the rest grown by the reach joined (`scPosedBox` never known); the materials' words, or the poses', laid over the block's.
test('the box of a block of the placement tree holds a deformed member where its pose puts it, not where it rests', (t) => {
  const quarter = {
    palette: [...IDENTITY, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
    weights: [],
    reach: 3,
  }
  const { stTable, stParams } = cast(t, turnstile(), quarter, [0, 1, -5], [0, 0, 1]).reads
  const box = new Float32Array(Uint32Array.from(stTable.slice(stParams.blockWord)).buffer, 0, 6)
  assert.equal(stTable[stParams.blockWord - 1], 1, 'joined')
  assert.equal(stParams.materialWord, stParams.blockWord + SCENE_BLOCK_WORDS * stParams.blocks)
  assert.equal(stParams.poseWord, stParams.materialWord + TRACED_MATERIAL_WORDS)
  const posed = [-2, -0.05, -0.05, 0.05, 2, 0.05]
  for (let k = 0; k < 6; k++) assert.ok(Math.abs(box[k] - posed[k]) < 1e-2, `${k}: ${box[k]}`)
})

// A track's sampled bounds hold its keys, and not the arc a limb goes through between two of them: a box grown by how far they reach missed the
// limb in mid turn, where the box of the posed mesh holds it. Mutant, red: the box of the rest grown by the reach (`scPosedBox` never known).
test('a ray meets a limb a track turns, midway between two keys whose bounds do not hold it', (t) => {
  const turned = (degrees: number) => {
    const c = Math.cos(degrees * DEG2RAD),
      s = Math.sin(degrees * DEG2RAD)
    return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]
  }
  // Keys at 0 and 170 degrees: the tip, 2 m out, stands 35 cm up at the most.
  const top = 2 * Math.sin(170 * DEG2RAD) + 0.05
  const reach = boundsReach(
    Float64Array.of(-2, -0.05, -0.05, 2, top, 0.05),
    Float64Array.of(-2, -0.05, -0.05, 2, 0.05, 0.05),
  )
  assert.ok(0.05 + reach < 1, `the grown rest holds no more than ${0.05 + reach} m up`)
  const midway = { palette: [...IDENTITY, ...turned(85)], weights: [], reach }
  const met = cast(t, turnstile(), midway, [0.14, 1.6, -5], [0, 0, 1])
  assert.ok(met.hit, 'met 1.6 m up')
  assert.ok(Math.abs(met.distance - 4.95) < 1e-3, `${met.distance}`)
  // Where the turned half lay at rest, nothing is left, and the ray passes its placement by.
  assert.equal(cast(t, turnstile(), midway, [1.5, 0, -5], [0, 0, 1]).opened, false)
})

/** A sphere of 1 m whose one morph target stretches it twice along x and halves it along y and z. */
function stretched() {
  const g = geometry.sphere(1, 24, 12)
  const { count } = g.attributes.position
  const delta = new Float32Array(3 * count)
  for (let v = 0; v < count; v++) {
    const p = [0, 1, 2].map((a) => g.attributes.position.getComponent(v, a))
    delta.set([p[0], -0.5 * p[1], -0.5 * p[2]], 3 * v)
  }
  g.morphTargetsRelative = true
  g.morphAttributes.position = [new BufferAttribute(delta, 3)]
  return g
}

test('a ray meets a morphed sphere where its stretched pose puts it, and no more where it stood at rest', (t) => {
  const pose = { palette: [], weights: [1] }
  const top = [0, 0.8, -5]
  assert.ok(cast(t, stretched(), undefined, top, [0, 0, 1]).hit, 'at rest the ray meets it')
  assert.equal(
    cast(t, stretched(), pose, top, [0, 0, 1]).hit,
    false,
    'stretched, its rest top is empty',
  )
  const side = [1.5, 0, -5]
  assert.equal(
    cast(t, stretched(), undefined, side, [0, 0, 1]).hit,
    false,
    'at rest the ray passes beside it',
  )
  const met = cast(t, stretched(), pose, side, [0, 0, 1])
  assert.ok(met.hit, 'stretched, it is met where its pose puts it')
  // x = 1.5 is 0.75 on the rest sphere: half of √(1 - 0.75²) deep along z.
  assert.ok(Math.abs(met.distance - (5 - 0.5 * Math.sqrt(1 - 0.75 ** 2))) < 2e-2, `${met.distance}`)
})

/** A flat ground of 8 m by 8 m in y = 0, two triangles a half-metre square: it does not deform, its tree is rigid. */
function ground() {
  const positions: number[] = [],
    index: number[] = []
  const side = 16
  for (let z = 0; z <= side; z++) for (let x = 0; x <= side; x++) positions.push(x / 2, 0, z / 2)
  for (let z = 0; z < side; z++)
    for (let x = 0; x < side; x++) {
      const a = z * (side + 1) + x
      index.push(a, a + side + 1, a + 1, a + 1, a + side + 1, a + side + 2)
    }
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setIndex(index)
  return g
}

const MATRIX_IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

// Review #4: the waves carry a placement's world point after its targets and joints, as the stage carries the vertices the rasters
// draw (`deformVertex`), the one formula of a wave both print (`waveTermsWgsl.ts`); a tree that does not deform is moved by its waves
// alone. One wave along x, its wave number π (two metres long), half a metre high: the ground is half a metre up at x = 0.5 and half
// a metre down at x = 1.5. Mutants, each red: the waves left out of the trace; a rigid tree's pose ignored; the waves before the joints.
test('a ray meets a ground its waves carry where the waves put it, as the stage carries the vertices it draws', (t) => {
  const waved = {
    palette: [],
    weights: [],
    waves: {
      world: MATRIX_IDENTITY,
      inverse: MATRIX_IDENTITY,
      // dirX, dirZ, k, amplitude, lateral, phase.
      terms: [[1, 0, Math.PI, 0.5, 0, 0]],
    },
  }
  const crest = [0.5, 5, 0.5],
    trough = [1.5, 5, 0.5],
    down = [0, -1, 0]
  assert.ok(Math.abs(cast(t, ground(), undefined, crest, down).distance - 5) < 1e-4, 'at rest')
  assert.ok(Math.abs(cast(t, ground(), waved, crest, down).distance - 4.5) < 1e-4, 'on the crest')
  assert.ok(Math.abs(cast(t, ground(), waved, trough, down).distance - 5.5) < 1e-4, 'in the trough')
})

// The waves' terms print their displacement alone (no normal the trace reads); a vertex's words in the pass are the one rule's
// (`deformationVertexWords`). Mutants, each red: the normal's terms printed; the stride written apart from its rule.
test('the waves print no normal; a vertex is as many words as the one rule says', () => {
  const waves = TRACED_MESH_WGSL.slice(TRACED_MESH_WGSL.indexOf('fn tmWaves'))
  assert.doesNotMatch(waves.slice(0, waves.indexOf('\n}\n')), /n-=|var n/)
  const { tmVertexWords } = shaderRun<{ tmVertexWords(i: number, t: number): number }>(
    TRACED_MESH_WGSL,
    ['tmVertexWords'],
    {},
  )
  for (const [influences, targets] of [
    [0, 0],
    [4, 0],
    [0, 3],
    [2, 52],
  ])
    assert.equal(tmVertexWords(influences, targets), deformationVertexWords(influences, targets))
})

// Mutant: "no child kept yet" said by a span a metre past the best hit's distance, which 1e30 swallows: the walk then stacks node 0 of the file at each
// node it opens, another record's — its triangles hid a run-time mesh from the path tracer or stood before it.
test('a ray without an end, a path’s, visits the nodes one of 10 km visits', (t) => {
  const origin = [0.03, 0.9, -5],
    direction = [0, 0, 1]
  const ray = { origin, direction, tMin: 0, tMax: 1e30, flags: 0 }
  const near = cast(t, geometry.cylinder(0.45, 0.45, 2.6, 24, 8), undefined, origin, direction)
  const far = cast(t, geometry.cylinder(0.45, 0.45, 2.6, 24, 8), undefined, origin, direction, {
    stRay: ray,
  })
  assert.ok(near.hit && far.hit)
  assert.equal(far.distance, near.distance)
  assert.equal(far.spent, near.spent)
})
