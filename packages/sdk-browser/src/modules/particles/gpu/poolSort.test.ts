// The sorted pools of an image on the device (`poolSort.ts`): after the steps, each sorted pool that
// draws has its range folded over its window and its pool sort run, its words — the eye and the
// view's axis in its frame, its capacity — a slot of the image's; its draw reads its list, the
// instances its sort listed. An image without a view sorts nothing, and a sorted pool waits for its
// first list; its buffers go with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { createWebgpuParticles, type SeenView } from './webgpuParticles.ts'
import { SORT_STEP } from './depthSortWgsl.ts'
import { POOL_SORT_STAGES } from '../../../gpu/sort/sort.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import {
  gatedDevice,
  NO_GATE,
  tellingGate,
} from '../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const target = {} as GPUTextureView
/** A camera at (1, 2, 3) looking down −x: its world matrix's third column is +x. */
const WORLD = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 2, 3, 1]
const SEEN: SeenView = { viewProj: IDENTITY, eye: [1, 2, 3], time: 0, world: WORLD, gate: NO_GATE }
/** An image whose camera the step is not told of. */
const unseen: SeenView = { ...SEEN, world: undefined }

/** A pool of four particles of `spec`. */
function pool(spec: Partial<ParticleEmitterSpec> = {}) {
  const made = new ParticleEmitter({ capacity: 8, lifetime: 2, ...spec }).pool
  made.birth(4)
  return made
}

type Pool = ReturnType<typeof pool>
/** An image of `pools` on `gpu`: their steps, seen by `seen`, then their draw. */
function frame(
  gpu: ReturnType<typeof fakeDevice>,
  step: ReturnType<typeof createWebgpuParticles>,
  pools: Pool[],
  seen: SeenView | undefined = SEEN,
) {
  const encoder = gpu.device.createCommandEncoder()
  for (const p of pools) p.advance(0.01)
  const dispatches = step.run(pools, encoder, seen)
  const view = { encoder, target, depth: target, size: [8, 8], viewProj: IDENTITY, gate: NO_GATE }
  return { dispatches, draws: step.draw(pools, { ...view, world: WORLD, eye: [1, 2, 3] }) }
}

/** The entry points set and the dispatches of `gpu`'s last compute pass. */
const lastPass = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.computePasses
    .at(-1)!
    .commands.flatMap(([name, [x]]) =>
      name === 'setPipeline'
        ? [(x as { entryPoint: string }).entryPoint]
        : name === 'dispatchWorkgroupsIndirect'
          ? ['window']
          : [],
    )

test('a sorted pool is sorted after the steps and drawn from its list; a plain one as before', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const pools = [pool(), pool({ sort: 'viewDepth', origin: [10, 0, 0] })]
  let draws = 0
  for (let i = 0; i < 8 && draws < 2; i++, await tick()) draws = frame(gpu, step, pools).draws
  assert.equal(draws, 2, 'both drawn once the sort lists')
  const { dispatches } = frame(gpu, step, pools)
  assert.equal(
    dispatches,
    3 + 7,
    'one plan, window and bound for both, one sort: its range and six stages',
  )
  const pass = lastPass(gpu)
  assert.deepEqual(pass.slice(pass.indexOf('sortRange')), [
    'sortRange',
    'window',
    ...POOL_SORT_STAGES,
  ])
  // The plain pool draws its window, the sorted one its list.
  const drawn = gpu.passes
    .at(-1)!
    .commands.flatMap(([name, [buffer]]) =>
      name === 'drawIndirect' ? [(buffer as GPUBuffer).label] : [],
    )
  assert.deepEqual(
    drawn.map((label) => label.split(' ').at(-1)),
    ['sorted', 'state'],
    'far to near: the sorted pool is the farther',
  )
  // The sorted pool's group binds its list.
  const groups = gpu.bindGroups.filter((g) => [...g.entries].length === 7)
  const lists = groups.map(
    (g) => ([...g.entries][6].resource as { buffer: GPUBuffer }).buffer.label,
  )
  assert.ok(lists.some((label) => label.endsWith(' sorted')))
  // Its words: the eye from the pool's anchor, the view's axis, its capacity.
  const [steps] = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' steps')).slice(-1)
  const bytes = writtenBytes(steps)
  const words = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  const slot = (words.length / 64 - 1) * 64
  const at = SORT_STEP.at
  assert.deepEqual(
    // A world-space pool's as they are, a zero of either sign the same.
    [
      ...words.subarray(slot + at.eye, slot + at.eye + 3),
      ...words.subarray(slot + at.forward, slot + at.forward + 3),
    ].map((x) => x + 0),
    [-9, 2, 3, -1, 0, 0],
  )
  assert.equal(new Uint32Array(words.buffer, words.byteOffset)[slot + at.capacity], 8)
})

