// The frame census sees what it pins (`census.fixture.ts`): a hand-made device, then the same with one
// fact made otherwise — the order of two passes, a program's text, a layout, the resource at a binding,
// the queue's bytes, a draw's program, a resource left alive, a metric —, and the comparison fails naming
// that fact; a time alone moves nothing. No device, no golden but a temporary one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  NO_MARKS,
  censusDifferences,
  checkCensus,
  deviceFacts,
  liveOf,
  metricFacts,
  runs,
  stillClock,
  trackFamilies,
  windowFacts,
  type CensusDevice,
} from './census.fixture.ts'

/** A texture as the kit's device makes one, its size read out. */
const texture = (label: string) => ({
  label,
  format: 'r8unorm',
  width: 4,
  height: 4,
  depthOrArrayLayers: 1,
  mipLevelCount: 1,
})
/** A view of `of`, which holds its texture apart as the kit's views do. */
const view = (of: object) => Object.defineProperty({}, 'texture', { value: of })
/** A shader module as the kit's device keeps one: its code. */
const shader = (code: string) => ({
  label: 'shader',
  code,
  getCompilationInfo: async () => ({ messages: [] }),
})

/** A device that drew one lit pass reading the occlusion at binding 35, then one compute pass: what
 *  the kit's device records of it, by hand. */
function handMade() {
  const occlusion = texture('occlusion'),
    standIn = texture('stand-in')
  const uniform = { label: 'view uniform', size: 16 }
  const groupLayout = {
    label: 'lit layout',
    entries: [
      { binding: 0, visibility: 2, buffer: {} },
      { binding: 35, visibility: 2, texture: { sampleType: 'float' } },
    ],
  }
  const pipelineLayout = { label: 'lit pipeline layout', bindGroupLayouts: [groupLayout] }
  return {
    commands: ['render lit', 'compute after'],
    passDescriptors: [{ label: 'lit' }, { label: 'after' }],
    dispatches: [{ pass: 1, entryPoint: 'afterMain' }],
    draws: [{ pass: 0, pipeline: { label: 'DIRECT' } }],
    writes: [{ buffer: uniform, offset: 0, data: Uint8Array.of(1, 2, 3, 4) }],
    textureWrites: [{ destination: { texture: occlusion }, data: Uint8Array.of(9) }],
    renderPipelines: [
      {
        label: 'DIRECT',
        layout: pipelineLayout,
        vertex: { module: shader('vertex'), entryPoint: 'vs' },
        fragment: {
          module: shader('fragment'),
          entryPoint: 'fs',
          targets: [{ format: 'rgba16float' }],
        },
      },
    ],
    computePipelines: [
      { label: 'after', layout: 'auto', compute: { module: shader('after'), entryPoint: 'afterMain' } },
    ],
    bindGroupLayouts: [groupLayout],
    pipelineLayouts: [pipelineLayout],
    bindGroups: [
      {
        label: 'lit group',
        entries: [
          { binding: 35, resource: view(occlusion) },
          { binding: 0, resource: { buffer: uniform } },
        ],
      },
    ],
    textures: [occlusion, standIn],
    buffers: [uniform],
    destroyed: [] as object[],
  }
}
type HandMade = ReturnType<typeof handMade>

/** The metrics of the hand-made frame: times among them. */
const METRICS = {
  frameVerdict: 'drawn',
  gpuFrameMs: 3.25,
  gpuFrameTargetBytes: 4096,
  ambientOcclusion: { method: 'disc', drawn: true, bytes: 64, why: null },
  gpuPassMs: { totalMs: 1, passes: [{ label: 'lit', gpuMs: 1 }] },
}

/** The census of a device and its metrics, as a session's holds them. */
const censusOf = (device: CensusDevice, metrics: object = METRICS) => ({
  frames: [{ name: 'frame', ...windowFacts(device, NO_MARKS) }],
  ...deviceFacts(device),
  live: liveOf(device),
  metrics: metricFacts(metrics),
})

/** The differences the census finds once `change` made one fact of the hand-made device otherwise,
 *  or its metrics are `metrics`: one text, a line each. */
function differs(change: (device: HandMade) => void, metrics: object = METRICS) {
  const changed = handMade()
  change(changed)
  return censusDifferences(censusOf(handMade()), censusOf(changed, metrics)).join('\n')
}

test('two devices that did the same hold the same census: no address, no order of making in it', () => {
  assert.deepEqual(censusDifferences(censusOf(handMade()), censusOf(handMade())), [])
})

test('the census names the order of the passes', () => {
  assert.match(
    differs((device) => device.commands.reverse()),
    /census\.frames\[0\]\.commands: the same facts in another order, first at \[0\]: "render lit" recorded, "compute after" now/,
  )
})

