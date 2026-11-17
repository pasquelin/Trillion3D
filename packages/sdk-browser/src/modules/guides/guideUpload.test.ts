// The guide pass's uploads: a guide rewritten in place sent by its range alone, every range since
// the last whole packing for a pass that missed some, and a growth the memory budget refuses — both
// buffers made before either goes — keeping what the packing drew, said once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuideSet } from './guideSet.ts'
import { GUIDE_INSTANCE_FLOATS } from './guidePack.ts'
import { createWebgpuGuidePass } from './guidePass.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { families } from '../../session/host/families.ts'
import { GUIDE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'

/** A gate no landing is heard by: these images are drawn before the session's first. */
const NO_GATE: LandingGate = { resourcesChanged() {} }

// The packer and the pass are the guides' code, a family on demand.
await families.guides.load()

const F = GUIDE_INSTANCE_FLOATS
const color = { color: true } as unknown as GPUTextureView,
  depth = { depth: true } as unknown as GPUTextureView
const view = { viewProjection: Float64Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0)) }

/** The pass's instance buffers on `buffers`, in the order they were made. */
const instanceBuffers = (buffers: { label?: string; usage: number }[]) =>
  buffers.filter(
    (b) => b.label === GUIDE_PASS && b.usage & GPUBufferUsage.VERTEX,
  ) as unknown as GPUBuffer[]

test('the pass uploads a guide rewritten in place by its range alone', async () => {
  const { device, writes, buffers } = fakeDevice()
  const encoder = device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  await pipelinesSettled(device)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  const brush = guides.points({ positions: [0, 0, 0, 1, 1, 1] })
  const draw = () => pass.encode(encoder, guides, color, depth, view, [8, 4], 1, [0, 0])
  draw()
  const [instances] = instanceBuffers(buffers),
    made = buffers.length
  const sent = () => writes.filter((w) => w.buffer === instances)
  assert.equal(sent().length, 1)
  brush.setPositions([2, 2, 2, 3, 3, 3])
  draw()
  assert.equal(buffers.length, made, 'no buffer made')
  assert.equal(sent().length, 2)
  assert.deepEqual([sent()[1].offset, sent()[1].dataOffset, sent()[1].size], [F * 4, F, 2 * F])
  draw()
  assert.equal(sent().length, 2, 'nothing rewritten: nothing sent')
})

test('a pass that missed rewrites sends every range rewritten since the whole packing', async () => {
  const first = fakeDevice(),
    second = fakeDevice()
  const guides = createGuideSet()
  const passes = [first, second].map((gpu) => createWebgpuGuidePass(gpu.device, NO_GATE))
  await Promise.all([pipelinesSettled(first.device), pipelinesSettled(second.device)])
  const draw = (k: number) =>
    passes[k]!.encode(
      [first, second][k]!.device.createCommandEncoder(),
      guides,
      color,
      depth,
      view,
      [8, 4],
      1,
      [0, 0],
    )
  const a = guides.points({ positions: [0, 0, 0] })
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  const b = guides.points({ positions: [0, 0, 0] })
  draw(0)
  draw(1)
  a.setPositions([1, 1, 1])
  draw(0)
  b.setPositions([2, 2, 2])
  draw(0)
  draw(1)
  const [instances] = instanceBuffers(second.buffers)
  const last = second.writes.findLast((w) => w.buffer === instances)!
  assert.deepEqual([last.dataOffset, last.size], [0, 3 * F], 'both rewrites, the one between kept')
  const [own] = instanceBuffers(first.buffers)
  const mine = first.writes.findLast((w) => w.buffer === own)!
  assert.deepEqual([mine.dataOffset, mine.size], [2 * F, F], 'a pass that missed none: the last')
})

test('a stroke over a large guide is sent once: the brush moved after it sends its own dot alone', async () => {
  const { device, writes, buffers } = fakeDevice()
  const encoder = device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  await pipelinesSettled(device)
  const draw = () => pass.encode(encoder, guides, color, depth, view, [8, 4], 1, [0, 0])
  const brush = guides.points({ positions: [0, 0, 0] })
  const edges = Array.from({ length: 6000 }, (_, i) => i % 7)
  const mesh = guides.lines({ positions: edges })
  draw()
  const [instances] = instanceBuffers(buffers)
  const sent = () => writes.filter((w) => w.buffer === instances).map((w) => [w.dataOffset, w.size])
  mesh.setPositions(edges.map((v) => v + 1))
  draw()
  for (let step = 1; step <= 3; step++) {
    brush.setPositions([step, 0, 0])
    draw()
  }
  assert.deepEqual(sent().slice(1), [
    [F, 1000 * F],
    [0, F],
    [0, F],
    [0, F],
  ])
})

