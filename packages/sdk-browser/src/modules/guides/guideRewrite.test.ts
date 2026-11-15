// A guide rewritten in place — a brush's dots, a sculpted mesh's edges — and coloured a vertex at a
// time: its group's packing rewrites the guide's instances alone (the pass's uploads:
// `guideUpload.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { GUIDE_VERTEX_CEILING, createGuideSet } from './guideSet.ts'
import { GUIDE_INSTANCE_FLOATS, packedLinear } from './guidePack.ts'
import { families } from '../../session/host/families.ts'

// The packer is the guides' code, a family on demand.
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
  const first = guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  const brush = guides.points({ positions: [5, 0, 0, 6, 0, 0], colors: [1, 1, 1, 0, 0, 0] })
  const last = guides.lines({ positions: [0, 9, 0, 1, 9, 0] })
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
  first.setPositions([0, 1, 0, 1, 1, 0])
  assert.deepEqual(guides.pack().dirty, [0, 3], 'every range since, the first to the last')
  // Packed whole again — a guide hidden, then shown —: what was rewritten before is not again.
  last.setVisible(false).setVisible(true)
  guides.pack()
  first.setPositions([0, 2, 0, 1, 2, 0])
  assert.deepEqual(guides.pack().dirty, [0, 1], 'the first guide alone')
})

test('positions of another count pack the group whole and count against the ceiling', () => {
  const guides = createGuideSet()
  const brush = guides.points({ positions: [0, 0, 0], colors: [1, 0, 0] })
  const { packs } = guides.pack()
  brush.setPositions([0, 0, 0, 1, 1, 1])
  assert.equal(guides.pack().packs, packs + 1)
  assert.equal(guides.vertexCount, 4, 'two a dot')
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
  guides.lines({ positions: new Float32Array((GUIDE_VERTEX_CEILING - 6) * 3) })
  brush.setPositions([0, 0, 0, 1, 1, 1])
  assert.equal(guides.vertexCount, GUIDE_VERTEX_CEILING, 'its own vertices given back first')
  assert.throws(
    () => brush.setPositions([0, 0, 0, 1, 1, 1, 2, 2, 2]),
    (error: unknown) => error instanceof EngineError && error.code === 'GUIDE_CEILING',
  )
  assert.equal(guides.vertexCount, GUIDE_VERTEX_CEILING, 'refused: nothing changed')
  assert.equal(guides.pack().count, 3 + (GUIDE_VERTEX_CEILING - 6) / 2)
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
  const removed = guides.revision
  brush.setPositions([1, 1, 1, 2, 2, 2])
  assert.equal(guides.vertexCount, 0, 'a removed guide counts nothing again')
  assert.equal(guides.revision, removed, 'nor changes anything')
})
