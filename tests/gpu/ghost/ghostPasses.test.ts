// Which law reads a ghost chart (`ghostPasses.ts`, `PassLaw.spreads`), with no GPU: a pass that
// carries its mover's mark past its boxes — the view probes' bounce, the shadow maps' filtered
// tail, the reflections' imprints, the screen traces' reads of the last image — is read against
// worlds that always stood at its poses, and so is a chart of every pass at once, where any
// spreads; the image's history keeps its mover inside its boxes, beside a twin. The store the image's history rounds its pixels into is read where the
// smoothing runs and the pass under test keeps a history, none elsewhere. Each pass is proved at the
// presets its rows of the engine's quality table run it by a path of its own, none where it is off,
// the diffuse grid's gather owed a law.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lawOf, presetsBy, storeBits } from './ghostPasses.ts'
import { imagesToForget } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'
import {
  INDIRECT_HISTORY_MOST,
  REFLECTION_HISTORY_MOST,
} from '../../../packages/sdk-browser/src/lighting/screenSpaceTracing/denoise/accumulationWgsl.ts'
import { SCREEN_REFLECTION_FILTER_MOST } from '../../../packages/sdk-browser/src/lighting/screenSpaceTracing/temporalWgsl.ts'
import { resolveSettings } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import {
  SCREEN_SPACE_TRACING_RULES,
  type ScreenSpaceTracingOptions,
} from '../../../packages/sdk-core/src/contracts/screenSpaceTracingOptions.ts'

// Mutants: the bounce, the shadow maps or the reflections kept inside their boxes (`spreads: true`
// made `spreads: false` in `BOUNCE`, `SHADOW_MAPS` or `REFLECTIONS`), each red; every pass
// spreading only where each does (`all.some(` made `all.every(`), red on every pass.
test('the bounce, the shadow maps, the reflections and every pass at once carry the mark past the boxes; the image’s history keeps it in', () => {
  for (const history of ['bounce', 'shadowMaps', 'reflections', 'every'] as const)
    assert.equal(lawOf(history).spreads, true, history)
  assert.equal(lawOf('temporal').spreads, false, 'the image’s history')
})

// Mutants: the smoothing off given the rounding (`world.temporalAntialiasing === 'off' ||` dropped),
// red on the world without it; a pass that keeps no history given it (`forget === 0 ||` dropped),
// red on the shadow maps'.
test('the store the history rounds into is read where the smoothing runs and the pass keeps a history', () => {
  const packed = { gpu: { temporal: { shape: { formats: { color: 'rg11b10ufloat' as const } } } } }
  const core = { gpu: { temporal: { shape: { formats: { color: 'rgba16float' as const } } } } }
  const on = { temporalAntialiasing: 'medium' as const }
  assert.deepEqual(storeBits(10, packed, on), [6, 6, 5], 'the 11-11-10 floats')
  assert.deepEqual(storeBits(10, core, on), [10, 10, 10], 'half floats')
  assert.equal(storeBits(10, packed, { temporalAntialiasing: 'off' }), null, 'no smoothing')
  assert.equal(storeBits(0, packed, on), null, 'a pass that keeps no history')
  assert.equal(storeBits(10, { gpu: { temporal: undefined } }, on), null, 'no history made')
})

// Mutants: of alike rows the coarsest kept (`if (!off(row)) finest.set(…)` made
// `if (!off(row) && ![...finest.keys()].includes(JSON.stringify(row))) finest.set(…)`), red on the
// reflections; the field's gather proved by the probes' law (`off(row) || field(row)` made
// `off(row)`), red on the bounce; a pass's off row proved (`if (!off(row))` made `if (true)`), red on
// the bounce and the reflections.
test('each pass is proved at the presets its rows run it at by a path of its own, the field’s gather owed', () => {
  const all = ['smooth', 'balanced', 'fine', 'max', 'cinematic']
  assert.deepEqual(lawOf('temporal').presets, all, 'the smoothing: a level a preset')
  assert.deepEqual(lawOf('shadowMaps').presets, all, 'the shadows: a row a preset')
  assert.deepEqual(lawOf('reflections').presets, ['fine', 'max', 'cinematic'], 'none at smooth')
  assert.deepEqual(lawOf('bounce').presets, ['fine', 'max', 'cinematic'])
  assert.deepEqual(Object.keys(lawOf('bounce').owed), ['balanced'], 'the diffuse grid')
  assert.deepEqual(lawOf('every').presets, ['smooth', 'fine', 'max', 'cinematic'])
  assert.deepEqual(Object.keys(lawOf('every').owed), ['balanced'])
  // A preset a pass's table writes no row for writes nothing of it: the defaults, `max`'s
  // (`runtime/qualityLevels.ts`) — `cinematic` here, alike `max`, the finer kept.
  const rows = { smooth: { a: 0 }, balanced: { a: 1 }, fine: { a: 1 } }
  const off = (row: Readonly<Record<string, unknown>>) => row.a === 0
  assert.deepEqual(presetsBy(rows, off), ['fine', 'cinematic'], 'the finest of alike')
  const own = { ...rows, cinematic: { a: 2 } }
  assert.deepEqual(presetsBy(own, off), ['fine', 'max', 'cinematic'], 'a row of its own')
})

// Mutants: the screen traces kept inside their boxes (`spreads: true` made `spreads: false` in
// `SCREEN_TRACES`), red; their law read whatever the view's method (`values.reflectionTraceKind ===
// 'screen'` and `values.globalIlluminationMethod === 'screen'` made `true`), red on the scene's;
// the reflections' or the indirect light's history left out (`screenReflectionHistoryMost(values,
// temporal)` or `screenIndirectHistoryMost(values)` made `0`), red on its count.
test('the screen traces spread, forget by the histories the engine counts where the view names them, at one preset', () => {
  const law = lawOf('screenTraces')
  assert.equal(law.spreads, true)
  assert.deepEqual(law.presets, ['cinematic'], 'no preset writes their settings: the finest')
  const rt = { gpu: { temporal: undefined } } as unknown as Parameters<typeof law.forgets>[0]
  const forgets = (options: ScreenSpaceTracingOptions) =>
    law.forgets(rt, {
      screenSpaceTracing: resolveSettings(SCREEN_SPACE_TRACING_RULES, options),
    } as unknown as Parameters<typeof law.forgets>[1])
  assert.equal(forgets({}), 0, 'the scene’s method: no screen history')
  assert.equal(
    forgets({ reflectionTraceKind: 'screen' }),
    imagesToForget(SCREEN_REFLECTION_FILTER_MOST),
    'one eighth an image',
  )
  const both = { reflectionTraceKind: 'screen', globalIlluminationMethod: 'screen' } as const
  assert.equal(forgets(both), imagesToForget(INDIRECT_HISTORY_MOST), 'the accumulation, the longer')
  assert.equal(
    forgets({ ...both, screenGiDenoiserTemporal: false }),
    imagesToForget(SCREEN_REFLECTION_FILTER_MOST),
  )
  const denoised = { reflectionTraceKind: 'screen', screenReflectionDenoiser: true } as const
  assert.equal(
    forgets(denoised),
    imagesToForget(REFLECTION_HISTORY_MOST),
    'the denoiser’s accumulation',
  )
})
