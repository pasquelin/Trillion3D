import test from 'node:test'
import { NO_SCENE_MASKS } from '../rays/sceneTrace/sceneMaskPrograms.ts'
import assert from 'node:assert/strict'
import {
  kernelShapeOf,
  viewProbeKernelsOf,
  viewProbeSources,
  TRACE_SCENE_HIT,
} from '../../modules/bounce/kit.fixture.ts'
import { VIEW_PROBE_LEVELS } from '../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import type { ViewProbeOptions } from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { createViewProbeStore } from './screen/store.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BLUE_NOISE_HALF_PERIOD } from '../../gpu/noise/blueNoiseWgsl.ts'
import { assertProgramAssembles } from '../../gpu/core/wgslNames.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'

test('every view-probe kernel is a module a device takes, at every level: its names declared, none reserved or twice, its bindings the layout holds', () => {
  const levels = VIEW_PROBE_LEVELS.filter((level) => level !== 'off')
  assert.deepEqual(levels, ['high', 'ultra', 'cinematic'])
  for (const level of levels)
    for (const viewProbeHeightFogOnGI of [false, true]) {
      const shape = kernelShapeOf(viewProbeSettings({ viewProbes: level, viewProbeHeightFogOnGI }))
      const sources = viewProbeSources(shape, undefined, undefined, undefined, undefined, false)
      for (const [name, { code, entries, points }] of Object.entries(sources)) {
        const where = `${level} ${name}${viewProbeHeightFogOnGI ? ' with the fog' : ''}`
        assertProgramAssembles(code, undefined, where)
        const declared = [...code.matchAll(/@group\(0\)\s*@binding\((\d+)\)/g)].map((m) => +m[1])
        const bound = entries.map((entry) => entry.binding)
        assert.deepEqual(
          bound.filter((binding) => !declared.includes(binding)),
          [],
          `${where}: a binding the layout holds and the code does not declare`,
        )
        // The surface atlas's layers a hit does not read are declared by its library and bound by no layout.
        const unread = (binding: number) =>
          binding >= TRACE_SCENE_HIT.imprints + 2 && binding <= TRACE_SCENE_HIT.imprints + 6
        assert.deepEqual(
          declared.filter((binding) => !bound.includes(binding) && !unread(binding)),
          [],
          `${where}: a binding the code declares and the layout does not hold`,
        )
        for (const point of points) assert.ok(code.includes(`fn ${point}(`), `${where} ${point}`)
      }
    }
})

