// The far district compiled in the page (`farDistrictCompile.ts`): a refused compile leaving the
// district made by code standing, told once; the compile handed the HLOD of three levels and the
// cells' grid; the compiled district handed over by the engine at every change of load, paired with
// the load its export read, written once while the load stands; and nothing of its source held.
import '../../../packages/sdk-browser/src/wasm/sdkWasm.fixture.ts'
import { setTimeout as pause } from 'node:timers/promises'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { pressControl } from '../controls.ts'
import { FAR_DISTRICT_GRID, FAR_DISTRICT_HLOD } from './farDistrictCompile.ts'
import { CELL } from './farDistrictStreet.ts'
import {
  compiledIn,
  district,
  figureCompile,
  madeByCode,
  meshesUnder,
  shown,
} from './farDistrict.fixture.ts'
import { ENGINE } from './charts.fixture.ts'
import { warningsAbout } from '../../../tests/kit/assert/warnings.ts'
import { stepUntil } from '../../../tests/kit/turns.ts'

// Mutants: a refusal thrown out of the compile, red on the warning; the district made by code taken
// out before the compiled world is drawn, red on the scene.
test('a compile refused leaves the district made by code standing, told once with its code', async (t) => {
  const warned = warningsAbout(t)
  const refused = Object.assign(new Error('the memory is spent'), { code: 'COMPILER_MEMORY' })
  const world = await district(t, {
    ...ENGINE,
    prepareInBrowser: async () => Promise.reject(refused),
  })
  const standing = meshesUnder(world.scene).length
  await stepUntil(() => warned().length, 200, pause, 25)
  assert.equal(warned().length, 1, 'told once')
  assert.match(warned()[0]!, /^far-district: .*\(COMPILER_MEMORY\): the memory is spent$/)
  assert.equal(meshesUnder(world.scene).length, standing, 'the district made by code stands whole')
})

// Mutants: a level dropped or its top streamed, red on the layers; the grid not the cells' own, red
// on its size — what the chart promises the compiled district holds.
test('the compile is handed the HLOD of three levels, its top always loaded, and the cells’ own grid', async (t) => {
  const handed: unknown[] = []
  const engine = await figureCompile(t, () => {})
  const world = await district(t, {
    ...engine,
    prepareInBrowser: (async (source: never, options: unknown) => (
      handed.push(options),
      engine.prepareInBrowser!(source, options as never)
    )) as never,
  })
  assert.ok(await compiledIn(world), 'the compiled district loaded')
  const options = handed[0] as { hlod: unknown; partitionGrid: unknown; scope: string }
  assert.equal(options.hlod, FAR_DISTRICT_HLOD)
  assert.equal(options.partitionGrid, FAR_DISTRICT_GRID)
  assert.equal(options.scope, 'full')
  const layers = FAR_DISTRICT_HLOD.layers
  assert.deepEqual(
    layers.map(({ name }) => name),
    ['hlod0', 'hlod1', 'hlod2'],
  )
  assert.equal(layers[2]!.spatiallyLoaded, false, 'the skyline never leaves the view')
  assert.deepEqual(FAR_DISTRICT_GRID, { cellSize: CELL, loadingRange: 2 * CELL })
})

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

/** A `district` hook keeping each export of the scene in `written`, `load` laid as the first one
 *  settles. */
function layAtFirstExport(t: TestContext, written: Uint8Array[], load: number) {
  return (world: Parameters<NonNullable<Parameters<typeof district>[2]>>[0]) => {
    const exportGlb = world.scene.exportGlb.bind(world.scene)
    t.mock.method(world.scene, 'exportGlb', async (...args: Parameters<typeof exportGlb>) => {
      const out = await exportGlb(...args)
      written.push(out.glb)
      if (written.length === 1) pressControl('load', load)
      return out
    })
  }
}

// Mutant: the load read once the export settled, red: a load laid while the district was written
// pairs the compiled world with a load its bytes are not of.
test('the compiled district is paired with the load its export read, written again where one was laid meanwhile', async (t) => {
  const handed: Uint8Array[] = [],
    written: Uint8Array[] = []
  const engine = await figureCompile(t, (source) => handed.push(source.files.get(source.main)!))
  // A load laid as the first export settles: its bytes are of load 2, the scene of load 1.
  const world = await district(t, engine, layAtFirstExport(t, written, 1))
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
  const world = await district(t, engine, layAtFirstExport(t, written, 2))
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
