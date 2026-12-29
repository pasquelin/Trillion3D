// When the accumulation starts over, and how the blocks of an image's dispatches are written.
import { pathTracingBytes } from './gpuState.ts'
import {
  NO_SCENE_MASKS,
  type SceneMaskPrograms,
} from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { skyTableMips, skyTableSize } from '../../lighting/skyTable/skyTableWgsl.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { PATH_TRACING_RULES } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import {
  compactionDepthOf,
  createBlocks,
  writeBlock,
  type PathTracingBlockImage,
} from './blocks.ts'
import { PT_STATE_BYTES } from './pathWgsl.ts'
import {
  advanceCounters,
  restartCounters,
  restartReason,
  runOf,
  type PathTracingInputs,
} from './restart.ts'
import { PT_PASS_ROUNDS, PT_VIEW, PT_VIEW_STRIDE } from './viewWgsl.ts'
import { tileSideOf, tilesOf } from './gpuState.ts'
import { queueListBase, queueWords } from './queueWgsl.ts'

const inputs = (options = {}, over: Partial<PathTracingInputs> = {}): PathTracingInputs => ({
  settings: resolveSettings(PATH_TRACING_RULES, { pathTracing: true, ...options }),
  size: [640, 480],
  scene: 1,
  poses: 0,
  stirs: 0,
  lights: 1,
  camera: [1, 0, 0, 0, 0, 1],
  sky: [],
  air: 0,
  clouds: 'none',
  cutBy: NO_SCENE_MASKS,
  cutoutRevision: 0,
  exposure: 1,
  ...over,
})

test('an image continues the run it is the same view of, and starts over for what changes the image', () => {
  const base = inputs()
  const run = runOf(base)
  assert.equal(restartReason(undefined, base), 'first image')
  assert.equal(restartReason(run, inputs()), undefined)
  assert.equal(restartReason(run, inputs({ pathTracingBounceLimit: 4 })), 'settings')
  assert.equal(restartReason(run, inputs({}, { size: [641, 480] })), 'size')
  assert.equal(restartReason(run, inputs({}, { scene: 2 })), 'scene')
  assert.equal(restartReason(run, inputs({}, { poses: 1 })), 'poses')
  assert.equal(restartReason(run, inputs({}, { lights: 2 })), 'lights')
  assert.equal(restartReason(run, inputs({}, { sky: [1, 1, 1, 1] })), 'sky')
  assert.equal(restartReason(run, inputs({}, { air: 2 })), 'sky')
  assert.equal(restartReason(run, inputs({}, { clouds: 'other' })), 'sky')
  assert.equal(restartReason(run, inputs({}, { cutoutRevision: 1 })), 'cutout')
  assert.equal(
    restartReason(run, inputs({}, { cutBy: [{ key: 'a' }] as unknown as SceneMaskPrograms })),
    'cutout',
  )
  assert.equal(restartReason(run, inputs({}, { camera: [1, 0, 0, 0, 0, 1.0001] })), 'camera')
})

test('the denoiser, the bar and the wiper do not restart; the exposure does only past a factor of 16', () => {
  const run = runOf(inputs())
  assert.equal(
    restartReason(
      run,
      inputs({
        pathTracingDenoiseKind: false,
        pathTracingProgressBar: false,
        pathTracingSweepMode: true,
      }),
    ),
    undefined,
  )
  assert.equal(restartReason(run, inputs({}, { exposure: 15 })), undefined)
  assert.equal(restartReason(run, inputs({}, { exposure: 17 })), 'exposure')
  assert.equal(restartReason(run, inputs({}, { exposure: 1 / 17 })), 'exposure')
})

test('a restart resets the sample and keeps the frame index; a traced image counts one in both, in place', () => {
  const restarted = { iteration: 7, frameIndex: 40, lastDenoiserMode: 1 }
  restartCounters(restarted)
  assert.deepEqual(restarted, { iteration: 0, frameIndex: 40, lastDenoiserMode: 1 })
  const counters = { iteration: 7, frameIndex: 40, lastDenoiserMode: 1 }
  advanceCounters(counters, true, 0)
  assert.deepEqual(counters, { iteration: 8, frameIndex: 41, lastDenoiserMode: 0 })
  advanceCounters(counters, false, 1)
  assert.deepEqual(counters, { iteration: 8, frameIndex: 41, lastDenoiserMode: 1 })
})

test('a run holds copies: inputs written in place by the next image are compared, not shared', () => {
  const camera = new Float64Array([1, 0, 0, 0, 0, 1])
  const sky = new Float64Array([0.5, 0.25])
  const base = inputs({}, { camera, sky })
  const run = runOf(base)
  camera[5] = 2
  assert.equal(restartReason(run, base), 'camera')
  camera[5] = 1
  sky[0] = 0.75
  assert.equal(restartReason(run, base), 'sky')
})

