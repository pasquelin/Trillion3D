// An object given another parent, its row the same (#1787): what hangs from a parent is posed by it,
// so the seat epoch moves (`Members.hung`), and whoever keeps rows by it — the links of the poses
// composed, the bodies placed — reads the parent again. Then a group back, its leaves posed anew.
//
// Mutant of all of it: `hung` left as it is in `enter` (`members.ts`), red: each stays behind.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createPosePlacer } from '../../physics/kit.fixture.ts'
import { box } from './contentsAhead.fixture.ts'
import { contentsLinked } from './contentsLinked.fixture.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import { ModelInstances } from './models/modelInstances.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'
import {
  differs,
  drawInto,
  heldBySession,
  rowsDrawn,
  rowsOfNew,
  settleInto,
} from './returnsWalk.fixture.ts'

const kinds: Record<string, () => Object3D> = {
  mesh: () => box(1),
  group: () => object.group().add(box(1), box(2)),
  'instanced mesh': () => object.instanced(geometry.box(1, 1, 1), undefined, 3),
  model: () => loadedModel(meshLinks(1)).loaded,
  "model's copies": () => {
    const copies = new ModelInstances(loadedModel(meshLinks(1)).loaded, 2)
    copies.count = 2
    return copies
  },
}

/** The world of `tops` and a session that draws it, its poses composed where `composed`. */
async function drawn(t: TestContext, tops: Object3D[], composed: boolean) {
  const scene = object.group()
  for (const top of tops) scene.add(top)
  const { contents, link } = contentsLinked(scene),
    held = heldBySession(composed)
  t.after(() => (contents.dispose(), contents.cuts.dispose()))
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  await settleInto(contents, scene, held)
  return {
    scene,
    contents,
    held,
    image: () => drawInto(contents, scene, held),
    settle: () => settleInto(contents, scene, held),
    /** What a new world on the same scene draws otherwise; none, undefined. */
    async wrong() {
      const all: Object3D[] = []
      scene.traverse((node) => {
        if ((node as Mesh).isMesh || isLoadedModel(node)) all.push(node)
      })
      return differs(rowsDrawn(contents, held, all), await rowsOfNew(scene, all), true)
    },
  }
}

for (const [kind, make] of Object.entries(kinds)) {
  for (const direct of [false, true])
    test(`a ${kind} ${direct ? 'given' : 'taken out, then given'} to a leaf of a composed group follows it`, async (t) => {
      const node = make(),
        leaf = box(3),
        group = object.group().add(leaf, box(1))
      const world = await drawn(t, [node, group], true)
      for (const y of [1, 2]) {
        group.position.y = y
        world.image()
      }
      if (!direct) world.scene.remove(node)
      leaf.add(node)
      world.image()
      await world.settle()
      group.position.x = 7
      world.image()
      assert.equal(await world.wrong(), undefined)
    })

  // A mesh alone has an issue of its own (#1791).
  if (kind !== 'mesh')
    test(`a ${kind} given from one parent to another stands under the other`, async (t) => {
      const node = make(),
        from = object.group().add(node),
        to = object.group()
      to.position.x = 5
      const world = await drawn(t, [from, to], true)
      for (const y of [1, 2]) {
        node.position.y = y
        world.image()
      }
      to.add(node)
      world.image()
      await world.settle()
      assert.equal(await world.wrong(), undefined)
      to.position.x = 9
      world.image()
      assert.equal(await world.wrong(), undefined)
    })
}

for (const [what, make, fresh] of [
  ['mesh', () => box(2), false],
  ['group, which has no row,', () => object.group(), false],
  ['new group, which has no row,', () => object.group(), true],
  ['model', () => loadedModel(meshLinks(1)).loaded, false],
  ['new model', () => loadedModel(meshLinks(1)).loaded, true],
] as const)
  test(`a ${what} given to a body that falls is posed by it`, async (t) => {
    const crate = box(1),
      child: Object3D = make(),
      world = await drawn(t, fresh ? [crate] : [crate, child], false),
      posed: Object3D[] = [],
      link = world.scene._link!,
      told = link.posed!.bind(link)
    link.posed = (nodes) => {
      for (const node of nodes) posed.push(node as Object3D)
      told(nodes)
    }
    const placer = createPosePlacer(4, world.scene)
    placer.bind(0, 0, crate as never)
    const fall = (y: number) => {
      placer.begin()
      placer.place(0, [0, y, 0, 0, 0, 0, 1], 0)
      placer.end()
      world.image()
    }
    fall(5)
    fall(4)
    assert.equal(posed.length, 0, 'its row alone is written')
    if (!fresh) world.scene.remove(child)
    crate.add(child)
    world.image()
    await world.settle()
    fall(3)
    fall(2)
    assert.equal(posed.length, 2, 'the world hears each of its poses')
    assert.equal(await world.wrong(), undefined)
  })

// Mutant: `regrouped` (`poses/poses.ts`) reads whether `linkedAt` is held alone, red: 14.
test('a group back at another pose, its leaves where they were, is linked again before it moves', async (t) => {
  const leaves = [box(1), box(2)],
    group = object.group().add(leaves[0], leaves[1])
  for (const leaf of leaves) leaf.position.x = 5
  const { scene, contents, held, image } = await drawn(t, [group], true)
  group.position.y = 1
  image()
  scene.remove(group)
  group.position.x = 5
  for (const leaf of leaves) leaf.position.x = 0
  scene.add(group)
  image()
  group.position.x = 9
  image()
  const { batch, row } = contents.seats.get(leaves[0])!
  assert.equal(held.row(batch.rows!, row)[12], 9)
})

// Mutant: `hung` raised for every child entering (`members.ts`), red: a new mesh links all twice.
for (const [what, make] of [
  ['mesh', () => box(1)],
  ['group of a mesh', () => object.group().add(box(1))],
  ['model', () => loadedModel(meshLinks(1)).loaded],
  ['empty group', () => object.group()],
] as const)
  test(`a new ${what} has the composed groups linked again once`, async (t) => {
    const groups = [1, 2, 3].map(() => object.group().add(box(1), box(2))),
      { scene, held, image, settle } = await drawn(t, groups, true)
    for (const y of [1, 2]) {
      for (const group of groups) group.position.y = y
      image()
      await settle()
    }
    const { links, relinks } = held.counts
    scene.add(make())
    image()
    await settle()
    assert.equal(held.counts.relinks - relinks, 1)
    // A model is linked under itself too.
    if (what !== 'model') assert.equal(held.counts.links - links, groups.length)
  })
