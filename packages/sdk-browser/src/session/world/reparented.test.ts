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
    async wrong(shared = true) {
      const all: Object3D[] = []
      scene.traverse((node) => {
        if ((node as Mesh).isMesh || isLoadedModel(node)) all.push(node)
      })
      return differs(rowsDrawn(contents, held, all), await rowsOfNew(scene, all), shared)
    },
  }
}

/** `crates`, bodies the physics places by their rows, each at its x: what drops them to a height. */
function bodies(scene: Object3D, crates: readonly Object3D[]) {
  const placer = createPosePlacer(4, scene)
  crates.forEach((crate, k) => placer.bind(k, k, crate as never))
  return (y: number) => {
    placer.begin()
    crates.forEach(({ position }, k) => placer.place(k, [position.x, y, 0, 0, 0, 0, 1], 0))
    placer.end()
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

  // Given straight, never out of the scene (#1791). Mutant: `add` (`object3d.ts`) tells neither its
  // pose nor that it is placed again, red: each stays where it stood.
  for (const poser of ['CPU', 'GPU', 'physics'] as const)
    for (const hops of [1, 2, 3])
      test(`a ${kind} given ${hops} times in a turn stands under the last parent, posed by the ${poser}`, async (t) => {
        const node = make(),
          crates = [4, 8, 12].map((x) => {
            const crate = box(3)
            crate.position.x = x
            return crate
          }),
          from = object.group().add(node)
        const world = await drawn(t, [from, ...crates], poser === 'GPU')
        const fall = poser === 'physics' ? bodies(world.scene, crates) : undefined
        const move = (y: number) => {
          node.position.y = y
          for (const crate of crates) if (!fall) crate.position.y = y
          fall?.(y)
          world.image()
        }
        move(1)
        move(2)
        for (const crate of crates.slice(0, hops)) crate.add(node)
        world.image()
        assert.equal(await world.wrong(), undefined, 'the first image')
        await world.settle()
        assert.equal(await world.wrong(false), undefined, 'settled')
        move(3)
        assert.equal(await world.wrong(false), undefined, 'its parent moved')
        // Given, then its parent moves before any image.
        crates[(hops + 1) % 3].add(node)
        move(4)
        assert.equal(await world.wrong(), undefined, 'its parent moved in the same turn')
        from.add(node)
        crates[0].add(node)
        from.add(node)
        world.image()
        assert.equal(await world.wrong(), undefined, 'back under its first parent')
        await world.settle()
        assert.equal(await world.wrong(false), undefined, 'back and settled')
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
    const place = bodies(world.scene, [crate]),
      fall = (y: number) => (place(y), world.image())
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

// What a node given to another parent sends, beside what its new seating has sent for the groups
// composed, as one taken out and put back has (`hung`): its own rows and, a group, its own link.
for (const [kind, make, own] of [
  ['mesh', () => box(1), { rows: 1, links: 0 }],
  ['group of two', () => object.group().add(box(1), box(2)), { rows: 2, links: 1 }],
] as const)
  for (const composed of [false, true])
    test(`a ${kind} given to another parent sends its rows alone${composed ? ', composed' : ''}`, async (t) => {
      const node = make(),
        to = object.group(),
        groups = Array.from({ length: 20 }, () => object.group().add(box(1), box(2)))
      to.position.x = 3
      const { scene, held, image, settle } = await drawn(t, [node, to, ...groups], composed)
      for (const y of [1, 2]) {
        for (const group of groups) group.position.y = y
        image()
        await settle()
      }
      const { counts } = held,
        sent = async (act: () => void) => {
          const { rows, links } = counts
          act()
          image()
          await settle()
          return { rows: counts.rows - rows, links: counts.links - links }
        }
      assert.deepEqual(await sent(() => {}), { rows: 0, links: 0 }, 'an image nothing changed')
      const others = composed ? { rows: 40, links: 20 } : { rows: 0, links: 0 }
      assert.deepEqual(await sent(() => to.add(node)), {
        rows: others.rows + own.rows,
        links: others.links + (composed ? own.links : 0),
      })
      assert.deepEqual(await sent(() => {}), { rows: 0, links: 0 }, 'the image after')
      assert.equal(scene.children.includes(node), false)
    })
