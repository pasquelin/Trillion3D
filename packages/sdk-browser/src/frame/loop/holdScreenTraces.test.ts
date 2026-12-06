// The screen traces' histories follow a change by blending — the reflections' temporal filter one eighth an image, the denoiser's
// accumulation up to its targeted weight —: a view held before they forget it keeps for ever what the motion left in them. A view
// whose last image ran a screen trace with its history is drawn till the images that history forgets a change in have passed since
// its last change; one whose last image ran none, or ran it with no history, owes nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unsettledMask, unsettledReasons } from './unsettled.ts'
import { settledRt } from './hold.fixture.ts'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { defaultReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SCREEN_SPACE_TRACING_RULES,
  type ScreenSpaceTracingOptions,
} from '../../../../sdk-core/src/contracts/screenSpaceTracingOptions.ts'
import {
  screenIndirectHistoryMost,
  screenReflectionHistoryMost,
  stampScreenHistory,
} from '../../lighting/screenSpaceTracing/settling.ts'
import { SCREEN_REFLECTION_FILTER_MOST } from '../../lighting/screenSpaceTracing/temporalWgsl.ts'
import {
  INDIRECT_HISTORY_MOST,
  REFLECTION_HISTORY_MOST,
} from '../../lighting/screenSpaceTracing/denoise/accumulationWgsl.ts'

const settings = (options: ScreenSpaceTracingOptions = {}) =>
  resolveSettings(SCREEN_SPACE_TRACING_RULES, options)

/** A settled runtime whose view keeps its lit image (`keepsLitImage`), its reflections' seventh image staged — the scene's trace
 *  not run in it (its depth another image's) —; its view last changed at image 261. */
function stagedRt() {
  const rt = settledRt()
  const frame = { image: 7, settings: defaultReflections() }
  rt.gpu.reflection = { lit: { held: { valid: true } }, frame, depthImage: 6 } as never
  Object.assign(rt.vis, { gpuHiz: {} })
  Object.assign(rt.gpu, { hdrTexture: {}, deferred: {} })
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 261
  rt.run.gate.hold.noise.changedAt = 261
  return { rt, frame }
}

const at = (rt: ReturnType<typeof stagedRt>['rt'], image: number) => {
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = image
  return unsettledReasons(unsettledMask(rt))
}

// Mutants: the denoiser's accumulation read as the filter (`REFLECTION_HISTORY_MOST` made `SCREEN_REFLECTION_FILTER_MOST`), red; the
// filter read where the anti-aliasing accumulates and does not ask it (`screenReflectionTemporalRequired(…)` made `true`), red.
test('the screen histories average the images their shaders keep, where the settings run them', () => {
  assert.equal(screenReflectionHistoryMost(settings(), false), SCREEN_REFLECTION_FILTER_MOST)
  assert.equal(screenReflectionHistoryMost(settings(), true), 0, 'the anti-aliasing accumulates')
  const asked = settings({ screenReflectionTemporal: true })
  assert.equal(screenReflectionHistoryMost(asked, true), SCREEN_REFLECTION_FILTER_MOST)
  const denoised = settings({ screenReflectionDenoiser: true })
  assert.equal(screenReflectionHistoryMost(denoised, false), REFLECTION_HISTORY_MOST)
  const still = settings({
    screenReflectionDenoiser: true,
    screenReflectionDenoiserTemporal: false,
  })
  assert.equal(screenReflectionHistoryMost(still, false), 0, 'a denoiser that does not accumulate')
  assert.equal(screenIndirectHistoryMost(settings()), INDIRECT_HISTORY_MOST)
  assert.equal(screenIndirectHistoryMost(settings({ screenGiDenoiserTemporal: false })), 0)
  assert.equal(screenIndirectHistoryMost(settings({ screenGiDenoiser: false })), 0)
})

test('screen reflections filtered in time keep a changed view drawn till their filter forgets the change', () => {
  const { rt } = stagedRt()
  stampScreenHistory(rt, 'reflections', screenReflectionHistoryMost(settings(), false))
  const forget = imagesToForget(SCREEN_REFLECTION_FILTER_MOST)
  assert.deepEqual(at(rt, 265), ['reflections'], 'four images after the camera stopped')
  assert.deepEqual(at(rt, 261 + forget - 1), ['reflections'], 'the last image before')
  assert.deepEqual(at(rt, 261 + forget), [], 'the filter has forgotten the change')
})

test('a screen indirect light that accumulates keeps a changed view drawn till its accumulation forgets the change', () => {
  const { rt } = stagedRt()
  stampScreenHistory(rt, 'indirect', screenIndirectHistoryMost(settings()))
  const forget = imagesToForget(INDIRECT_HISTORY_MOST)
  assert.deepEqual(at(rt, 265), ['screenIndirect'], 'four images after the camera stopped')
  assert.deepEqual(at(rt, 261 + forget - 1), ['screenIndirect'], 'the last image before')
  assert.deepEqual(at(rt, 261 + forget), [], 'the accumulation has forgotten the change')
})

test('screen traces owe nothing where the last image ran none or ran them with no history, nor in a view of no light', () => {
  const { rt, frame } = stagedRt()
  stampScreenHistory(rt, 'reflections', 0)
  stampScreenHistory(rt, 'indirect', 0)
  assert.deepEqual(at(rt, 265), [], 'no history kept')
  stampScreenHistory(rt, 'reflections', SCREEN_REFLECTION_FILTER_MOST)
  stampScreenHistory(rt, 'indirect', INDIRECT_HISTORY_MOST)
  assert.deepEqual(at(rt, 265), ['reflections', 'screenIndirect'])
  frame.image = 8
  assert.deepEqual(at(rt, 265), [], 'the last image staged ran no screen trace')
  frame.image = 7
  const overrides = rt.views.active.overrides
  rt.views.active = { ...rt.views.active, overrides: { ...overrides, reflections: false } }
  assert.deepEqual(
    at(rt, 265),
    ['screenIndirect'],
    'a view that reflects nothing waits for no reflection',
  )
  rt.views.active = {
    ...rt.views.active,
    overrides: { ...overrides, skyMeshCapture: { depthBuffer: false, empty() {} } },
  }
  assert.deepEqual(at(rt, 265), [], 'a view that draws no light')
})
