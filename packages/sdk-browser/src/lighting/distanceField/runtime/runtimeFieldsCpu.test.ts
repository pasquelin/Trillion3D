// While the kernel's program compiles — on a page's first load of a build, behind the session's other programs (`startProgramsAhead`)
// — the device took the first build and every build behind it idled (#1599). The workers now measure builds whole meanwhile, as the
// assembly measures the voxels a device dropped, and the device races them once its program is ready (`cpuMeasure.ts`); each build's
// parts are told once it ends (`FieldBuildRecord`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { FieldTaskRun } from '../../../geometry/work/workCode.ts'
import type { FieldBuildRecord } from './buildClock.ts'
import type { RuntimeFieldTasks } from './fieldLine.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import { dropping, root, settle, tasksIn, treeOf, uncounted } from './runtimeFields.fixture.ts'
import type { KernelProgram } from './voxelKernel.ts'

/** A kernel whose program lands when the test says (`land`), measuring as `measure` does once it is. */
function compiling(measure: VoxelKernel = () => assert.fail('the device measures nothing')) {
  let land!: () => void
  let landed = false
  const program = new Promise<void>((done) => (land = done)).then(() => void (landed = true))
  const own: VoxelKernel = (job, results) => measure(job, results)
  const kernel = Object.assign(own, { ready: () => landed, program } satisfies KernelProgram)
  return { kernel, land }
}

/** The halves run here, the workers' whole measures handed to `whole` with their run; `room` builds of them at once. */
type Finished = ReturnType<RuntimeFieldTasks['finish']>
function wholeIn(
  room: number,
  whole: (run: FieldTaskRun, finish: () => Finished) => Finished,
): RuntimeFieldTasks {
  const tasks = tasksIn()
  return {
    ...tasks,
    finish: (mesh, positions, doubleSided, measured, run) =>
      run?.long
        ? whole(run, () => tasks.finish(mesh, positions, doubleSided, measured))
        : tasks.finish(mesh, positions, doubleSided, measured),
    cpuRoom: () => room,
  }
}

// Mutants, each red: `fields.timed?.(build.clock.record)` dropped from `close`; `record.chunks++` dropped from `countedKernel`;
// `clock.record.queued = fields.tasks.waiting?.() ?? NaN` dropped from `planOf`.
test('a build’s record tells the workers’ queue when it planned, its plan, its chunks and its assembly', async () => {
  const records: FieldBuildRecord[] = []
  const tasks = { ...tasksIn(), waiting: () => 3 }
  const fields = createRuntimeFields(
    () => dropping,
    tasks,
    assert.ifError,
    uncounted,
    (record) => records.push(record),
  )
  fields.fieldOf(root(treeOf(1)))
  await settle()
  assert.equal(records.length, 1)
  const [record] = records
  assert.equal(record.queued, 3)
  assert.equal(record.triangles, 4)
  assert.equal(record.chunks, 1, 'the kernel lands its voxels in one run')
  assert.ok(
    record.voxels > 0 && record.smallest === record.voxels && record.largest === record.voxels,
  )
  assert.ok(record.mesh === -1 && !record.cpu)
  for (const part of [
    'planMs',
    'lineMs',
    'programMs',
    'firstChunkMs',
    'chunksMs',
    'finishMs',
    'totalMs',
  ] as const)
    assert.ok(record[part] >= 0, part)
})

// Mutant: `if (await cpuTakes(fields, build)) return measureOnCpu(fields, build, prepared)` dropped from `measureOne`, red: the device
// waits for its program and no field lands.
test('while the program is not ready, the workers measure a build whole: the field the device’s dropped voxels give, as long work', async () => {
  const runs: FieldTaskRun[] = []
  const records: FieldBuildRecord[] = []
  const { kernel } = compiling()
  const tasks = wholeIn(1, (run, finish) => {
    runs.push(run)
    return finish()
  })
  const fields = createRuntimeFields(
    () => kernel,
    tasks,
    assert.ifError,
    uncounted,
    (record) => records.push(record),
  )
  const placed = root(treeOf(1))
  fields.fieldOf(placed)
  await settle()
  const reference = createRuntimeFields(() => dropping, tasksIn(), assert.ifError, uncounted)
  reference.fieldOf(root(treeOf(1)))
  await settle()
  assert.deepEqual(fields.fieldOf(placed), reference.fieldOf(root(treeOf(1))), 'to the byte')
  assert.equal(runs.length, 1)
  assert.ok(runs[0].long && runs[0].signal, 'long work its caller may withdraw')
  assert.ok(records[0].cpu && records[0].chunks === 0)
  assert.equal(fields.building, false)
})

// Mutants, each red: the device never racing a build the workers measure (`ready(fields) ? fields.raced.shift() : undefined` as
// `undefined`: the field waits for theirs); their measure left running once the device's field landed (`build.withdraw?.abort()` dropped
// from `close`).
test('once the program is ready, the device races a build the workers measure, and its field landing first withdraws theirs', async () => {
  let run: FieldTaskRun | undefined
  const { kernel, land } = compiling(dropping)
  const held = wholeIn(1, (asked) => {
    run = asked
    return new Promise((_, refuse) =>
      asked.signal!.addEventListener('abort', () => refuse(asked.signal!.reason)),
    )
  })
  const fields = createRuntimeFields(() => kernel, held, assert.ifError, uncounted)
  const placed = root(treeOf(1))
  fields.fieldOf(placed)
  await settle()
  assert.ok(run && !run.signal!.aborted, 'the workers measure it')
  assert.equal(fields.fieldOf(placed), undefined)
  land()
  await settle()
  assert.ok(fields.fieldOf(placed), 'the device’s field')
  assert.equal(run.signal!.aborted, true, 'theirs withdrawn')
  assert.equal(fields.building, false)
})

// Mutant: the room dropped from `cpuTakes` (`fields.cpu.size < room` as `true`), red: both builds go to the workers at once.
test('the workers take as many builds whole as they have room for, the next as one of them lands', async () => {
  const finishes: (() => void)[] = []
  const { kernel } = compiling()
  const tasks = wholeIn(
    1,
    (_, finish) => new Promise((done) => finishes.push(() => done(finish()))),
  )
  const fields = createRuntimeFields(() => kernel, tasks, assert.ifError, uncounted)
  const placed = [1, 2].map((size) => root(treeOf(size)))
  placed.forEach((one) => fields.fieldOf(one))
  await settle()
  assert.equal(finishes.length, 1, 'one at a time')
  finishes[0]()
  await settle()
  assert.equal(finishes.length, 2, 'the second as the first landed')
  finishes[1]()
  await settle()
  assert.ok(placed.every((one) => fields.fieldOf(one)))
})
