// The census sees what it pins (`censusFacts.fixture.ts`): a hand-made device, then the same with one
// fact made otherwise — the order of two passes, a program's text, a layout, the resource at a binding,
// the queue's bytes, a draw's program, a resource left alive, a metric —, and the comparison fails naming
// that fact, and so does its digest, the golden's level; a time alone moves nothing. No device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { runs } from './censusFacts.fixture.ts'
import { censusDifferences } from './censusDifferences.fixture.ts'
import {
  METRICS,
  censusOf,
  differs,
  handMade,
  moved,
  shader,
  texture,
  view,
  type HandMade,
} from './censusProof.fixture.ts'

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
