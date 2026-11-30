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
import { avenueVariants, CROWD, MOST_LOAD, rockMeshes } from './denseGeometryAvenue.ts'
import { denseGeometryBuilt, type DenseShape } from './denseGeometryMake.ts'
import { denseGeometryFbm, denseGeometrySphereLattice } from './denseGeometryNoise.ts'
import { denseGeometrySphere } from './denseGeometryShapes.ts'

/** The families of a headless world with no vertex lists by hand: a page's five alone. */
const BARE: ChartEngine = { geometry, light, material, math, object }
const WITH_LISTS: ChartEngine = { ...BARE, buffer }

/** What the load laid in `world`: the avenue's distinct contents and its meshes, the crowd's
 *  placements, the small rocks in the scene. */
function laid(world: ChartWorld) {
  const named = (name: string) => world.scene.children.filter((node) => node.name === name)
  const avenue = named('avenue') as unknown as { geometry: DenseShape }[]
  const [crowd] = named('boulders') as unknown as { count: number }[]
  return {
    contents: new Set(avenue.map(({ geometry: shape }) => shape)).size,
    meshes: avenue.length,
    crowd: crowd!.count,
    rocks: named('rock'),
  }
}

/** What `world` weighs, by the walk of the mission's weigh script: every node holding a geometry,
 *  its triangles its index's count over three; the distinct geometries, their triangles in all
 *  and the most of one; the triangles placed, each node's times its instances. */
function weigh(world: ChartWorld) {
  const seen = new Map<unknown, number>()
  let placed = 0
  world.scene.traverse((node) => {
    const { geometry: shape, count } = node as unknown as { geometry?: DenseShape; count?: number }
    if (!shape) return
    const triangles = (shape.getIndex()?.count ?? shape.getAttribute('position')!.count) / 3
    seen.set(shape, triangles)
    placed += triangles * (count ?? 1)
  })
  const each = [...seen.values()]
  const sum = each.reduce((a, b) => a + b, 0)
  return { geometries: seen.size, triangles: sum, largest: Math.max(...each), placed }
}

/** A headless world dressed by the chart, its settings declared — laid at its least load, which
 *  the page opens at —, and the milliseconds that first lay took. */
async function dressedAtLeast(t: TestContext) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, denseGeometry)
  const start = performance.now()
  controls(denseGeometry.controls!, chart.onChange)
  return { world, ms: performance.now() - start }
}

const M = 1e6

// Mutants: a finer variant at the least load, red on its largest content; the crowd's count left
// at its capacity, red on the placed triangles; every rock its own content, red on the geometries.
test('the least load, which the page opens at, is light', async (t) => {
  assert.equal((denseGeometry.controls!.load as readonly number[])[2], 1, 'opens at the least')
  const { world, ms } = await dressedAtLeast(t)
  const { rocks, ...avenue } = laid(world)
  assert.deepEqual(avenue, { contents: 2, meshes: 2 * 31, crowd: CROWD[0] })
  assert.equal(rocks.length, rockMeshes(1))
  const { geometries, triangles, largest, placed } = weigh(world)
  assert.ok(ms < 400, `laid in ${ms | 0} ms`)
  assert.ok(geometries <= 40, `${geometries} geometries`)
  assert.ok(triangles <= 1.2 * M, `${triangles} distinct triangles`)
  assert.ok(largest <= 150_000, `a content of ${largest} triangles`)
  assert.ok(placed <= 80 * M, `${placed} triangles placed`)
})

// Mutants: the crowd grown by a placement a step, red on the doubling; the rows all there from the
// least, red on the growth of the contents; a rock made again at each lay, red on the rock kept.
test('each step about doubles what is placed, up to more than a frame and less than a tab', async (t) => {
  const { world } = await dressedAtLeast(t)
  const steps = [weigh(world)]
  const firstRock = laid(world).rocks[0]
  for (let load = 2; load <= MOST_LOAD; load++) {
    const start = performance.now()
    pressControl('load', load)
    assert.ok(performance.now() - start < 4000, `load ${load} laid under 4 s`)
    const step = weigh(world),
      before = steps[steps.length - 1]!
    steps.push(step)
    const grown = step.placed / before.placed
    assert.ok(grown > 1.5 && grown < 2.8, `load ${load}: placed ×${grown.toFixed(2)}`)
    assert.ok(step.geometries > before.geometries, `load ${load}: more contents`)
  }
  const most = steps[steps.length - 1]!
  assert.ok(most.geometries <= 160, `${most.geometries} geometries at the most`)
  assert.ok(most.triangles <= 6 * M, `${most.triangles} distinct triangles at the most`)
  assert.ok(most.placed <= 3000 * M, `${most.placed} placed at the most`)
  const { rocks, ...avenue } = laid(world)
  assert.deepEqual(avenue, {
    contents: 4 * avenueVariants(MOST_LOAD),
    meshes: 4 * 31,
    crowd: CROWD[MOST_LOAD - 1],
  })
  assert.equal(rocks.length, rockMeshes(MOST_LOAD))
  pressControl('load', 1)
  assert.deepEqual(weigh(world).placed, steps[0]!.placed, 'down again: the least load')
  assert.equal(laid(world).rocks[0], firstRock, 'a rock is made once, shown again')
})

// Mutants: `animate` not writing the turn, red on the moved turn; the turn read off a clock that
// runs paused, red on the paused frames.
test('the turntable turns on the world’s clock and stands on a paused one', async (t) => {
  const { world } = await dressedAtLeast(t)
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
  world.render()
  assert.equal(laid(world).contents, 2)
})
