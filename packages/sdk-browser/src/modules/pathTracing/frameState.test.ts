// The path tracer's state is each view's (`frameState.ts`): the run a view follows (`followRun`) is not started over by the images of
// another view drawn between two of its own — another camera, another size —, and a quiet view is drawn again for its own samples alone
// (`pathTracingAccumulating`), or for its first image of a scene the tracer can trace. Kept for the runtime, every view's run was one;
// and a scene it cannot trace asked an image for ever: the rest grid's row `pathTracing.pathTracing = true` (`restGridSettings5.test.ts`),
// on a main view and a view beside it, drew both at every image for good.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { PATH_TRACING_RULES } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { NO_SCENE_MASKS } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import {
  pathTracingAccumulating,
  releasePathTracing,
  releasePathTracingView,
  stateOn,
} from './frameState.ts'
import { followRun, type SettledImage } from './frameRun.ts'
import { noteTraceRefusal } from './ownRays.ts'
import { advanceCounters } from './restart.ts'
import { denoiseGpuOf, newDenoiseState } from './encodeDenoise.ts'

const device = {} as GPUDevice
const SETTINGS = resolveSettings(PATH_TRACING_RULES, { pathTracing: true })

/** A runtime of two views, the main one and one beside it, whose GPU group trades the view's key as a view switch does
 *  (`viewKey`): `draw` makes one of them the view drawn. Its scene has a ray-tracing file to read (`hasRayTracing`) unless
 *  `traceable` is false. */
function twoViews(traceable = true) {
  const gpu: { viewKey?: object } = {}
  const rayTracingFile = traceable ? () => new Promise(() => {}) : undefined
  const rt = {
    context: { pathTracing: true, rayTracingFile },
    gpu,
    layout: { selectionRoots: [] },
    lights: { store: { epoch: 1 } },
    run: { gate: { revisions: { scene: 1 } } },
    diag: { engineDiagnostic: () => {} },
  } as unknown as WebgpuPagesRuntime
  const keys = { main: {}, side: {} }
  return { rt, draw: (view: keyof typeof keys) => void (gpu.viewKey = keys[view]) }
}

/** A camera at `x` on the axis. */
const cameraAt = (x: number) =>
  ({
    world: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1],
    projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0],
  }) as unknown as EngineCamera

/** One image of the view `rt` draws, at `size` under `cam`: its run followed, a sample traced. */
function image(rt: WebgpuPagesRuntime, cam: EngineCamera, size: [number, number]) {
  const state = stateOn(rt, device)
  const rays = {
    sceneTrace: { cutoutRevision: () => 0, poseRevision: () => 0, stirRevision: () => 0 },
  }
  const settled = { state, settings: SETTINGS, size, air: false, sky: false, rays }
  followRun(rt, cam, settled as unknown as SettledImage, NO_SCENE_MASKS)
  advanceCounters(state.counters, true, 0)
  state.accumulating = state.counters.iteration < SETTINGS.pathTracingPixelSamples
  return state
}

test("a view drawn between two images of another leaves that one's run going: each view gathers its own samples", () => {
  const { rt, draw } = twoViews()
  const [main, side] = [cameraAt(0), cameraAt(5)]
  draw('main')
  const own = image(rt, main, [32, 32])
  for (let at = 1; at < 3; at++) {
    draw('side')
    assert.equal(pathTracingAccumulating(rt), true, 'the view beside draws its first image')
    const beside = image(rt, side, [48, 24])
    assert.notEqual(beside, own, 'the view beside keeps a state of its own')
    draw('main')
    assert.equal(image(rt, main, [32, 32]), own)
    assert.equal(own.counters.iteration, at + 1, "the main view's samples go on")
  }
  // The main view's samples reach their count: it rests, whatever the view beside still gathers.
  own.accumulating = false
  draw('side')
  assert.equal(pathTracingAccumulating(rt), true)
  draw('main')
  assert.equal(pathTracingAccumulating(rt), false, 'the main view, its count reached, rests')
  // A view no longer path traced lets its own state go, the other's kept.
  draw('side')
  releasePathTracing(rt)
  draw('main')
  assert.equal(stateOn(rt, device), own, "the main view's state outlives the other's release")
})

