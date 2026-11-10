// A guide rewritten in place — a brush's dots, a sculpted mesh's edges — and coloured a vertex at a
// time: its group's packing rewrites the guide's instances alone, the pass uploads them alone, and a
// growth the memory budget refuses keeps what the packing drew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { GUIDE_VERTEX_CEILING, createGuideSet } from './guideSet.ts'
import { GUIDE_INSTANCE_FLOATS, packedLinear } from './guidePack.ts'
import { createWebgpuGuidePass } from './guidePass.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../lighting/deferred/compileLedger.ts'
import { installGpuDeviceLedger } from '../gpu/core/deviceLedger.ts'
import { families } from '../session/host/families.ts'
import { GUIDE_PASS } from '../diagnostic/time/stage/passLabels.ts'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'

// The packer and the pass are the guides' code, a family on demand.
await families.guides.load()

const F = GUIDE_INSTANCE_FLOATS
/** The packed colour words of instance `i`'s two ends. */
const endWords = (data: Float32Array, i: number) => {
  const words = new Uint32Array(data.buffer)
  return [words[i * F + 6], words[i * F + 7]]
}

test('the ceiling is what one vertex buffer every device makes holds, two vertices an instance', () => {
  assert.equal(GUIDE_VERTEX_CEILING, Math.floor(268_435_456 / (F * 4)) * 2)
  assert.equal(createGuideSet().ceiling, GUIDE_VERTEX_CEILING)
})

test('a colour an end shades each segment from one end to the other; a dot takes its own twice', () => {
  const guides = createGuideSet()
  guides.lines({ positions: [0, 0, 0, 1, 0, 0], colors: [1, 0, 0, 0, 0, 1], color: 0x00ff00 })
  guides.points({ positions: [0, 0, 0, 2, 2, 2], colors: [0, 1, 0, 0.2, 0.2, 0.2] })
  const { data } = guides.pack()
  assert.deepEqual(endWords(data, 0), [packedLinear(1, 0, 0), packedLinear(0, 0, 1)])
  assert.deepEqual(endWords(data, 1), [packedLinear(0, 1, 0), packedLinear(0, 1, 0)])
  assert.deepEqual(endWords(data, 2), [packedLinear(0.2, 0.2, 0.2), packedLinear(0.2, 0.2, 0.2)])
  assert.equal(packedLinear(1, 0.5, 0) >>> 24, 255, 'opaque')
  assert.equal((packedLinear(0, 0.5, 0) >> 8) & 255, 188, 'linear half is sRGB 188')
})

test('colours of the wrong count are refused by name, and nothing is held', () => {
  const guides = createGuideSet()
  assert.throws(
    () => guides.lines({ positions: [0, 0, 0, 1, 0, 0], colors: [1, 0, 0] }),
    (error: unknown) =>
      error instanceof TypeError && /3 numbers for 2 vertices/.test(error.message),
  )
  assert.equal(guides.vertexCount, 0)
  const dots = guides.points({ positions: [0, 0, 0] })
  const { revision } = guides,
    { stamp } = guides.pack()
  assert.throws(() => dots.setColors([1, 1]), TypeError)
  assert.equal(guides.revision, revision, 'a refused rewrite changes nothing')
  assert.equal(guides.pack().stamp, stamp)
})

test('positions rewritten at the same count rewrite the guide’s instances in place alone', () => {
  let asked = 0
  const guides = createGuideSet(() => asked++)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  const brush = guides.points({ positions: [5, 0, 0, 6, 0, 0], colors: [1, 1, 1, 0, 0, 0] })
  guides.lines({ positions: [0, 9, 0, 1, 9, 0] })
  const packed = guides.pack(),
    { packs } = packed,
    { revision } = guides,
    framesBefore = asked
  assert.deepEqual(packed.dirty, [4, 0], 'packed whole: nothing rewritten since')
  assert.equal(brush.setPositions([7, 0, 0, 8, 1, 0]), brush, 'the handle answers itself')
  assert.equal(guides.visibleInstances(), 4)
  assert.equal(guides.pack().packs, packs, 'the group is not packed whole again')
  assert.deepEqual(packed.dirty, [1, 3], 'the brush’s two instances alone')
  assert.deepEqual([...packed.data.subarray(F, F + 6)], [7, 0, 0, 7, 0, 0])
  assert.deepEqual([...packed.data.subarray(2 * F, 2 * F + 6)], [8, 1, 0, 8, 1, 0])
  assert.deepEqual(
    endWords(packed.data, 2),
    [packedLinear(0, 0, 0), packedLinear(0, 0, 0)],
    'its colours stay',
  )
  assert.deepEqual(
    [...packed.data.subarray(3 * F, 3 * F + 3)],
    [0, 9, 0],
    'the guide after it untouched',
  )
  assert.equal(guides.revision, revision + 1, 'a held frame sees it')
  assert.equal(asked, framesBefore + 1, 'a frame is asked')
  brush.setColors([0, 1, 0, 0, 1, 0])
  assert.deepEqual(endWords(guides.pack().data, 1), [packedLinear(0, 1, 0), packedLinear(0, 1, 0)])
  brush.setColor(0xff0000)
  assert.deepEqual(
    endWords(guides.pack().data, 1),
    [0xff0000ff, 0xff0000ff],
    'one colour, the per-vertex dropped',
  )
  assert.equal(guides.pack().packs, packs, 'colours rewritten in place too')
})

