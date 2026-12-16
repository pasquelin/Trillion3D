// A sprite that keeps its size on screen grows with its view depth, so no fixed world bound
// holds its quad: its root is never culled by a camera cut (`neverCulled`, `SPRITE_UNCULLED`). One
// that shrinks with distance is kept wherever its quad, turned to the camera, is in view, however
// its world stretches it: its bounds grow by its turn's reach (`turnReachOf`).
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { dagFixture } from '../../geometry/selection/dag.fixture.ts'
import { dagCulling } from '../../geometry/selection/helpers.fixture.ts'
import {
  cpuUrls,
  kernelUrls,
  packed,
} from '../../geometry/dag/selection/selectionHelpers.fixture.ts'
import { DAG_SELECTION_SHADER } from '../../geometry/dag/shader/selectionShader.fixture.ts'
import { primitiveFrameWords, primitiveWordAt } from '../../geometry/dag/worlds/worlds.ts'
import { neverCulled, spriteMark } from './spriteWgsl.ts'
import { MARK_WORD } from '../../geometry/dag/frameTable.ts'
import { rootMark } from '../../geometry/dag/placement/rootReach.ts'

/** The test DAG worn as a sprite, its record's sprite facts written in place; `hierarchical` gives
 *  it its culling hierarchy. */
function spriteFixture(sizeAttenuation: boolean, hierarchical = false) {
  const fixture = dagFixture()
  Object.assign(fixture.mesh.material, { sprite: { rotation: 0, sizeAttenuation } })
  if (hierarchical) fixture.metadata.primitives[0].culling = dagCulling()
  return fixture
}

/** A camera 100 m behind the sprite, looking away from it: its world box is out of view. */
function lookingAway() {
  const cam = G.perspectiveCamera(55, 16 / 9, 0.1, 1000)
  cam.position.set(0, 0, -100)
  cam.lookAt(0, 0, -1000)
  cam.updateMatrixWorld()
  return cam
}

test('the mark is a sprite that keeps its size on screen, and nothing else', () => {
  assert.equal(neverCulled({ sprite: { rotation: 0, sizeAttenuation: false } }), true)
  assert.equal(neverCulled({ sprite: { rotation: 0, sizeAttenuation: true } }), false)
  assert.equal(neverCulled({}), false)
  assert.equal(neverCulled(undefined), false)
  assert.equal(spriteMark({ sprite: { rotation: 0, sizeAttenuation: false } }), 3)
  assert.equal(spriteMark({ sprite: { rotation: 0, sizeAttenuation: true } }), 1)
  assert.equal(spriteMark({}), 0)
})

for (const hierarchical of [false, true])
  test(`the CPU and GPU cuts keep a constant-size sprite whose box is out of view (${hierarchical ? 'hierarchical' : 'flat'})`, () => {
    const constant = spriteFixture(false, hierarchical),
      attenuated = spriteFixture(true, hierarchical)
    const cam = lookingAway()
    assert.equal(packed(constant).roots[0].mark, 3, 'the root carries both bits of the mark')
    assert.equal(packed(attenuated).roots[0].mark, 1)
    assert.ok(cpuUrls(constant, 0, cam).length > 0, 'the CPU cut selects it')
    assert.ok(kernelUrls(constant, 0, cam).urls.length > 0, 'the GPU cut selects it')
    // A sprite that shrinks with distance, and every other surface, is culled by the plain rule.
    assert.deepEqual(cpuUrls(attenuated, 0, cam), [])
    assert.deepEqual(kernelUrls(attenuated, 0, cam).urls, [])
    constant.geometry.dispose()
    attenuated.geometry.dispose()
  })

test('the CPU and GPU cuts keep a stretched sprite seen edge-on of its plane where its turned quad is in view', () => {
  const stretched = spriteFixture(true)
  stretched.mesh.scale.set(10, 10, 1)
  stretched.mesh.updateMatrixWorld(true)
  const { roots, dag } = packed(stretched),
    radius = maxOf(Array.from(roots[0].localBox!, Math.abs))
  // Looking down −x from far off, 3 radii toward −z: the camera's right is −z, along which its quad
  // turns 10 radii, where the box in its plane, z = 0, lies outside so narrow a view.
  const cam = G.perspectiveCamera(1, 1, 0.1, 1e6)
  cam.position.set(200 * radius, 0, -3 * radius)
  cam.lookAt(-1e6, 0, -3 * radius)
  cam.updateMatrixWorld()
  assert.ok(cpuUrls(stretched, 0, cam).length > 0, 'the CPU cut selects it')
  // The GPU cut grows its planes by the reach its mark carries (below), packed with the root.
  // Its cube grown to the 10 radii its quad turns across the view: 9 more.
  assert.ok(roots[0].reach! >= 9 * radius, `its turn reach: ${roots[0].reach}`)
  assert.equal(dag.mark[0], rootMark(roots[0]), 'its mark carries it to the GPU cut')
  stretched.geometry.dispose()
})

test('the GPU cut reads the mark behind the record shift and opens its planes to the camera only', () => {
  const fixture = spriteFixture(false)
  const { dag } = packed(fixture)
  assert.deepEqual(Array.from(dag.mark), [3])
  const frames = new Uint32Array(primitiveFrameWords(dag).buffer)
  assert.equal(frames[primitiveWordAt(0) + MARK_WORD], 3)
  assert.ok(DAG_SELECTION_SHADER.includes('fn unculledOf(w:u32)->bool{return (markOf(w)&2u)!=0u;}'))
  assert.ok(
    DAG_SELECTION_SHADER.includes(
      'return select(grownPlane(placedT*plane,reachOf(w)),vec4f(0.0,0.0,0.0,1.0),unculledOf(w));',
    ),
  )
  // The mark word of the placement's frame row, the one the host wrote the mark to above.
  assert.ok(
    DAG_SELECTION_SHADER.includes(`fn markOf(w:u32)->u32{return framesWord(w,${MARK_WORD}u);}`),
  )
  fixture.geometry.dispose()
})
