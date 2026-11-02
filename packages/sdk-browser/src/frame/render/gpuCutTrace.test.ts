// The gate and the world step open the image; the tile pump runs once the rows and the residency
// are synced, on what they left of the frame's clock. `worldMs` therefore measures the world step
// alone, and the pump's bound is the only one the textures stage reads — an image with no tile to
// serve files none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuTimingState } from '../backend/state/timing.ts'
import { CPU_STEP, CPU_STEP_STAGES } from '../../diagnostic/time/stage/cpuStepTable.ts'
import { recordGpuCutTiming } from './gpuCutTrace.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

function image(worked: boolean, diag = { listened: false, traceEnabled: false }) {
  const timing = createWebgpuTimingState()
  Object.assign(timing.marks, {
    preStart: 10,
    gateEnd: 10.5,
    blendStart: 11,
    cpuStart: 11.25,
    adoptEnd: 11.5,
    admissionEnd: 11.75,
    queueEnd: 12,
    clustersEnd: 12,
    residencyUploadEnd: 12.25,
    tilesEnd: 14.25,
    selectionEnd: 14.75,
    encodeStart: 15,
    cpuEnd: 16,
  })
  const rt = {
    timing,
    diag,
    run: { frame: 3, imageRevision: 1, textureConverging: false },
    vis: { textures: { counters: { worked, lastMs: 1.25 } } },
  } as unknown as WebgpuPagesRuntime
  return { rt, timing }
}

test('the CPU sample is made for a listened channel or a trace, not for an unobserved image', () => {
  const quiet = image(true)
  recordGpuCutTiming(quiet.rt)
  assert.equal(quiet.timing.cpuSample, undefined)
  for (const diag of [
    { listened: true, traceEnabled: false },
    { listened: false, traceEnabled: true },
  ]) {
    const seen = image(true, diag)
    recordGpuCutTiming(seen.rt)
    assert.equal(seen.timing.cpuSample?.frame, 3)
  }
})

test('the gate, the tile pump and the world step each own their bound', () => {
  const { rt, timing } = image(true)
  recordGpuCutTiming(rt)
  const row = timing.profiler.row
  assert.equal(row[CPU_STEP.gateMs], 0.5)
  assert.equal(row[CPU_STEP.tilesPumpMs], 1.25, 'the pass measured itself: the step files it')
  assert.equal(row[CPU_STEP.worldMs], 0.5, 'the world step no longer carries the tile pump')
  assert.equal(row[CPU_STEP.blendWorldMs], 0.25)
  assert.equal(row[CPU_STEP.totalMs], 6, 'the total still opens at the image entry')
  assert.equal(timing.rowFilled, true)
})

test('a pump with nothing to serve files no bound, so the textures stage stays unmeasured', () => {
  const { rt, timing } = image(false)
  recordGpuCutTiming(rt)
  assert.ok(Number.isNaN(timing.profiler.row[CPU_STEP.tilesPumpMs]))
  const barrier = image(true)
  barrier.rt.run.textureConverging = true
  recordGpuCutTiming(barrier.rt)
  assert.ok(
    Number.isNaN(barrier.timing.profiler.row[CPU_STEP.tilesPumpMs]),
    'a barrier image pumps nothing: its unbounded pass is not filed as a frame',
  )
  assert.equal(CPU_STEP_STAGES[CPU_STEP.tilesPumpMs], 'textures')
  assert.equal(CPU_STEP_STAGES[CPU_STEP.gateMs], 'animations')
  assert.equal(CPU_STEP_STAGES[CPU_STEP.worldMs], 'animations')
})
