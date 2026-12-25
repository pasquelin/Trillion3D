// A parent written, then taken out of the scene with what hangs from it (#1799): its rows go with it,
// and nothing below it is drawn again as its composition is let go.
//
// Mutant: `writeSubtree` (`poses/poses.ts`) writes the models below a dropped parent out of the
// scene, red: 14, every model and copy under an instanced mesh, and under a group one hung in the
// turn it leaves.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import '../../wasm/sdkWasm.fixture.ts'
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
  const rowsOf = (node: Object3D) => {
    if ((node as Mesh).isMesh) {
      const seat = contents.seats.get(node as Mesh)
      return seat ? [held.row(seat.batch.rows!, seat.row)] : []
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
