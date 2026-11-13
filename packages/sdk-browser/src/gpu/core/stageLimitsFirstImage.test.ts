// The pipelines a blend program makes at its first images and not at its build — the layers' motion
// pass's (`startedRanked`, started by the first image that draws layers under the temporal pass), the
// sky meshes' capture's, the holdout's, the distortion's, the display-filtered ones and the mask's,
// each made where an image first asks it —, made on a device that asks for nothing: every stage of
// every pipeline layout within WebGPU's defaults, the fragment stage's storage buffers the blend
// group's eight. The build's sweep (`stageLimits.test.ts`) counts the layouts the build makes, none of
// these: the motion pass's table, a ninth storage buffer beside the blends' eight (82466f25ef), passed
// it, and every image that drew layers under the temporal pass failed (`visibility-render-failed`)
// until the table went into the pass's uniform (5a181fd8e1). The kit's device, holding the defaults,
// refuses such a layout as it is made (`tests/kit/fakeDevice/limitRules.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { BLEND_MODES } from '../../materials/surface/materialBlending.ts'
import { FULL_CONTRACT } from '../../lighting/deferred/contractCuts.ts'
import { createWebgpuBlendPipelines } from '../../blend/pipelines.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import type { RankedPipelines } from '../../blend/stagePipelines.ts'
import { WATER_BASE, refractsRank, transmitsRank } from '../../blend/plan/planCull.ts'
import { layerMotionLayout } from '../../blend/layerMotionWgsl.ts'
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

test("every pipeline a blend program makes at its first images fits WebGPU's default limits", async () => {
  const { device, pipelineLayouts: layouts } = fakeDevice()
  const failures: unknown[] = []
  // One item per blending mode and one that transmits: the blends' sets and the transmissive stages.
  const items = [...BLEND_MODES, 'normal' as const].map((blending, index, all) => {
    const surface = G.basicSurface()
    Object.assign(surface, { blending })
    return { surface: surfaceOf(surface), transmissive: index === all.length - 1 }
  }) as unknown as BlendGpuItem[]
  const lit = { precompile: true, key: FULL_CONTRACT, onFailure: (e: unknown) => failures.push(e) }
  const { blendPipelines } = await createWebgpuBlendPipelines(
    device,
    items,
    undefined,
    true,
    undefined,
    true,
    { lit },
  )
  const built = layouts.length
  const { transmission } = blendPipelines
  assert.ok(transmission, 'the transmissive stages are built')
  for (const set of [...rankedIn(blendPipelines), ...rankedIn(transmission)]) drive(set)
  for (const stage of transmission.distortionChain()) stage.start()
  assert.deepEqual(failures, [])
  // The layers' motion pass's layout is made by the images, never by the build: the build's sweep
  // could not count it.
  const motion = layerMotionLayout(device)
  const holdsMotion = (list: GPUPipelineLayoutDescriptor[]) =>
    list.some((layout) => [...layout.bindGroupLayouts].includes(motion))
  assert.ok(!holdsMotion(layouts.slice(0, built)), "the build makes no layers' motion pipeline")
  assert.ok(holdsMotion(layouts.slice(built)), "the images make the layers' motion pipelines")
  withinDefaults(layouts, 'the blend programs at their first images')
  // The fragment stage's storage buffers are the blend group's eight (`blendLayoutEntries`): no group
  // a stage binds past it adds one.
  let fragmentStorage = 0
  for (const layout of layouts)
    for (const { limit, kind, count } of stageBindingCounts(layout))
      if (limit === 'maxStorageBuffersPerShaderStage' && kind.endsWith('Fragment'))
        fragmentStorage = Math.max(fragmentStorage, count)
  assert.equal(fragmentStorage, 8)
})
