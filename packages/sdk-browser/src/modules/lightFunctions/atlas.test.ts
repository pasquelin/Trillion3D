// The light function atlas on the tests' device, in the frame's order — the image's clocks taken,
// the atlas encoded, the image's time stamped once drawn (`clockedView`), the next
// hold asking (`lightFunctionsWaiting`): a slot whose graph reads the world's time draws the view
// again while that time moves, neither while its world is paused nor while a reference stands it;
// a paused world's slot is not drawn again. Its redraws for the time are no new content
// (`drawnAnew`): what caches the slot's light settles again for a slot drawn anew alone.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { WORLD_TIME, newGraphClocks } from '../../materials/graph/clocks.ts'
import { clockedView } from '../../materials/graph/clocks.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createLightFunctionAtlas } from './atlas.ts'
import { lightFunctionsWaiting } from './frame.ts'
import type { LightFunctionMaps } from '../../lighting/lightFunction/maps.ts'
import type { AtlasShape, LightFunctionPlan } from './plan.ts'

/** One slot of 8 texels, the atlas's whole side. */
const AT: AtlasShape = { edge: 1, slot: 8, side: 8 }
/** A colour atlas that holds every texture, read at every detail. */
const MAPS: LightFunctionMaps = { slotOf: () => 0, warm: () => true, entries: () => [] }
/** The compiles of the pipelines asked land. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 20))

test('a slot whose graph reads the world’s time draws the view again while it moves, neither paused nor while a reference stands it', async () => {
  const graph = material.graph('lightFunction')
  graph.output('emissive', graph.multiply(graph.constant(1, 1, 1), graph.time()))
  const pulse = material.lightFunction({ graph })
  const flat = material.graph('lightFunction')
  flat.output('emissive', flat.constant(1, 1, 1))
  const still = material.lightFunction({ graph: flat })
  /** A plan of one slot, worn by `worn`. */
  const planOf = (worn: typeof pulse) =>
    ({
      slots: [{ material: worn, cell: 0, x: 0, y: 0 }],
      entryOf: [1],
      table: new Float32Array(AT.side * 4),
      rows: 1,
      skipped: 0,
      version: 0,
    }) as LightFunctionPlan
  const { device } = fakeDevice()
  const clocks = newGraphClocks()
  const atlas = createLightFunctionAtlas(device, clocks)
  const rt = { context: {}, run: {}, lights: { lightFunction: { active: true, atlas } } }
  const view = clockedView(rt, clocks)
  const live = rt as unknown as WebgpuPagesRuntime
  const asked = () => lightFunctionsWaiting(live)
  /** One image of the view, its one slot worn by `worn`. */
  const image = (worn = pulse) =>
    view.image(() =>
      atlas.encode(device.createCommandEncoder(), planOf(worn), AT, 'colour', MAPS, live),
    )
  atlas.ask(pulse, AT, 'colour')
  atlas.ask(still, AT, 'colour')
  await landed()
  const changes = atlas.changes
  image()
  assert.ok(atlas.changes > changes, 'the slot is drawn')
  assert.equal(atlas.drawnAnew, 1, 'drawn anew: new content')
  assert.deepEqual(
    [atlas.waiting, atlas.animated],
    [false, WORLD_TIME],
    'ready, on the world’s time',
  )
  assert.equal(asked(), false, 'the time stood since the image')
  view.step()
  assert.equal(asked(), true, 'the time moved: the view is drawn again')
  let drawn = atlas.changes
  image()
  assert.ok(atlas.changes > drawn, 'its slot drawn again at the time that moved')
  assert.equal(atlas.drawnAnew, 1, 'a redraw for the time is no new content: no update owed')
  assert.equal(asked(), false, 'the world is paused: nothing asks')
  drawn = atlas.changes
  image()
  assert.equal(atlas.changes, drawn, 'paused: its slot is not drawn again')
  image(still)
  assert.equal(atlas.drawnAnew, 2, 'another material in the slot: new content')
  view.step()
  assert.deepEqual(
    [atlas.waiting, atlas.animated, asked()],
    [false, 0, false],
    'a slot on no clock',
  )
  image()
  view.step()
  Object.assign(rt.run, { gate: { hold: { asks: STANDING_ASKS } } })
  assert.equal(asked(), false, 'the world’s clock stands: nothing asks')
})

test('a material that left the plan is let go of: back in its cell, it is drawn anew', async () => {
  const at: AtlasShape = { edge: 2, slot: 8, side: 16 }
  const worn = [0.5, 1].map((level) => {
    const graph = material.graph('lightFunction')
    graph.output('emissive', graph.constant(level, level, level))
    return material.lightFunction({ graph })
  })
  /** A plan holding `materials`, each in the cell of its rank in `worn`. */
  const planOf = (...materials: typeof worn) =>
    ({
      slots: materials.map((held) => {
        const cell = worn.indexOf(held)
        return { material: held, cell, x: cell % 2, y: 0 }
      }),
      entryOf: [1, 2],
      table: new Float32Array(at.side * 4),
      rows: 1,
      skipped: 0,
      version: 0,
    }) as LightFunctionPlan
  const { device } = fakeDevice()
  const atlas = createLightFunctionAtlas(device, newGraphClocks())
  const live = { context: {}, run: {} } as unknown as WebgpuPagesRuntime
  const image = (plan: LightFunctionPlan) =>
    atlas.encode(device.createCommandEncoder(), plan, at, 'colour', MAPS, live)
  for (const held of worn) atlas.ask(held, at, 'colour')
  await landed()
  image(planOf(...worn))
  assert.equal(atlas.drawnAnew, 2)
  image(planOf(worn[0]!))
  assert.equal(atlas.drawnAnew, 2, 'the one that stays is not drawn again')
  image(planOf(...worn))
  assert.equal(atlas.drawnAnew, 3, 'the one back is drawn anew: nothing of it was held')
})