test('every kernel reads the blue noise where the probes need a random number — the rays and their texels by the tile and the rays turn, the pixels by the frame — and keeps no hash but the dither of the 11-11-10 targets (a hash of the texel and the frame; the spatial filter’s blue noise of the pass)', () => {
  const sources = {
    ...viewProbeSources(
      kernelShapeOf(viewProbeSettings({ viewProbes: 'ultra' })),
      undefined,
      undefined,
      undefined,
      undefined,
      false,
    ),
    // The kernels the levels of the filtered radiance add.
    ...Object.fromEntries(
      Object.entries(
        viewProbeSources(
          kernelShapeOf(
            viewProbeSettings({
              viewProbes: 'ultra',
              viewProbeGatherNumMips: 2,
            }),
          ),
          undefined,
          undefined,
          undefined,
          undefined,
          false,
        ),
      ).filter(([name]) => ['fixup', 'mip1'].includes(name)),
    ),
  }
  const reads = {
    composite: [
      'blueNoiseVec2(tile,sp.mode.w)',
      'blueNoiseVec2(tile,sp.mode.w+31u)',
      'rand3dPcg16(vec3i(vec2i(texel),i32(sp.size.w%SP_TILE_JITTERS)+salt))',
    ],
    convert: ['rand3dPcg16(vec3i(vec2i(texel),i32(sp.size.w%SP_TILE_JITTERS)+salt))'],
    // The levels draw at the probe's own texel of the atlas, whatever its place in the list of the probes on a lit surface.
    fixup: ['spTargetDither(texel,0)'],
    mip1: ['spTargetDither(texel,i32(SP_MIP_LEVEL)+13)'],
    // The texel's dither is drawn at the probe's own texel of the atlas (`spFilterTexel`'s `id`), whatever its place in the list: the same noise as ever.
    spatial: [
      'blueNoiseVec2(tile,sp.mode.w)',
      'spFilterTexel(id.xy,wg.xy)',
      'blueNoiseScalar(id,sp.size.w%SP_TILE_JITTERS+spatialPass.x+11u)',
    ],
    rays: ['blueNoiseVec2(spProbeTile(index,probePixels[index]),sp.mode.w)'],
    traceScreen: [
      'blueNoiseVec2(spProbeTile(index,probePixels[index]),sp.mode.w)',
      'f32(sp.frames.x%SP_TILE_JITTERS)',
    ],
    traceField: ['blueNoiseVec2(spProbeTile(index,probePixels[index]),sp.mode.w)'],
    traceScene: ['blueNoiseVec2(spProbeTile(index,probePixels[index]),sp.mode.w)'],
    screenData: ['blueNoiseScalar(pixel,sp.frames.z)'],
    // The occlusion draws its slices and steps at its texel (`id`), not at the pixel the texel stands for, which the jitter moves.
    occlusion: ['blueNoiseVec2(id.xy,sp.frames.x)', 'fourRooksJitter(cell,sp.frames.x)'],
    // The integration draws nothing a pixel reads: its noise rounds its targets alone, the samples of its lobes unscrambled.
    integrate: [
      'blueNoiseScalar(cell,sp.size.w%8u)',
      'hammersley16(i,SP_ROUGH_SAMPLES,SP_SAMPLE_SEED)',
    ],
    temporal: [
      'blueNoiseScalar(id.xy,sp.frames.z)',
      'blueNoiseScalar(id.xy,sp.frames.x)',
      'ditherLight(',
    ],
    // The young history's filter turns its disc by the pixel's blue noise and rounds its words as the temporal pass does.
    young: [
      'blueNoiseVec2(vec2u(at),sp.frames.x)',
      'blueNoiseScalar(vec2u(at),sp.frames.x)',
      'ditherLight(',
    ],
  }
  for (const [name, { code }] of Object.entries(sources)) {
    for (const call of reads[name as keyof typeof reads] ?? [])
      assert.ok(code.includes(call), `${name} reads ${call}`)
    assert.ok(
      !/spNoise|rand3dPcg16\(vec3i\(vec2i\((coord|pixel)/.test(code),
      `${name} holds no hash noise`,
    )
  }
  assert.equal(BLUE_NOISE_HALF_PERIOD, 31, 'half of the frames largest index, rounded down')
})

test('the view probes settings are read again at each image, and resolved only where a value moved', () => {
  const store = createViewProbeStore()
  const options: { -readonly [K in keyof ViewProbeOptions]: ViewProbeOptions[K] } = {}
  const first = store.read(options)
  assert.equal(store.read(options), first, 'nothing moved: the same settings')
  options.viewProbeQuality = 4
  const moved = store.read(options)
  assert.notEqual(moved, first)
  assert.equal(moved.tracingResolution, 16)
  assert.equal(store.read(options), moved)
  options.viewProbes = 'off'
  assert.equal(store.read(options).enabled, false)
})

test('the traced scene kernel is kept by the rays a side of a probe, the samples of a tile and the fog on the rays: an option that changes none keeps it, one that does makes another', () => {
  const { device } = fakeDevice()
  const store = createViewProbeStore()
  const kernelOf = (options: Parameters<typeof viewProbeSettings>[0]) =>
    viewProbeKernelsOf(store).tracedMakerFor(
      device,
      viewProbeSettings(options),
      WORD_LIGHT_FORMAT,
    )(NO_SCENE_MASKS)
  const kernel = kernelOf({ viewProbes: 'ultra' })
  assert.equal(
    kernelOf({ viewProbes: 'ultra', viewProbeGatherNumMips: 2 }),
    kernel,
    'the levels of the gather',
  )
  assert.notEqual(
    kernelOf({ viewProbes: 'ultra', viewProbeQuality: 4 }),
    kernel,
    'sixteen rays a side',
  )
  assert.notEqual(
    kernelOf({ viewProbes: 'ultra', viewProbeHeightFogOnGI: true }),
    kernel,
    'the fog on the rays',
  )
})

test('the scene stage of the view probes is built over the reflection group it reads, and lays the fog only where the option is on: no other kernel is made for it', () => {
  const sources = (viewProbeHeightFogOnGI: boolean) =>
    viewProbeSources(
      kernelShapeOf(viewProbeSettings({ viewProbes: 'ultra', viewProbeHeightFogOnGI })),
      undefined,
      undefined,
      undefined,
      undefined,
      false,
    )
  for (const on of [false, true]) {
    const all = sources(on)
    assert.equal(all.traceScene?.scene, true, 'the scene stage reads the reduced reflection group')
    assert.equal(all.traceScreen?.scene, undefined, 'the screen stage reads the whole')
    assert.equal(all.traceScene?.code.includes('reflectionFogged'), on)
  }
  assert.deepEqual(
    Object.keys(sources(true)),
    Object.keys(sources(false)),
    'the fog is laid in the stages that write the light, by no pass of its own',
  )
  assert.notEqual(sources(false).traceScene?.key, sources(true).traceScene?.key)
  assert.equal(sources(false).traceScreen?.key, sources(true).traceScreen?.key)
})

test('a device that refused the kernels is the store’s reason only while it is the owner: a new owner starts clean, and a late refusal of the old one says nothing', async () => {
  const settings = viewProbeSettings({ viewProbes: 'ultra' })
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
  const store = createViewProbeStore()
  const refusing = fakeDevice({ failCompile: true }).device
  assert.equal(
    viewProbeKernelsOf(store).kernelsFor(refusing, settings, WORD_LIGHT_FORMAT),
    undefined,
  )
  await settled()
  assert.ok(store.reason, 'the owner’s refusal is the reason')
  const next = fakeDevice().device
  viewProbeKernelsOf(store).kernelsFor(next, settings, WORD_LIGHT_FORMAT)
  assert.equal(store.reason, null, 'the new owner starts without the old one’s reason')
  await settled()
  assert.equal(store.reason, null, 'the new owner compiled')
  const late = createViewProbeStore()
  viewProbeKernelsOf(late).kernelsFor(
    fakeDevice({ failCompile: true }).device,
    settings,
    WORD_LIGHT_FORMAT,
  )
  viewProbeKernelsOf(late).kernelsFor(fakeDevice().device, settings, WORD_LIGHT_FORMAT)
  await settled()
  assert.equal(late.reason, null, 'a refusal of a device that is no longer the owner is ignored')
})

test('the sources the store wrote for a device are written again for the next one: its dispatch width is the new device’s', async () => {
  const settings = viewProbeSettings({ viewProbes: 'ultra' })
  const store = createViewProbeStore()
  const first = fakeDevice({
    failCompile: true,
    limits: { maxComputeWorkgroupsPerDimension: 1000 },
  })
  viewProbeKernelsOf(store).kernelsFor(first.device, settings, WORD_LIGHT_FORMAT)
  const second = fakeDevice({ limits: { maxComputeWorkgroupsPerDimension: 2000 } })
  viewProbeKernelsOf(store).kernelsFor(second.device, settings, WORD_LIGHT_FORMAT)
  await new Promise((resolve) => setTimeout(resolve, 0))
  const widths = second.computePipelines.map((pipeline) => pipeline.compute.constants?.GROUP_WIDTH)
  assert.ok(widths.includes(2000), 'built at the second device’s width')
  assert.ok(!widths.includes(1000), 'none at the first one’s')
})

test('the scene stage lists a ray by its texel alone, the disocclusion is read only where its flag is up, the occlusion search takes its slices and steps from the parameters', () => {
  const sources = viewProbeSources(
    kernelShapeOf(viewProbeSettings({ viewProbes: 'ultra' })),
    undefined,
    undefined,
    undefined,
    undefined,
    false,
  )
  for (const name of ['traceScreen', 'traceScene'] as const)
    assert.ok(/entries:array<u32>,\}/.test(sources[name]!.code), `${name} lists one word a ray`)
  assert.ok(
    !/bitcast<u32>\(seen\.distance\)/.test(sources.traceScreen!.code),
    'no second word a ray',
  )
  assert.match(sources.screenData!.code, /spFlag\(SP_FLAG_DISOCCLUSION\)&&spDisoccluded/)
  assert.match(sources.screenData!.code, /spFlag\(SP_FLAG_DISOCCLUSION\)&&totals\[10\]/)
  const search = sources.occlusion.code
  assert.ok(search.includes('u32(sp.occlusion.x)') && search.includes('u32(sp.occlusion.y)'))
  assert.ok(!/const SP_(SLICES|STEPS)/.test(search), 'no constant of the level')
})

// Caught: the store keeping every shape's kernels for the session, each settings combination tried
// (the editor, the debug panel) holding its pipelines: the old maker would come back as it was.
test('the kernels of a shape no longer asked are let go when another is made; the shape in use keeps its own', () => {
  const { device } = fakeDevice()
  const kernels = viewProbeKernelsOf(createViewProbeStore())
  const tried = viewProbeSettings({ viewProbes: 'ultra' })
  const old = kernels.tracedMakerFor(device, tried, WORD_LIGHT_FORMAT)
  const used = viewProbeSettings({ viewProbes: 'ultra', viewProbeQuality: 4 })
  for (let image = 0; image < 100; image++) kernels.kernelsFor(device, used, WORD_LIGHT_FORMAT)
  // A kernel made for the shape in use lets go of those no longer asked.
  const kept = kernels.tracedMakerFor(device, used, WORD_LIGHT_FORMAT)
  assert.notEqual(
    kernels.tracedMakerFor(device, tried, WORD_LIGHT_FORMAT),
    old,
    'let go, made anew',
  )
  assert.equal(kernels.tracedMakerFor(device, used, WORD_LIGHT_FORMAT), kept, 'in use: kept')
})

// Caught: a made set answered with its kernels left unasked (`KernelCaches.usedSet`): once a kernel
// was made after `KEEP_ASKS` asks, the set's kernels were let go and compiled again. The view probes'
// occlusion runs over the tiles the placement lists (#1598), the diffuse grid's alone over every
// texel: the set is asked for itself.
test('a set in use keeps the kernels it is made of: asked again after another shape, it answers at once', async () => {
  const { device } = fakeDevice()
  const kernels = viewProbeKernelsOf(createViewProbeStore())
  const settings = viewProbeSettings({ viewProbes: 'ultra' })
  kernels.kernelsFor(device, settings, WORD_LIGHT_FORMAT)
  for (let turn = 0; turn < 50 && !kernels.kernelsFor(device, settings, WORD_LIGHT_FORMAT); turn++)
    await new Promise((resolve) => setTimeout(resolve, 0))
  assert.ok(kernels.kernelsFor(device, settings, WORD_LIGHT_FORMAT), 'the set made')
  for (let image = 0; image < 100; image++) kernels.kernelsFor(device, settings, WORD_LIGHT_FORMAT)
  // A kernel made for another shape lets go of those no longer asked.
  kernels.tracedMakerFor(device, viewProbeSettings({ viewProbeQuality: 4 }), WORD_LIGHT_FORMAT)
  assert.ok(kernels.kernelsFor(device, settings, WORD_LIGHT_FORMAT), 'the set, kept')
})