test('a growth the memory budget refuses keeps the packing drawing what it held, said once', async () => {
  const gpu = fakeDevice()
  let limit: number | undefined
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => limit })
  const encoder = gpu.device.createCommandEncoder()
  const said: string[] = []
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(gpu.device, NO_GATE, (reason) => said.push(reason))
  await pipelinesSettled(gpu.device)
  const draw = () => pass.encode(encoder, guides, color, depth, view, [8, 4], 1, [0, 0])
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  draw()
  limit = 0
  guides.lines({ positions: Array.from({ length: 600 }, (_, i) => i % 7) })
  draw()
  draw()
  assert.equal(said.length, 1, 'said once while it stays refused')
  assert.equal(ledger.refusal, undefined, 'the session is not refused for it')
  assert.match(said[0]!, /memory budget refused the 3636 bytes of Trillion3D guides/)
  assert.deepEqual(
    gpu.draws.map((d) => d.instanceCount),
    [1, 1, 1],
    'the one segment it held, drawn on',
  )
  limit = undefined
  draw()
  assert.equal(gpu.draws.at(-1)!.instanceCount, 101, 'room again: the whole packing')
  limit = 0
  guides.lines({ positions: Array.from({ length: 1200 }, (_, i) => i % 5) })
  draw()
  assert.equal(said.length, 2, 'a refusal after room is said again')
})

test('a buffer grows no larger than the device’s largest; a packing past it is refused, said once, never the session’s', async () => {
  const gpu = fakeDevice({ limits: { maxBufferSize: 5 * F * 4 } })
  const ledger = installGpuDeviceLedger(gpu.device, {})
  const encoder = gpu.device.createCommandEncoder()
  const said: string[] = []
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(gpu.device, NO_GATE, (reason) => said.push(reason))
  await pipelinesSettled(gpu.device)
  const draw = () => pass.encode(encoder, guides, color, depth, view, [8, 4], 1, [0, 0])
  const segments = (n: number) =>
    guides.lines({ positions: Array.from({ length: 6 * n }, (_, i) => i % 7) })
  segments(1)
  draw()
  segments(3)
  draw()
  segments(1)
  draw()
  assert.deepEqual(
    instanceBuffers(gpu.buffers).map((b) => b.size),
    [F * 4, 4 * F * 4, 5 * F * 4],
    'twice the last at least, the largest at most',
  )
  segments(1)
  draw()
  draw()
  assert.equal(said.length, 1, 'said once while it stays past the largest')
  assert.match(said[0]!, /216 bytes of Trillion3D guides.*180/)
  assert.equal(ledger.refusal, undefined, 'the session is not refused for it')
  assert.equal(instanceBuffers(gpu.buffers).length, 3, 'no buffer made past it')
  assert.deepEqual(
    gpu.draws.slice(-2).map((d) => d.instanceCount),
    [5, 5],
    'what it held, drawn on',
  )
})

test('a buffer refused after its twin grew leaves both as they were', async () => {
  const gpu = fakeDevice()
  const budget: { limit?: number } = {}
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => budget.limit })
  const encoder = gpu.device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(gpu.device, NO_GATE)
  const draw = () => pass.encode(encoder, guides, color, depth, view, [8, 4], 1, [0, 0])
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  guides.add(object.mesh(geometry.box(1, 1, 1)), { faces: true })
  draw()
  await pipelinesSettled(gpu.device)
  draw()
  // Room for the segments' growth, none for the faces' after it.
  budget.limit = ledger.bytes + 101 * F * 4
  guides.lines({ positions: Array.from({ length: 600 }, (_, i) => i % 7) })
  guides.add(object.mesh(geometry.box(1, 1, 1)), { faces: true })
  draw()
  const made = instanceBuffers(gpu.buffers)
  assert.equal(made.length, 2, 'the segments’ buffer was made')
  assert.ok(gpu.destroyed.includes(made[1] as never), 'and destroyed, never used')
  assert.ok(!gpu.destroyed.includes(made[0] as never), 'the one drawn kept')
  assert.deepEqual(
    gpu.draws.slice(-2).map((d) => [d.vertexCount, d.instanceCount]),
    [
      [6, 1],
      [36, 1],
    ],
    'the packing it held',
  )
})

test('the segments’ layout reads each end’s colour and the width where the packing writes them', async () => {
  const { device, renderPipelines } = fakeDevice()
  createWebgpuGuidePass(device, NO_GATE)
  await pipelinesSettled(device)
  const attributes = [
    ...(renderPipelines[0].vertex.buffers as GPUVertexBufferLayout[])[0].attributes,
  ]
  const at = (location: number) => attributes.find((a) => a.shaderLocation === location)!.offset
  assert.deepEqual([at(2), at(4), at(3)], [6 * 4, 7 * 4, 8 * 4])
  assert.equal((renderPipelines[0].vertex.buffers as GPUVertexBufferLayout[])[0].arrayStride, F * 4)
})

test('the pass declares the bytes its packings hold, which its retire whole gives back', async () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  const encoder = device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  await pipelinesSettled(device)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  guides.points({ positions: [0, 0, 0, 1, 1, 1] })
  pass.encode(encoder, guides, color, depth, view, [8, 4], 1, [0, 0])
  assert.ok(pass.bytes > 0, 'its uniforms and vertices made')
  assert.equal(pass.bytes, ledger.bytes, 'as the device made them')
})
