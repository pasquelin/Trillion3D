// The far district's own facts (`far-district.ts`): what each load lays, up then down; the size a
// page compiles; the cars moving on the world's clock and standing on a paused one; every part its
// plain box where no vertex list can be written; the views and the view distance written as the
// reader chooses them; and a failed compile leaving the district made by code standing, told once.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { buffer } from '../../../packages/sdk-core/src/world/buffer/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { controls, pressControl } from '../controls.ts'
import type { ChartEngine } from './chart.ts'
import { freshPanels, headlessWorld } from './charts.fixture.ts'
import { farDistrict } from './far-district.ts'
import { ALONG, colourOf, MOST_ROWS } from './farDistrictCells.ts'

/** A headless world dressed by the far district with `engine`, its panel declared. */
async function district(
  t: TestContext,
  engine: ChartEngine = { geometry, light, material, math, object, buffer },
) {
  freshPanels(t)
  const world = await headlessWorld(t)
  const chart = farDistrict.dress(world, engine)
  controls(farDistrict.controls!, chart.onChange)
  return world
}

/** Every mesh under `node`, itself included. */
function meshesUnder(node: Object3D): Object3D[] {
  const own = 'geometry' in node && node.geometry ? [node] : []
  return [...own, ...node.children.flatMap((child) => meshesUnder(child as Object3D))]
}

/** The triangles of the meshes under `node`, each mesh counted where it stands. */
const trianglesUnder = (node: Object3D) =>
  meshesUnder(node).reduce((sum, mesh) => {
    const shape = (mesh as unknown as { geometry: { getIndex(): { count: number } | null } })
      .geometry
    return sum + (shape.getIndex()?.count ?? 0) / 3
  }, 0)

/** The meshes a load lays: the ends' 28, the cars' 28, and per cell its ground's 6, its house's 3
 *  and its flats' tiers (3, 5, 7, 9 meshes), 6 more on each street cell, 9 in the special ones. */
const FLATS_BY_TIERS = [3, 5, 7, 9] as const
const meshesAt = (load: number) =>
  28 + 28 + 28 * load * (9 + FLATS_BY_TIERS[Math.min(load, 4) - 1]!) + 28 * 6 + 9

// Mutants: a cell kept in the root when the rows go down, red on the way down; the tiers taken from
// the rows unbounded, red at the most load.
test('each load lays its rows of cells and tiers of relief, the same up as down', async (t) => {
  const world = await district(t)
  const counts = (loads: number[]) =>
    loads.map((load) => (pressControl('load', load), meshesUnder(world.scene).length))
  const up = counts([1, 2, 3, 4, 5, 6]),
    down = counts([5, 4, 3, 2, 1])
  assert.deepEqual(up, [1, 2, 3, 4, 5, 6].map(meshesAt))
  assert.deepEqual(down, up.slice(0, 5).reverse(), 'laid down as it was laid up')
})

// Mutant: a fourth tier of relief at the page's load, red on the size.
test('the load a page opens at holds near a million triangles, the size the page compiles', async (t) => {
  const world = await district(t)
  pressControl('load', 2)
  const triangles = trianglesUnder(world.scene)
  assert.ok(triangles > 600_000 && triangles < 1_100_000, `${triangles} triangles`)
})

/** Where each car stands, along the street. */
const carsAt = (world: Awaited<ReturnType<typeof district>>) =>
  meshesUnder(world.scene)
    .filter((mesh) => mesh.children.length === 6)
    .map((body) => body.position.x)

// Mutants: the cars driven by a counter of frames, red on a paused clock; the cars not driven, red
// on the moving one.
test('the cars drive on the world’s clock and stand on a paused one', async (t) => {
  const world = await district(t)
  world.render()
  const first = carsAt(world)
  assert.equal(first.length, 4, 'four cars')
  for (let tick = 0; tick < 6; tick++) world.render()
  const moved = carsAt(world)
  assert.ok(
    moved.every((x, k) => x !== first[k]),
    'every car moved',
  )
  pressControl('pause', true)
  world.render()
  const paused = carsAt(world)
  for (let tick = 0; tick < 6; tick++) world.render()
  assert.deepEqual(carsAt(world), paused, 'paused, they stand')
})

// Mutant: the vertex lists written whatever the engine hands, red where it hands none.
test('without vertex lists every part is the plain box of its bounds, and the district stands', async (t) => {
  const world = await district(t, { geometry, light, material, math, object })
  pressControl('load', 1)
  const meshes = meshesUnder(world.scene)
  assert.equal(meshes.length, meshesAt(1))
  assert.equal(trianglesUnder(world.scene), meshes.length * 12, 'twelve triangles each')
})

// Mutants: the views mapped to the wrong mode, red on `lod`; the view distance written at the
// start, red on the preset's screen error.
test('the view and the view distance are written as the reader chooses them', async (t) => {
  const world = await district(t)
  const preset = world.pixelError
  assert.equal(world.diagnostic.mode, 'beauty', 'the image as drawn')
  assert.equal(world.pixelError, preset, 'the preset’s screen error till the slider moves')
  pressControl('view', 'lod')
  assert.equal(world.diagnostic.mode, 'lod')
  pressControl('view', 'screenError')
  assert.equal(world.diagnostic.mode, 'screen-error')
  pressControl('viewDistance', 0.5)
  assert.equal(world.pixelError, 2, 'the cut coarser at half the distance')
  assert.equal(world.worldStreaming.worldStreamingRangeScale, 0.5, 'the grids’ ranges halved')
})

// Mutants: a refusal thrown out of the compile, red on the warning; the district made by code taken
// out before the compiled world is drawn, red on the scene.
test('a compile refused leaves the district made by code standing, told once with its code', async (t) => {
  const warned: string[] = []
  t.mock.method(console, 'warn', (line: string) => warned.push(line))
  const refused = Object.assign(new Error('the memory is spent'), { code: 'COMPILER_MEMORY' })
  const world = await district(t, {
    ...{ geometry, light, material, math, object, buffer },
    prepareInBrowser: async () => Promise.reject(refused),
    serveFiles: () => 'http://localhost/served-in-memory/1/',
  })
  const standing = meshesUnder(world.scene).length
  for (let wait = 0; wait < 200 && !warned.length; wait++)
    await new Promise((done) => setTimeout(done, 25))
  assert.equal(warned.length, 1, 'told once')
  assert.match(warned[0]!, /^far-district: .*\(COMPILER_MEMORY\): the memory is spent$/)
  assert.equal(meshesUnder(world.scene).length, standing, 'the district made by code stands whole')
})

// Mutant: the steps five and seven, which sum to twelve, red on the cells corner to corner.
test('no two cells that touch, by a side or by a corner, wear the same colour', () => {
  // The greatest load lays every row on each side, `-MOST_ROWS` to `MOST_ROWS - 1`, the street
  // between `-1` and `0`.
  for (let i = -MOST_ROWS; i < MOST_ROWS; i++)
    for (let j = 0; j < ALONG; j++)
      for (const [di, dj] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [1, -1],
      ] as const) {
        const [ni, nj] = [i + di, j + dj]
        if (ni >= MOST_ROWS || nj < 0 || nj >= ALONG) continue
        assert.notEqual(colourOf(i, j), colourOf(ni, nj), `${i},${j} and ${ni},${nj}`)
      }
})
