import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PROBE_COUNTER_WORDS,
  probeDebugOf,
  probeDebugShown,
  probeCacheStatsLines,
  viewProbeCounterLines,
  tileStatsLines,
} from './probeTables.ts'
import { DIAGNOSTICS } from '../../../../../sdk-core/src/diagnostic/views.ts'
import { INTEGRATE_TILE_COUNTS_AT } from '../../bounce/screen/viewProbeLayout.ts'

const values = (changes: Partial<Parameters<typeof probeDebugOf>[0]> = {}) => ({
  viewProbeProbeCacheStats: false,
  viewProbeGatherDebug: false,
  viewProbeTileDebugMode: false,
  viewProbeGatherDebugProbePlacement: 0 as number,
  viewProbeGatherVisualizeTraces: false,
  viewProbeGatherVisualizeTracesFreeze: false,
  visualizeUseShaderPrintForTraces: true,
  visualizeToneMap: true,
  visualizeMode: 0,
  visualizeSurfaceAtlasFeedback: false,
  reflectionVisualizeTraces: false,
  probeCacheVisualize: 0,
  probeCacheVisualizeRadiusScale: 1,
  probeCacheVisualizeClipmapIndex: -1,
  visualizeSceneTraceProbeCache: false,
  visualizeHiResSurface: true,
  visualizeMinTraceDistance: 0,
  visualizeMaxTraceDistance: 100000,
  visualizeHardwareRayTracing: true,
  visualizeCullingMode: 0,
  debugCursorX: -1,
  debugCursorY: -1,
  ...changes,
})

test('a probe view shows when its setting is on or its mode is chosen, and none otherwise', () => {
  assert.equal(probeDebugShown(probeDebugOf(values(), 'beauty')), false)
  assert.deepEqual(probeDebugOf(values({ viewProbeGatherDebug: true }), 'beauty'), {
    probeCacheStats: false,
    gatherCounters: true,
    tileStats: false,
    placement: 0,
    traces: false,
    tracesFrozen: false,
    tracesDepthTested: false,
    tracesTonemapped: true,
    reflectionTraces: false,
    materialProperties: false,
    radianceProbes: 0,
    radianceProbeRadius: 0.05,
    radianceProbeLevel: -1,
    sceneVisualization: false,
    sceneMode: 3,
    sceneSurfaceAtlasFeedback: false,
    sceneTraceProbeCache: false,
    sceneHiRes: true,
    sceneMinTrace: 0,
    sceneMaxTrace: 100000,
    sceneHardware: true,
    sceneCulling: 0,
    sceneToneMap: true,
    cursor: [-1, -1],
  })
  assert.equal(probeDebugOf(values(), 'probe-cache-stats').probeCacheStats, true)
  assert.equal(probeDebugOf(values(), 'view-probe-traces').traces, true)
  assert.equal(probeDebugOf(values(), 'reflection-traces').reflectionTraces, true)
  assert.equal(probeDebugOf(values(), 'material-properties').materialProperties, true)
  assert.equal(probeDebugOf(values(), 'beauty').materialProperties, false)
  assert.equal(probeDebugOf(values(), 'probe-cache-probes').radianceProbes, 1)
  assert.equal(probeDebugOf(values({ probeCacheVisualize: 2 }), 'beauty').radianceProbes, 2)
  assert.equal(probeDebugShown(probeDebugOf(values(), 'scene-visualization')), true)
  // A mode number shows the scene view without the diagnostic mode; the diagnostic alone shows mode 3.
  assert.equal(probeDebugOf(values({ visualizeMode: 8 }), 'beauty').sceneVisualization, true)
  assert.equal(probeDebugOf(values({ visualizeMode: 8 }), 'beauty').sceneMode, 8)
  assert.equal(probeDebugOf(values(), 'scene-visualization').sceneMode, 3)
  assert.equal(
    probeDebugOf(values({ visualizeHardwareRayTracing: false }), 'beauty').sceneHardware,
    false,
  )
  assert.equal(probeDebugOf(values({ visualizeCullingMode: 2 }), 'beauty').sceneCulling, 2)
  assert.equal(
    probeDebugOf(values({ viewProbeGatherVisualizeTraces: true }), 'beauty').traces,
    true,
  )
  assert.equal(probeDebugOf(values(), 'view-probe-gather-debug').gatherCounters, true)
  assert.equal(probeDebugOf(values(), 'view-probe-tile-stats').tileStats, true)
  assert.equal(probeDebugOf(values(), 'view-probe-placement').placement, 1)
  assert.equal(
    probeDebugOf(values({ viewProbeGatherDebugProbePlacement: 3 }), 'beauty').placement,
    3,
  )
  for (const mode of [
    'probe-cache-stats',
    'view-probe-gather-debug',
    'view-probe-tile-stats',
    'view-probe-placement',
    'view-probe-traces',
  ] as const)
    assert.equal(DIAGNOSTICS[mode].available, true)
})

test('the world’s probes table writes the statistics the pool counted', () => {
  const stats = {
    reads: 3,
    live: 40,
    unfilled: 2,
    refreshing: 5,
    refused: 1,
    queued: 7,
    marked: 90,
  }
  assert.deepEqual(probeCacheStatsLines(stats, 512), [
    '',
    'MaxProbesInAtlas 512',
    'ProbesInAtlas 40',
    'Unfilled 2',
    'Refreshing 5',
    'Refused 1',
    'Traced Probes 7',
    'Marked 90',
  ])
})

test('the view probes count adds the uniform and the adaptive probes', () => {
  assert.deepEqual(viewProbeCounterLines(100, 25), [
    'NumViewProbes:         125',
    'NumUniformViewProbes:  100',
    'NumAdaptiveViewProbes: 25',
  ])
})

test('the tile table writes the tiles of each mode from the counts after the arguments, and their total', () => {
  const words = new Uint32Array(PROBE_COUNTER_WORDS)
  words.set([10, 20, 30], 1 + INTEGRATE_TILE_COUNTS_AT)
  assert.deepEqual(tileStatsLines([175, 99], words), [
    'View Probe',
    'Tile  Count      : 175 x 99',
    'Layer Count      : 1',
    'Extra tile Count : 0',
    '',
    'Primary',
    'Simple           : 10',
    'ImportanceSample : 20',
    'All              : 30',
    'Total            : 60',
  ])
})

test('the traces are drawn against the depth where the shader print path is off, and tone mapped through the table unless the setting says otherwise', () => {
  const printed = probeDebugOf(values({ visualizeToneMap: false }), 'beauty')
  assert.equal(printed.tracesDepthTested, false)
  assert.equal(printed.tracesTonemapped, false)
  const triangles = probeDebugOf(
    values({ visualizeUseShaderPrintForTraces: false, visualizeToneMap: false }),
    'beauty',
  )
  assert.equal(triangles.tracesDepthTested, true)
  assert.equal(triangles.tracesTonemapped, true)
})
