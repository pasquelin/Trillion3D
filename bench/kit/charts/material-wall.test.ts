// The material wall's own facts (`material-wall.ts`): what each load lays — a material of its own
// for every cell of every bay of every section, up then down —, the key light that travels on the
// world's clock and stands on a paused one, the furnace kept from every lamp, and the wall dressed
// without the pictures made by code and with them.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { dressed, freshPanels, headlessWorld } from './charts.fixture.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { texture } from '../../../packages/sdk-browser/src/materials/live/index.ts'
import type { ChartWorld } from './chart.ts'
import { MATERIAL_WALL_STATIONS, materialWall, materialWallKeyAt } from './material-wall.ts'
import { cutsOf, stillLampsThatMove, tourThroughSolids } from './tourSolids.fixture.ts'
import { transmitsOf } from '../../../packages/sdk-core/src/scene/light/fields.ts'
import { lampRecord } from '../../../packages/sdk-core/src/world/light/lightRecord.ts'
import type { Light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { MATERIAL_WALL_BAYS } from './materialWallLay.ts'

/** The materials shared by every section and the studio: the board, the card and its stripes, the
 *  ledge, the furnace's walls, the floor and the back wall. */
const SHARED = 7

type Node = ChartWorld['scene']['children'][number]
/** Each mesh standing in `world`'s scene, under its sections too. */
function meshes(world: ChartWorld) {
  const found: Node[] = []
  world.scene.traverse((node: Node) => {
    if ('material' in node && node.material) found.push(node)
  })
  return found
}
const materialsOf = (world: ChartWorld) =>
  new Set(meshes(world).map((node) => (node as unknown as { material: unknown }).material))

/** The wall dressed in a headless world, its panel told, the clock run three images. */
async function wall(t: TestContext) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, materialWall)
  controls(materialWall.controls!, chart.onChange)
  for (let tick = 0; tick < 3; tick++) world.render()
  return world
}

// Mutants: a section's cells sharing one material, red on the count; a lower load leaving its cells
// in the scene, red on the way down; the grid's side not growing with the load, red at 4.
test('each load lays a material of its own a cell, up then down', async (t) => {
  const world = await wall(t)
  const bays = MATERIAL_WALL_BAYS.length
  const expect = (side: number, sections: number) => SHARED + bays * side * side * sections
  assert.equal(materialsOf(world).size, expect(6, 1), 'the page opens at a grid of 6 by 6')
  for (const [load, side, sections] of [
    [1, 3, 1],
    [7, 9, 1],
    [12, 9, 6],
    [9, 9, 3],
    [2, 4, 1],
  ] as const) {
    pressControl('load', load)
    world.render()
    assert.equal(materialsOf(world).size, expect(side, sections), `load ${load}`)
  }
})

/** The studio's key light: the one directional light of the scene. */
const keyOf = (world: ChartWorld) =>
  world.scene.children.find((node) => (node as { kind?: string }).kind === 'directional')!

// Mutants: the key light left where it was made, red on the move; the light written from a state
// carried between frames, red on the place it stands at; the pause ignored, red on the stand.
test('the key light travels on the world’s clock and stands on a paused one', async (t) => {
  const world = await wall(t)
  const key = keyOf(world)
  const place = () => [key.position.x, key.position.y, key.position.z]
  let now = NaN
  world.beforeFrame(({ time }) => void (now = time))
  const before = place()
  for (let tick = 0; tick < 24; tick++) world.render()
  const after = place()
  assert.notDeepEqual(after, before, 'it travels')
  assert.deepEqual(after, materialWallKeyAt(now), 'where its time puts it')
  pressControl('pause', true)
  world.render()
  const paused = place()
  for (let tick = 0; tick < 6; tick++) world.render()
  assert.deepEqual(place(), paused, 'paused, it stands')
})

// Mutant: the furnace's spheres or its walls left in the studio's channel, red: a lamp would light
// what must be lit by the walls' glow alone.
test('no lamp of the studio reaches the furnace', async (t) => {
  const world = await wall(t)
  const white = meshes(world).filter((node) => {
    const { lightGroups } = node as unknown as { lightGroups: { channel0: boolean } }
    return !lightGroups.channel0
  })
  // The box, and a grid of 6 by 6 spheres.
  assert.equal(white.length, 1 + 36)
})

// Mutant: the textured shelf reading `texture` unguarded, red without it; its maps never worn, red
// with it.
test('the wall dresses without the pictures made by code and wears them where handed', async (t) => {
  freshPanels(t)
  const world = await headlessWorld(t)
  const chart = materialWall.dress(world, { geometry, light, material, math, object, texture })
  controls(materialWall.controls!, chart.onChange)
  world.render()
  const worn = (field: string) =>
    [...materialsOf(world)].filter((m) => (m as Record<string, unknown>)[field]).length
  // A grid of 36: twelve spheres of each of the three maps, eighteen sheets cut by their alpha.
  assert.equal(worn('normalMap'), 12)
  assert.equal(worn('roughnessMap'), 12)
  assert.equal(worn('alphaTest'), 18)
})

