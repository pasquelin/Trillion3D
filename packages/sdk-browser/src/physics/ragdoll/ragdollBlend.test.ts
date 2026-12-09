import test from 'node:test'
import assert from 'node:assert/strict'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { gap, localOf, ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import { madeIn } from './ragdollWords.fixture.ts'

/** A clip's frame `f`: the arms wave and the legs stride, written as a mixer writes them. */
function clip(model: LoadedModel) {
  return (f: number) => {
    const a = 0.3 * Math.sin(f / 10)
    for (const [rank, axis] of [
      [4, 2],
      [7, 2],
      [10, 0],
      [12, 0],
    ]) {
      const q = [0, 0, 0, Math.cos(a / 2)]
      q[axis] = Math.sin(((rank & 2 ? 1 : -1) * a) / 2)
      model.bone(rank)!.quaternion.set(q[0], q[1], q[2], q[3])
    }
  }
}

/** The clip's frame `f` (`clip`), each of `parts`' bones then kept in `animated` as the clip set
 *  it. */
function keptAnimating(
  model: LoadedModel,
  parts: readonly { bone: number }[],
  animated: Map<number, number[]>,
) {
  const animate = clip(model)
  return (f: number) => {
    animate(f)
    for (const { bone } of parts) animated.set(bone, localOf(model.bone(bone)!))
  }
}

test('a part of blend 0 shows the animation exactly, whatever its body does', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  for (const part of ragdoll.parts) part.blend = 0
  ragdoll.fall()
  const animated = new Map<number, number[]>()
  // Within 2 s a limp humanoid lies (`ragdollCollision.test.ts`).
  world.run(120, keptAnimating(model, ragdoll.parts, animated))
  assert.ok(ragdoll.parts[0].position.y < 0.5, 'its bodies fell')
  for (const { bone } of ragdoll.parts)
    assert.deepEqual(localOf(model.bone(bone)!), animated.get(bone), `bone ${bone} is the clip's`)
})

test('a hit on an arm moves the upper body alone when the legs show none of their simulation', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const animate = clip(model)
  for (const part of ragdoll.parts)
    part.blend = ['pelvis', 'thigh', 'calf'].includes(part.role) ? 0 : 1
  ragdoll.mode = 'active'
  ragdoll.hold = 0.5
  const legs = ragdoll.parts.filter(({ blend }) => blend === 0)
  const arm = ragdoll.part('upperArm', 1)
  world.run(30, animate)
  const before = [...arm.position.elements]
  ragdoll.hit(arm.position, { x: 0, y: 0, z: -40 })
  let swung = 0
  const animated = new Map<number, number[]>()
  const keep = keptAnimating(model, legs, animated)
  for (let f = 30; f < 60; f++) {
    world.run(1, () => keep(f))
    swung = Math.max(swung, gap(arm.position.elements, before))
    for (const { bone } of legs)
      assert.deepEqual(
        localOf(model.bone(bone)!),
        animated.get(bone),
        `leg bone ${bone} is the clip's`,
      )
  }
  assert.ok(swung > 0.05, `the arm swung under the hit (${swung.toFixed(3)} m)`)
  assert.notDeepEqual(localOf(model.bone(arm.bone)!), [0.18, 0.2, 0, 0, 0, 0, 1], 'its bone moved')
})

test('a blend changed on a body at rest is drawn at the next frame (no module)', () => {
  const page = ragdollPage()
  const { ragdoll, model } = page.place()
  const hips = model.bone('hips')!
  ragdoll.mode = 'limp'
  const { id } = madeIn(page)
  // Its bodies lie 0.5 m below its animation, then rest: frames pass, nothing moves.
  page.tick(id, ragdoll, 0, [0, -0.5, 0])
  for (let f = 0; f < 3; f++) page.frame()
  assert.ok(Math.abs(hips.position.y - 0.5) < 1e-6, `drawn on its body (${hips.position.y})`)
  ragdoll.parts[0].blend = 0
  page.frame()
  assert.ok(Math.abs(hips.position.y - 1) < 1e-6, `blend 0: the animation's (${hips.position.y})`)
  ragdoll.parts[0].blend = 0.5
  page.frame()
  assert.ok(Math.abs(hips.position.y - 0.75) < 1e-6, `halfway (${hips.position.y})`)
})

// A clip may write a bone's turn and leave its place to the rig. Over a part the ragdoll draws, the
// place left on the bone is its body's: the animation's stays the one it had.
test("a clip that writes a part's turn alone keeps the animation's place: at blend 0 the part is shown there, not where its body fell", async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const pelvis = model.bone(ragdoll.part('pelvis').bone)!
  const place = [...pelvis.position.elements]
  ragdoll.fall()
  world.run(120, (f) => pelvis.quaternion.set(0, Math.sin(f / 400), 0, Math.cos(f / 400)))
  assert.ok(ragdoll.part('pelvis').position.y < 0.5, 'its body fell')
  for (const part of ragdoll.parts) part.blend = 0
  world.run(1, () => pelvis.quaternion.set(0, 0, 0, 1))
  assert.deepEqual([...pelvis.position.elements], place, "its pelvis at the animation's place")
})
