// What a change set brings while it takes a loaded model away is held hidden while it joins, then
// warmed `WARMUP_FRAMES` frames at most, its missing pages asked meanwhile, as a world partition
// warms an HLOD before it shows it (`leaving.ts`, `HLODRuntimeSubsystem::PrepareToWarmup`): a copy
// whose finest pages never land is swapped in coarse, never held longer. A placement of a model
// of cells the session draws already, brought in the frame that takes a model away, is held from
// the take that brings it: its join's first write, and the cells its prime places, draw in no
// image beside what it replaces. The engine's own session over the mock device, on the full
// compiles of the repository's test scenes (`models/compiledModel.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as task } from 'node:timers/promises'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../host/families.ts'
import { placeModel, type LoadedModel } from './models/loadedModel.ts'
import { compiledModel, modelOfSources } from './models/compiledModel.fixture.ts'
import type { World } from './restyle.fixture.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { drawingModel, handedOn, joinedIn, pageFrames, SLOWLY } from './replaced.fixture.ts'

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

test('a copy whose pages never land is swapped in coarse `WARMUP_FRAMES` frames after it joined, what it replaces let go in that write', async (t) => {
  const { world, model, sources, draws } = await drawingModel(t, () =>
    modelOfSources(t, 'kinetic-garden'),
  )
  await families.modelArrival.load()
  const copy = await modelOfSources(t, 'skinned-figure')
  // The pages of every source the copy brings never land, as a pool that never holds them: the
  // frame whose prologue first asks for them is the first it is drawn, its warm-up begun.
  const before = new Set(sources),
    explorer = world.runtime.explorer!,
    resident = explorer.sourceResident!.bind(explorer),
    pages = explorer.sourcePages!.bind(explorer),
    render = world.runtime.render.bind(world.runtime)
  let frame = 0,
    joined = -1
  world.runtime.render = (...asked) => (frame++, render(...asked))
  const brought = (rows: PlacementRows) => {
    if (!sources.some((source) => source.rows === rows && !before.has(source))) return false
    if (joined < 0) joined = frame
    return true
  }
  explorer.sourceResident = (rows, row) => !brought(rows) && resident(rows, row)
  explorer.sourcePages = (rows, row) => (brought(rows) ? 'missing' : pages(rows, row))
  world.scene.remove(model)
  world.scene.add(copy)
  const led = await pageFrames(world, () => [model, copy], draws, SLOWLY)
  handedOn(led, model, copy, 'never whole')
  const drawnAt = led.findIndex(({ live }) => live?.[0] === copy) + 1
  // Five frames, as Unreal warms an HLOD (`wp.Runtime.HLOD.WarmupNumFrames`).
  assert.equal(drawnAt - joined, 5, 'swapped once warmed')
  assert.equal(draws(copy), 'part', 'drawn coarse')
  assert.deepEqual(world.said.refused, [], 'nothing refused')
})

/** How a page brings a placement of a model of cells in the frame it takes the model away: both
 *  read by one resolution, or the placement read first — `scene.load` adds it as it resolves — and
 *  the removal by the next. */
const ORDERS: [string, (world: World, model: Object3D, copy: Object3D) => Promise<void>][] = [
  [
    'read together',
    async (world, model, copy) => {
      world.scene.remove(model)
      world.scene.add(copy)
      await task()
    },
  ],
  [
    'the placement read first',
    async (world, model, copy) => {
      world.scene.add(copy)
      await task()
      world.scene.remove(model)
      await task()
    },
  ],
]

test('a placement of a model of cells brought in the frame that takes it away draws in no image beside it, its join primed slowly', async (t) => {
  for (const [what, change] of ORDERS) {
    const { world, model, sources, draws } = await drawingModel(t, () =>
      compiledModel(t, 'kinetic-garden'),
    )
    const copy: LoadedModel = placeModel(model)
    // Its cells primed, its join settles frames later: the frames between draw what it placed.
    const explorer = world.runtime.explorer!,
      prime = explorer.preparePartitions!.bind(explorer)
    explorer.preparePartitions = async (...asked) => {
      await prime(...asked)
      await pause(40)
    }
    await change(world, model, copy)
    const led = await pageFrames(world, () => [model, copy], draws, SLOWLY)
    assert.ok(joinedIn(sources, copy), `${what}: joined`)
    handedOn(led, model, copy, what)
  }
})