test('a block holds the image’s numbers at the offsets of the layout, a stride apart, the bounce and the blend factor its own', () => {
  const blocks = createBlocks(3)
  const image: PathTracingBlockImage = {
    inverseViewProjection: Array.from({ length: 16 }, (_, i) => i),
    viewProjection: Array.from({ length: 16 }, (_, i) => 100 + i),
    eye: [1, 2, 3],
    baseExposure: 0.5,
    size: [640, 480],
    maxSamples: 64,
    iteration: 3,
    temporalSeed: 99,
    maxBounces: 8,
    misMode: 2,
    samplerType: 0,
    maxPathIntensity: 24,
    approximateCaustics: true,
    backgroundAlpha: 0,
    emissive: true,
    viewFlags: 0,
    visibleLights: 0,
    adaptive: false,
    lights: 5,
    pathCapacity: 4096,
    bounceLevels: 6,
    compactionDepth: 3,
    errorThreshold: 0.001,
    filterWidth: 3,
    passRounds: PT_PASS_ROUNDS,
  }
  assert.equal(writeBlock(blocks, 2, image, [64, 0, 64, 32], 4, 2), 2 * PT_VIEW_STRIDE)
  const at = PT_VIEW.at
  const base = (2 * PT_VIEW_STRIDE) / 4
  assert.equal(blocks.floats[base + at.inverseViewProjection + 5], 5)
  assert.equal(blocks.floats[base + at.viewProjection + 5], 105)
  assert.equal(blocks.floats[base + at.sampling + 1], 3)
  assert.deepEqual([...blocks.floats.subarray(base + at.eye, base + at.eye + 4)], [1, 2, 3, 0.5])
  assert.deepEqual([...blocks.words.subarray(base + at.tile, base + at.tile + 4)], [64, 0, 64, 32])
  assert.equal(blocks.words[base + at.flags + 3], 4)
  assert.deepEqual(
    [...blocks.floats.subarray(base + at.sampling + 2, base + at.sampling + 4)],
    [2, PT_PASS_ROUNDS],
  )
  assert.equal(blocks.floats[base + at.limits + 3], 0.25)
  assert.equal(blocks.words[base + at.counts + 3], queueListBase(6))
  assert.equal(blocks.words[base + at.counts + 2], 3)
  assert.equal(blocks.floats[(1 * PT_VIEW_STRIDE) / 4 + at.eye], 0)
  assert.ok(PT_VIEW.words * 4 <= PT_VIEW_STRIDE)
})

test('the traced atmosphere’s settings restart the accumulation', () => {
  const run = runOf(inputs())
  assert.equal(restartReason(run, inputs({ pathTracingExactSky: 1 })), 'settings')
  assert.equal(restartReason(run, inputs({ pathTracingMarchStepLimit: 100 })), 'settings')
  assert.equal(restartReason(run, inputs({ pathTracingVolumeSampleWeighting: 0 })), 'settings')
})

test('the traced clouds’ settings restart the accumulation', () => {
  const run = runOf(inputs())
  for (const change of [
    { pathTracingExactClouds: false },
    { pathTracingCloudSkipMapSize: 256 },
    { pathTracingCloudSkipMapSamples: 8 },
    { pathTracingCloudSkipMapView: true },
    { pathTracingCloudBounceMode: 2 },
    { pathTracingCloudRoughnessLimit: 0.5 },
  ])
    assert.equal(restartReason(run, inputs(change)), 'settings')
})

test('the view is cut in tiles that fit one storage binding, and the queue holds a count a bounce, two for the retried paths and four lists', () => {
  assert.deepEqual(tilesOf([100, 50], 64), [
    [0, 0, 64, 50],
    [64, 0, 36, 50],
  ])
  const device = {
    limits: { maxStorageBufferBindingSize: PT_STATE_BYTES * 64 * 64, maxBufferSize: 1 << 30 },
  } as GPUDevice
  assert.equal(tileSideOf(device, 2048), 64)
  assert.equal(tileSideOf(device, 32), 64)
  assert.equal(queueWords(8, 100), 8 + 2 + 400)
})

test('the sky table is twice the cube’s side rounded up to a power of two, held to the device; its bytes and the tracer’s grow with the view', () => {
  assert.equal(skyTableSize(256, 16384), 512)
  assert.equal(skyTableSize(100, 16384), 256)
  assert.equal(skyTableSize(2048, 2048), 2048)
  assert.equal(skyTableMips(512), 10)
  const small = pathTracingBytes([640, 480], 64, 8, 80, 256, 8, 8, 256)
  assert.ok(pathTracingBytes([1280, 960], 64, 8, 80, 256, 8, 8, 256) > 3 * small * 0.5)
  assert.ok(pathTracingBytes([640, 480], 64, 8, 80, 256, 8, 8, 1024) > small)
  assert.ok(small > 640 * 480 * 36 * 2)
})

test('the compaction depth is the setting, or the last bounce for a value under one or past it', () => {
  assert.equal(compactionDepthOf(6, 32), 6)
  assert.equal(compactionDepthOf(0, 32), 32)
  assert.equal(compactionDepthOf(-1, 32), 32)
  assert.equal(compactionDepthOf(40, 32), 32)
})

test('the budget counts the hit slot of the layout in use: sixteen bytes a path more only for a view of several closures', () => {
  const one = pathTracingBytes([640, 480], 64, 8, 80, 256, 8, 8, 256)
  assert.equal(pathTracingBytes([640, 480], 64, 8, 80, 256, 8, 8, 256, 0, false), one)
  assert.equal(pathTracingBytes([640, 480], 64, 8, 80, 256, 8, 8, 256, 0, true), one + 64 * 64 * 16)
})
