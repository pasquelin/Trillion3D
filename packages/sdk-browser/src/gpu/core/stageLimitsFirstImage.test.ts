// The pipelines a blend program makes at its first images and not at its build — the layers' motion
// pass's (`startedRanked`, started by the first image that draws layers under the temporal pass), the
// sky meshes' capture's, the holdout's, the distortion's, the display-filtered ones and the mask's,
// the front stages of every `FrontOutputs` the settings pick (`frontPass.ts`), the water's cut ones
// too, the radiance mark's and the object shadow's depth stage, each made where an image first asks
// it —, made on a device that asks for nothing: every stage of every pipeline layout within WebGPU's
// defaults, each kind of binding counted against its limit (`withinDefaults`: sampled textures,
// samplers, storage buffers, storage textures, uniform buffers). The build's sweep
// (`stageLimits.test.ts`) counts the layouts the build makes, none of these: the motion pass's table,
// a ninth storage buffer beside the blends' eight (82466f25ef), passed it, and every image that drew
// layers under the temporal pass failed (`visibility-render-failed`) until the table went into the
// pass's uniform (5a181fd8e1); the lit front layer's tile mask, a fifth storage texture beside the
// blend group's four (24459303db), until the front stages drew on the items' group. The kit's device,
// holding the defaults, refuses such a layout as it is made (`tests/kit/fakeDevice/limitRules.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { BLEND_MODES } from '../../materials/surface/materialBlending.ts'
import { FULL_CONTRACT } from '../../lighting/deferred/contractCuts.ts'
import { createWebgpuBlendPipelines } from '../../blend/pipelines.ts'
import { createFrontStages } from '../../blend/frontStage.ts'
import { PLAIN_VARIANT, type BlendVariant } from '../../blend/variant.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import type { RankedPipelines } from '../../blend/stagePipelines.ts'
import { WATER_BASE, refractsRank, transmitsRank } from '../../blend/plan/planCull.ts'
import { layerMotionLayout } from '../../blend/layerMotionWgsl.ts'
import { NO_WPO } from '../../materials/graph/wpoProgram.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stageBindingCounts } from '../../../../../tests/kit/fakeDevice/limitRules.ts'
import { withinDefaults } from './stageLimits.fixture.ts'

/** The kinds of rank a pass draws through a set (`../../blend/plan/planCull.ts`), the water's apart
 *  (its own pass draws them): a blending mode's, a transmissive layer's that bends nothing, one that
 *  refracts. A set lays every rank of a kind on one layout (`stageDescriptors`): the first rank of
 *  each kind it draws makes every layout it has. */
const KINDS = [
  (rank: number) => !transmitsRank(rank),
  (rank: number) => transmitsRank(rank) && !refractsRank(rank),
  refractsRank,
]
const RANKS = Array.from({ length: WATER_BASE }, (_, rank) => rank)
/** Every `FrontOutputs` the settings can pick (`frontOutputsFor`): the covering depth, the surface,
 *  its lobes, and the lit front layer's base colour with its tile mask — 40 colour bytes a sample, which
 *  a device at the default 32 draws in two passes (`blend/frontSplit.test.ts`). */
const FRONT_OUTPUTS = [0, 1, 2, 3] as const

/** `pipelines` and each of its members that draws by plan rank (`RankedPipelines`), told by its
 *  shape: a set added to the program later is driven with them. */
const rankedIn = (pipelines: object) =>
  [pipelines, ...Object.values(pipelines)].filter(
    (value): value is RankedPipelines =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      typeof (value as Partial<RankedPipelines>).at === 'function',
  )

/** What the images make of `set`: its compiles started where it starts them ahead (`start`), and the
 *  first rank of each kind it draws asked, display-filtered and not. */
function drive(set: RankedPipelines) {
  set.start?.()
  for (const kind of KINDS) {
    const rank = RANKS.find((candidate) => kind(candidate) && !set.skips?.(candidate))
    if (rank !== undefined) for (const filtered of [false, true]) set.at(rank, filtered)
  }
}

