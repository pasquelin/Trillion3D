import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { helper } from '../../api/helperFamily.ts'
import { families } from '../../session/host/families.ts'
import { fillRagdollHelper } from './ragdollHelper.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import type { Ragdoll, RagdollGuides } from './ragdollTypes.ts'

/** Guides of `ragdoll`, filled at once. */
function guidesOf(ragdoll: Ragdoll) {
  const guides = Object.assign(new Group(), {
    update() {},
    pick: () => null,
    select() {},
    hover() {},
  }) as RagdollGuides
  fillRagdollHelper(guides, ragdoll)
  return guides
}

/** A ray straight down onto `x, z`, from 3 m up. */
const down = (x: number, z: number) => new Ray(new Vector3(x, 3, z), new Vector3(0, -1, 0))
/** The colour of a mark's mesh: its first child is its capsule, the others its children's cones. */
const colour = (guides: Group, part: number, child = 0) =>
  ((guides.children[part].children[child] as Mesh).material as Material).color.getHex()

test('the guides draw a capsule a part and a cone a joint, where the parts stand', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  const guides = guidesOf(ragdoll)
  assert.equal(guides.children.length, ragdoll.parts.length, 'a mark a part')
  const cones = guides.children.reduce((sum, mark) => sum + mark.children.length - 1, 0)
  assert.equal(cones, ragdoll.parts.length - 1, 'a cone a joint, on its parent')
  ragdoll.fall()
  world.run(120)
  guides.update()
  guides.children.forEach((mark, k) =>
    assert.deepEqual([...mark.position.elements], [...ragdoll.parts[k].position.elements]),
  )
})

test('a ray picks the capsule it meets first, exactly, and follows the parts', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  const guides = guidesOf(ragdoll)
  const head = ragdoll.part('head')
  const top = ragdoll.asset.parts[head.index]
  // The head's capsule: its centre 0.1 m above its bone, its top a radius and half height above.
  const centre = head.position.y + top.center[1]
  const met = guides.pick(down(head.position.x, head.position.z))!
  assert.deepEqual([met.part, met.kind], [head.index, 'capsule'])
  const surface = centre + top.halfHeight + top.radius
  assert.ok(Math.abs(met.distance - (3 - surface)) < 1e-5, `on its surface (${met.distance})`)
  // Grazing it beside its axis, a hair inside its radius; a hair outside, its joint's cone below.
  const side = (off: number) => {
    const { part, kind } = guides.pick(down(head.position.x + off, head.position.z)) ?? {}
    return [part, kind]
  }
  assert.deepEqual(side(top.radius - 1e-3), [head.index, 'capsule'])
  assert.deepEqual(side(top.radius + 1e-3), [head.index, 'cone'])
  assert.equal(guides.pick(down(5, 5)), null, 'nothing below: none')
  // Hidden, a capsule is passed by: its joint's cone, on the chest, is met; that hidden too, the
  // chest's capsule.
  const chest = ragdoll.part('chest').index
  guides.children[head.index].visible = false
  assert.deepEqual(side(0), [head.index, 'cone'])
  for (const cone of guides.children[chest].children.slice(1)) cone.visible = false
  assert.deepEqual(side(0), [chest, 'capsule'])
  guides.traverse((node) => void (node.visible = true))
  ragdoll.fall()
  world.run(200)
  guides.update()
  // Above the head's capsule's centre where it lies now, its joint's cone passed by: bent on its
  // chest as it lies, the head may lie under the cone its chest carries.
  for (const cone of guides.children[chest].children.slice(1)) cone.visible = false
  const lying = new Vector3(...top.center).applyQuaternion(head.quaternion).add(head.position)
  const ray = new Ray(new Vector3(lying.x, lying.y + 3, lying.z), new Vector3(0, -1, 0))
  assert.deepEqual(
    [guides.pick(ray)?.part, guides.pick(ray)?.kind],
    [head.index, 'capsule'],
    'where the head lies now',
  )
})

