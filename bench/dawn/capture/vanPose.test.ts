// The van's pose instrument (#1598), its pure parts: what `--instrument` asks, the ray of a pixel
// and the box it enters, the records read back as the engine writes them, and the report of a
// stage one image behind the world the CPU composed — −1.00 images —, the field's surface found
// on the probe's line.
import test from 'node:test'
import assert from 'node:assert/strict'
import { f64WordsInto } from '../../../packages/math/src/float/bits.ts'
import type { MeshField } from '../../../packages/sdk-core/src/lighting/distanceFieldFile.ts'
import {
  OBJECT_BOUNDS_STRIDE,
  OBJECT_DATA_STRIDE,
} from '../../../packages/sdk-browser/src/lighting/distanceField/layout.ts'
import {
  recordWords,
  writeObjectRecord,
} from '../../../packages/sdk-browser/src/lighting/distanceField/objectRecords.ts'
import { boundsOf, dataOf, doublesOf, type GpuPose } from './vanPoseGpu.ts'
import { PROBE_OFFSETS, probeOf, PROBE_BYTES } from './vanPoseProbe.ts'
import {
  imagesOf,
  pixelOf,
  pixelRay,
  rayBoxEntry,
  readInstrument,
  reportLines,
  surfaceAt,
  type CpuPose,
} from './vanPoseReport.ts'

const close = (actual: readonly number[], expected: readonly number[], within = 1e-9) =>
  expected.forEach((v, k) =>
    assert.ok(Math.abs(actual[k] - v) <= within, `${actual} and ${expected} at ${k}`),
  )

/** A world matrix, by column: a turn of `yaw` quarter turns about the vertical, then `t`. */
const worldOf = (t: readonly number[], yaw = 0) => {
  const [c, s] = [Math.cos, Math.sin].map((f) => Math.round(f((yaw * Math.PI) / 2)))
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, t[0], t[1], t[2], 1]
}
const camera = (t: readonly number[], yaw = 0) => ({
  matrixWorld: { elements: worldOf(t, yaw) },
  fov: 90,
  zoom: 1,
  overscan: 0,
})

test('an instrument is asked with the segments it reads at; anything else is refused by name', () => {
  assert.equal(readInstrument(), null)
  assert.deepEqual(readInstrument('van-pose', 'far 004, far 005'), {
    kind: 'van-pose',
    pixel: [1455, 930],
    at: ['far 004', 'far 005'],
  })
  assert.deepEqual(readInstrument('van-pose:10,20', 'a')?.pixel, [10, 20])
  assert.throws(() => readInstrument(undefined, 'a'), /^Error: usage: --instrument-at/)
  for (const kind of ['van-post', 'van-pose:1', 'van-pose:-1,2', 'van-pose:1,2:3'])
    assert.throws(() => readInstrument(kind, 'a'), /BENCH_INSTRUMENT/, kind)
  assert.throws(() => readInstrument('van-pose'), /--instrument-at/)
  assert.throws(() => readInstrument('van-pose', 'a,,b'), /--instrument-at/)
})

test("a pixel's ray goes through its centre, rows top first; its point is under that pixel", () => {
  const ahead = pixelRay(camera([1, 2, 3]), 3, 3, 1, 1)
  close(ahead.eye, [1, 2, 3])
  close(ahead.dir, [0, 0, -1])
  const corner = pixelRay(camera([0, 0, 0]), 2, 2, 0, 0).dir
  close(
    corner,
    [-0.5, 0.5, -1].map((v) => v / Math.hypot(0.5, 0.5, 1)),
  )
  const turned = camera([0, 1.7, 12], 1)
  close(pixelRay(turned, 3, 3, 1, 1).dir, [-1, 0, 0])
  const { eye, dir } = pixelRay(turned, 2634, 1772, 1440, 880)
  const at = (t: number) => [0, 1, 2].map((k) => eye[k] + dir[k] * t)
  close(pixelOf(turned, 2634, 1772, at(30))!, [1440, 880], 1e-6)
  assert.equal(pixelOf(turned, 2634, 1772, at(-30)), null)
})

test('a ray enters a box by the face it meets first; a ray that misses it or leaves it behind, none', () => {
  const box = [-1, -1, -1, 1, 1, 1]
  assert.deepEqual(rayBoxEntry([0, 0, 10], [0, 0, -1], box), { t: 9, axis: 2 })
  assert.deepEqual(rayBoxEntry([10, 0, 0], [-1, 0, 0], box), { t: 9, axis: 0 })
  assert.deepEqual(rayBoxEntry([0, 0, 0], [0, 0, -1], box), { t: 0, axis: 2 })
  assert.equal(rayBoxEntry([0, 0, 10], [0, 1, 0], box), null)
  assert.equal(rayBoxEntry([0, 0, 10], [0, 0, 1], box), null)
  const slanted = [-0.6, 0, -0.8]
  assert.equal(rayBoxEntry([5, 0, 10], slanted, box), null)
  assert.equal(rayBoxEntry([7, 0, 10], slanted, box)?.axis, 2)
})