/** One item per blending mode and one that transmits: the blends' sets and the transmissive stages. */
function items() {
  return [...BLEND_MODES, 'normal' as const].map((blending, index, all) => {
    const surface = G.basicSurface()
    Object.assign(surface, { blending })
    return { surface: surfaceOf(surface), transmissive: index === all.length - 1 }
  }) as unknown as BlendGpuItem[]
}

/** Whether a layout of `list` binds the layers' motion pass's group. */
const holdsMotion = (list: GPUPipelineLayoutDescriptor[], motion: GPUBindGroupLayout) =>
  list.some((layout) => [...layout.bindGroupLayouts].includes(motion))

for (const world of [PLAIN_VARIANT, { ...PLAIN_VARIANT, objectShadow: true }] as BlendVariant[])
  test(`every pipeline a blend program makes at its first images fits WebGPU's default limits${world.objectShadow ? ', its object shadow read' : ''}`, async () => {
    const { device, pipelineLayouts: layouts } = fakeDevice()
    const failures: unknown[] = []
    const lit = {
      precompile: true,
      key: FULL_CONTRACT,
      onFailure: (e: unknown) => failures.push(e),
    }
    const { blendPipelines } = await createWebgpuBlendPipelines(
      device,
      items(),
      undefined,
      true,
      undefined,
      true,
      { lit, world },
    )
    const built = layouts.length
    const { transmission } = blendPipelines
    assert.ok(transmission, 'the transmissive stages are built')
    for (const set of [...rankedIn(blendPipelines), ...rankedIn(transmission)]) drive(set)
    for (const stage of transmission.distortionChain()) stage.start()
    // The stages that light nothing, compiled: a binding their text reads that their layout lacks is
    // refused here.
    for (const outputs of FRONT_OUTPUTS) await blendPipelines.front(outputs).prepare()
    await blendPipelines.radianceMark.prepare()
    await blendPipelines.objectShadow.prepare()
    assert.deepEqual(failures, [])
    // The layers' motion pass's layout is made by the images, never by the build: the build's sweep
    // could not count it.
    const motion = layerMotionLayout(device)
    assert.ok(!holdsMotion(layouts.slice(0, built), motion), 'the build makes no motion pipeline')
    assert.ok(holdsMotion(layouts.slice(built), motion), 'the images make the motion pipelines')
    withinDefaults(layouts, 'the blend programs at their first images')
    // Each stage's storage buffers are the blend group's eight (`blendLayoutEntries`): no group a stage
    // binds past it adds one — the layers' motion pass's vertex stage reads the cut's poses as two
    // record tables (`layerMotionLayout`), sampled textures `withinDefaults` counts with the others.
    const storage = { Fragment: 0, Vertex: 0 }
    for (const layout of layouts)
      for (const { limit, kind, count } of stageBindingCounts(layout))
        for (const stage of ['Fragment', 'Vertex'] as const)
          if (limit === 'maxStorageBuffersPerShaderStage' && kind.endsWith(stage))
            storage[stage] = Math.max(storage[stage], count)
    assert.deepEqual(storage, { Fragment: 8, Vertex: 8 })
  })

test("the front stages that cut the water's surface fit WebGPU's default limits at every output", async () => {
  // A world that holds an exclusion volume: each front stage's cut set binds the volumes' table, and
  // the lit front layer's its tile mask, beside the items' group.
  const { device, pipelineLayouts: layouts } = fakeDevice()
  const front = createFrontStages(device, undefined, [], NO_WPO, {
    ...PLAIN_VARIANT,
    exclusion: true,
  })
  for (const outputs of FRONT_OUTPUTS) {
    await front(outputs).prepare()
    await front(outputs, true).prepare()
  }
  withinDefaults(layouts, 'the front stages')
})
