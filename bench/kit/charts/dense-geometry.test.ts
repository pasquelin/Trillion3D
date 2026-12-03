// The dense geometry's own facts (`dense-geometry.ts`): what each load lays, up then down, made
// once; the turntable that turns on the world's clock and stands on a paused one; its own settings
// told to the world; its contents a pure function of their indices, wound outward, the same lists
// with or without the vertex lists a page hands; and its world dressed with none of them.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { buffer } from '../../../packages/sdk-core/src/world/buffer/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { controls, pressControl } from '../controls.ts'
import type { ChartEngine, ChartWorld } from './chart.ts'
import { dressed, freshPanels, headlessWorld } from './charts.fixture.ts'
import { denseGeometry } from './dense-geometry.ts'
import { BOULDERS_A_LOAD, MOST_LOAD, ROCKS_A_LOAD } from './denseGeometryAvenue.ts'
import { denseGeometryBuilt, type DenseShape } from './denseGeometryMake.ts'
import { denseGeometryFbm, denseGeometrySphereLattice } from './denseGeometryNoise.ts'
import { denseGeometrySphere } from './denseGeometryShapes.ts'

/** The families of a headless world with no vertex lists by hand: a page's five alone. */
const BARE: ChartEngine = { geometry, light, material, math, object }
const WITH_LISTS: ChartEngine = { ...BARE, buffer }

/** What the load laid in `world`: the avenue's distinct contents, its meshes, the boulders drawn,
 *  the small rocks in the scene. */
function laid(world: ChartWorld) {
  const named = (name: string) => world.scene.children.filter((node) => node.name === name)
  const avenue = named('avenue') as unknown as { geometry: DenseShape }[]
  const [boulders] = named('boulders') as unknown as { count: number }[]
  return {
    contents: new Set(avenue.map(({ geometry: shape }) => shape)).size,
    meshes: avenue.length,
    boulders: boulders!.count,
    rocks: named('rock'),
  }
}

/** A headless world dressed by the chart, its settings declared, laid at its least load. */
async function dressedAtLeast(t: TestContext) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, denseGeometry)
  controls(denseGeometry.controls!, chart.onChange)
  pressControl('load', 1)
  return world
}

// Mutants: the variant a stop wears taken modulo the most load, red on the contents at the least;
// the boulders' count left at the capacity, red on the least; a rock made again at each lay, red on
// the first rock kept.
test('each load lays four distinct contents, 8000 boulders and 256 rocks a load, up then down', async (t) => {
  const world = await dressedAtLeast(t)
  const least = laid(world)
  assert.deepEqual(
    { ...least, rocks: least.rocks.length },
    { contents: 4, meshes: 4 * 31, boulders: BOULDERS_A_LOAD, rocks: ROCKS_A_LOAD },
  )
  pressControl('load', MOST_LOAD)
  const most = laid(world)
  assert.deepEqual(
    { ...most, rocks: most.rocks.length },
    {
      contents: 4 * MOST_LOAD,
      meshes: 4 * 31,
      boulders: BOULDERS_A_LOAD * MOST_LOAD,
      rocks: ROCKS_A_LOAD * MOST_LOAD,
    },
  )
  pressControl('load', 1)
  const again = laid(world)
  assert.equal(again.contents, 4, 'down again: the least load’s variants')
  assert.equal(again.boulders, BOULDERS_A_LOAD)
  assert.equal(again.rocks.length, ROCKS_A_LOAD)
  assert.equal(again.rocks[0], least.rocks[0], 'a rock is made once, shown again')
})

// Mutants: `animate` not writing the turn, red on the moved turn; the turn read off a clock that
// runs paused, red on the paused frames.
test('the turntable turns on the world’s clock and stands on a paused one', async (t) => {
  const world = await dressedAtLeast(t)
  const popping = world.scene.children.find(({ name }) => name === 'popping')!
  const knot = popping.children[0]!
  world.render()
  const first = knot.rotation.y
  world.render()
  world.render()
  assert.ok(knot.rotation.y > first, 'it turns')
  pressControl('pause', true)
  world.render()
  const paused = knot.rotation.y
  world.render()
  world.render()
  assert.equal(knot.rotation.y, paused, 'paused, it stands')
})

