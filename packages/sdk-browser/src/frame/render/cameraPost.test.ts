// The context a view reads its settings in: the session's own for a camera with no post-process —
// nothing made —, else the camera's settings over it as Unreal's `OverridePostProcessSettings` takes
// them, a number blended by the weight, the rest set whole; made again once something it reads moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import {
  readingDiffers,
  resolveSettingsStamped,
  settingsRevision,
  settingsWritten,
  trackSettings,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import { EXPOSURE_RULES } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { cameraContext, enterCameraContext, viewSharpness, viewVignette } from './cameraPost.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** A session's context holding `held`, tracked as a session's is. */
const sessionContext = (held: Record<string, unknown> = {}) =>
  trackSettings({ ...held } as unknown as EngineContext)
/** The session's camera drawn from `page`. */
const drawnFrom = (page?: Camera) => ({ drawnFrom: page }) as ViewCamera
const read = (context: EngineContext, field: string) =>
  (context as unknown as Record<string, unknown>)[field]

test('a camera with no post-process, or a weight of 0 or less, reads the session’s own context', () => {
  const base = sessionContext()
  const page = new Camera('perspective')
  assert.equal(cameraContext(base, drawnFrom(page)), base)
  assert.equal(cameraContext(base, drawnFrom()), base, 'a camera no page drew from')
  page.postProcessSettings = { exposureBias: 3 }
  page.postProcessBlendWeight = 0
  assert.equal(cameraContext(base, drawnFrom(page)), base)
  page.postProcessBlendWeight = -1
  assert.equal(cameraContext(base, drawnFrom(page)), base)
})

test('a number is blended by the weight from the world’s, the rest set whole, the world’s kept elsewhere', () => {
  const base = sessionContext({ exposureBias: 1, whiteTemperature: 5000, filmGrainIntensity: 0.25 })
  const page = new Camera('perspective')
  page.postProcessSettings = {
    exposureBias: 3,
    whiteTemperature: 7000,
    colorSaturationMaster: 0,
    exposureMethod: 'manual',
    rayTracedAmbientOcclusionIntensity: 0.5,
  }
  page.postProcessBlendWeight = 0.25
  const context = cameraContext(base, drawnFrom(page))
  assert.equal(read(context, 'exposureBias'), 1.5, 'a quarter of the way')
  assert.equal(read(context, 'whiteTemperature'), 5500)
  assert.equal(
    read(context, 'colorSaturationMaster'),
    0.75,
    'from the default where the world sets none',
  )
  assert.equal(read(context, 'exposureMethod'), 'manual', 'a choice: set whole')
  assert.equal(
    read(context, 'rayTracedAmbientOcclusionIntensity'),
    0.5,
    'set whole, as Unreal sets it',
  )
  assert.equal(read(context, 'filmGrainIntensity'), 0.25, 'a field the camera leaves: the world’s')
  page.postProcessBlendWeight = 4
  assert.equal(
    read(cameraContext(base, drawnFrom(page)), 'exposureBias'),
    3,
    'a weight past 1 is 1',
  )
})

test('the view’s context is one object while the camera’s settings and weight hold, the world’s read live', () => {
  const base = sessionContext({ exposureBias: 1 })
  const page = new Camera('perspective')
  page.postProcessSettings = { exposureBias: 3 }
  const first = cameraContext(base, drawnFrom(page))
  assert.equal(cameraContext(base, drawnFrom(page)), first)
  assert.equal(settingsRevision(first), settingsRevision(base), 'tracked: its readings are held')
  ;(base as unknown as Record<string, unknown>).exposureBias = 2
  settingsWritten(base)
  assert.equal(cameraContext(base, drawnFrom(page)), first, 'the world’s settings moved: kept')
  assert.equal(read(first, 'exposureBias'), 3, 'a weight of 1: the camera’s whole')
  page.postProcessBlendWeight = 0.5
  const second = cameraContext(base, drawnFrom(page))
  assert.notEqual(second, first, 'the weight moved')
  assert.equal(read(second, 'exposureBias'), 2.5)
  ;(base as unknown as Record<string, unknown>).exposureBias = 0
  settingsWritten(base)
  assert.equal(read(second, 'exposureBias'), 1.5, 'blended again from the world’s new value')
  page.postProcessSettings = { exposureBias: 4 }
  assert.notEqual(cameraContext(base, drawnFrom(page)), second, 'the settings moved')
  assert.notEqual(cameraContext(sessionContext(), drawnFrom(page)), second, 'another session')
})

test('the view’s context reads the session’s live and writes into it: a load a frame starts lands there', () => {
  const base = sessionContext({ viewport: [4, 2] })
  const page = new Camera('perspective')
  page.postProcessSettings = { filmGrainIntensity: 0.5 }
  const context = cameraContext(base, drawnFrom(page))
  ;(base as unknown as Record<string, unknown>).later = 'joined'
  assert.equal(read(context, 'later'), 'joined', 'a field the session took since')
  ;(context as unknown as Record<string, unknown>).rayTracing = 'file'
  assert.equal(read(base, 'rayTracing'), 'file', 'written into the session’s')
  assert.ok('filmGrainIntensity' in context && 'viewport' in context)
  const spread = { ...context } as Record<string, unknown>
  assert.equal(spread.filmGrainIntensity, 0.5, 'a copy carries the camera’s settings')
  assert.deepEqual(spread.viewport, [4, 2], 'and the session’s')
  assert.equal(read(base, 'filmGrainIntensity'), undefined, 'the session’s own left as it was')
})

