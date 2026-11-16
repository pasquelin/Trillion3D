// What the debug views' row wants (`debugViewsWanted`, `./wanted.ts`), read from a session's mode
// and settings alone: each view by its mode or its setting as the context holds it — never the
// copies the frame's encode refreshes (the shadow maps', the distance fields', the surface cache's),
// which the frame's entry and the preparation read ahead of —, none where nothing asks one — the
// shadow maps' views of what the projection drew among them, which the renderer draws itself —,
// and the screen probes' views read from the session's reader of their settings only where it
// stands: the row never makes it, nor the store of their kernels. The module's views
// (`INSTRUMENTS_MODULE.views`), which an editor's list of views follows it by, are the modes the
// row wants alone, every other mode none.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { DIAGNOSTICS } from '../../../../sdk-core/src/diagnostic/views.ts'
import { INSTRUMENTS_MODULE } from '../../../../sdk-core/src/modules/instruments/descriptor.ts'
import { debugViewsWanted } from './wanted.ts'

/** The facts of a session the row reads: its mode, its settings, the reader of its probes'
 *  settings, and the copies of the settings its last image's encode left (`stale`). */
interface Facts {
  diagnostic?: string
  context?: Record<string, unknown>
  probes?: Record<string, unknown>
  stale?: Record<string, unknown>
}

/** A session holding `facts`, as the row reads it. */
function session(facts: Facts = {}) {
  const { probes, stale } = facts
  return {
    run: { diagnostic: facts.diagnostic ?? 'beauty' },
    context: facts.context ?? {},
    lights: stale ? { vsm: { state: { maps: { shadows: stale } } } } : {},
    distanceFields: stale && { settings: stale },
    surfaceCache: stale && { settings: stale },
    bounce: probes ? { screenSettings: () => ({ values: probes }) } : {},
  } as unknown as WebgpuPagesRuntime
}

test('a session that asks no view wants none, nor for the shadow maps’ views of the projection', () => {
  assert.equal(debugViewsWanted(session()), false)
  assert.equal(debugViewsWanted(session({ diagnostic: 'virtual-shadow-map-shadow-factor' })), false)
  assert.equal(debugViewsWanted(session({ diagnostic: 'clusters' })), false)
})

test('each view asked by its mode is wanted', () => {
  for (const diagnostic of [
    'virtual-shadow-map-shadow-casters',
    'virtual-shadow-map-clipmap-virtual-space',
    'rect-light-atlas',
    'light-profile-atlas',
  ])
    assert.equal(debugViewsWanted(session({ diagnostic })), true, diagnostic)
})

test('each view asked by its setting is wanted', () => {
  for (const context of [
    { oitDebug: 2 },
    { lightGridDebug: 1 },
    { translucencyVolumeDebug: true },
    { rectLightAtlasDebug: true },
    { lightProfileAtlasDebug: true },
  ])
    assert.equal(debugViewsWanted(session({ context })), true, JSON.stringify(context))
  // The sorted translucency's figures are asked of the separate translucency alone.
  assert.equal(debugViewsWanted(session({ context: { oitDebug: 1 } })), false)
})

test('the shadow maps’ statistics are wanted by their settings, before any image drew shadows', () => {
  assert.equal(debugViewsWanted(session({ context: { shadowShowClipmapStats: -1 } })), false)
  assert.equal(debugViewsWanted(session({ context: { shadowShowClipmapStats: 0 } })), true)
  assert.equal(debugViewsWanted(session({ context: { shadowShowStats: 'clusters' } })), true)
  assert.equal(debugViewsWanted(session({ context: { shadowShowStats: 'basic' } })), false)
})

test('the global field’s, the clouds’ and the surface cache’s views are wanted by their settings or the mode, before any image', () => {
  for (const context of [
    { globalDistanceFieldDebugShowStats: true },
    { cloudShadowMapDebug: true },
    { cloudSkyAODebug: true },
    { surfaceCacheViewCards: true },
    { surfaceCacheLightingStats: 2 },
  ])
    assert.equal(debugViewsWanted(session({ context })), true, JSON.stringify(context))
  assert.equal(debugViewsWanted(session({ diagnostic: 'surface-cache-scene-stats' })), true)
})

test('what the last image’s encode left of the settings is never read: a setting written since is', () => {
  const stale = {
    shadowShowClipmapStats: 0,
    shadowShowStats: 'clusters',
    globalDistanceFieldDebugShowStats: true,
    surfaceCacheViewCards: true,
  }
  assert.equal(debugViewsWanted(session({ stale })), false, 'the settings now ask none')
  const asked = {
    context: { surfaceCacheViewCards: true },
    stale: { surfaceCacheViewCards: false },
  }
  assert.equal(debugViewsWanted(session(asked)), true, 'the setting written since the last image')
})

test('the probes’ views are read from the reader of their settings where it stands, never made by the row', () => {
  assert.equal(debugViewsWanted(session({ diagnostic: 'material-properties', probes: {} })), true)
  assert.equal(debugViewsWanted(session({ probes: { screenProbeGatherDebug: true } })), true)
  assert.equal(debugViewsWanted(session({ probes: {} })), false)
})

test('where no reader of the probes’ settings stands, their views are read from the mode and the context', () => {
  for (const diagnostic of [
    'material-properties',
    'radiance-cache-stats',
    'scene-visualization',
    'screen-probe-gather-debug',
    'reflection-traces',
    'radiance-cache-probes',
  ]) {
    const bare = session({ diagnostic })
    assert.equal(debugViewsWanted(bare), true, diagnostic)
    assert.equal(bare.bounce.screenSettings, undefined, 'the reader not made')
    assert.equal(bare.bounce.screen, undefined, 'the store not made')
  }
  assert.equal(debugViewsWanted(session({ context: { screenProbeGatherDebug: true } })), true)
  assert.equal(debugViewsWanted(session({ context: { radianceCacheVisualize: 2 } })), true)
  assert.equal(debugViewsWanted(session()), false)
})

test('the module’s views are the modes its row wants alone, in the order they are declared', () => {
  const wanted = Object.keys(DIAGNOSTICS).filter((diagnostic) =>
    debugViewsWanted(session({ diagnostic })),
  )
  assert.deepEqual([...INSTRUMENTS_MODULE.views], wanted)
})
