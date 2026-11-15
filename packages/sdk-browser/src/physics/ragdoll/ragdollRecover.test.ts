import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { advanceMixers, Mixer } from '../../../../sdk-core/src/world/animation/index.ts'
import { localOf, ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { heard, holdClip } from './ragdollReflexes.fixture.ts'
import { madeIn } from './ragdollWords.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** A limp ragdoll made on the page, its bodies lying 0.5 m below its animation, then recovering
 *  over a second, a frame in; its id and its bones' animated poses. */
function recovering() {
  const page = ragdollPage()
  const placed = page.place()
  const { ragdoll, model } = placed
  const animated = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  ragdoll.mode = 'limp'
  const { id } = madeIn(page)
  page.tick(id, ragdoll, 0, [0, -0.5, 0])
  page.frame()
  ragdoll.recover(1)
  page.frame()
  return { page, id, animated, ...placed }
}

test('a mode set during a recovery ends it: limp again, its bones are drawn on its bodies (no module)', () => {
  const { page, id, ragdoll, model } = recovering()
  ragdoll.mode = 'limp'
  page.frame()
  page.tick(id, ragdoll, 0, [0, -0.2, 0])
  page.frame()
  const [hips, body] = [model.bone('hips')!.position.y, ragdoll.parts[0].position.y]
  assert.ok(Math.abs(hips - body) < 1e-6, `its pelvis drawn on its body (${hips}, ${body})`)
})

test("a mode set during a recovery ends it: 'animated', its bones are the animation's at once (no module)", () => {
  const { page, ragdoll, model, animated } = recovering()
  assert.ok(!ragdoll.is('animated'), 'recovering')
  ragdoll.mode = 'animated'
  assert.ok(ragdoll.is('animated'), 'its mode set, the recovery is over')
  page.frame()
  ragdoll.parts.forEach(({ bone }, k) =>
    assert.deepEqual(localOf(model.bone(bone)!), animated[k], `bone ${bone} is the animation's`),
  )
})

test('recover blends the fallen pose back into the animation, which it is at the end exactly', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  world.run(2)
  const animated = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  ragdoll.fall()
  world.run(240)
  const fallen = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  assert.notDeepEqual(fallen, animated, 'fallen, its bones are its bodies')
  ragdoll.recover(0.5)
  assert.equal(ragdoll.mode, 'animated')
  assert.ok(!ragdoll.is('animated'), 'recovering, it is not the animation’s alone yet')
  world.run(15)
  assert.ok(!ragdoll.is('animated'), 'nor a quarter of a second in')
  const midway = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  assert.notDeepEqual(midway, animated, 'a quarter of a second in, it is still on its way')
  assert.notDeepEqual(midway, fallen, 'and no longer where it lay')
  world.run(20)
  ragdoll.parts.forEach(({ bone }, k) =>
    assert.deepEqual(localOf(model.bone(bone)!), animated[k], `bone ${bone} is the animation's`),
  )
  assert.ok(!ragdoll.fallen, 'animated, it has not fallen')
  assert.ok(ragdoll.is('animated'), 'its blend done, it is the animation’s alone')
})

// A clip writes the bones before the ragdoll's frame, every frame: a ragdoll at rest draws its
// bodies over it all the same (Unreal's physics blend runs after the animation), and its recovery
// starts from the pose last drawn (Unreal's `SnapshotPose`), not from the clip's.
test('under a playing clip a ragdoll at rest stays drawn, and its recovery starts from the pose drawn without a jump', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const bones = ragdoll.parts.map(({ bone }) => model.bone(bone)!)
  // A clip holding the T pose: each frame it writes every bone's place and turn again.
  const held = bones.map(localOf)
  const clip = () =>
    bones.forEach((node, k) => {
      const [x, y, z, qx, qy, qz, qw] = held[k]
      node.position.set(x, y, z)
      node.quaternion.set(qx, qy, qz, qw)
    })
  world.run(2, clip)
  ragdoll.fall()
  world.run(240, clip)
  const fallen = bones.map(localOf)
  const apart = (a: number[][], b: number[][]) =>
    maxOf(a.flatMap((pose, k) => pose.map((v, i) => Math.abs(v - b[k][i]))))
  assert.ok(apart(fallen, held) > 0.3, 'at rest, its bones are its bodies, not the clip')
  ragdoll.recover(0.5)
  world.run(1, clip)
  // One frame of half a second in, the eased weight of the fallen pose is above 0.99.
  const first = bones.map(localOf)
  assert.ok(apart(first, fallen) < 0.02 * apart(fallen, held), `${apart(first, fallen)}`)
  world.run(35, clip)
  assert.ok(apart(bones.map(localOf), held) < 1e-6, 'at the end, the clip')
})

test('a clip binding a bone the ragdoll holds no drawing in blends over the turn the page set there', async () => {
  const world = await ragdollWorld()
  const { model } = world.place()
  // Animated, the ragdoll draws nothing: the page turns the arm by hand, then plays a clip over it
  // at half its weight, bound in that same frame, before the ragdoll reads the animation again.
  world.run(2)
  const arm = model.bone('upperArmL')!
  arm.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2)
  const action = new Mixer(model).clipAction(holdClip('upperArmL', [0, 0, 0, 1], 1))
  action.weight = 0.5
  action.play()
  advanceMixers(world.scene, PHYSICS_STEP)
  // Halfway between the page's quarter turn and the clip's none: an eighth of a turn.
  const half = 2 * Math.acos(Math.min(1, Math.abs(arm.quaternion.w)))
  assert.ok(Math.abs(half - Math.PI / 4) < 1e-6, `blended over the page's turn (${half} rad)`)
})

test("a rise its page asks is its get-up's own: down and up again, it is let go of and told up; let go of by the page, the get-up lets it go (no module)", () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  const getUp = (ragdoll as RagdollHandle)._getUp
  ragdoll.act('rise')
  assert.deepEqual([getUp.rising, getUp.unaided], [true, true], 'its get-up takes it')
  ragdoll.act('rise', null)
  assert.deepEqual([getUp.rising, getUp.unaided], [false, false], 'and lets it go with the page')
  ragdoll.mode = 'active'
  const told = heard(ragdoll)
  const { id } = madeIn(page)
  ragdoll.act('rise')
  // Asked on its feet, it waits for its fall: the simulation tells it down, then on its feet: up.
  page.tick(id, ragdoll, RAGDOLL_STATUS.fallen)
  page.frame()
  page.tick(id, ragdoll, 0)
  page.frame()
  assert.ok(told.includes('gotUp') && !ragdoll.acting('rise'), `up, let go of (${told})`)
})
