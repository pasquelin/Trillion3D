// A page writes the nodes of a model it loaded — moves, turns, scales, hides them — before the
// model joins a world, as an editor applies a saved pose before it places a model: once it joins,
// its rows and its cells stand as the page wrote them, each placement its own
// (`models/placementPose.ts`), the file's graph left as its file put it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { PlacementLink } from '../../placement/compose/gpuCompose.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { Scene } from './scene.ts'
import { placeModel } from './models/loadedModel.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'

/** A partition's cells that keep, per placement, the pose its world hands them of their core
 *  parents (`PartitionCells.pose`, `CellFrame.parentWorld`). */
function cellsTold() {
  type Parent = (node: Object3D) => Float64Array | undefined
  const told: { parent?: Parent }[] = []
  const make = () => {
    const at: { parent?: Parent } = {}
    told.push(at)
    const cells = {
      pose: (_world: unknown, _row: number, parent?: Parent) => void (at.parent = parent),
      show() {},
      placement: make,
    }
    return cells
  }
  return { cells: make(), told }
}

/** A world running on a session stand-in, opened on a box: it keeps each source handed to it
 *  since, and composes the rows linked to a parent where the world says, as the session does
 *  (`PoseComposer.link`): it takes every link, holds each parent's — all of them anew when it is
 *  sent its whole set — and composes them at every world it is sent: `composed(rows, row)`, the
 *  translation and the first scale column's x of what it draws there. */
async function runningWorld() {
  const { session } = sessionStandIn()
  const sources: DrawSource[] = []
  const worlds = new Map<PlacementRows, Map<number, Float64Array>>()
  type Held = { rows: PlacementRows; index: number; local: Float64Array }
  const linked = new Map<object, Held[]>()
  Object.assign(session, {
    growsInPlace: () => true,
    addPlacements: async (source: DrawSource) => void sources.push(source),
    preparePartitions: async () => {},
    followPartitions() {},
    leavePartitions() {},
    composePlacements(
      parent: object,
      world: ArrayLike<number>,
      links: readonly PlacementLink[],
      whole: boolean,
    ) {
      const held: Held[] = whole ? [] : (linked.get(parent) ?? [])
      // A link is read during the call alone: its local is copied.
      for (const { rows, index, local } of links)
        held.push({ rows, index, local: Float64Array.from(local) })
      linked.set(parent, held)
      const at = Float64Array.from(world)
      for (const { rows, index, local } of held) {
        const row = entryOf(worlds, rows, () => new Map<number, Float64Array>())
        row.set(index, multiplyMatrix4(new Float64Array(16), at, local))
      }
      return true
    },
  })
  const open = (async () => session) as unknown as Open
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = runtimeOf(scene, Promise.resolve(), (error) => assert.fail(String(error)), open)
  const change = async (apply: () => void) => {
    apply()
    await runtime.settled()
    runtime.beforeFrame()
    await runtime.settled()
  }
  await change(() => scene.add(object.mesh(geometry.box())))
  const composed = (rows: PlacementRows, row: number) => {
    const world = worlds.get(rows)?.get(row)
    return world && [...world.slice(12, 15), world[0]]
  }
  return { scene, runtime, sources, change, composed }
}

test('a model written before it joins a world joins as written: its rows and its cells, each placement its own', async () => {
  const { scene, runtime, sources, change, composed } = await runningWorld()
  const { cells, told } = cellsTold()
  const { loaded: first, drawn, source } = loadedModel(meshLinks(2), { partitions: [cells] })
  drawn[0].name = 'hull'
  drawn[1].name = 'lamp'
  // A core parent the cells hang their nodes under.
  const district = new Group()
  district.name = 'district'
  source.add(district)
  const second = placeModel(first)
  // Written while neither stands in a world.
  first.getObjectByName('hull')!.position.set(1, 2, 3)
  first.getObjectByName('lamp')!.visible = false
  const moved = first.getObjectByName('district')!
  moved.position.x = 50
  moved.rotation.y = Math.PI / 2
  const hull = second.getObjectByName('hull')!
  hull.position.set(-4, 0, 0)
  hull.scale.setScalar(2)
  second.getObjectByName('district')!.scale.setScalar(0.5)
  await change(() => scene.add(first, second))
  // The next frame links their rows to the session's composition.
  await change(() => {})

  const [hullRows, lampRows] = sources.map(({ rows }) => rows!)
  assert.deepEqual(
    [composed(hullRows, 0), composed(hullRows, 1)],
    [
      [1, 2, 3, 1],
      [-4, 0, 0, 2],
    ],
    'each placement’s hull where the page put it',
  )
  assert.deepEqual([lampRows.live[0], lampRows.live[1]], [0, 1], 'the lamp hidden in the first')
  // Where each placement's cells read the district: its x, and its x axis's x and z.
  const read = told.map(({ parent }) => {
    const m = parent?.(district)
    return m && [m[12], m[0], m[2]].map((value) => Math.round(value * 1e6) / 1e6 + 0)
  })
  assert.deepEqual(
    read,
    [
      [50, 0, -1],
      [0, 0.5, 0],
    ],
    'each placement’s own district',
  )
  assert.deepEqual(
    [drawn[0].position.x, district.position.x, district.scale.x],
    [0, 0, 1],
    'the file’s graph left as its file put it',
  )
  runtime.dispose()
})

test('a model written while out of its world comes back as written', async () => {
  const { scene, runtime, sources, change, composed } = await runningWorld()
  const { loaded: model, drawn } = loadedModel(meshLinks(1))
  drawn[0].name = 'hull'
  await change(() => scene.add(model))
  const hull = model.getObjectByName('hull')!
  await change(() => scene.remove(model))
  hull.position.set(0, 7, 0)
  await change(() => scene.add(model))
  await change(() => {})
  assert.deepEqual(
    composed(sources[0].rows!, 0),
    [0, 7, 0, 1],
    'where the page put it while it was out',
  )
  // Linked again as it came back: a move sends its world alone, the hull at its own under it.
  await change(() => void (model.position.x = 5))
  assert.deepEqual(composed(sources[0].rows!, 0), [5, 7, 0, 1], 'the hull follows its model')
  runtime.dispose()
})