// The rest grid's scenes carry no acceleration structure: the tracer never had rays to cast, never drew its first image, and asked
// every image for it — the row drawn 250 images, "never rests".
test('a scene with no acceleration structure, read or to come, asks no image for a first path-traced one: the view rests', () => {
  const { rt, draw } = twoViews(false)
  draw('main')
  assert.equal(pathTracingAccumulating(rt), false, 'nothing to trace')
  const traceable = twoViews()
  traceable.draw('main')
  const owed = 'its file to come: its first image owed'
  assert.equal(pathTracingAccumulating(traceable.rt), true, owed)
})

// A refusal changes nothing a view shows and wakes nothing (the compile ledger's one rule): the view is lit as without the tracer. Kept
// drawing for it, a view whose run had begun drew every image for good once the device refused the trace or the resources — its
// samples never gathered, its `accumulating` left as the last image traced it.
test('a path tracer the device refuses, its own trace or its resources, asks no image; made again, its samples are asked', () => {
  const { rt, draw } = twoViews()
  draw('main')
  const state = image(rt, cameraAt(0), [32, 32])
  assert.equal(pathTracingAccumulating(rt), true, 'samples left')
  state.refused = { key: 'resources', room: 0 }
  assert.equal(pathTracingAccumulating(rt), false, 'its resources refused')
  state.refused = undefined
  noteTraceRefusal(rt, "a buffer would bind past the device's storage limit")
  assert.equal(pathTracingAccumulating(rt), false, 'its trace refused')
  noteTraceRefusal(rt, undefined)
  assert.equal(pathTracingAccumulating(rt), true, 'the trace made again: its samples asked')
})

test("a view's tracer let go is retired with the bytes its budget was asked for, its denoiser's too", () => {
  const gpu = fakeDevice()
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => 1 << 20 })
  const { rt, draw } = twoViews()
  draw('main')
  const state = stateOn(rt, gpu.device)
  const destroyed: string[] = []
  state.bytes = 300
  state.gpu = {
    device: gpu.device,
    inPlaceBytes: () => 20,
    destroy: () => void destroyed.push('tracer'),
  } as unknown as typeof state.gpu
  state.denoise.bytes = 100
  state.denoise.gpu = {
    device: gpu.device,
    destroy: () => void destroyed.push('denoiser'),
  } as unknown as typeof state.denoise.gpu
  const encoder = openEncoder(gpu.device, () => gpu.device.createCommandEncoder())
  releasePathTracingView(rt.gpu)
  assert.equal(ledger.room, (1 << 20) + 420, 'the bytes of both given back at once')
  assert.deepEqual(destroyed, [], 'the image being encoded may still name them')
  destroyRetired(gpu.device, encoder)
  assert.deepEqual(destroyed, ['tracer', 'denoiser'])
  assert.equal(ledger.room, 1 << 20, 'counted once')
})

test("a view drawn on another device lets go of the tracer's and the denoiser's resources of the first, neither credited to the new budget", () => {
  const { rt, draw } = twoViews()
  draw('main')
  const first = {} as GPUDevice
  const state = stateOn(rt, first)
  const destroyed: string[] = []
  state.gpu = {
    device: first,
    destroy: () => void destroyed.push('tracer'),
  } as unknown as typeof state.gpu
  state.denoise.bytes = 100
  state.denoise.gpu = {
    device: first,
    destroy: () => void destroyed.push('denoiser'),
  } as unknown as typeof state.denoise.gpu
  assert.equal(stateOn(rt, first), state)
  assert.deepEqual(destroyed, [], 'the same device keeps them')
  stateOn(rt, device)
  assert.deepEqual(destroyed, ['tracer', 'denoiser'])
  assert.equal(state.denoise.gpu, undefined)
  assert.equal(state.denoise.bytes, 0, 'no bytes of the old device held as the new one’s')
})

test('a denoiser made again for another size retires the one it replaces with the image that may still name it', () => {
  const gpu = fakeDevice()
  installGpuDeviceLedger(gpu.device, { limit: () => 1 << 30 })
  const state = newDenoiseState()
  const needs = { temporal: false, feature: false, fusion: false, patches: 1 }
  const first = denoiseGpuOf(gpu.device, state, [16, 16], needs)!
  const destroyed: unknown[] = []
  const destroy = first.destroy.bind(first)
  first.destroy = () => {
    destroyed.push(first)
    destroy()
  }
  const encoder = openEncoder(gpu.device, () => gpu.device.createCommandEncoder())
  const second = denoiseGpuOf(gpu.device, state, [32, 16], needs)
  assert.ok(second && second !== first)
  assert.deepEqual(destroyed, [], 'the image being encoded may still name it')
  destroyRetired(gpu.device, encoder)
  assert.deepEqual(destroyed, [first])
})
