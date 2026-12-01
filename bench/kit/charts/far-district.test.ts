// The far district's own facts (`far-district.ts`): what each load lays, up then down; the size a
// page compiles; the cars moving on the world's clock and standing on a paused one; every part its
// plain box where no vertex list can be written; the views and the view distance written as the
// reader chooses them; and a failed compile leaving the district made by code standing, told once.
import '../../../packages/sdk-browser/src/wasm/sdkWasm.fixture.ts'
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
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BrowserSource } from '../../../packages/sdk-browser/src/compiler/browserCompile.ts'
import { decodingImages } from '../../../packages/sdk-browser/src/scene/host/prepared/decodedImages.fixture.ts'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'

/** The families a page imports, vertex lists built by hand among them. */
const ENGINE: ChartEngine = { geometry, light, material, math, object, buffer }

/** A headless world dressed by the far district with `engine`, its panel declared; `before` told
 *  the world first, before the chart dresses it. */
async function district(
  t: TestContext,
  engine: ChartEngine = ENGINE,
  before?: (world: Awaited<ReturnType<typeof headlessWorld>>) => void,
) {
  freshPanels(t)
  const world = await headlessWorld(t)
  before?.(world)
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
    ...ENGINE,
    prepareInBrowser: async () => Promise.reject(refused),
  })
  const standing = meshesUnder(world.scene).length
  for (let wait = 0; wait < 200 && !warned.length; wait++)
    await new Promise((done) => setTimeout(done, 25))
  assert.equal(warned.length, 1, 'told once')
  assert.match(warned[0]!, /^far-district: .*\(COMPILER_MEMORY\): the memory is spent$/)
  assert.equal(meshesUnder(world.scene).length, standing, 'the district made by code stands whole')
})

/** A compile the page answers with the compiled folder of the repository's test scene
 *  `skinned-figure` (which the unit run compiles first, `scripts/native/scene-caches.ts`): a model
 *  the world loads from its files as it loads the district's, told the source it was handed. */
