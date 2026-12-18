// What the undersides' map sends and forgets (`underside.ts`): an object changed at every image starves no
// other, the shapes that went let go, the map's sends and their boxes, a terrain moved under a chunk, the
// finest level first, the windows a jump leaves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ensureUndersideMap, followUnderside, undersidePending } from './underside.ts'
import {
  UNDERSIDE_LEVELS as LEVELS,
  UNDERSIDE_SIDE as SIDE,
  UNDERSIDE_TEXEL as TEXEL,
} from './undersideWgsl.ts'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { boxShape, eyeAt, IDENTITY, terrainOf, undersideDevice } from './underside.fixture.ts'
import { mapOf, rocks, sentOf, holds } from './undersideMap.fixture.ts'

// An object whose shape changes at every image — a new shape each — gives no chunk up: the chunk
// begun is drawn whole, what went forgotten again after it, and the others drawn in turn: a rock
// that came beside it is cleared, though the changing one is nearer the eye.
test('an object changed at every image starves no other: the chunk begun drawn whole, the others in turn', () => {
  // A rock of 1 152 triangles at (-30, -30), drawn 32 triangles an image (budget 0).
  const [rock] = rocks(1)
  const kit = mapOf([rock!], -30, -30)
  const slab = boxShape([-27.5, 0.3, -30.5], [-26.5, 0.5, -29.5])
  let cleared = -1
  for (let image = 0; image < 400 && cleared < 0; image++) {
    const placements = Float64Array.from(rock!.placements)
    placements[12] += 0.001 * (image % 2)
    const set = { revision: 2 + image, shapes: [{ ...rock!, placements }, slab] }
    followUnderside(kit.map, eyeAt(-30, -30), set, terrainOf(IDENTITY), 1, 0)
    kit.take(kit.map)
    if (kit.under(-27, -30, 1)) cleared = image
  }
  assert.ok(cleared >= 0, 'the slab beside the changing rock never cleared')
})

// A set's shapes that went are held no longer once it is taken; nor any when the terrain moves.
test('the shapes that went are let go with the set that dropped them', () => {
  const [a, b] = rocks(2)
  const kit = mapOf([a!, b!], 0, 0)
  followUnderside(kit.map, eyeAt(0, 0), { revision: 2, shapes: [a!] }, terrainOf(IDENTITY), 1, 0)
  assert.equal(kit.map.spare.size, 0, 'the spare holds no shape gone')
  assert.deepEqual([...kit.map.held.keys()], [a])
  const moved = Float64Array.from(IDENTITY)
  moved[12] = 1
  followUnderside(kit.map, eyeAt(0, 0), { revision: 3, shapes: [a!] }, terrainOf(moved), 2, 0)
  assert.equal(kit.map.spare.size, 0)
})

// The map tells what it sent since its image began: one send more each, and the boxes they cover
// in the terrain's local metres, a reader's own drawn again over them alone.
test('the map counts its sends and the boxes they cover since its image began', () => {
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  const map = kit.map
  followUnderside(map, eyeAt(0, 0), kit.set, terrainOf(IDENTITY), 1, Infinity, 1)
  assert.equal(map.sends, map.sentFrom, 'nothing sent at a still image')
  assert.equal(map.sentCount, 0, 'no box')
  const set = { revision: 2, shapes: [boxShape([5, 0.3, 1], [6, 0.5, 2])] }
  followUnderside(map, eyeAt(0, 0), set, terrainOf(IDENTITY), 1, Infinity, 2)
  assert.ok(map.sends > map.sentFrom, 'a shape came and went: sent')
  const boxes = sentOf(map)
  // Both the box gone and the one come, at the coarsest level that holds them, within its texels.
  assert.ok(holds(boxes, 1.5, 1.5) && holds(boxes, 5.5, 1.5), `${boxes}`)
  for (const [x0, , x1] of boxes) assert.ok(x1! - x0! < 64, `${boxes}`)
})

