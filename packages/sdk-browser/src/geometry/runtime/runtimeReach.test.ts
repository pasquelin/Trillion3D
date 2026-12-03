import test from 'node:test'
import assert from 'node:assert/strict'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { cutRuntimePrimitive } from './runtimePrimitive.ts'
import { cutDrawnTriangles } from './runtimeCut.ts'
import { packDrawn } from './runtimePack.ts'
import { served } from '../streaming/served.ts'
import { decodeGeometryPage } from '../codec/geometryPage.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** A sheet of `side`² vertices at coordinates on no grid, each moved by a joint of its own at
 *  `weight(v)`, full by default — a joint's rest ball is its vertex alone, so a vertex drawn off it
 *  shows — and lifted by one morph target, a millimetre a rank. */
function skin(side: number, weight: (v: number) => number = () => 1) {
  const positions: number[] = [],
    joints: number[] = [],
    weights: number[] = [],
    lift: number[] = [],
    index: number[] = []
  for (let z = 0; z < side; z++)
    for (let x = 0; x < side; x++) {
      const v = z * side + x
      positions.push(x * 0.1234567, x * z * 0.0123457, z * 0.0987654)
      joints.push(v, 0, 0, 0)
      weights.push(weight(v), 0, 0, 0)
      lift.push(0, 0, v * 0.001)
      if (x + 1 < side && z + 1 < side)
        index.push(v, v + 1, v + side, v + 1, v + side + 1, v + side)
    }
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(joints), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4))
  g.setIndex(index)
  g.morphTargetsRelative = true
  g.morphAttributes.position = [new BufferAttribute(new Float32Array(lift), 3)]
  return { g, positions: new Float32Array(positions), lift: new Float32Array(lift) }
}

// A skin cut at run time says how far its deformation moves it as the compiler says it of a
// compiled one (`geometry-rust/src/runtime.rs`, `Reach`): every vertex its pages decode, where
// they decode it, lies in the ball of each joint its page weighs it by, though the grid laid
// vertices off their rest place; its target's radius is its largest lift. The primitive serves
// the cut's reach.
test('a run-time cut of a skin bounds every decoded vertex by the balls of its joints', async () => {
  const { g, positions, lift } = skin(8)
  const drawn = drawnTriangles(g, 'triangles')!
  const cut = await cutDrawnTriangles(drawn, true, false, false)
  const { joints, targets } = cut.deformation!
  let off = 0,
    outside = 0
  for (const page of cut.pages) {
    const decoded = decodeGeometryPage(new Uint8Array(page.geometry))
    const { position, skinIndex, skinWeight } = decoded.attributes
    const width = decoded.skinInfluences!
    for (let v = 0; v < decoded.vertexCount; v++)
      for (let k = v * width; k < (v + 1) * width; k++) {
        if (skinWeight[k] === 0) continue
        const j = skinIndex[k],
          p = [0, 1, 2].map((a) => position[v * 3 + a])
        const rest = [0, 1, 2].map((a) => positions[j * 3 + a])
        if (p.some((x, a) => x !== rest[a])) off++
        const ball = joints.slice(j * 4, j * 4 + 4)
        const gap = Math.hypot(p[0] - ball[0], p[1] - ball[1], p[2] - ball[2])
        if (!(ball.length === 4 && gap <= ball[3])) outside++
      }
  }
  assert.ok(off > 0, 'a vertex the grid laid off its rest place')
  assert.equal(outside, 0)
  assert.deepEqual(targets, [lift.reduce((most, z) => Math.max(most, z), 0)])
  const { primitive, urls } = await cutRuntimePrimitive(packDrawn(drawn, false, false), drawn)
  served.release(urls)
  assert.deepEqual(primitive.deformation, cut.deformation)
})

/** The run-time cut of the triangles `g` draws. */
const cutOf = (g: Geometry) =>
  cutDrawnTriangles(drawnTriangles(g, 'triangles')!, true, false, false)

// A skin cut at run time says the box of its vertices no joint moves (`still`), as the compiler
// says it of a compiled one: the blend leaves them where they lie, and each lies in the box where
// its page decodes it. A skin whose every vertex has a weight says none — `[]`, never nothing,
// which reads as a record older than the box (`posedSkinBox`).
test('a run-time cut of a skin says the box of its vertices no joint moves', async () => {
  const weighed = await cutOf(skin(8).g)
  assert.deepEqual(weighed.deformation!.still, [])
  const cut = await cutOf(skin(8, (v) => (v < 8 ? 0 : 1)).g)
  const box = cut.deformation!.still!
  assert.equal(box.length, 6)
  let still = 0,
    outside = 0
  for (const page of cut.pages) {
    const decoded = decodeGeometryPage(new Uint8Array(page.geometry))
    const { position, skinWeight } = decoded.attributes
    const width = decoded.skinInfluences!
    for (let v = 0; v < decoded.vertexCount; v++) {
      let weighs = false
      for (let k = v * width; k < (v + 1) * width; k++) weighs ||= skinWeight[k] !== 0
      if (weighs) continue
      still++
      const p = [0, 1, 2].map((a) => position[v * 3 + a])
      if (!p.every((x, a) => box[a] <= x && x <= box[a + 3])) outside++
    }
  }
  assert.ok(still > 0, 'a vertex of no weight')
  assert.equal(outside, 0)
})