async function figureCompile(t: TestContext, handed: (source: BrowserSource) => void) {
  const root = fileURLToPath(
    new URL('../../../tests/fixtures/scenes/skinned-figure/cache/', import.meta.url),
  )
  const files = new Map<string, Uint8Array>()
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name)
      files.set(relative(root, path).split('\\').join('/'), new Uint8Array(await readFile(path)))
    }
  // The images decoded to stand-ins, and a page for the addresses read against it.
  decodingImages(t)
  Object.defineProperty(globalThis, 'location', {
    value: new URL(import.meta.url),
    configurable: true,
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  return {
    ...ENGINE,
    prepareInBrowser: (async (source: BrowserSource) => (
      handed(source),
      { files, scope: 'full' }
    )) as unknown as ChartEngine['prepareInBrowser'],
  }
}

type World = Awaited<ReturnType<typeof headlessWorld>>

/** The district made by code: the scene's child holding the most meshes, read before the swap. */
const madeByCode = (world: World) =>
  world.scene.children.reduce((most, child) =>
    meshesUnder(child as Object3D).length > meshesUnder(most as Object3D).length ? child : most,
  ) as Object3D

/** The compiled district once the scene holds it, waited for. */
async function compiledIn(world: World) {
  const loaded = () => world.scene.children.find((child) => child.type === 'LoadedModel')
  for (let wait = 0; wait < 400 && !loaded(); wait++)
    await new Promise((done) => setTimeout(done, 25))
  // The chart's own turn after the load, before any frame.
  await new Promise(setImmediate)
  return loaded() as Object3D
}

/** The districts the scene shows: the one made by code where it stands, the compiled one where it
 *  stands visible. */
const shown = (world: World, code: Object3D, compiled: Object3D) =>
  [
    code.parent === world.scene && 'made by code',
    compiled.parent === world.scene && compiled.visible && 'compiled',
  ].filter(Boolean)

// Mutants: the swap waiting on the pages before the district made by code leaves, red on both shown
// meanwhile; a change of load unheard till then, red on load 3.
test('as the compiled district joins, one district stands in the scene, and a change of load is obeyed', async (t) => {
  const engine = await figureCompile(t, () => {})
  // A wait for the pages that never ends: a swap that waits on it shows both meanwhile.
  const world = await district(t, engine, (world) =>
    t.mock.method(world, 'awaitPages', () => new Promise(() => {})),
  )
  const code = madeByCode(world)
  const compiled = await compiledIn(world)
  assert.ok(compiled, 'the compiled district loaded')
  assert.deepEqual(shown(world, code, compiled), ['compiled'], 'handed over at once, alone')
  pressControl('load', 3)
  assert.deepEqual(shown(world, code, compiled), ['made by code'], 'another load: made by code')
  pressControl('load', 2)
  assert.deepEqual(shown(world, code, compiled), ['compiled'], 'its load again: compiled')
})

// Mutant: the load read once the export settled, red: a load laid while the district was written
// pairs the compiled world with a load its bytes are not of.
test('the compiled district is paired with the load its export read, written again where one was laid meanwhile', async (t) => {
  const handed: Uint8Array[] = [],
    written: Uint8Array[] = []
  const engine = await figureCompile(t, (source) => handed.push(source.files.get(source.main)!))
  const world = await district(t, engine, (world) => {
    const exportGlb = world.scene.exportGlb.bind(world.scene)
    t.mock.method(world.scene, 'exportGlb', async (...args: Parameters<typeof exportGlb>) => {
      const out = await exportGlb(...args)
      written.push(out.glb)
      // A load laid as the first export settles: its bytes are of load 2, the scene of load 1.
      if (written.length === 1) pressControl('load', 1)
      return out
    })
  })
  const code = madeByCode(world)
  const compiled = await compiledIn(world)
  assert.equal(written.length, 2, 'written again at the load laid meanwhile')
  assert.equal(handed[0], written[1], 'the compile handed the bytes of load 1')
  assert.deepEqual(shown(world, code, compiled), ['compiled'], 'shown at load 1, the one read')
  pressControl('load', 2)
  assert.deepEqual(shown(world, code, compiled), ['made by code'], 'load 2: made by code')
})

// Mutant: the compiled district hidden in place where it leaves, red: the engine hands over a
// removal and an addition made in one frame, never a node hidden, so a hole or both would be drawn.
test('every change of load is the engine’s hand-over: the leaving district taken out as the other joins', async (t) => {
  const engine = await figureCompile(t, () => {})
  const world = await district(t, engine)
  const code = madeByCode(world)
  const compiled = await compiledIn(world)
  const inScene = () =>
    [code, compiled]
      .filter((each) => each.parent === world.scene)
      .map((each) => (each === code ? 'made by code' : 'compiled'))
  for (const [load, standing] of [
    [3, 'made by code'],
    [2, 'compiled'],
    [3, 'made by code'],
    [2, 'compiled'],
  ] as const) {
    pressControl('load', load)
    assert.deepEqual(inScene(), [standing], `load ${load}`)
    assert.equal(compiled.visible, true, 'never hidden in place')
    world.render()
  }
})

// Mutant: every lay counted, red: a lay of the same load while the district is written starts a
// whole export again, as a bench sweeping its loads would.
test('a lay of the same load while the district is written keeps what was written', async (t) => {
  const written: Uint8Array[] = []
  const engine = await figureCompile(t, () => {})
  const world = await district(t, engine, (world) => {
    const exportGlb = world.scene.exportGlb.bind(world.scene)
    t.mock.method(world.scene, 'exportGlb', async (...args: Parameters<typeof exportGlb>) => {
      const out = await exportGlb(...args)
      written.push(out.glb)
      if (written.length === 1) pressControl('load', 2)
      return out
    })
  })
  assert.ok(await compiledIn(world), 'the compiled district loaded')
  assert.equal(written.length, 1, 'written once')
})

// Mutant: the source kept beside the swap, red: tens of megabytes held for the page's life.
test('nothing of the source is held once the compile settled', async (t) => {
  let source: WeakRef<Uint8Array> | undefined
  const engine = await figureCompile(
    t,
    ({ files, main }) => (source = new WeakRef(files.get(main)!)),
  )
  const world = await district(t, engine)
  assert.ok(await compiledIn(world), 'the compiled district loaded')
  assert.ok(source, 'the compile was handed its source')
  assert.ok(await collectUntil(() => source!.deref() === undefined, 30, 10), 'the source let go')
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