/** The world's box of `node`'s shape: its least and greatest x, y and z. */
function boxOf(node: Node) {
  const { geometry, matrixWorld } = node as unknown as {
    geometry: {
      computeBoundingBox(): { min: { toArray(): number[] }; max: { toArray(): number[] } }
    }
    matrixWorld: Parameters<ReturnType<typeof math.vector3>['applyMatrix4']>[0]
  }
  const { min, max } = geometry.computeBoundingBox()
  const [lo, hi] = [min.toArray(), max.toArray()]
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) =>
    math
      .vector3(c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2])
      .applyMatrix4(matrixWorld)
      .toArray(),
  )
  return [0, 1, 2].map((i) => [
    Math.min(...corners.map((p) => p[i]!)),
    Math.max(...corners.map((p) => p[i]!)),
  ]) as [number, number][]
}

// Mutant: the cuts set as they stood but one, or a cut added on the way out, red.
test('the tour cuts into the furnace and out of it, and nowhere else', async (t) => {
  const world = await wall(t)
  world.scene.updateMatrixWorld(true)
  // The furnace's box: the one node of its channel that is not one of its spheres, the largest.
  const [furnace] = meshes(world)
    .filter(
      (node) => !(node as unknown as { lightGroups: { channel0: boolean } }).lightGroups.channel0,
    )
    .map(boxOf)
    .sort((a, b) => b[0][1] - b[0][0] - (a[0][1] - a[0][0]))
  const stations = MATERIAL_WALL_STATIONS
  const inside = stations.findIndex(({ eye }) =>
    eye.every((v, i) => v > furnace![i]![0] && v < furnace![i]![1]),
  )
  assert.ok(inside > 0, 'a station inside the furnace')
  assert.deepEqual(cutsOf(stations), [inside - 1, inside])
})

// Mutant: the stations as they stood, gliding from shelf 10 through the furnace's box: red, named.
test('no glide of the tour carries the eye into a solid, at the least load and the greatest', async (t) => {
  assert.deepEqual(await tourThroughSolids(t, materialWall, MATERIAL_WALL_STATIONS), [])
})

// Mutant: the key light left `stationary`, red, named.
test('every lamp the studio moves is movable', async (t) => {
  assert.deepEqual(await stillLampsThatMove(t, materialWall), [])
})

// Mutant: the board and the card where they stood, 32.5 cm and 32 cm behind the cells: the least
// load's spheres, 33.6 cm round, through them, red.
test('every cell stands clear of the board or card behind it, at every load', async (t) => {
  const world = await wall(t)
  for (let load = 1; load <= 12; load++) {
    pressControl('load', load)
    world.render()
    world.scene.updateMatrixWorld(true)
    const boxes = meshes(world).map(boxOf)
    // What stands wholly behind the cells' plane, and what stands on it.
    const behind = boxes.filter(([, , z]) => z[1] < 0)
    const cells = boxes.filter(([, , z]) => z[0] < 0 && z[1] > 0)
    let least = Infinity
    for (const cell of cells)
      for (const back of behind) {
        const over = [0, 1].every((i) => cell[i]![0] < back[i]![1] && cell[i]![1] > back[i]![0])
        if (over) least = Math.min(least, cell[2][0] - back[2][1])
      }
    assert.ok(
      least > 0,
      `load ${load}: a cell ${(-least * 100).toFixed(1)} cm into what is behind it`,
    )
  }
})

// Mutant: the engine's transmission held to a movable light while the lamps stay `stationary`, as
// they stood, red: no lamp behind an open bay shines through its matter.
test('every lamp behind an open bay shines through its matter, at the least load and the greatest', async (t) => {
  const world = await wall(t)
  for (const load of [1, 12]) {
    pressControl('load', load)
    world.render()
    world.scene.updateMatrixWorld(true)
    // The lamps behind the bays: the local lights in the wall's sections, under a group.
    const behind: Light[] = []
    world.scene.traverse((node: Node) => {
      const lamp = node as unknown as Light & { isLight?: boolean; parent?: unknown }
      if (lamp.isLight && lamp.parent !== world.scene) behind.push(lamp)
    })
    const bays = MATERIAL_WALL_BAYS.filter(({ back }) => back === 'open').length
    assert.equal(
      behind.length,
      bays * (load > 6 ? load - 6 : 1),
      `load ${load}: a lamp an open bay`,
    )
    for (const [k, lamp] of behind.entries()) {
      const record = lampRecord(lamp, `behind-${k}`, () => 9)!
      assert.ok(transmitsOf(record), `load ${load}: lamp ${k} shines through nothing`)
    }
  }
})
