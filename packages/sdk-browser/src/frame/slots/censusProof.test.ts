// The frame census sees what it pins (`census.fixture.ts`): a hand-made device, then the same with one
// fact made otherwise — the order of two passes, a program's text, a layout, the resource at a binding,
// the queue's bytes, a draw's program, a resource left alive, a metric —, and the comparison fails naming
// that fact, and so does its digest, the golden's level; a time alone moves nothing. The census's
// files: what a record writes, what a comparison says with the detail of its golden, without one, and
// with the detail of another golden, never read. No device, no golden but a temporary one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  NO_MARKS,
  censusDifferences,
  checkCensus,
  deviceFacts,
  digestDifferences,
  digestOf,
  foldRecord,
  liveOf,
  metricFacts,
  recordedRuns,
  runs,
  unfoldRecord,
  stillClock,
  trackFamilies,
  windowFacts,
  type CensusDevice,
  type CensusFiles,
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
      {
        label: 'after',
        layout: 'auto',
        compute: { module: shader('after'), entryPoint: 'afterMain' },
      },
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

/** The hand-made census once `change` made one fact of its device otherwise, its metrics `metrics`. */
function changedCensus(change: (device: HandMade) => void, metrics: object) {
  const changed = handMade()
  change(changed)
  return censusOf(changed, metrics)
}

/** The differences the census finds once `change` made one fact of the hand-made device otherwise,
 *  or its metrics are `metrics`: one text, a line each. */
const differs = (change: (device: HandMade) => void, metrics: object = METRICS) =>
  censusDifferences(censusOf(handMade()), changedCensus(change, metrics)).join('\n')

/** The parts whose digest moved once `change` made one fact otherwise (`differs`): one text, a line
 *  each. */
const moved = (change: (device: HandMade) => void, metrics: object = METRICS) =>
  digestDifferences(
    digestOf(censusOf(handMade())),
    digestOf(changedCensus(change, metrics)),
    'census',
  ).join('\n')

test('two devices that did the same hold the same census: no address, no order of making in it', () => {
  assert.deepEqual(censusDifferences(censusOf(handMade()), censusOf(handMade())), [])
  assert.equal(
    moved(() => {}),
    '',
  )
})

test('the census names the order of the passes', () => {
  const reverse = (device: HandMade) => void device.commands.reverse()
  assert.match(moved(reverse), /^census\.frames\[0\]\.commands: (\S+) 2 recorded, (?!\1)\S+ 2 now$/)
  assert.match(
    differs(reverse),
    /census\.frames\[0\]\.commands: the same facts in another order, first at \[0\]: "render lit" recorded, "compute after" now/,
  )
})

test("the census names a program's text, and the program", () => {
  const found = differs((device) => {
    device.renderPipelines[0].fragment.module = shader('fragment, the occlusion left out')
  })
  assert.match(
    moved((device) => {
      device.renderPipelines[0].fragment.module = shader('fragment, the occlusion left out')
    }),
    /^census\.pipelines: \S+ 2 recorded, \S+ 2 now$/,
  )
  assert.match(
    found,
    /census\.pipelines: lost "render DIRECT \| vs vs \S+ \| fs fs (\S+) .*"; gained "render DIRECT \| vs vs \S+ \| fs fs (?!\1)/,
  )
})

test('the census names a layout, and the programs made over it', () => {
  const depth = (device: HandMade) =>
    void Object.assign(device.bindGroupLayouts[0].entries[1], { texture: { sampleType: 'depth' } })
  assert.match(moved(depth), /census\.bindGroupLayouts: \S+ 1 recorded, \S+ 1 now/)
  const found = differs(depth)
  assert.match(found, /census\.bindGroupLayouts: lost "lit layout \S+"; gained "lit layout \S+"/)
  assert.match(found, /census\.pipelineLayouts: lost/)
  assert.match(found, /census\.pipelines: lost/)
})

