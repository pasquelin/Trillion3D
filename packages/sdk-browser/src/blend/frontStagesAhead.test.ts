// The front stages the scene's transparents reach are started ahead (`startFrontStages`), the water's
// cut set too where the programs cut its surface, never asked: no frame waits for them, and the image
// a transparent first comes into view in finds them made. A layer about to join compiles the stages
// its first image binds (`prepareJoiningStages`), those it names of its own started at the first
// step of its join (`prepareLayerStages`), which a failure never ends at the call; a water surface
// among them counts as it joins, the front layer it asks made before it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareJoiningStages, prepareLayerStages, startFrontStages } from './frontPass.ts'
import { within } from '../placement/append/classMove.fixture.ts'

test('the front stages are started ahead where the scene holds a transparent, the water’s cut set too, never asked', () => {
  const sets = new Map<string, { started: number; asked: number }>()
  const setOf = (outputs: number, cut = false) => {
    const key = `${outputs}${cut ? ' cut' : ''}`
    if (!sets.has(key)) sets.set(key, { started: 0, asked: 0 })
    const counts = sets.get(key)!
    return { start: () => void counts.started++, ask: () => void counts.asked++ }
  }
  // The stand-ins the test changes, held as plain values: the runtime's types read `water` as
  // read-only and a transparent as a whole item, of which the stage reads only the count.
  const blendPipelines = { front: setOf, water: undefined as { exclusion: boolean } | undefined },
    blendGpu: object[] = []
  const rt = {
    gpu: { reflection: { front: { wanted: true }, settings: () => ({ frontLayer: true }) } },
    vis: { blendPipelines },
    blendState: { blendGpu, retiredItems: 0, frontLit: false, frontOutputs: 1, waterItems: [] },
    context: {},
    setup: { translucentShadow: { quality: 0 } },
  } as unknown as Parameters<typeof startFrontStages>[0]
  startFrontStages(rt)
  assert.equal(sets.size, 0, 'a scene without a transparent: none')
  blendGpu.push({})
  startFrontStages(rt)
  assert.deepEqual([...sets], [['1', { started: 1, asked: 0 }]], 'its stage started, not asked')
  blendPipelines.water = { exclusion: true }
  startFrontStages(rt)
  assert.deepEqual(sets.get('1 cut'), { started: 1, asked: 0 }, 'the water’s cut set too')
})

/** A session that never held a blend, its programs `blendPipelines`, its reflections' settings `settings` (whether they ask the front
 *  layer, for the water about to join or none), the front layer not wanted yet. */
const joining = (
  blendPipelines: object,
  settings: (view: unknown, water: unknown) => { frontLayer: boolean },
) =>
  ({
    gpu: { reflection: { front: { wanted: false }, settings } },
    vis: { blendPipelines },
    blendState: { blendGpu: [], frontLit: false, frontOutputs: 0, waterItems: [] },
    context: {},
    setup: { translucentShadow: { quality: 0 } },
  }) as unknown as Parameters<typeof prepareJoiningStages>[0]

test('the stages the first image of a layer about to join binds are compiled before it joins — the front stage its scene reaches, the object shadows’ where the programs cast them —, none started nor asked', async () => {
  const prepared: string[] = []
  const stage = (name: string) => ({
    prepare: async () => void prepared.push(name),
    start: () => assert.fail(`${name} started`),
    ask: () => assert.fail(`${name} asked`),
  })
  const blendPipelines = {
    front: (outputs: number, cut = false) => stage(`front ${outputs}${cut ? ' cut' : ''}`),
    water: undefined,
    world: { objectShadow: true },
    objectShadow: stage('object shadow'),
  }
  // A session that never held a blend: no item, its front layer not made full size yet.
  const rt = joining(blendPipelines, () => ({ frontLayer: true }))
  const stages = prepareJoiningStages(rt, [{ surface: { blending: 'normal' } }] as never)
  await within(stages, 'the stages the join awaits')
  assert.deepEqual(prepared.sort(), ['front 1', 'object shadow'])
})

test('a water surface about to join asks the front layer from its join on: the stage its first image binds is made before it', async () => {
  const prepared: string[] = []
  const stage = (name: string) => ({ prepare: async () => void prepared.push(name) })
  const blendPipelines = {
    front: (outputs: number) => stage(`front ${outputs}`),
    water: undefined,
    world: { objectShadow: false },
  }
  // Only the water's trace asks the front layer: no water in the plan before the join.
  const rt = joining(blendPipelines, (_, water) => ({ frontLayer: water !== undefined }))
  const water = { surface: { blending: 'normal', water: true } }
  await within(prepareJoiningStages(rt, [water] as never), 'the stages the join awaits')
  assert.deepEqual(prepared, ['front 1'], 'its front stage made before the join')
})

test('the stages a layer names of its own, started at the first step of its join, never throw at the call: what fails rejects them, which the join awaits later', async () => {
  // A runtime that throws as it reads the targets in place: it holds none.
  const rt = {
    gpu: { device: {} },
    blendState: {},
    context: {},
    setup: { translucentShadow: { quality: 0 } },
  } as unknown as Parameters<typeof prepareLayerStages>[0]
  let started: Promise<unknown> | undefined
  assert.doesNotThrow(() => {
    started = prepareLayerStages(rt, [{ surface: { blending: 'normal' } }] as never)
  }, 'thrown at the call, the join would end there')
  // Rejected, and soon: a wait that never ends fails by its own name, never as this rejection.
  await assert.rejects(
    within(started, 'the stages the layer names'),
    (error: Error) => !/never settled/.test(error.message),
  )
})
