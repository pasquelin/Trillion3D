// No frame compiles a transparent pipeline the scene's materials and settings reach: prepare makes
// them off the frame, a mode, share or display filter that appears later starts its own compile at
// the change (`reach.ts`), and a frame that gets there first skips the one pipeline it lacks. The
// pipelines' text cuts at a view's clip plane where the project switch is on, in one set made once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuBlendPipelines } from './pipelines.ts'
import { createDisplayFilter } from './display/displayFilter.ts'
import { mountDevice } from './translucentScene.fixture.ts'
import type { BlendGpuItem } from './state.ts'
import type { Clipping } from '../gpu/core/clipDistances.ts'
import type { LightingProgram } from '../materials/surface/blendLightSource.ts'
import { pipelineBase, variantOfBlend } from './plan/planCull.ts'
import { pipelinesCompiling } from '../lighting/deferred/compileLedger.ts'
import { FULL_CONTRACT } from '../lighting/deferred/contractCuts.ts'
import type { Blending } from '../../../sdk-core/src/world/constants/index.ts'

/** Counts the pipelines made by the synchronous calls a frame could reach, from now on. */
function watch(device: GPUDevice) {
  const calls = { render: 0 }
  const render = device.createRenderPipeline.bind(device)
  device.createRenderPipeline = (descriptor) => (calls.render++, render(descriptor))
  return calls
}
const settled = () => new Promise((resolve) => setImmediate(resolve))
const item = (blending: string, transmissive = false) =>
  ({ transmissive, surface: { blending, baseColor: [1, 1, 1] } }) as BlendGpuItem
/** The first pipeline rank of a mode as `item` plans it: these items are unlit, so they draw in the unlit lighting program. */
const first = (mode: Blending, lighting: LightingProgram = 'unlit') => pipelineBase(mode, lighting)

test('what the scene reaches at prepare draws with no synchronous compile', async () => {
  const mount = mountDevice()
  const items = [item('normal', true), item('multiply'), item('additive')]
  const { blendPipelines } = await createWebgpuBlendPipelines(mount.device, items, undefined, true)
  const calls = watch(mount.device)
  // The transmissive item's normal draws in the forward lighting, the others' in the unlit one.
  for (const rank of [first('normal', 'forward'), first('additive'), first('multiply')]) {
    for (const cull of [0, 1, 2]) {
      assert.ok(blendPipelines.at(rank + cull, false))
      assert.ok(blendPipelines.at(rank + cull, true), 'a filtering scene: routed')
    }
  }
  for (const cull of [0, 1, 2]) assert.ok(blendPipelines.mask.at(first('multiply') + cull))
  assert.ok(createDisplayFilter(mount.device, 4, 4))
  assert.equal(calls.render, 0)
})

test('a mode, a responsiveness or a filter reached later compiles off the frame, at the change', async () => {
  const mount = mountDevice()
  const { blendPipelines } = await createWebgpuBlendPipelines(mount.device, [item('normal')])
  const calls = watch(mount.device)
  const before = mount.renderPipelines.length
  // The responsiveness at key 1 (key 2 held the as-is share beside it, gone with the share).
  blendPipelines.reach({
    variants: [variantOfBlend('multiply', 'unlit')],
    responsive: true,
    filtered: true,
  })
  await settled()
  assert.ok(mount.renderPipelines.length > before, 'the change started its compiles')
  const made = mount.renderPipelines.length
  for (const cull of [0, 1, 2]) {
    assert.ok(blendPipelines.at(first('multiply') + cull, false))
    assert.ok(blendPipelines.at(first('multiply') + cull, false))
    assert.ok(blendPipelines.at(first('multiply') + cull, true))
    assert.ok(blendPipelines.mask.at(first('multiply') + cull))
  }
  assert.equal(calls.render, 0, 'no frame made one')
  assert.equal(mount.renderPipelines.length, made, 'nothing compiled twice')
})

test('a frame that gets there before the compile skips the pipeline, never makes it, and the frames wait for it', async () => {
  const mount = mountDevice()
  const { blendPipelines } = await createWebgpuBlendPipelines(mount.device, [item('normal')])
  const calls = watch(mount.device)
  const before = mount.renderPipelines.length
  assert.equal(
    blendPipelines.at(first('multiply') + 2, false),
    undefined,
    'multiply, never reached: skipped',
  )
  assert.equal(calls.render, 0, 'no frame made one')
  assert.equal(pipelinesCompiling(mount.device), true, 'the frames wait for the compile it asked')
  await settled()
  assert.equal(pipelinesCompiling(mount.device), false)
  assert.equal(mount.renderPipelines.length, before + 1, 'the one cull drawn, alone')
  assert.ok(blendPipelines.at(first('multiply') + 2, false), 'found made')
  assert.equal(calls.render, 0, 'once')
})

