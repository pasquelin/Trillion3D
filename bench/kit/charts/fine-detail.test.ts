// The fine detail chart's own facts (`fine-detail.ts`): what each load lays of the moving fine
// things, up then down; that what moves moves with the world's time and stands on a paused clock;
// that it dresses a world with no pictures and no compiler, and hangs its pictures, one scrolling,
// where a page hands them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { texture } from '../../../packages/sdk-browser/src/materials/live/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import type { ChartWorld } from './chart.ts'
import { dressed, freshPanels, headlessWorld } from './charts.fixture.ts'
import { fineDetail } from './fine-detail.ts'
import { PROPELLER_BLADES_PER_LOAD, LEAVES_PER_LOAD } from './fineDetailFloor.ts'
import { ROLLING_BEADS_PER_LOAD } from './fineDetailGlints.ts'
import { DRIFTING_WIRES_PER_LOAD } from './fineDetailWall.ts'

/** A node of the scene as the test reads it: its name, its placements where it is instanced. */
type Read = { name: string; count?: number; isInstancedMesh?: boolean }

const named = (world: ChartWorld, name: string) => {
  const node = world.scene.children.find((child) => child.name === name)
  assert.ok(node, `${name} stands in the scene`)
  return node as unknown as Read & ReturnType<typeof object.instanced>
}

/** What the scene draws: a node each, an instanced mesh its placements. */
const drawn = (world: ChartWorld) =>
  (world.scene.children as unknown as Read[]).reduce(
    (sum, node) => sum + (node.isInstancedMesh ? node.count! : 1),
    0,
  )

/** What one step of the load adds. */
const PER_LOAD =
  DRIFTING_WIRES_PER_LOAD + ROLLING_BEADS_PER_LOAD + LEAVES_PER_LOAD + PROPELLER_BLADES_PER_LOAD

// Mutant: a lay that lowers no count (`mesh.count = Math.max(mesh.count, count)`), red going down.
test('each load lays its moving fine things, up then down, and the least gives back the start', async (t) => {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, fineDetail)
  controls(fineDetail.controls!, chart.onChange)
  const [least, most, start] = fineDetail.controls!.load as readonly number[]
  const at = (load: number) => {
    pressControl('load', load)
    world.render()
    assert.equal(named(world, 'drifting wires').count, DRIFTING_WIRES_PER_LOAD * load)
    assert.equal(named(world, 'rolling beads').count, ROLLING_BEADS_PER_LOAD * load)
    assert.equal(named(world, 'swaying leaves').count, (LEAVES_PER_LOAD / 2) * load)
    assert.equal(named(world, 'propeller').count, PROPELLER_BLADES_PER_LOAD * load)
    return drawn(world)
  }
  const first = at(start!)
  assert.equal(at(most!) - first, PER_LOAD * (most! - start!), 'the most adds what its steps add')
  const fewest = at(least!)
  assert.equal(first - fewest, PER_LOAD * (start! - least!), 'the least takes them away')
  assert.equal(at(start!), first, 'the start again')
})

/** The first placement of `node`'s matrix, sixteen numbers. */
const firstMatrix = (node: ReturnType<typeof named>) => [
  ...node.getMatrixAt(0, math.matrix4()).elements,
]

// Mutants: `animate` written at time 0 (`write(0, mesh.count, 0)`), red on the fan; the pillar
// placed at the start whatever the time, red on its place.
test('what moves moves with the world’s time and stands on a paused clock', async (t) => {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, fineDetail)
  controls(fineDetail.controls!, chart.onChange)
  pressControl('tour', false)
  world.render()
  const movers = ['fan', 'propeller', 'drifting wires', 'rolling beads', 'swaying leaves']
  const look = () => [
    ...movers.map((name) => firstMatrix(named(world, name))),
    named(world, 'pillar').position.x,
    named(world, 'glass').position.x,
    named(world, 'screen').position.x,
  ]
  const before = look()
  world.render()
  const after = look()
  for (const [k, seen] of before.entries())
    assert.notDeepEqual(after[k], seen, `${[...movers, 'pillar', 'glass', 'screen'][k]} moved`)
  pressControl('pause', true)
  world.render()
  const paused = look()
  world.render()
  world.render()
  assert.deepEqual(look(), paused, 'paused, nothing moves')
})

// Mutant: the pictures hung without asking whether the family is handed, red on a headless world.
test('it dresses with no pictures nor compiler, and hangs its scrolling picture where a page hands them', async (t) => {
  freshPanels(t)
  const bare = await dressed(t, fineDetail)
  controls(fineDetail.controls!, bare.dressed.onChange)
  bare.world.render()
  assert.ok(!bare.world.scene.children.some(({ name }) => name === 'scroll'), 'no picture')
  freshPanels(t)
  const world = await headlessWorld(t)
  const page = fineDetail.dress(world, { geometry, light, material, math, object, texture })
  controls(fineDetail.controls!, page.onChange)
  world.render()
  const scroll = named(world, 'scroll') as unknown as {
    material: { map: { offset: { x: number } } }
  }
  const offset = scroll.material.map.offset.x
  world.render()
  assert.notEqual(scroll.material.map.offset.x, offset, 'the picture scrolls')
})