test('an offset in images of a motion: one image behind is −1; no motion, none', () => {
  assert.equal(imagesOf([0, 0, 50], [0, 0, -50]), -1)
  assert.equal(imagesOf([0, 0, -25], [0, 0, -50]), 0.5)
  assert.equal(imagesOf([30, 0, 0], [0, 0, -50]), 0)
  assert.equal(imagesOf([0, 0, 50], null), null)
  assert.equal(imagesOf([0, 0, 50], [0, 0, 0]), null)
})

test("the field's surface on the line: where its distance first falls to zero from outside", () => {
  const along = (lag: number) => PROBE_OFFSETS.map((s) => ({ s, distance: s - lag }))
  assert.equal(surfaceAt(along(0)), 0)
  assert.equal(surfaceAt(along(50)), 50)
  assert.equal(surfaceAt(along(-20)), -20)
  assert.equal(surfaceAt(PROBE_OFFSETS.map((s) => ({ s, distance: 4 }))), null)
  const twice = PROBE_OFFSETS.map((s) => ({ s, distance: s < 0 ? s + 40 : s - 50 }))
  assert.equal(surfaceAt(twice), 50, 'the outermost surface')
})

test("a root's doubles are read high word first", () => {
  const values = [Math.PI, -1e10 / 3, 3.5]
  const words = new Uint32Array(6)
  values.forEach((v, k) => f64WordsInto(words, 2 * k, v))
  assert.deepEqual(doublesOf(words, 3), values)
})

test("a placement's records read back where the engine writes them: centre, volume, instance", () => {
  const field = {
    min: [0, 0, -1],
    max: [1, 2, 1],
    mostlyTwoSided: false,
    mips: [{ indirectionSize: [4, 4, 4] }],
  } as unknown as MeshField
  const source = { world: worldOf([3.5, 0, -41.23], 1), field, asset: 5, instance: 33, flags: 16 }
  const boundsBytes = OBJECT_BOUNDS_STRIDE * 16,
    dataBytes = OBJECT_DATA_STRIDE * 16
  const bounds = recordWords(new ArrayBuffer(2 * boundsBytes))
  const data = recordWords(new ArrayBuffer(2 * dataBytes))
  writeObjectRecord(bounds, data, 1, source, 0.5)
  // The field's centre (0.5, 1, 0) turned a quarter about the vertical, then moved.
  const centre = [350, 100, -4173]
  const read = boundsOf(bounds.f32.buffer as ArrayBuffer, boundsBytes)
  close(read.centre, centre, 1e-3)
  close(read.half, [100, 100, 50], 1e-4)
  assert.equal(read.flags, 16)
  const volume = dataOf(data.f32.buffer as ArrayBuffer, dataBytes)
  close(volume.volumeCentre, centre, 1e-3)
  assert.deepEqual([volume.instance, volume.asset], [33, 5])
})

test("the probe's words: each sample's eleven, then the root's mesh imprints", () => {
  const words = new Uint32Array(PROBE_BYTES / 4)
  const floats = new Float32Array(words.buffer)
  const at = 2 * 11
  floats.set([-15, 0], at)
  words.set([3, 7 | (9 << 24), 0xffffffff, 0xffffffff, 0xffffffff], at + 1)
  floats.set([12.5, 0.75], at + 6)
  words.set([33, 210], at + 8)
  floats[at + 10] = -1
  const tail = PROBE_OFFSETS.length * 11
  words.set([41, 51], tail)
  floats.set([350, 0, -4000], tail + 2)
  words.set([7, 6], tail + 5)
  const { samples, imprints } = probeOf(words.buffer, PROBE_OFFSETS)
  assert.deepEqual(samples[2], {
    s: -15,
    distance: -15,
    clipmap: 3,
    cell: [7 | (9 << 24), 0xffffffff, 0xffffffff, 0xffffffff],
    toward: 12.5,
    weight: 0.75,
    instance: 33,
    imprint: 210,
    away: -1,
  })
  assert.deepEqual(imprints, {
    placement: 41,
    meshImprints: 51,
    origin: [350, 0, -4000],
    first: 7,
    count: 6,
    imprintCentre: [0, 0, 0],
  })
})