test('the census names the resource at a binding', () => {
  const standIn = (device: HandMade) =>
    void Object.assign(device.bindGroups[0].entries[0], { resource: view(device.textures[1]) })
  assert.match(moved(standIn), /^census\.bindGroups: \S+ 1 recorded, \S+ 1 now$/)
  assert.match(
    differs(standIn),
    /census\.bindGroups: lost "lit group \| 0=buffer view uniform 35=view of occlusion"; gained "lit group \| 0=buffer view uniform 35=view of stand-in"/,
  )
})

test("the census names the queue's bytes and a draw's program", () => {
  const bytes = (device: HandMade) => {
    device.writes[0].data = Uint8Array.of(1, 2, 3, 5)
  }
  assert.match(moved(bytes), /^census\.frames\[0\]\.writes: \S+ 1 recorded, \S+ 1 now$/)
  const program = (device: HandMade) => {
    device.draws[0].pipeline.label = 'DIRECT_SAMPLED'
  }
  assert.match(moved(program), /^census\.frames\[0\]\.draws: \S+ 1 recorded, \S+ 1 now$/)
  assert.match(
    differs(bytes),
    /census\.frames\[0\]\.writes: lost "view uniform @0 4 B \S+"; gained "view uniform @0 4 B \S+"/,
  )
  assert.match(
    differs(program),
    /census\.frames\[0\]\.draws: lost "lit ← DIRECT"; gained "lit ← DIRECT_SAMPLED"/,
  )
})

test('the census names a resource left alive, and one released', () => {
  assert.match(
    moved((device) => void device.textures.push(texture('kept'))),
    /^census\.live: \S+ 3 recorded, \S+ 4 now$/,
  )
  assert.match(
    moved((device) => void device.destroyed.push(device.textures[1])),
    /^census\.live: \S+ 3 recorded, \S+ 2 now$/,
  )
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
    moved(() => {}, { ...METRICS, gpuFrameTargetBytes: 8192 }),
    /^census\.metrics: \S+ 3 recorded, \S+ 3 now$/,
  )
  assert.equal(
    moved(() => {}, { ...METRICS, gpuFrameMs: 9, gpuPassMs: { totalMs: 7 } }),
    '',
  )
  assert.match(
    differs(() => {}, { ...METRICS, gpuFrameTargetBytes: 8192 }),
    /census\.metrics\.gpuFrameTargetBytes: 4096 recorded, 8192 now/,
  )
  assert.match(
    differs(() => {}, { ...METRICS, ambientOcclusion: null }),
    /census\.metrics\.ambientOcclusion: \{"bytes":64,"drawn":true,"method":"disc","why":null\} recorded, null now/,
  )
  assert.equal(
    differs(() => {}, { ...METRICS, gpuFrameMs: 9, gpuPassMs: { totalMs: 7 } }),
    '',
  )
})

test('a run of one fact is folded into one entry and its count', () => {
  assert.deepEqual(runs(['a', 'a', 'b', 'a', 'a', 'a']), ['a ×2', 'b', 'a ×3'])
})

/** A folder of its own for a census's files (`CensusFiles`), and its release. */
function censusFolder() {
  const folder = mkdtempSync(join(tmpdir(), 'census-'))
  const files: CensusFiles = {
    golden: pathToFileURL(join(folder, 'census.golden.json')),
    detail: pathToFileURL(join(folder, 'census.detail.json')),
  }
  return { files, release: () => rmSync(folder, { recursive: true, force: true }) }
}

/** The hand-made census with its passes in the other order. */
const reversed = () => changedCensus((device) => void device.commands.reverse(), METRICS)

/** What the digest says of the reversed passes. */
const DIGEST_LINE =
  /scenes "one" differs from its census in 1 parts:\nscenes\.one\.frames\[0\]\.commands: \S+ 2 recorded, \S+ 2 now/

/** The line that opens the facts the detail names. */
const DETAILED = /The facts that moved, from the detail of this golden:/

/** What a comparison says where no detail of its golden is there. */
const NO_DETAIL =
  /No detail of this golden is here to name the facts that moved: on the commit that last wrote census\.golden\.json/