test("a ray beside a limb, inside its joint's cone, picks the cone", async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  const guides = guidesOf(ragdoll)
  const arm = ragdoll.part('upperArm', -1)
  const { twistAxis, normalHalfCone } = ragdoll.asset.parts[arm.index].joint
  const twist = new Vector3(...twistAxis).applyQuaternion(arm.quaternion)
  // 7 cm along the shoulder's twist, 6 cm off it: past the arm's 5 cm, within the cone's reach.
  assert.ok(Math.tan(normalHalfCone) * 0.07 > 0.065)
  const at = arm.position.clone().addScaledVector(twist, 0.07)
  const met = guides.pick(down(at.x, at.z + 0.06))!
  assert.deepEqual([met.part, met.kind], [arm.index, 'cone'])
  // Past the cone's reach, the arm's capsule.
  const far = arm.position.clone().addScaledVector(twist, 0.2)
  assert.equal(guides.pick(down(far.x, far.z + 0.04))?.kind, 'capsule', 'past it, the arm')
})

test('one capsule or cone shown selected, one hovered; the selection over the hover', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  const guides = guidesOf(ragdoll)
  const [head, chest] = [ragdoll.part('head').index, ragdoll.part('chest').index]
  // The head's cone hangs on the chest's mark, after its capsule and the cones of parts before it.
  const cone = 1 + ragdoll.asset.parts.filter((p, k) => p.parent === chest && k < head).length
  guides.select({ part: head, kind: 'capsule' })
  assert.equal(colour(guides, head), 0x18a0fb)
  guides.hover({ part: head, kind: 'capsule' })
  assert.equal(colour(guides, head), 0x18a0fb, 'the selected one stays so under the pointer')
  guides.hover({ part: chest, kind: 'capsule' })
  assert.equal(colour(guides, chest), 0xffff00)
  guides.select({ part: head, kind: 'cone' })
  assert.deepEqual([colour(guides, head), colour(guides, chest, cone)], [0xff8800, 0x18a0fb])
  guides.select(null)
  guides.hover(null)
  assert.deepEqual([colour(guides, chest), colour(guides, chest, cone)], [0xff8800, 0x00ccff])
})

test('guides follow setAsset, their selection kept; helper.ragdoll shows one set before it fills', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  const head = ragdoll.part('head').index
  const guides = helper.ragdoll(ragdoll, { selected: '#ff0000' })
  guides.select({ part: head, kind: 'capsule' })
  assert.equal(guides.pick(down(0, 0)), null, 'nothing to pick before the family arrives')
  await families.ragdoll.load()
  await Promise.resolve()
  assert.equal(colour(guides, head), 0xff0000, 'shown once filled, in its own colour')
  const parts = ragdoll.asset.parts.map((p, k) => (k === head ? { ...p, radius: 0.2 } : p))
  ragdoll.setAsset({ parts: parts.slice(0, head + 1) })
  world.run(1)
  guides.update()
  assert.equal(guides.children.length, head + 1, 'made again of the new asset')
  assert.equal(colour(guides, head), 0xff0000)
  const top = ragdoll.part('head').position
  const met = guides.pick(down(top.x + 0.15, top.z))
  assert.deepEqual([met?.part, met?.kind], [head, 'capsule'], 'its new radius met')
})

test('across setAsset, the selection and the hover stay on their parts’ bones, not their ranks', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  const guides = guidesOf(ragdoll)
  const [spine, head, chest] = (['spine', 'head', 'chest'] as const).map((r) => ragdoll.part(r))
  guides.select({ part: head.index, kind: 'capsule' })
  guides.hover({ part: spine.index, kind: 'capsule' })
  // The spine goes, the chest hangs from the pelvis: every part after it a rank up.
  const rank = (k: number) => (k > spine.index ? k - 1 : k)
  const { parts } = ragdoll.asset
  ragdoll.setAsset({
    parts: parts
      .filter((_, k) => k !== spine.index)
      .map((p) => ({
        ...p,
        parent: p.parent === spine.index ? 0 : p.parent < 0 ? -1 : rank(p.parent),
      })),
  })
  world.run(1)
  guides.update()
  assert.equal(ragdoll.part('head').bone, head.bone)
  assert.equal(colour(guides, rank(head.index)), 0x18a0fb, 'the head, a rank up, still selected')
  assert.equal(colour(guides, head.index), 0xff8800, 'the part now at its old rank, not')
  assert.equal(colour(guides, rank(chest.index)), 0xff8800, 'the spine gone, nothing hovered')
  for (let k = 0; k < ragdoll.parts.length; k++)
    if (k !== rank(head.index)) assert.equal(colour(guides, k), 0xff8800, `part ${k}: its own`)
})
