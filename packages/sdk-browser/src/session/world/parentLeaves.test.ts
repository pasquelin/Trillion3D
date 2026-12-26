// A parent written, then taken out of the scene with what hangs from it (#1799): its rows go with it,
// and nothing below it is drawn again as its composition is let go.
//
// Mutant: a dropped parent out of the scene has its whole subtree written (`writeSubtree` in place of
// `writeLeft`, `poses/poses.ts`), red: every model and copy under an instanced mesh, and under a group one hung in the
// turn it leaves.
//
// What it composes and leaves drawn till its replacement draws stays where the page put it. Mutants: a
// link let go below a moved parent is not written back, red: 8; `writeLeft` skips an instanced mesh,
// red: 6, or the parent's own row, red: 1.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import '../../wasm/sdkWasm.fixture.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { box } from './contentsAhead.fixture.ts'
import { drawnWorld } from './drawnWorld.fixture.ts'
import { placementIndex, placementRows, type LoadedModel } from './models/loadedModel.ts'
import { ModelInstances } from './models/modelInstances.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'

const copiesOf = () => {
  const copies = new ModelInstances(loadedModel(meshLinks(1)).loaded, 3)
  copies.count = 3
  return copies
}
const children: Record<string, () => Object3D> = {
  model: () => loadedModel(meshLinks(1)).loaded,
  "model's copies": copiesOf,
  mesh: () => box(2),
}
const parents: Record<string, () => Object3D> = {
  'an instanced mesh': () => object.instanced(geometry.box(1, 1, 1), undefined, 2),
  'a mesh': () => box(1),
  'a group': () => object.group().add(box(1)),
}
const writes: Record<string, (node: Object3D) => void> = {
  pose: (node) => void (node.position.x = 1),
  shadow: (node) => void (node.castShadow = !node.castShadow),
  hide: (node) => void (node.visible = false),
  nothing: () => {},
}

/** The world of `tops`, and a session that draws it: `live`, how many rows it shows of `node`. */
async function drawn(t: TestContext, tops: Object3D[], composed: boolean) {
  const world = await drawnWorld(t, tops, composed),
    { contents, held } = world
  // A mesh let go gives its seat back: the row it was drawn from is read all the same.
  const seats = new Map<Object3D, { rows: PlacementRows; row: number }>()
  const rowsOf = (node: Object3D) => {
    if ((node as Mesh).isMesh) {
      const seat = contents.seats.get(node as Mesh)
      if (seat) seats.set(node, { rows: seat.batch.rows!, row: seat.row })
      const { rows, row } = seats.get(node)!
      return [held.row(rows, row)]
    }
    const model = node as LoadedModel
    return contents.models
      .drawsOf(model)
      .rowed.flatMap(({ rows }) =>
        Array.from({ length: placementRows(model) }, (_, at) =>
          held.row(rows, placementIndex(model) + at),
        ),
      )
  }
  return {
    ...world,
    /** Where the first row of `node` is drawn, `undefined` for one hidden. */
    place: (node: Object3D) => {
      const [row] = rowsOf(node)
      return row.length > 1 ? [row[12], row[13]] : undefined
    },
    live: (node: Object3D) => rowsOf(node).filter((row) => row.length > 1).length,
  }
}

for (const composed of [false, true])
  for (const [above, makeParent] of Object.entries(parents))
    for (const [below, makeChild] of Object.entries(children))
      for (const [what, write] of Object.entries(writes))
        test(`a ${below} under ${above} leaves with it, ${what} written${composed ? ', composed' : ''}`, async (t) => {
          for (const imaged of [true, false])
            for (const hung of [false, true]) {
              const parent = makeParent(),
                child = makeChild(),
                { scene, held, image, frame, settle, live } = await drawn(
                  t,
                  hung ? [parent, child] : [parent.add(child)],
                  composed,
                )
              const all = live(child),
                said = `${imaged ? 'an image between' : 'one turn'}${hung ? ', hung before it left' : ''}`
              assert.ok(all > 0)
              // Moved, a group has its leaves linked under it.
              for (const y of [1, 2]) {
                parent.position.y = y
                image()
              }
              write(parent)
              if (hung) parent.add(child)
              if (imaged) image()
              scene.remove(parent)
              image()
              assert.equal(live(child), 0, `the first image, ${said}`)
              await frame()
              assert.equal(live(child), 0, `the next, ${said}`)
              await settle()
              assert.equal(live(child), 0, `settled, ${said}`)
              const { rows, links } = held.counts
              image()
              assert.deepEqual([held.counts.rows, held.counts.links], [rows, links], 'nothing sent')
              scene.add(child)
              image()
              await settle()
              assert.equal(live(child), all, `back, ${said}`)
            }
        })

for (const composed of [false, true])
  test(`copies back with fewer of them never draw one more${composed ? ', composed' : ''}`, async (t) => {
    const trees = parents['an instanced mesh'](),
      copies = copiesOf(),
      { scene, image, frame, live } = await drawn(t, [trees, copies], composed)
    trees.castShadow = false
    trees.add(copies)
    image()
    scene.remove(trees)
    image()
    copies.count = 2
    scene.add(copies)
    image()
    assert.equal(live(copies), 0, 'parked till the resolve, as any model back after an image')
    await frame()
    assert.equal(live(copies), 2)
  })

// A composed parent is let go with the scene's next seating: its rows are the CPU's again, which the
// session's composition left at the place they were linked at, x = 0 and y = 1.
for (const [above, makeParent] of Object.entries(parents))
  for (const below of ['a group', 'an instanced mesh'])
    for (const written of [false, true])
      test(`${below} under ${above}, replaced${written ? ' as it is written' : ''}, never jumps back`, async (t) => {
        for (const imaged of [false, true]) {
          const parent = makeParent(),
            child = parents[below](),
            seen = child.children[0] ?? child
          const { scene, image, frame, settle, place } = await drawn(t, [parent.add(child)], true)
          for (const y of [1, 2]) {
            child.position.y = y
            image()
          }
          for (const x of [1, 7]) {
            parent.position.x = x
            image()
          }
          assert.deepEqual(place(seen), [7, 2])
          if (written) parent.position.x = 20
          scene.remove(parent)
          scene.add(box(5))
          if (imaged) {
            image()
            assert.deepEqual(place(seen), [7, 2], 'as it stood')
          }
          await frame()
          assert.deepEqual(place(seen), [written ? 20 : 7, 2], 'till its replacement draws')
          await settle()
          assert.equal(place(seen), undefined, 'replaced')
        }
      })

test('a mesh replaced as it is written stays with the leaves it composes', async (t) => {
  const leaf = box(2),
    parent = box(1).add(leaf)
  const { scene, image, frame, place } = await drawn(t, [parent], true)
  for (const x of [1, 7]) {
    parent.position.x = x
    image()
  }
  parent.position.x = 20
  scene.remove(parent)
  scene.add(box(5))
  await frame()
  assert.deepEqual(
    [place(parent), place(leaf)],
    [
      [20, 0],
      [20, 0],
    ],
  )
})