test('a census recorded writes its digest into the golden, and its record into the detail', () => {
  const { files, release } = censusFolder()
  try {
    assert.throws(() => checkCensus(files, false, 'scenes', 'one', {}), /CENSUS_RECORD=1/)
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    checkCensus(files, false, 'scenes', 'one', censusOf(handMade()))
    assert.deepEqual(recordedRuns(files), ['scenes: one'])
    // The golden holds a hash and a count for each part, nothing more.
    const golden = JSON.parse(readFileSync(files.golden, 'utf8'))
    assert.deepEqual(Object.keys(golden), ['scenes'])
    for (const digest of Object.values(golden.scenes.one))
      assert.match(String(digest), /^\S{12} \d+$/)
    assert.deepEqual(golden.scenes.one, digestOf(censusOf(handMade())))
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'two', {}),
      /holds no scenes "two": record it with CENSUS_RECORD=1/,
    )
  } finally {
    release()
  }
})

test('a census that moved names the parts from the golden, then the facts from the detail of that golden', () => {
  const { files, release } = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'one', reversed()),
      (error: Error) => {
        assert.match(error.message, DIGEST_LINE)
        assert.match(error.message, DETAILED)
        assert.match(
          error.message,
          /scenes\.one\.frames\[0\]\.commands: the same facts in another order, first at \[0\]: "render lit" recorded, "compute after" now/,
        )
        assert.doesNotMatch(error.message, NO_DETAIL)
        return true
      },
    )
  } finally {
    release()
  }
})

test('without a detail, a census that moved names its parts and says how to get the detail', () => {
  const { files, release } = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    rmSync(files.detail)
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'one', reversed()),
      (error: Error) => {
        assert.match(error.message, DIGEST_LINE)
        assert.match(error.message, NO_DETAIL)
        assert.doesNotMatch(error.message, DETAILED)
        return true
      },
    )
  } finally {
    release()
  }
})

test('the detail of another golden is never read to name the facts', () => {
  const { files, release } = censusFolder()
  const other = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'one', censusOf(handMade()))
    // Another golden's detail: a census where one more texture stayed alive.
    const kept = changedCensus((device) => void device.textures.push(texture('kept')), METRICS)
    checkCensus(other.files, true, 'scenes', 'one', kept)
    copyFileSync(other.files.detail, files.detail)
    assert.throws(
      () => checkCensus(files, false, 'scenes', 'one', reversed()),
      (error: Error) => {
        assert.match(error.message, DIGEST_LINE)
        assert.match(error.message, NO_DETAIL)
        assert.doesNotMatch(error.message, DETAILED)
        assert.doesNotMatch(error.message, /kept/)
        return true
      },
    )
  } finally {
    release()
    other.release()
  }
})

test('the detail holds a frame equal to the one before by its name alone, and gives it back whole', () => {
  const frame = (name: string, commands: string[]) => ({ name, verdict: 'drawn', commands })
  const record = {
    frames: [
      frame('drawn', ['render lit']),
      frame('still', ['render lit']),
      frame('moved', ['copy']),
    ],
    live: ['texture occlusion'],
  }
  const folded = foldRecord(record)
  assert.deepEqual(folded, {
    frames: [record.frames[0], { name: 'still', sameAs: 'drawn' }, record.frames[2]],
    live: record.live,
  })
  assert.deepEqual(unfoldRecord(folded), record)
  // The digest is of the frames whole: the still frame has its own parts.
  assert.equal(digestOf(record)['frames[1].commands'], digestOf(record)['frames[0].commands'])
  const { files, release } = censusFolder()
  try {
    checkCensus(files, true, 'scenes', 'still', record)
    const detail = JSON.parse(readFileSync(files.detail, 'utf8'))
    assert.deepEqual(detail.runs.scenes.still, folded)
    assert.deepEqual(detail.digest.scenes.still, digestOf(record))
  } finally {
    release()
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