test('the vignette and sharpening are the world’s, the camera’s blended over them where it sets them', () => {
  const page = new Camera('perspective')
  page.postProcessSettings = { vignette: 1 }
  page.postProcessBlendWeight = 0.5
  const lights = { store: { environment: { vignette: 0.2, sharpness: 2 } } }
  const rt = {
    context: cameraContext(sessionContext(), drawnFrom(page)),
    lights,
  } as unknown as WebgpuPagesRuntime
  assert.ok(Math.abs(viewVignette(rt) - 0.6) < 1e-12, 'half way from 0.2 to 1')
  assert.equal(viewSharpness(rt), 2, 'the world’s: the camera sets none')
  page.postProcessSettings = { sharpness: 4 }
  rt.context = cameraContext(sessionContext(), drawnFrom(page))
  assert.equal(viewSharpness(rt), 3)
  assert.equal(viewVignette(rt), 0.2)
  rt.context = sessionContext()
  assert.equal(viewVignette(rt), 0.2, 'no camera post-process: the world’s')
})

test('a view drawn in another context than its last image’s breaks its held image, never at its first', (t) => {
  const base = sessionContext()
  const page = new Camera('perspective')
  const gate = { breakView: (_cause: number) => {} }
  const breaks = t.mock.method(gate, 'breakView')
  const rt = {
    context: base,
    views: { active: {} },
    run: { gate },
  } as unknown as WebgpuPagesRuntime
  assert.equal(enterCameraContext(rt, drawnFrom(page)), base)
  assert.equal(enterCameraContext(rt, drawnFrom(page)), base)
  assert.equal(breaks.mock.callCount(), 0, 'its first image, then the same context: nothing broken')
  page.postProcessSettings = { exposureBias: 2 }
  const own = enterCameraContext(rt, drawnFrom(page))
  assert.notEqual(own, base)
  assert.deepEqual(breaks.mock.calls[0]?.arguments, [CAUSE.cameraPost])
  enterCameraContext(rt, drawnFrom(page))
  assert.equal(breaks.mock.callCount(), 1, 'held again once drawn in it')
  page.postProcessSettings = { exposureBias: 2 }
  page.postProcessBlendWeight = 1
  assert.equal(enterCameraContext(rt, drawnFrom(page)), own, 'the same settings written again')
  assert.equal(breaks.mock.callCount(), 1, 'draw nothing again')
})

test('another world’s writes, every frame, never break a still view drawn in its camera’s context', (t) => {
  const mine = sessionContext({ exposureBias: 1 }),
    other = sessionContext({ exposureBias: 1 })
  const page = new Camera('perspective')
  page.postProcessSettings = { exposureBias: 3 }
  page.postProcessBlendWeight = 0.5
  const gate = { breakView: (_cause: number) => {} }
  const breaks = t.mock.method(gate, 'breakView')
  const rt = {
    context: mine,
    views: { active: {} },
    run: { gate },
  } as unknown as WebgpuPagesRuntime
  const reading = {} as Record<string, unknown>
  const used = {} as Record<string, unknown>
  // One still image of the view: its context entered, its exposure read and compared with the
  // reading its last image was drawn with, as the finishing asks (`finishMoving`).
  const image = () => {
    const context = enterCameraContext(rt, drawnFrom(page))
    resolveSettingsStamped(EXPOSURE_RULES, context as never, reading as never)
    const moved = readingDiffers(EXPOSURE_RULES, used as never, reading as never)
    if (moved) Object.assign(used, reading)
    return moved
  }
  assert.equal(image(), true, 'its first image')
  for (let frame = 0; frame < 4; frame++) {
    ;(other as unknown as Record<string, unknown>).exposureBias = frame
    settingsWritten(other)
    assert.equal(image(), false, 'the other world’s write leaves this view’s settings')
  }
  assert.equal(breaks.mock.callCount(), 0, 'held through them all')
  assert.equal(used.exposureBias, 2)
  ;(mine as unknown as Record<string, unknown>).exposureBias = 2
  settingsWritten(mine)
  assert.equal(image(), true, 'its own world’s write is read through the camera’s blend')
  assert.equal(used.exposureBias, 2.5)
  assert.equal(breaks.mock.callCount(), 0)
})

test('a camera’s context over a context nothing tracks is not tracked: a value its host writes in place is read at the next reading', () => {
  // A kit's context: its host writes it in place and tells nothing (`settingsWritten`).
  const base = { exposureBias: 1 } as unknown as EngineContext
  const page = new Camera('perspective')
  page.postProcessSettings = { exposureBias: 3 }
  page.postProcessBlendWeight = 0.5
  const context = cameraContext(base, drawnFrom(page))
  assert.ok(Number.isNaN(settingsRevision(context)), 'not tracked: read each time')
  const reading = {} as Record<string, unknown>
  resolveSettingsStamped(EXPOSURE_RULES, context as never, reading as never)
  assert.equal(reading.exposureBias, 2, 'half of the way from the host’s')
  ;(base as unknown as Record<string, unknown>).exposureBias = 3
  resolveSettingsStamped(EXPOSURE_RULES, context as never, reading as never)
  assert.equal(reading.exposureBias, 3, 'written in place: read at the next reading')
})

test('a camera that outlives its session holds nothing of that session’s context', async () => {
  const page = new Camera('perspective')
  page.postProcessSettings = { exposureBias: 3 }
  // A session that drew the camera's view once, then closed: nothing of it is held here.
  const closed = () => {
    const session = sessionContext({ exposureBias: 1 })
    cameraContext(session, drawnFrom(page))
    return new WeakRef(session)
  }
  const gone = closed()
  assert.ok(
    await collectUntil(() => gone.deref() === undefined),
    'the closed session’s context is let go',
  )
  assert.equal(page.postProcessSettings?.exposureBias, 3, 'the camera lives on')
})