// A terrain moved while a chunk was drawn, an object gone from under it meanwhile: the chunk given
// up with what it was to forget, in the old frame — none of it laid over the next chunk.
test('a terrain moved under a chunk being drawn forgets nothing of it in the new frame', () => {
  const [rock] = rocks(1)
  const slab = boxShape([-29.2, 0.3, -30.3], [-28.6, 0.5, -29.7])
  const kit = mapOf([rock!, slab], -30, -30)
  const moving = (dx: number, revision: number) => {
    const placements = Float64Array.from(rock!.placements)
    placements[12] += dx
    return { revision, shapes: [{ ...rock!, placements }, slab] }
  }
  // A chunk begun about the rock, then the rock gone from where it was while it is drawn.
  followUnderside(kit.map, eyeAt(-30, -30), moving(0.02, 2), terrainOf(IDENTITY), 1, 0)
  const last = moving(0.04, 3)
  followUnderside(kit.map, eyeAt(-30, -30), last, terrainOf(IDENTITY), 1, 0)
  // The terrain moved half a metre along x: drawn whole again.
  const world = Float64Array.from(IDENTITY)
  world[12] = 0.5
  followUnderside(kit.map, eyeAt(-30, -30), last, terrainOf(world), 2, Infinity)
  const fresh = undersideDevice(),
    map = ensureUndersideMap(fresh.device, {}, {}, true)
  followUnderside(map, eyeAt(-30, -30), last, terrainOf(world), 2, Infinity)
  // Every texel known as a map drawn anew knows it: none forgotten by the chunk given up.
  let unknown = 0
  for (let t = 0; t < map.mirrorEdges.length; t++)
    if ((kit.map.mirrorEdges[t] === 0) !== (map.mirrorEdges[t] === 0)) unknown++
  assert.equal(unknown, 0, `${unknown} texels known otherwise`)
})

// The finest level first, always: the fair turn of the slots drawn lately is kept within a level,
// never handing a coarser level a chunk while a finer one waits.
test('a chunk is never taken at a coarser level while a finer one has texels left', () => {
  const [rock] = rocks(1)
  const kit = mapOf([rock!], -30, -30)
  const perLevel = kit.map.pending.length / 4 / LEVELS
  const finest = () => {
    const pending = kit.map.pending
    for (let slot = 0; slot < pending.length / 4; slot++)
      if (pending[4 * slot]! < pending[4 * slot + 2]!) return Math.floor(slot / perLevel)
    return LEVELS
  }
  for (let image = 0; image < 300; image++) {
    const placements = Float64Array.from(rock!.placements)
    placements[12] += 0.001 * (image % 2)
    const takes = kit.map.takes
    followUnderside(
      kit.map,
      eyeAt(-30, -30),
      { revision: 2 + image, shapes: [{ ...rock!, placements }] },
      terrainOf(IDENTITY),
      1,
      0,
    )
    // A chunk begun at this image, the last: the finest level that waits holds it.
    if (kit.map.takes !== takes && kit.map.drawing >= 0)
      assert.ok(kit.map.drawing <= finest(), `image ${image}: level ${kit.map.drawing} begun`)
  }
})

// What a map sent at an image covers the windows it left too, and says which image it is of.
test("a level's window jumped: the windows left and come in boxes of their own, never the band between, of its own image", () => {
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  followUnderside(kit.map, eyeAt(5000, 5000), kit.set, terrainOf(IDENTITY), 1, Infinity, 7)
  const boxes = sentOf(kit.map)
  assert.ok(holds(boxes, 5000, 5000), `the windows come: ${boxes}`)
  assert.ok(holds(boxes, 1, 1), `the windows left: ${boxes}`)
  assert.ok(!holds(boxes, 2500, 2500), `the band between not: ${boxes}`)
  assert.equal(kit.map.sentImage, 7)
  // The next image begins with none.
  followUnderside(kit.map, eyeAt(5000, 5000), kit.set, terrainOf(IDENTITY), 1, Infinity, 8)
  assert.equal(kit.map.sentCount, 0)
})

