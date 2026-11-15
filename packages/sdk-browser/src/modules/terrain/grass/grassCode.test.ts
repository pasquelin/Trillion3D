// A terrain's grass in a world (`terrain.grass`, the reference's landscape grass type): grown on the
// components its views' eyes come within 1.3 times a variety's end cull distance of, let go past
// 1.4 times — kept between the two —, grown again where the terrain is written, anew at a new
// `world.foliage.grassDensityScale` unless it scales with none, the same copies in every world
// built alike; its terrain disposed or destroyed takes it with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { minOf } from '../../../../../math/src/sequence/lists.ts'
import type { World } from '../../../session/world/world.ts'
import { registerWorld } from '../../../session/world/session.ts'
import { worldSwitches } from '../../../session/world/switches.ts'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import {
  isModelInstances,
  type ModelInstances,
} from '../../../session/world/models/modelInstances.ts'
import { createTerrain } from '../terrainCode.ts'
import type { TerrainGrassOptions } from './grassOptions.ts'
import { createGrass } from './grassCode.ts'
import { isHelper } from '../../../session/world/helperMark.ts'
import { families } from '../../../session/host/families.ts'

// The terrain's family, as a page that made a terrain holds it: what grows on it reads its state there.
await families.terrain.load()

/**
 * A world of four components of 16 metres along x, painted with its one layer, its camera 1 m
 * above `(8, 8)`, its grass of one variety — 25 copies a 100 m², 64 a component, drawn up to 10 m —
 * grown at each `frame`. Its settings stand behind it when `settings`, the world's grass density.
 */
function meadow(options: Partial<TerrainGrassOptions> = {}, settings = false) {
  const camera = new Camera('perspective', { fov: 50 })
  camera.position.set(8, 1, 8)
  const steps = new Set<() => void>()
  const world = {
    camera,
    canvas: { height: 400 },
    pixelError: 1,
    scene: { add() {} },
    invalidate() {},
    beforeFrame: (step: () => void) => (steps.add(step), () => void steps.delete(step)),
  } as unknown as World
  // The world's own switches — its settings and the families its terrain's frame reads — and a
  // partition of no source, as a world's parts hold them (`worldPartsOf`).
  const switches = worldSwitches({}, () => ({ explorer: null, invalidate() {} }), { last: null })
  if (settings) {
    const parts = { switches, partition: { sources: [] } } as never
    registerWorld(
      world,
      { session: () => null, last: () => null, awaitPages: async () => {}, parts },
      {
        particles: [],
      },
    )
  }
  const land = createTerrain(world, { components: [4, 1], grain: 16, layers: [{ name: 'grass' }] })
  land.writeWeights(0, { x: 0, z: 0, width: 65, depth: 17 }, new Array(65 * 17).fill(1))
  const { loaded } = loadedModel(meshLinks(1))
  const grass = createGrass(world, land, {
    layer: 'grass',
    varieties: [{ model: loaded, density: 25, endCullDistance: 10 }],
    ...options,
  })
  const frame = (x = camera.position.x) => {
    camera.position.x = x
    for (const step of [...steps]) step()
  }
  return { world, land, grass, frame, steps, settings: switches.settings }
}

/** The pieces grown now, each by the x of its square's first metre, its copies' count. */
const pieces = (grass: ReturnType<typeof meadow>['grass']) =>
  (grass.node.children.filter(isModelInstances) as ModelInstances[])
    .map((copies) => {
      const xs = Array.from(
        { length: copies.count },
        (_, k) => copies.instanceMatrix.array[16 * k + 12],
      )
      const first = copies.instanceMatrix.array[12]
      return [16 * Math.floor((xs.length ? minOf(xs) : first) / 16), copies.count] as const
    })
    .sort(([a], [b]) => a - b)

test('grass grows within 1.3 times its end cull distance of an eye, and is let go past 1.4', () => {
  const { grass, frame } = meadow()
  frame()
  // Seen from 1 m above (8, 8): the first component under the eye, the second 8 m away.
  assert.deepEqual(pieces(grass), [
    [0, 64],
    [16, 64],
  ])
  assert.equal(grass.instanceCount, 128)
  assert.equal(grass.growing, false)
  frame(45.6)
  // 13.6 m from the second component: between the bands, it is kept; the first, past them, goes.
  assert.deepEqual(
    pieces(grass).map(([x]) => x),
    [16, 32, 48],
  )
  frame(60)
  assert.deepEqual(
    pieces(grass).map(([x]) => x),
    [32, 48],
  )
  frame(45.6)
  assert.deepEqual(
    pieces(grass).map(([x]) => x),
    [32, 48],
    'come back between the bands, the second is not grown again',
  )
})

