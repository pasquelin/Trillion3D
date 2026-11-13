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
import { NO_SCENE_MASKS } from '../rays/sceneTrace/sceneMaskPrograms.ts'
import { pathTracingAccumulating, releasePathTracing, stateOn } from './frameState.ts'
import { followRun, type SettledImage } from './frameRun.ts'
import { advanced } from './restart.ts'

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
  const rays = { sceneTrace: { cutoutRevision: () => 0 } }
  const settled = { state, settings: SETTINGS, size, air: false, sky: false, rays }
  followRun(rt, cam, settled as unknown as SettledImage, NO_SCENE_MASKS)
  state.counters = advanced(state.counters, true, 0)
  state.accumulating = state.counters.iteration < SETTINGS.pathTracingSamplesPerPixel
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
  assert.equal(pathTracingAccumulating(traceable.rt), true, 'its file to come: its first image owed')
})
