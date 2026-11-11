// A terrain's grass between frames in the world's terrain budget: the nearest piece wanted grown a
// column of its grid a step, placed once whole; a piece written grown again while its copies stand,
// a write while it grows starting it over; a still terrain costs a comparison, its clock unread.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createFrameBudget } from '../../geometry/integration/frameBudget.ts'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import type { ModelInstances } from '../../session/world/models/modelInstances.ts'
import { bareTerrain } from '../terrainFrame.fixture.ts'
import { checkedGrass } from './grassOptions.ts'
import { createField, fieldFrame } from './grassField.ts'

/** Four components of 16 m along x, painted, seen from 1 m above `(8, 8)`: its grass — 64 copies a
 *  component, eight a column, drawn up to 10 m — at one step a frame, its clock's reads counted, a
 *  model's instances drawn as `drawn` says. */
function narrow(drawn: (copies: ModelInstances) => boolean = () => true) {
  const { terrain, frame, state } = bareTerrain({
    components: [4, 1],
    grain: 16,
    layers: [{ name: 'grass' }],
  })
  terrain.writeWeights(0, { x: 0, z: 0, width: 65, depth: 17 }, new Array(65 * 17).fill(1))
  frame([8, 1, 8])
  const { loaded } = loadedModel(meshLinks(1))
  const grass = checkedGrass(
    { layer: 0, varieties: [{ model: loaded, density: 25, endCullDistance: 10 }] },
    terrain.layers,
  )
  const node = new Group(),
    field = createField(state, grass, 1, node, drawn)
  let reads = 0
  const clock = createFrameBudget(0, { now: () => reads++ })
  /** One frame: the clock opened, then the grass's step in it; whether a piece is left, and the
   *  clock's reads it made. */
  const step = () => {
    clock.open()
    clock.pause()
    const before = reads,
      left = fieldFrame(field, clock)
    return { left, reads: reads - before }
  }
  return { terrain, state, node, step, frame }
}

/** `node`'s copies of the piece under the eye, the first component's. */
const firstPiece = (node: Group) =>
  (node.children as ModelInstances[]).filter((copies) => copies.instanceMatrix.array[12]! < 16)

/** The frames until nothing is left to grow, `each` told the node's children after each. */
function settle(step: () => { left: boolean }, each: (frame: number) => void = () => {}) {
  let frames = 0
  while (step().left) each(++frames)
  return frames
}

test('in a narrow budget a piece grows a column a step and is placed once whole, the nearest first', () => {
  const { node, step } = narrow()
  // Each piece: eight columns laid, eight written, then done; the second begins at the first's end.
  const frames = settle(step, (frame) => {
    assert.equal(node.children.length, frame < 17 ? 0 : 1, `frame ${frame}`)
  })
  assert.equal(frames, 33)
  assert.equal(node.children.length, 2)
  const xs = (node.children as ModelInstances[]).map((c) => c.instanceMatrix.array[12])
  assert.ok(xs[0] < 16 && xs[1] >= 16, 'the piece under the eye first')
  assert.deepEqual(step(), { left: false, reads: 0 }, 'a still terrain: its clock unread')
})

test('a written piece grows again while its copies stand, then into them; written while it grows, it starts over', () => {
  const { terrain, node, step } = narrow()
  settle(step)
  const [first] = node.children as ModelInstances[],
    copies = [...first.instanceMatrix.array]
  terrain.writeWeights(0, { x: 0, z: 0, width: 16, depth: 17 }, new Array(16 * 17).fill(0))
  for (let frame = 0; frame < 5; frame++) step()
  assert.equal(first.count, 64, 'drawn as they were while its piece grows again')
  // Painted again before it is whole: grown anew from the paint, not from the half it read.
  terrain.writeWeights(0, { x: 0, z: 0, width: 16, depth: 17 }, new Array(16 * 17).fill(1))
  const frames = settle(step)
  assert.equal(frames, 16, 'its seventeen steps anew')
  assert.deepEqual(node.children[0], first, 'written into the copies it had')
  assert.deepEqual([...first.instanceMatrix.array], copies)
})

test('a component held but drawing no level grows no grass, and one that stops lets its grass go', () => {
  const { state, node, step } = narrow()
  state.held[1]!.level = -1
  settle(step)
  const xs = () => (node.children as ModelInstances[]).map((c) => c.instanceMatrix.array[12])
  assert.equal(node.children.length, 1)
  assert.ok(xs()[0] < 16, 'the first alone')
  state.held[1]!.level = 0
  state.held[0]!.level = -1
  state.worked++ // as its terrain's frame counts a frame it worked at
  settle(step)
  assert.equal(node.children.length, 1)
  assert.ok(xs()[0] >= 16, 'the second alone')
})

test('a piece growing when every eye leaves past its discard band is dropped, not grown on', () => {
  const { node, step, frame } = narrow()
  for (let k = 0; k < 3; k++) step()
  frame([200, 1, 8])
  assert.deepEqual(step(), { left: false, reads: 2 }, 'nothing left to grow, at once')
  assert.equal(node.children.length, 0)
})

