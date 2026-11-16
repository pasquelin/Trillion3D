// What the debug views' row wants (`debugViewsWanted`, `./wanted.ts`), read from a session's facts
// alone: each view by its mode or its setting, none where nothing asks one — the shadow maps' views
// of what the projection drew among them, which the renderer draws itself —, and the screen
// probes' views read from the session's store of their settings only where it stands: the row
// never makes it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { debugViewsWanted } from './wanted.ts'

/** The facts of a session the row reads: its mode, its settings, and what its images made. */
interface Facts {
  diagnostic?: string
  context?: Record<string, unknown>
  shadows?: { shadowShowClipmapStats: number; shadowShowStats: string }
  distanceFieldStats?: boolean
  surfaceCache?: Record<string, unknown>
  probes?: Record<string, unknown>
}

/** A session holding `facts`, as the row reads it. */
function session(facts: Facts = {}) {
  const probes = facts.probes
  return {
    run: { diagnostic: facts.diagnostic ?? 'beauty' },
    context: facts.context ?? {},
    lights: facts.shadows ? { vsm: { state: { maps: { shadows: facts.shadows } } } } : {},
    distanceFields:
      facts.distanceFieldStats === undefined
        ? undefined
        : { settings: { globalDistanceFieldDebugShowStats: facts.distanceFieldStats } },
    surfaceCache: facts.surfaceCache && { settings: facts.surfaceCache },
    bounce: probes ? { screen: { read: () => ({ values: probes }) } } : {},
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

test('the shadow maps’ statistics are wanted once the shadow maps hold them', () => {
  const none = { shadowShowClipmapStats: -1, shadowShowStats: '' }
  assert.equal(debugViewsWanted(session({ shadows: none })), false)
  assert.equal(debugViewsWanted(session({ shadows: { ...none, shadowShowClipmapStats: 0 } })), true)
  assert.equal(debugViewsWanted(session({ shadows: { ...none, shadowShowStats: 'clusters' } })), true)
  assert.equal(debugViewsWanted(session({ shadows: { ...none, shadowShowStats: 'basic' } })), false)
})

test('the global field’s page statistics are wanted by their setting', () => {
  assert.equal(debugViewsWanted(session({ distanceFieldStats: false })), false)
  assert.equal(debugViewsWanted(session({ distanceFieldStats: true })), true)
})

test('the surface cache’s views are wanted by their setting or their mode, once the cache stands', () => {
  assert.equal(debugViewsWanted(session({ diagnostic: 'surface-cache-scene-stats' })), false)
  assert.equal(
    debugViewsWanted(session({ diagnostic: 'surface-cache-scene-stats', surfaceCache: {} })),
    true,
  )
  assert.equal(debugViewsWanted(session({ surfaceCache: { surfaceCacheViewCards: true } })), true)
  assert.equal(debugViewsWanted(session({ surfaceCache: {} })), false)
})

test('the probes’ views are read from the store of their settings where it stands, never made by the row', () => {
  const bare = session({ diagnostic: 'material-properties' })
  assert.equal(debugViewsWanted(bare), false)
  assert.equal(bare.bounce.screen, undefined, 'the store not made')
  assert.equal(debugViewsWanted(session({ diagnostic: 'material-properties', probes: {} })), true)
  assert.equal(debugViewsWanted(session({ probes: { screenProbeGatherDebug: true } })), true)
  assert.equal(debugViewsWanted(session({ probes: {} })), false)
})
