// A ragdoll on a raw skinned figure (`ragdoll.make`), as the editor's Physics mode simulates the
// model its tab draws raw: the repository's skinned figure built in code (`ragdollRaw.fixture.ts`),
// the ragdoll its compile fitted bound to its bones, on the world's ground. It falls, stands,
// staggers, bends its skin and leaves as the compiled figure's does (`ragdollCompiled.test.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/skeleton.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { helper } from '../../api/helperFamily.ts'
import { ragdoll as ragdolls } from '../../api/ragdollFamily.ts'
import { families } from '../../session/host/families.ts'
import { gap, localOf, ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { compiledFigure, rawFigure } from './ragdollRaw.fixture.ts'

/** The raw figure standing in a ragdoll world, its compile's ragdoll made on it and run a moment:
 *  the world, the figure and its ragdoll. */
async function figureWorld(t: TestContext) {
  const { asset } = await compiledFigure(t)
  const world = await ragdollWorld()
  const figure = await rawFigure()
  world.scene.add(figure.root)
  const ragdoll = await ragdolls.make(figure.root, asset)
  world.run(10)
  return { world, figure, ragdoll }
}

test('a raw skinned figure made limp falls onto the ground within 3 s', async (t) => {
  const { world, ragdoll } = await figureWorld(t)
  assert.equal(ragdoll.parts.length, 18, "its compile's eighteen parts")
  const standing = ragdoll.parts[0].position.y
  assert.ok(Math.abs(standing - 0.95) < 1e-6, `animated, it stands (${standing.toFixed(3)} m)`)
  ragdoll.fall()
  world.run(180)
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis < 0.3, `its pelvis lies on the ground (${pelvis.toFixed(3)} m)`)
  assert.ok(pelvis > -0.05, `not through it (${pelvis.toFixed(3)} m)`)
})

test('a raw skinned figure made active stands: no balance lost in 2 s without a hit', async (t) => {
  const { world, ragdoll } = await figureWorld(t)
  const standing = ragdoll.parts[0].position.y
  ragdoll.mode = 'active'
  const told = heard(ragdoll)
  world.run(120)
  assert.ok(!told.includes('lostBalance') && !ragdoll.fallen, `it stands (${told})`)
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis > standing - 0.1, `its pelvis where it stood (${pelvis.toFixed(3)} m)`)
})

test('hit on its chest, an active raw figure staggers: it steps to catch the blow, and stands', async (t) => {
  const { world, ragdoll } = await figureWorld(t)
  ragdoll.mode = 'active'
  world.run(30)
  const told = heard(ragdoll)
  const chest = ragdoll.part('chest')
  const start = chest.position.clone()
  // 40 N·s at its chest's capsule's centre: a stagger; 90 fells it. Compared by identity: a part
  // told whole by a failed `equal` is the scene printed.
  const struck = ragdoll.hit(centreOf(ragdoll, chest.index), { x: 0, y: 0, z: -40 })
  assert.ok(struck === chest, `the chest is hit, not its ${struck.role}`)
  world.run(240)
  assert.ok(told.includes('stumbled'), `it stepped to catch the blow (${told})`)
  assert.ok(!ragdoll.fallen, `it stands (${told})`)
  assert.ok(start.z - chest.position.z > 0.05, 'the blow carried it back')
})

test('its bones move with its bodies, and its skinned mesh bends by them', async (t) => {
  const { world, figure, ragdoll } = await figureWorld(t)
  const { skeleton } = figure.body,
    palette = new Float32Array(skeleton!.bones.length * PALETTE_FLOATS)
  // Where joint `j`'s palette carries its bone's origin at rest, in the body's frame: the figure's
  // binds are moves back from where each bone stands.
  const carried = (j: number) => {
    const m = skeleton!.inverses[j],
      at = j * PALETTE_FLOATS
    const rest = [-m[12], -m[13], -m[14]]
    return [0, 1, 2].map(
      (r) =>
        palette[at + r * 4] * rest[0] +
        palette[at + r * 4 + 1] * rest[1] +
        palette[at + r * 4 + 2] * rest[2] +
        palette[at + r * 4 + 3],
    )
  }
  ragdoll.fall()
  world.run(120)
  figure.root.updateWorldMatrix(true, true)
  skeleton!.palette(figure.body.matrixWorld.elements, palette)
  for (const part of ragdoll.parts) {
    const j = skeleton!.ranks!.indexOf(part.bone)
    const off = gap(carried(j), part.position.elements)
    const { name } = skeleton!.bones[j]
    assert.ok(off < 1e-4, `${name}'s skin follows its body (${off.toExponential(2)} m)`)
  }
  const pelvis = skeleton!.ranks!.indexOf(ragdoll.parts[0].bone)
  assert.ok(gap(carried(pelvis), [0, 0.95, 0]) > 0.6, 'the pelvis fell, its skin with it')
})