test('the coarse levels a move slides tell their strips sent, never the window they lie along', () => {
  // A leap of 600 m: the fine levels jump, the two coarsest slide.
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  followUnderside(kit.map, eyeAt(600, 600), kit.set, terrainOf(IDENTITY), 1, Infinity, 7)
  const leap = sentOf(kit.map)
  assert.ok(leap.length > 0)
  assert.ok(!holds(leap, 300, 300), `the band between not: ${leap}`)
  // A walk of a texel of the coarsest level (8 m) and some: every level slides, a strip or a band
  // a step wide each, none the 2 km window whole.
  const walk = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  followUnderside(walk.map, eyeAt(17, 0), walk.set, terrainOf(IDENTITY), 1, Infinity, 7)
  const steps = sentOf(walk.map)
  assert.ok(steps.length > 0)
  for (const [x0, z0, x1, z1] of steps)
    assert.ok(Math.min(x1! - x0!, z1! - z0!) < 64, `a strip or a band: ${[x0, z0, x1, z1]}`)
  assert.ok(!holds(steps, 500, 500), `the window along them not: ${steps}`)
})

test('a terrain whose world version moves at the same matrix forgets nothing: nothing sent, nothing pending', () => {
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  assert.equal(undersidePending(kit.map), false, 'drawn whole')
  // Its node worked again: a version more, the same matrix.
  for (let version = 2; version < 6; version++) {
    followUnderside(kit.map, eyeAt(0, 0), kit.set, terrainOf(IDENTITY), version, Infinity, version)
    assert.equal(kit.map.sends, kit.map.sentFrom, `nothing sent at version ${version}`)
    assert.equal(undersidePending(kit.map), false, `nothing pending at version ${version}`)
  }
  // Moved: forgotten and drawn anew.
  const moved = Array.from(IDENTITY)
  moved[12] = 3
  followUnderside(kit.map, eyeAt(0, 0), kit.set, terrainOf(moved), 9, 0, 9)
  assert.ok(kit.map.sends > kit.map.sentFrom, 'a moved terrain forgets its levels')
})

// A blade reads two texels' centres between them: the texels [u0, u1) change the blades over
// [(u0 − ½)·s, (u1 + ½)·s). A level's window left whole tells that half texel more on each side.
test('the boxes sent reach half a texel past the texels sent, where a blade still reads them', () => {
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  followUnderside(kit.map, eyeAt(5000, 5000), kit.set, terrainOf(IDENTITY), 1, Infinity, 7)
  const boxes = sentOf(kit.map),
    s = TEXEL * 2 ** (LEVELS - 1),
    edge = (SIDE / 2) * s
  // The coarsest window left, [−edge, edge) along x: its blades reach to a half texel past it.
  assert.ok(holds(boxes, -edge - 0.4 * s, 0), `${boxes}`)
  assert.ok(holds(boxes, edge + 0.4 * s, 0), `${boxes}`)
})

// A shape of a page whose vertex or placement is NaN has a NaN box: it neither joins nor bounds
// the others' rectangles, which are forgotten and drawn again where their objects went.
for (const count of [1, 8]) {
  test(`a shape of NaN box gone with ${count} other${count > 1 ? 's' : ''} leaves their texels drawn again`, () => {
    const others = Array.from({ length: count }, (_, k) =>
      boxShape([1 + 3 * k, 0, 1], [2 + 3 * k, 0.5, 2]),
    )
    const broken = boxShape([0, 0, 0], [1, 1, 1], [[NaN, 0, 0]])
    const kit = mapOf([broken, ...others], 0, 0)
    assert.equal(kit.under(1.5, 1.5, 1), true, 'under the first box at first')
    followUnderside(
      kit.map,
      eyeAt(0, 0),
      { revision: 2, shapes: [] },
      terrainOf(IDENTITY),
      1,
      Infinity,
    )
    kit.take(kit.map)
    assert.equal(kit.under(1.5, 1.5, 1), false, 'the grass back where the box went')
  })
}

// The boxes of the shapes that went are held for the call that took them alone: a model of many
// copies removed holds none of its boxes after.
test('a shape gone lets its box go once the map took it', async () => {
  const shape = boxShape([1, 0.3, 1], [2, 0.5, 2])
  const kit = mapOf([shape], 0, 0)
  const box = new WeakRef(kit.map.held.get(shape)!)
  followUnderside(
    kit.map,
    eyeAt(0, 0),
    { revision: 2, shapes: [] },
    terrainOf(IDENTITY),
    1,
    Infinity,
  )
  assert.ok(await collectUntil(() => !box.deref()), 'the box gone held no longer')
})