/** A read of a root moving half a metre an image along −z, the raster and the imprints level with
 *  (e), the field's records and its surface one image behind. */
function lagging(): { cpu: CpuPose; gpu: GpuPose } {
  const world = worldOf([3.5, 0, -40])
  const cpu: CpuPose = {
    label: 'far 005',
    index: 4,
    frame: 1234,
    rank: 812,
    name: "'driving car 3' (0.42 m off)",
    composed: world,
    slot: 4,
    reader: world,
    worldAt: 77,
    step: [0, 0, -0.5],
    records: [
      {
        record: 17,
        instance: 33,
        version: 76,
        moving: true,
        taken: [3.5, 0, -39.5],
        box: [350, 100, -3950],
        now: [350, 100, -4000],
      },
    ],
    cache: {
      id: 41,
      world: [3.5, 0, -40],
      meshImprints: 51,
      localToWorld: worldOf([350, 0, -4000]),
    },
    line: { origin: [350, 100, -3800], normal: [0, 0, 1] },
  }
  const centre = [350, 100, -3950]
  const gpu: GpuPose = {
    error: null,
    rootWorld: world,
    table: { matrix: world, origin: [3.5, 0, -40] },
    records: [
      {
        record: 17,
        centre,
        half: [100, 100, 250],
        flags: 16,
        volumeCentre: centre,
        instance: 33,
        asset: 5,
      },
    ],
    probe: {
      samples: PROBE_OFFSETS.map((s) => ({
        s,
        distance: s - 50,
        clipmap: 0,
        cell: [33, 0xffffffff, 0xffffffff, 0xffffffff],
        toward: Math.max(s - 50, 0),
        weight: 1,
        instance: 33,
        imprint: 210,
        away: s < 50 ? 0.01 : -1,
      })),
      imprints: {
        placement: 41,
        meshImprints: 51,
        origin: [350, 0, -4000],
        first: 7,
        count: 6,
        imprintCentre: [0, 0, 0],
      },
    },
    refused: null,
  }
  return { cpu, gpu }
}

test('the report says each stage in images of the motion: level +0.00, one image behind −1.00', () => {
  const { cpu, gpu } = lagging()
  const lines = reportLines(cpu, gpu)
  const line = (stage: string) => lines.find((l) => l.includes(stage)) ?? `no ${stage}`
  assert.match(
    lines[0],
    /^\[bench\] van-pose far 005 image 4 \(frame 1234\): root 812 near 'driving car 3'/,
  )
  assert.match(lines[0], /motion \(0\.00, 0\.00, -50\.00\) cm an image$/)
  assert.match(
    line('(e) cpu state.worlds[4]·local'),
    /at \(350\.00, 0\.00, -4000\.00\) cm, worldAt 77/,
  )
  const level = ["roots' double world", 'worlds table, origin', 'worlds table, matrix']
  for (const stage of [...level, 'mesh imprints 51'])
    assert.match(line(stage), /Δ \(0\.00, 0\.00, 0\.00\) cm = \+0\.00 images/, stage)
  for (const stage of ['world as taken', 'box as taken', 'bounds centre', 'volume centre'])
    assert.match(line(stage), /Δ \(0\.00, 0\.00, 50\.00\) cm = -1\.00 images/, stage)
  assert.match(line('gpu instance 33'), /placement 41 \(cpu 41\), mesh imprints 51 \(cpu 51\)/)
  assert.match(line('(c) along'), /the field's surface at 50\.0 cm = -1\.00 images$/)
  assert.equal(lines.filter((l) => / \| (-1\.0|0\.0)$/.test(l)).length, PROBE_OFFSETS.length)
  assert.match(
    lines.find((l) => /^\[bench\] van-pose +-60 /.test(l))!,
    / 33:0 - - - /,
  )
})

test('a stage the device did not read is said unread; a first read has no motion to count in', () => {
  const { cpu, gpu } = lagging()
  const lines = reportLines({ ...cpu, step: null, frame: null }, { ...gpu, rootWorld: null })
  assert.match(lines[0], /\(frame held\).*motion unknown an image$/)
  assert.match(
    lines.find((l) => l.includes("roots' double world"))!,
    /unread$/,
  )
  assert.match(
    lines.find((l) => l.includes('bounds centre'))!,
    /Δ \(0\.00, 0\.00, 50\.00\) cm;/,
  )
  assert.match(
    lines.find((l) => l.includes('(c) along'))!,
    /surface at 50\.0 cm$/,
  )
})