test('positions of another count pack the group whole and count against the ceiling', () => {
  const guides = createGuideSet()
  const brush = guides.points({ positions: [0, 0, 0], colors: [1, 0, 0] })
  const { packs } = guides.pack()
  brush.setPositions([0, 0, 0, 1, 1, 1])
  assert.equal(guides.pack().packs, packs + 1)
  assert.equal(guides.vertexCount, 2)
  assert.equal(guides.visibleInstances(), 2)
  assert.equal(guides.pack().count, 2)
  assert.deepEqual(
    endWords(guides.pack().data, 1),
    [0xffffffff, 0xffffffff],
    'a count that moved drops the colours',
  )
  brush.setColors([0, 0, 1, 0, 0, 1]).setPositions([5, 5, 5])
  assert.deepEqual(endWords(guides.pack().data, 0), [0xffffffff, 0xffffffff], 'fewer too')
  // A rewrite after a change of shape the packing has not read yet: the next read packs it whole.
  const before = guides.pack().packs
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  brush.setPositions([6, 6, 6])
  assert.equal(guides.pack().packs, before + 1)
  assert.deepEqual([...guides.pack().data.subarray(0, 3)], [6, 6, 6], 'the brush where it went')
  guides.lines({ positions: new Float32Array((GUIDE_VERTEX_CEILING - 4) * 3) })
  brush.setPositions([0, 0, 0, 1, 1, 1])
  assert.equal(guides.vertexCount, GUIDE_VERTEX_CEILING, 'its own vertices given back first')
  assert.throws(
    () => brush.setPositions([0, 0, 0, 1, 1, 1, 2, 2, 2]),
    (error: unknown) => error instanceof EngineError && error.code === 'GUIDE_CEILING',
  )
  assert.equal(guides.vertexCount, GUIDE_VERTEX_CEILING, 'refused: nothing changed')
  assert.equal(guides.pack().count, 3 + (GUIDE_VERTEX_CEILING - 4) / 2)
})

test('a hidden guide rewritten asks no frame, and shows its new positions once shown', () => {
  let asked = 0
  const guides = createGuideSet(() => asked++)
  const brush = guides.points({ positions: [0, 0, 0] }).setVisible(false)
  const { revision } = guides,
    framesBefore = asked
  brush.setPositions([3, 3, 3])
  assert.equal(guides.revision, revision)
  assert.equal(asked, framesBefore)
  brush.setVisible(true)
  assert.deepEqual([...guides.pack().anchor], [0, 0, 0])
  assert.deepEqual([...guides.pack().data.subarray(0, 6)], [3, 3, 3, 3, 3, 3])
  brush.remove()
  brush.setPositions([1, 1, 1])
  assert.equal(guides.vertexCount, 0, 'a removed guide counts nothing again')
})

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
    pass = createWebgpuGuidePass(device)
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
  const passes = [first, second].map((gpu) => createWebgpuGuidePass(gpu.device))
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
  assert.deepEqual([mine.dataOffset, mine.size], [0, 3 * F], 'the range grows to the last whole')
})

test('a growth the memory budget refuses keeps the packing drawing what it held, said once', async () => {
  const gpu = fakeDevice()
  let limit: number | undefined
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => limit })
  const encoder = gpu.device.createCommandEncoder()
  const said: string[] = []
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(gpu.device, (reason) => said.push(reason))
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

test('a buffer refused after its twin grew leaves both as they were', async () => {
  const gpu = fakeDevice()
  const budget: { limit?: number } = {}
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => budget.limit })
  const encoder = gpu.device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(gpu.device)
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
  createWebgpuGuidePass(device)
  await pipelinesSettled(device)
  const attributes = [
    ...(renderPipelines[0].vertex.buffers as GPUVertexBufferLayout[])[0].attributes,
  ]
  const at = (location: number) => attributes.find((a) => a.shaderLocation === location)!.offset
  assert.deepEqual([at(2), at(4), at(3)], [6 * 4, 7 * 4, 8 * 4])
  assert.equal((renderPipelines[0].vertex.buffers as GPUVertexBufferLayout[])[0].arrayStride, F * 4)
})