// Mutants: the view's option written as the mode, red on `screenError`; the threshold written at
// the start, red on the preset's; the freeze not told, red on the frozen cut.
test('the view, the threshold and the frozen cut are told to the world', async (t) => {
  freshPanels(t)
  const preset = (await headlessWorld(t)).pixelError
  const { world, dressed: chart } = await dressed(t, denseGeometry)
  controls(denseGeometry.controls!, chart.onChange)
  assert.equal(world.diagnostic.mode, 'beauty', 'the image as drawn first')
  assert.equal(world.pixelError, preset, 'the preset’s threshold till the slider moves')
  pressControl('view', 'screenError')
  assert.equal(world.diagnostic.mode, 'screen-error')
  pressControl('view', 'lod')
  assert.equal(world.diagnostic.mode, 'lod')
  pressControl('pixelError', 3)
  assert.equal(world.pixelError, 3)
  pressControl('freezeCut', true)
  assert.equal(world.diagnostic.freeze, true)
  pressControl('freezeCut', false)
  assert.equal(world.diagnostic.freeze, false)
})

/** The positions and the normals of `shape`. */
const listsOf = (shape: DenseShape) =>
  ['position', 'normal'].map((name) => shape.getAttribute(name)!.array as Float32Array)

// Mutants: the noise drawn from `Math.random`, red on the second call; the lattice's caps wound
// inward, red on the normals; the strip's spare vertices left at the plane's, red on the positions.
test('a content is a pure function of its indices, wound outward, the same lists without a buffer', () => {
  const field = denseGeometryFbm(7, 4)
  assert.equal(field(0.3, 1.7, -2.2), denseGeometryFbm(7, 4)(0.3, 1.7, -2.2), 'the same each call')
  assert.notEqual(
    field(0.3, 1.7, -2.2),
    denseGeometryFbm(8, 4)(0.3, 1.7, -2.2),
    'a seed of its own',
  )
  const push = { seed: 3, radius: 1, amplitude: 0.1, frequency: 2 }
  for (const engine of [WITH_LISTS, BARE]) {
    const [positions, normals] = listsOf(denseGeometrySphere(engine, push, 24, 12))
    for (let at = 0; at < positions!.length; at += 3) {
      const outward =
        positions![at]! * normals![at]! +
        positions![at + 1]! * normals![at + 1]! +
        positions![at + 2]! * normals![at + 2]!
      // The maker's sphere leaves a pole vertex no triangle names: no normal, no face.
      const named = normals![at] || normals![at + 1] || normals![at + 2]
      assert.ok(!named || outward > 0, `vertex ${at / 3} faces out`)
    }
  }
  const { positions, index } = denseGeometrySphereLattice(16, 8)
  const [made, bare] = [WITH_LISTS, BARE].map((engine) =>
    denseGeometryBuilt(engine, positions.slice(), index),
  )
  const [madeAt] = listsOf(made!),
    [bareAt] = listsOf(bare!)
  assert.deepEqual([...bareAt!.subarray(0, positions.length)], [...madeAt!])
  assert.deepEqual([...bare!.getIndex()!.array], [...index])
})

// Mutant: a content made with `buffer` unguarded, red: a page without vertex lists throws.
test('it dresses at its least load with no vertex lists, pictures nor compiler handed', async (t) => {
  freshPanels(t)
  const world = await headlessWorld(t)
  const chart = denseGeometry.dress(world, BARE)
  controls(denseGeometry.controls!, chart.onChange)
  pressControl('load', 1)
  world.render()
  assert.equal(laid(world).contents, 4)
})