test('the Halton points of a component follow from one Halton variety to the next, a grid one taking none', () => {
  const { terrain, state } = bareTerrain({ components: [2, 1], grain: 16, layers: [{ name: 'g' }] })
  const { loaded } = loadedModel(meshLinks(1))
  const variety = (useGrid: boolean) => ({ model: loaded, density: 25, useGrid })
  const grass = checkedGrass(
    { layer: 0, varieties: [variety(true), variety(false), variety(false)] },
    terrain.layers,
  )
  const field = createField(state, grass, 1, new Group(), () => true)
  // 64 points a piece: the first Halton variety from 1, the second from 65; again for the next
  // component.
  assert.deepEqual(
    field.pieces.map((piece) => [piece.rank, piece.variety, piece.halton]),
    [
      [0, 0, 1],
      [0, 1, 1],
      [0, 2, 65],
      [1, 0, 1],
      [1, 1, 1],
      [1, 2, 65],
    ],
  )
})

test('copies outgrown are drawn until their successors are, and let go after 120 images if those never draw', () => {
  const shown = new Set<ModelInstances>()
  const { terrain, node, step } = narrow((copies) => shown.has(copies))
  const paint = (weight: number) =>
    terrain.writeWeights(0, { x: 0, z: 0, width: 16, depth: 17 }, new Array(16 * 17).fill(weight))
  paint(0.5)
  settle(step)
  const [old] = node.children as ModelInstances[],
    few = old!.count
  for (const copies of node.children as ModelInstances[]) shown.add(copies)
  assert.ok(few > 0 && few * 1.25 < 64, `about half kept: ${few}`)
  paint(1)
  while (node.children.length < 3) step()
  assert.deepEqual([old!.parent, old!.count], [node, few], 'drawn as it was beside its successor')
  for (let image = 1; image < 120; image++) assert.equal(step().left, true, `image ${image}`)
  assert.ok(node.children.includes(old!), 'still drawn at the 119th image after')
  step()
  assert.ok(!node.children.includes(old!), 'let go at the 120th')
  assert.deepEqual(step(), { left: false, reads: 0 }, 'nothing left to wait for')
})

test('outgrown copies are made anew with a quarter more room, and let go with their piece', () => {
  const shown = new Set<ModelInstances>()
  const { terrain, node, step, frame } = narrow((copies) => shown.has(copies))
  const paint = (weight: number) =>
    terrain.writeWeights(0, { x: 0, z: 0, width: 16, depth: 17 }, new Array(16 * 17).fill(weight))
  paint(0.3)
  settle(step)
  const [old] = firstPiece(node)
  shown.add(old!)
  paint(0.6)
  while (firstPiece(node).length < 2) step()
  const grown = firstPiece(node).find((copies) => copies !== old)!
  assert.equal(grown.instanceMatrix.count, Math.min(64, Math.ceil(grown.count * 1.25)))
  assert.ok(grown.instanceMatrix.count > grown.count, `room to spare: ${grown.count}`)
  // Every eye past the discard band: the piece let go, the copies it outgrew with it.
  frame([500, 1, 8])
  step()
  assert.deepEqual(firstPiece(node), [])
})

test('a piece outgrown twice before its new copies draw lets those go at once: never two of its copies drawn together', () => {
  const shown = new Set<ModelInstances>()
  const { terrain, node, step } = narrow((copies) => shown.has(copies))
  const paint = (weight: number) =>
    terrain.writeWeights(0, { x: 0, z: 0, width: 16, depth: 17 }, new Array(16 * 17).fill(weight))
  paint(0.2)
  settle(step)
  const [first] = firstPiece(node)
  shown.add(first!)
  paint(0.5)
  while (firstPiece(node).length < 2) step()
  const second = firstPiece(node).find((copies) => copies !== first)!
  // Outgrown again before an image draws the second: it goes, the first drawn till the third is.
  paint(1)
  while (!firstPiece(node).some((copies) => copies !== first && copies !== second)) step()
  assert.ok(!node.children.includes(second), 'the copies no image drew let go at once')
  const third = firstPiece(node).find((copies) => copies !== first)!
  assert.deepEqual(firstPiece(node), [first, third], 'the first still drawn beside the third')
  shown.add(third)
  step()
  assert.deepEqual(firstPiece(node), [third], 'the first let go in the frame that draws the third')
})

test('a frame walks the components within an eye’s reach and the pieces that stand, never every piece', () => {
  // 256 components of 16 m, painted, seen from above the first: the grass reaches 13 m (its band
  // past a 10 m end), four components of it.
  const { terrain, frame, state } = bareTerrain({
    components: [16, 16],
    grain: 16,
    layers: [{ name: 'grass' }],
  })
  terrain.writeWeights(0, { x: 0, z: 0, width: 257, depth: 257 }, new Array(257 * 257).fill(1))
  frame([8, 1, 8])
  const { loaded } = loadedModel(meshLinks(1))
  const grass = checkedGrass(
    { layer: 0, varieties: [{ model: loaded, density: 25, endCullDistance: 10 }] },
    terrain.layers,
  )
  const field = createField(state, grass, 1, new Group(), () => true)
  assert.equal(field.pieces.length, 256)
  // Each look at a piece counted: its copies, read first by every test of it.
  let looks = 0
  for (const piece of field.pieces) {
    let grown = piece.grown
    Object.defineProperty(piece, 'grown', {
      get: () => (looks++, grown),
      set: (value) => void (grown = value),
    })
  }
  const clock = createFrameBudget(0, { now: () => 0 })
  clock.open()
  clock.pause()
  fieldFrame(field, clock)
  // The four pieces within reach, a few looks each — every piece's walk would look 512 times.
  assert.ok(looks > 0 && looks <= 16, `the pieces within reach alone: ${looks}`)
  // A frame that lets go walks the pieces that stand, none other.
  looks = 0
  field.worked = -1
  fieldFrame(field, clock)
  assert.ok(looks <= 16 + 2 * field.standing.size, `${looks} looks`)
})