test("the census names a program's text, and the program", () => {
  const found = differs((device) => {
    device.renderPipelines[0].fragment.module = shader('fragment, the occlusion left out')
  })
  assert.match(found, /census\.pipelines: lost "render DIRECT \| vs vs \S+ \| fs fs (\S+) .*"; gained "render DIRECT \| vs vs \S+ \| fs fs (?!\1)/)
})

test('the census names a layout, and the programs made over it', () => {
  const found = differs((device) =>
    Object.assign(device.bindGroupLayouts[0].entries[1], { texture: { sampleType: 'depth' } }),
  )
  assert.match(found, /census\.bindGroupLayouts: lost "lit layout \S+"; gained "lit layout \S+"/)
  assert.match(found, /census\.pipelineLayouts: lost/)
  assert.match(found, /census\.pipelines: lost/)
})

test('the census names the resource at a binding', () => {
  assert.match(
    differs((device) =>
      Object.assign(device.bindGroups[0].entries[0], { resource: view(device.textures[1]) }),
    ),
    /census\.bindGroups: lost "lit group \| 0=buffer view uniform 35=view of occlusion"; gained "lit group \| 0=buffer view uniform 35=view of stand-in"/,
  )
})

test("the census names the queue's bytes and a draw's program", () => {
  assert.match(
    differs((device) => {
      device.writes[0].data = Uint8Array.of(1, 2, 3, 5)
    }),
    /census\.frames\[0\]\.writes: lost "view uniform @0 4 B \S+"; gained "view uniform @0 4 B \S+"/,
  )
  assert.match(
    differs((device) => {
      device.draws[0].pipeline.label = 'DIRECT_SAMPLED'
    }),
    /census\.frames\[0\]\.draws: lost "lit ← DIRECT"; gained "lit ← DIRECT_SAMPLED"/,
  )
})

test('the census names a resource left alive, and one released', () => {
  assert.match(
    differs((device) => device.textures.push(texture('kept'))),
    /census\.live: gained "texture kept 4×4×1 r8unorm 1 mips"/,
  )
  assert.match(
    differs((device) => device.destroyed.push(device.textures[1])),
    /census\.live: lost "texture stand-in 4×4×1 r8unorm 1 mips"/,
  )
})

test('the census names a metric, and leaves the times out', () => {
  assert.match(
    differs(() => {}, { ...METRICS, gpuFrameTargetBytes: 8192 }),
    /census\.metrics\.gpuFrameTargetBytes: 4096 recorded, 8192 now/,
  )
  assert.match(
    differs(() => {}, { ...METRICS, ambientOcclusion: null }),
    /census\.metrics\.ambientOcclusion: \{"bytes":64,"drawn":true,"method":"disc","why":null\} recorded, null now/,
  )
  assert.equal(differs(() => {}, { ...METRICS, gpuFrameMs: 9, gpuPassMs: { totalMs: 7 } }), '')
})

test('a run of one fact is folded into one entry and its count', () => {
  assert.deepEqual(runs(['a', 'a', 'b', 'a', 'a', 'a']), ['a ×2', 'b', 'a ×3'])
})

test('a census recorded is compared with: a missing golden or name says how to record it, a moved fact fails naming it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'census-'))
  const golden = pathToFileURL(join(folder, 'census.golden.json'))
  try {
    assert.throws(() => checkCensus(golden, false, 'scenes', 'one', {}), /CENSUS_RECORD=1/)
    checkCensus(golden, true, 'scenes', 'one', censusOf(handMade()))
    checkCensus(golden, false, 'scenes', 'one', censusOf(handMade()))
    assert.throws(
      () => checkCensus(golden, false, 'scenes', 'two', {}),
      /holds no scenes "two": record it with CENSUS_RECORD=1/,
    )
    const changed = handMade()
    changed.commands.reverse()
    assert.throws(
      () => checkCensus(golden, false, 'scenes', 'one', censusOf(changed)),
      /scenes "one" differs from its census in 1 facts:\nscenes\.one\.frames\[0\]\.commands/,
    )
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('the families a census hears are those asked while it listens, by name', async () => {
  const table = {
    one: { get: () => 'one', load: async () => 'one' },
    two: { get: () => 'two', load: async () => 'two' },
    three: { get: () => 'three', load: async () => 'three' },
  }
  const heard = trackFamilies(table)
  assert.equal(table.two.get(), 'two', 'an ask answers as before')
  assert.equal(await table.one.load(), 'one')
  heard.restore()
  table.three.get()
  assert.deepEqual(heard.names(), ['one', 'two'])
})

test('the clock a census holds still reads its time until it is put back', () => {
  const own = Object.getOwnPropertyDescriptor(performance, 'now')
  const restore = stillClock(42)
  assert.deepEqual([performance.now(), performance.now()], [42, 42])
  restore()
  assert.deepEqual(Object.getOwnPropertyDescriptor(performance, 'now'), own)
})