test('the pipelines of the modes a layer brings are compiled before it joins, with no frame waiting, and the frames find them made when the scene reaches them', async () => {
  const mount = mountDevice()
  const { blendPipelines } = await createWebgpuBlendPipelines(mount.device, [item('normal')])
  const calls = watch(mount.device)
  const before = mount.renderPipelines.length
  const variants = [variantOfBlend('multiply', 'unlit')]
  const next = { variants, responsive: false, refracts: false, chromatic: false, filtered: true }
  const compiling = blendPipelines.prepare(next)
  assert.equal(
    pipelinesCompiling(mount.device),
    false,
    'the frames wait for none: the layer is not in the scene',
  )
  await compiling
  assert.ok(mount.renderPipelines.length > before, 'the modes’ pipelines were compiled')
  const made = mount.renderPipelines.length
  // The scene reaches them at a frame's entry: nothing is left to compile, so no frame is held.
  blendPipelines.reach(next)
  await settled()
  assert.equal(
    pipelinesCompiling(mount.device),
    false,
    'a filtering layer holds no frame at the change of scope',
  )
  assert.equal(
    mount.renderPipelines.length,
    made,
    'nothing compiled twice, the routed modes included',
  )
  for (const cull of [0, 1, 2])
    assert.ok(blendPipelines.at(first('multiply') + cull, false), 'found made')
  assert.equal(calls.render, 0, 'no frame made one')
})

/** The blend programs of a normal item, and the second program, the one the frames of other lights
 *  draw with, made; from then on the device answers each compile when the test lets it
 *  (`waiting`). `next`: a layer of the multiply mode about to join. */
async function twoPrograms() {
  const mount = mountDevice()
  const key = { ...FULL_CONTRACT, narrow: true, unshadowed: true, rectless: true }
  const { blendPipelines } = await createWebgpuBlendPipelines(
    mount.device,
    [item('normal')],
    undefined,
    true,
    undefined,
    false,
    { lit: { precompile: true, key } },
  )
  blendPipelines.lit(FULL_CONTRACT, true)
  await settled()
  const other = blendPipelines.lit(FULL_CONTRACT, true)!
  const waiting: (() => void)[] = []
  const compile = mount.device.createRenderPipelineAsync.bind(mount.device)
  mount.device.createRenderPipelineAsync = (descriptor) =>
    new Promise<GPURenderPipeline>((made) => waiting.push(() => made(compile(descriptor))))
  const variants = [variantOfBlend('multiply', 'unlit')]
  const next = { variants, responsive: false, refracts: false, chromatic: false, filtered: false }
  return { mount, blendPipelines, other, waiting, next }
}

test('a layer that has not joined holds no frame for the other programs: they compile what it reaches with no frame waiting, and its widening settles once they did', async () => {
  const { mount, blendPipelines, other, waiting, next } = await twoPrograms()
  let joined = false
  const widening = blendPipelines.prepare(next).then(() => (joined = true))
  for (let round = 0; round < 20 && !joined; round++) {
    assert.equal(pipelinesCompiling(mount.device), false, 'no frame waits: the layer is in none')
    for (const land of waiting.splice(0)) land()
    await settled()
  }
  await widening
  assert.equal(pipelinesCompiling(mount.device), false, 'nor once the layer may join')
  const made = mount.renderPipelines.length
  for (const cull of [0, 1, 2])
    assert.ok(other.at(first('multiply') + cull, false), 'the other program found it made')
  assert.equal(mount.renderPipelines.length, made, 'compiled before the layer could join')
})

// Two layers of one source joining at once — a mesh of two primitives given one blended material —
// widen the same scope: the first to land tells the other programs (`announce`), and the second,
// which has nothing new to tell, joins once those compiles landed too. Before, it joined at once,
// and a change of the lights' key had its first image draw it with a program lacking its mode.
test('two layers joining at once both wait for the other programs: the second, told nothing new, joins once the compiles the first told them of landed', async () => {
  const { blendPipelines, other, waiting, next } = await twoPrograms()
  // Whether the other program held the layers' mode, each cull, when each layer could join.
  const found: boolean[] = []
  const joins = [0, 1].map(() =>
    blendPipelines.prepare(next).then(() => {
      found.push([0, 1, 2].every((cull) => !!other.at(first('multiply') + cull, false)))
    }),
  )
  for (let round = 0; round < 20 && found.length < 2; round++) {
    for (const land of waiting.splice(0)) land()
    await settled()
  }
  await Promise.all(joins)
  assert.deepEqual(found, [true, true], 'neither joined before the other program compiled its mode')
})

test('the project switch picks the transparents’ text once: none of the plane’s code without it, every pipeline’s with it, one set', async () => {
  const made = async (clipping?: Clipping) => {
    const mount = mountDevice()
    const items = [item('normal', true), item('multiply')]
    await createWebgpuBlendPipelines(mount.device, items, undefined, true, undefined, false, {
      clipping,
    })
    await settled()
    // The display mask's two pipelines are full-screen passes, no geometry.
    return mount.renderPipelines
      .filter(({ fragment }) => !['tint', 'add'].includes(fragment!.entryPoint!))
      .map((pipeline) => (pipeline.vertex.module as unknown as { code: string }).code)
  }
  const [off, pixel, distance] = [await made(), await made('pixel'), await made('distance')]
  assert.ok(off.length > 0 && off.every((code) => !code.includes('uni.clipPlane')))
  assert.equal(pixel.length, off.length, 'the same set: no second one for a view with a plane')
  assert.equal(distance.length, off.length)
  assert.ok(pixel.every((code) => code.includes('uni.clipPlane')))
  assert.ok(distance.every((code) => code.includes('enable clip_distances;')))
})