test('dispose frees every body of a raw ragdoll and gives its bones back to their pose', async (t) => {
  const { world, figure, ragdoll } = await figureWorld(t)
  const ground = world.bodies.count.bodies - ragdoll.parts.length
  const { bones: joints, ranks } = figure.body.skeleton!
  const bones = ragdoll.parts.map(({ bone }) => joints[ranks!.indexOf(bone)])
  const posed = bones.map(localOf)
  ragdoll.fall()
  world.run(60)
  ragdoll.dispose()
  world.run(2)
  assert.equal(world.bodies.count.bodies, ground, 'every part let go of')
  assert.equal(world.jolt.active(), 0, 'nothing of it simulates')
  bones.forEach((bone, k) => assert.deepEqual(localOf(bone), posed[k], `${bone.name} as posed`))
})

test("its guides stand where a raw ragdoll's parts do, and a ray picks them", async (t) => {
  const { world, ragdoll } = await figureWorld(t)
  const guides = helper.ragdoll(ragdoll)
  // Filled once the family's promise has answered.
  await families.ragdoll.load()
  await Promise.resolve()
  ragdoll.fall()
  world.run(60)
  guides.update()
  assert.equal(guides.children.length, ragdoll.parts.length, 'a mark a part')
  guides.children.forEach((mark, k) =>
    assert.deepEqual([...mark.position.elements], [...ragdoll.parts[k].position.elements]),
  )
  const head = ragdoll.part('head').position
  const met = guides.pick(new Ray(new Vector3(head.x, 3, head.z), new Vector3(0, -1, 0)))
  assert.deepEqual([met?.part, met?.kind], [ragdoll.part('head').index, 'capsule'])
})

test('a part on the bone right under its root is made as any other', async (t) => {
  const { asset } = await compiledFigure(t)
  const world = await ragdollWorld()
  const figure = await rawFigure()
  world.scene.add(figure.root)
  // The pelvis's capsule on the skeleton's own root bone, just under the figure's root.
  const ragdoll = await ragdolls.make(figure.root, { parts: [{ ...asset.parts[0], bone: 1 }] })
  world.run(2)
  assert.deepEqual([...ragdoll.parts[0].position.elements], [0, 0, 0])
  ragdoll.fall()
  world.run(60)
  const { position } = ragdoll.parts[0]
  assert.ok(position.length() > 0.1, `its body moved (${position.length().toFixed(3)} m)`)
  const drawn = gap(figure.bone('root').position.elements, position.elements)
  assert.ok(drawn < 1e-6, `its bone drawn where its body stands (${drawn} m)`)
})

test('a root of no skinned mesh, or whose skins rank two bones alike, is refused by name', async (t) => {
  const { asset } = await compiledFigure(t)
  await assert.rejects(ragdolls.make(new Group(), asset), /holds no skinned mesh/)
  const twice = await rawFigure((joints) => joints.map((_, j) => j >> 1))
  await assert.rejects(ragdolls.make(twice.root, asset), /ranked 0, and bone \w+ too/)
  const short = await rawFigure((joints) => joints.slice(1))
  await assert.rejects(ragdolls.make(short.root, asset), /22 ranks for 23 bones/)
  const shifted = await rawFigure((joints) => joints.map((rank) => rank + 100))
  await assert.rejects(ragdolls.make(shifted.root, asset), /part 0: bone 2 is none/)
})