test('an image without a view sorts nothing; a sorted pool waits for its first list; its buffers go with it', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const sorted = pool({ sort: 'viewDistance' })
  for (let i = 0; i < 6; i++, await tick())
    assert.equal(frame(gpu, step, [sorted], unseen).draws, 0, 'never listed, never drawn')
  assert.ok(!gpu.buffers.some((b) => b.label?.endsWith(' sorted')), 'no list made')
  let draws = 0
  for (let i = 0; i < 6 && !draws; i++, await tick()) draws = frame(gpu, step, [sorted]).draws
  assert.equal(draws, 1)
  const made = gpu.buffers.filter(
    (b) => b.label?.endsWith(' sorted') || b.label?.endsWith(' sort words'),
  )
  assert.equal(made.length, 2)
  // Paused, it still sorts at each image, the view moving; its particles gone, it sorts no more.
  sorted.respawn(
    new ParticleEmitter({ capacity: 8, lifetime: 2, sort: 'viewDistance', paused: true }).pool
      .spawn,
    true,
  )
  assert.deepEqual(frame(gpu, step, [sorted]), { dispatches: 7, draws: 1 })
  sorted.liveFor = 0
  assert.deepEqual(frame(gpu, step, [sorted]), { dispatches: 0, draws: 0 })
  frame(gpu, step, [])
  destroyRetired(gpu.device)
  assert.ok(made.every((b) => gpu.destroyed.includes(b)))
})

test('a pool sorted once drawn binds its list; many pools grow the slots, its group made again', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const late = pool()
  let draws = 0
  for (let i = 0; i < 8 && !draws; i++, await tick()) draws = frame(gpu, step, [late]).draws
  late.respawn(
    new ParticleEmitter({ capacity: 8, lifetime: 2, sort: 'viewDepth' }).pool.spawn,
    true,
  )
  for (let i = 0, listed = 0; i < 8 && !listed; i++, await tick())
    listed = frame(gpu, step, [late]).draws
  const bound = () =>
    gpu.bindGroups
      .filter((g) => [...g.entries].length === 7)
      .map((g) => ([...g.entries][6].resource as { buffer: GPUBuffer }).buffer.label)
  assert.ok(bound().at(-1)!.endsWith(' sorted'), 'its draw group made again on its list')
  // Twenty pools stepping: the slots' buffer grows, every group over it made again.
  const crowd = Array.from({ length: 20 }, () => pool())
  const sorts = () => gpu.bindGroups.filter((g) => g.label?.endsWith(' sort')).length
  const before = sorts()
  frame(gpu, step, [late, ...crowd])
  assert.equal(sorts(), before + 1, 'the sort group over the grown slots')
})

test('a local pool sorts from the eye and the view turned into its frame', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  // Turned a quarter about +y: its +x is the world's −z.
  const half = Math.SQRT1_2
  const local = pool({
    sort: 'viewDepth',
    space: 'local',
    origin: [1, 0, 0],
    orientation: [0, half, 0, half],
  })
  let draws = 0
  for (let i = 0; i < 8 && !draws; i++, await tick()) draws = frame(gpu, step, [local]).draws
  const [steps] = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' steps')).slice(-1)
  const bytes = writtenBytes(steps)
  const words = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  const slot = (words.length / 64 - 1) * 64,
    at = SORT_STEP.at
  const read = (from: number) =>
    [...words.subarray(slot + from, slot + from + 3)].map((x) => Math.round(x * 1e5) / 1e5 + 0)
  // The eye (0, 2, 3) from the emitter, turned back: (−3, 2, 0); the view's −x, its −z.
  assert.deepEqual(
    [read(at.eye), read(at.forward)],
    [
      [-3, 2, 0],
      [0, 0, -1],
    ],
  )
})

// The image's view always carries the session's frame gate (`SeenView.gate`): a sort's program met
// after the session's first image is swapped in under it — the pool waits, no frame held, a page's
// read waits for it and its landing draws the view again —, never read alone as compiled or not.
test("a sorted pool met after the session's first image holds no frame: its sort swapped in under the view's gate", async () => {
  const gpu = gatedDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const sorted = [pool({ sort: 'viewDepth' })]
  // The step's and the draw's programs landed, the pool unseen: no sort asked yet.
  for (let i = 0; i < 6; i++) {
    frame(gpu, step, sorted, unseen)
    await gpu.land()
  }
  noteFirstImage(gpu.device)
  const gate = tellingGate()
  const seen = { ...SEEN, gate }
  assert.equal(frame(gpu, step, sorted, seen).draws, 0, 'compiling: the pool waits')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for it')
  assert.deepEqual(gate.told, [], 'nothing landed yet')
  const read = swapsSettled(gpu.device)
  assert.ok(read, "a page's read waits for it")
  await gpu.land()
  await read
  assert.ok(gate.told.length > 0, 'its landing draws the view again')
  assert.ok(gate.told.every((cause) => cause === CAUSE.programLanded))
  let draws = 0
  for (let i = 0; i < 4 && !draws; i++, await gpu.land())
    draws = frame(gpu, step, sorted, seen).draws
  assert.equal(draws, 1, 'landed: sorted and drawn')
})
