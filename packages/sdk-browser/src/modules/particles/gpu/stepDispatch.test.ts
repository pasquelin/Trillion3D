// The particle step of several pools of one arena and one set of modules is four dispatches a round,
// not three a pool: the plan of their windows, every pool's live window in one — its workgroups the
// GPU's —, every pool's records in one, then every pool's bound in one, each pool's record
// workgroups in its step words for `bound` to fold their partial windows. A device with subgroups
// folds a workgroup's lanes by subgroup.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { written } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { particleGroups } from './particlesWgsl.ts'
import { stepWgsl } from './stepWgsl.ts'
import { boundWgsl } from './boundWgsl.ts'
import { stepModules } from './moduleSet.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { groupWidth } from '../../../gpu/dispatch/grid.ts'
import { STEP } from './stepLayout.ts'

/** What `gpu`'s compute passes took: each pipeline set, each dispatch and each end. */
const logOf = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.computePasses.flatMap(({ commands }) =>
    commands.flatMap(([name, [x, y = 1]]) =>
      name === 'setPipeline'
        ? [(x as { entryPoint: string }).entryPoint]
        : name === 'dispatchWorkgroups'
          ? [(y as number) > 1 ? `${x}×${y}` : `${x}`]
          : name === 'dispatchWorkgroupsIndirect'
            ? ['window']
            : name === 'end'
              ? ['end']
              : [],
    ),
  )

test('pools of a set are planned, then step their windows, their records and their bound together; each knows its workgroups', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const pools = [3, 200].map((born) => {
    const { pool } = new ParticleEmitter({ capacity: 1000 })
    pool.birth(born)
    pool.advance(0.01)
    return pool
  })
  const encoder = gpu.device.createCommandEncoder()
  for (let i = 0; i < 2; i++, await tick()) particles.run(pools, encoder)
  assert.equal(particles.run(pools, encoder), 4)
  const groups = [1, particleGroups(200)]
  assert.deepEqual(logOf(gpu), [
    ...['plan', '1', 'main', 'window'],
    ...['emit', String(groups[0] + groups[1])],
    ...['bound', '2', 'end'],
  ])
  // One write of every step's words, a slot of 256 bytes each: the round's sets' heads, then each
  // pool's entry, its records from the set's workgroup its predecessors' end at.
  const [steps] = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' steps'))
  const words = new Uint32Array(new Uint8Array(written(steps)).buffer)
  const entry = (slot: number, field: keyof typeof STEP.at) =>
    words[(1 + slot) * STEP.words + STEP.at[field]]
  assert.deepEqual(
    groups.map((_, slot) => [entry(slot, 'groups'), entry(slot, 'emitStart')]),
    [
      [groups[0], 0],
      [groups[1], groups[0]],
    ],
    "each step's words: the record workgroups bound folds, the first among its set's",
  )
})

test('records past one dimension of a dispatch step in rows of 65,535 groups', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  // The host's split of the record workgroups only reads the step's count: a small pool told to
  // have emitted that many records, nothing of its 4.19M slots allocated.
  const born = 65_535 * 64 + 1,
    { pool } = new ParticleEmitter({ capacity: 64, emitPerFrame: 1 })
  pool.birth(1)
  pool.advance(0.01)
  const encoder = gpu.device.createCommandEncoder()
  for (let i = 0; i < 2; i++, await tick()) particles.run([pool], encoder)
  pool.staged = born
  particles.run([pool], encoder)
  // 65,536 groups: two rows of 65,535, the last row's groups past the records writing nothing.
  const log = logOf(gpu)
  assert.deepEqual(log.slice(log.indexOf('emit'), log.indexOf('bound')), ['emit', '65535×2'])
})

test("past one dimension's groups, bound writes the window's dispatch in rows; main ranks its slots once", () => {
  const { groupGrid } = shaderRun<{ groupGrid: (g: number) => number[] }>(
    boundWgsl(false),
    ['groupGrid', 'ceilDiv'],
    { GROUP_WIDTH: groupWidth() },
  )
  const modules = stepModules(new ParticleEmitter({ capacity: 1 }).pool.spawn)
  const { flatIndex } = shaderRun<{ flatIndex: (...v: unknown[]) => number }>(
    stepWgsl(false, modules),
    ['flatIndex'],
    { GROUP_WIDTH: groupWidth() },
  )
  // A window of 65,535 · 64 + 1 slots: its 65,536 groups in two rows of 65,535.
  const instances = 65_535 * 64 + 1,
    groups = particleGroups(instances),
    [x, y] = groupGrid(groups),
    n = [x, y, 1],
    seen = new Uint8Array(groups)
  assert.deepEqual([x, y], [65_535, 2])
  let past = 0
  for (let row = 0; row < y; row++)
    for (let at = 0; at < x; at++) {
      // The first and last lanes of group (at, row), and the group's rank: its partial's slot.
      const [k, last] = [0, 63].map((lane) => flatIndex([at * 64 + lane, row, 0], n, 64))
      const rank = flatIndex([at, row, 0], n, 1)
      assert.equal(last, k + 63)
      assert.equal(rank * 64, k)
      if (k >= instances) past++
      else assert.equal(seen[rank]++, 0, `partial ${rank} written twice`)
    }
  assert.ok(
    seen.every((hit) => hit === 1),
    "every stepped group's partial, the ones bound folds",
  )
  assert.equal(past, x * y - groups)
})

test('a device with subgroups compiles the step that folds by subgroup; others, by array', () => {
  for (const features of [['subgroups'], []]) {
    const { device } = fakeDevice({ features: features as GPUFeatureName[] })
    const codes: string[] = []
    const make = device.createShaderModule.bind(device)
    device.createShaderModule = (descriptor) => (codes.push(descriptor.code), make(descriptor))
    createWebgpuParticles(device, (error) => assert.fail(String(error)))
    const step = codes.find((code) => code.includes('fn bound'))!
    assert.equal(step.includes('subgroupMax'), features.length > 0)
    assert.equal(step.startsWith('enable subgroups;'), features.length > 0)
  }
})