test('a copy is a model’s instance of its variety: its cull distances, shadow and a seed of its own', () => {
  const { grass, frame } = meadow({
    varieties: [
      {
        model: loadedModel(meshLinks(1)).loaded,
        density: 25,
        startCullDistance: 4,
        endCullDistance: 10,
        castShadow: false,
      },
    ],
  })
  frame()
  const [first, second] = grass.node.children as ModelInstances[]
  assert.deepEqual(
    [first.instanceStartCullDistance, first.maxDrawDistance, first.castShadow],
    [4, 10, false],
  )
  assert.equal(first.collision, false, 'decoration')
  assert.ok(isHelper(grass.node), 'passed by a pick, as the reference’s grass is not selectable')
  assert.notEqual(first.instancingRandomSeed, second.instancingRandomSeed)
  const again = meadow()
  again.frame()
  const twin = meadow()
  twin.frame()
  assert.deepEqual(
    [...(again.grass.node.children[0] as ModelInstances).instanceMatrix.array],
    [...(twin.grass.node.children[0] as ModelInstances).instanceMatrix.array],
    'the same copies in every world built alike',
  )
})

test('a write over a component grows its grass again', () => {
  const { land, grass, frame } = meadow()
  frame()
  const before = grass.node.children.slice()
  // Unpainted over the first component and the border it shares with the second.
  land.writeWeights(0, { x: 0, z: 0, width: 17, depth: 17 }, new Array(17 * 17).fill(0))
  frame()
  const after = pieces(grass)
  assert.deepEqual(after[0], [0, 0], 'the first draws none')
  assert.equal(after[1][0], 16)
  assert.ok(after[1][1] > 0 && after[1][1] < 64, 'the second fewer by its border')
  assert.deepEqual(grass.node.children, before, 'each written in the copies it had')
  land.writeHeights({ x: 40, z: 0, width: 1, depth: 1 }, [3])
  const kept = grass.node.children.slice()
  frame()
  assert.deepEqual(grass.node.children, kept, 'a write elsewhere grows nothing again')
})

test('the grass follows the world’s grass density unless it scales with none', () => {
  const scaled = meadow({}, true)
  scaled.frame()
  assert.equal(scaled.grass.instanceCount, 128)
  scaled.settings.set('grassDensityScale', 0.25, 'page')
  scaled.frame()
  // A quarter of the density: half the cells a side.
  assert.equal(scaled.grass.instanceCount, 32)
  const fixed = meadow({ enableDensityScaling: false }, true)
  fixed.settings.set('grassDensityScale', 0.25, 'page')
  fixed.frame()
  assert.equal(fixed.grass.instanceCount, 128)
})

test('its terrain disposed or destroyed takes its grass with it; a layer it does not paint is refused', () => {
  const { land, grass, frame, steps } = meadow()
  frame()
  const hooks = steps.size
  land.dispose()
  frame()
  assert.equal(grass.instanceCount, 0)
  assert.ok(!land.children.includes(grass.node), 'its node destroyed')
  assert.deepEqual(
    [hooks, steps.size],
    [3, 0],
    'the terrains’ clock, the terrain’s step and the grass’s gone',
  )
  assert.throws(() => meadow({ layer: 'rock' }), { code: 'INVALID_GRASS' })
  // Destroyed as any node is, a terrain leaves its world as a disposed one: no frame of it, nor of
  // its grass, runs on a node destroyed.
  const destroyed = meadow()
  destroyed.frame()
  assert.ok(destroyed.grass.instanceCount > 0)
  destroyed.land.destroy()
  destroyed.frame()
  assert.deepEqual([destroyed.steps.size, destroyed.grass.instanceCount], [0, 0])
  assert.equal(destroyed.grass.node._alive, false, 'its grass’s node went with it')
  const { world } = meadow()
  for (const ground of [land, {}, null]) {
    const options = { layer: 0, varieties: [] }
    assert.throws(() => createGrass(world, ground as never, options), { code: 'INVALID_GRASS' })
  }
})
