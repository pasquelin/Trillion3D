// The placements the writer of the poses is tried on (`sceneTracePoses.test.ts`, `sceneTracePosesMoved.test.ts`).
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { floats } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { WAVE_FIELDS, WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'
import { shifted } from './sceneTraceDeform.fixture.ts'
import { POSE_AT, posedMeshWords, poseWordsOf } from './sceneTracePoseLayout.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import { posesWithin, type PosedMesh, type PoseSource } from './poseSource.ts'
import { posesWriter } from './sceneTracePoses.ts'

/** The words of the one joint's pose. */
export const WORDS = poseWordsOf(1, 0)

/** A tree of one node and one triangle, of three vertices where it deforms, and the words of its posed mesh. */
export const TREE = {
  nodes: new Uint32Array(20),
  triangles: new Uint32Array(12),
  deformation: { vertices: 3 },
}
export const RIGID_TREE = { nodes: TREE.nodes, triangles: TREE.triangles }
export const MESH = posedMeshWords(1, 3)

/** Every placement posed by its one joint moved `pose.x` along x. */
export function sourceOf(pose: { x: number }): PoseSource {
  return {
    trackOf: () => undefined,
    markOf: () => undefined,
    poseWords: () => WORDS,
    writePose(_rank, _deforms, out, poseFloats, o) {
      out[o + POSE_AT.joints] = 1
      out[o + POSE_AT.targets] = 0
      out[o + POSE_AT.waves] = 0
      poseFloats.set(shifted(pose.x), o + POSE_AT.palette)
      return -1
    },
  }
}

/** The one wave of a placement at the phase `sea.time`, `sea.amplitude` high, its world and how far its placement's mark reaches. */
export const sea = { time: 1, amplitude: 0.5, world: 1, reach: 0 }
const SEA_WORDS = poseWordsOf(0, 0, 1)
const seaSource: PoseSource = {
  trackOf: () => undefined,
  markOf: () => undefined,
  poseWords: () => SEA_WORDS,
  writePose(_rank, _deforms, out, poseFloats, o) {
    out.set([0, 0], o)
    out[o + POSE_AT.waves] = 1
    poseFloats.fill(sea.world, o + POSE_AT.palette, o + SEA_WORDS - WAVE_FLOATS)
    const fields = { dirX: 1, dirZ: 0, k: 2, amplitude: sea.amplitude, lateral: 0, phase: sea.time }
    poseFloats.set(
      WAVE_FIELDS.map((field) => fields[field]),
      o + SEA_WORDS - WAVE_FLOATS,
    )
    return -1
  },
}

/** The writer of the one placement the sea carries, and the floats of its pose in the table. */
export function seaWriter() {
  Object.assign(sea, { time: 1, amplitude: 0.5, world: 1, reach: 0 })
  const { device } = fakeDevice()
  const table = device.createBuffer({
    size: (2 + SEA_WORDS + MESH) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const writer = posesWriter(device, table, 0, 1, SEA_WORDS + MESH)
  const read = (at: number) => floats((table as unknown as { data: Uint8Array }).data)[2 + at]
  const write = (hold = false) =>
    writer.write([{ rayTracing: RIGID_TREE, reach: sea.reach }], [0], seaSource, hold)
  const wave = (field: (typeof WAVE_FIELDS)[number]) =>
    read(SEA_WORDS - WAVE_FLOATS + WAVE_FIELDS.indexOf(field))
  return { writer, read, write, wave }
}

/** A crowd of `count` placements of one tree, each posed by its own `pose`, its writer and the bytes the last write sent. */
export function crowd(count: number, marked = false) {
  const { device } = fakeDevice()
  const poses = Array.from({ length: count }, () => ({ x: 1, mark: 1 }))
  const reads = { poses: 0 }
  const source: PoseSource = {
    ...sourceOf({ x: 0 }),
    markOf: (rank) => (marked ? poses[rank].mark : undefined),
    writePose(rank, ...args) {
      reads.poses++
      return sourceOf(poses[rank]).writePose(rank, ...args)
    },
  }
  const roots = poses.map(() => ({ rayTracing: TREE, reach: 10 })),
    ranks = roots.map((_, rank) => rank)
  const { room } = posesWithin(roots, ranks, source, Infinity)
  const table = device.createBuffer({
    size: (2 * count + room) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const write = device.queue.writeBuffer.bind(device.queue)
  const sent = { bytes: 0 }
  device.queue.writeBuffer = ((buffer, offset, data, from, size) => {
    sent.bytes += ArrayBuffer.isView(data) ? size! * 4 : size!
    write(buffer, offset, data, from, size)
  }) as GPUQueue['writeBuffer']
  const writer = posesWriter(device, table, 0, count, room)
  const into = { params: table, geometry: table }
  return {
    /** The placements whose mesh the image poses again, its encoder `submitted` or dropped. */
    posed(submitted = true) {
      const ranks: number[] = []
      const pose = (_: unknown, __: unknown, list: readonly PosedMesh[]) =>
        list.forEach(({ rank }) => ranks.push(rank))
      const encoder = device.createCommandEncoder()
      writer.pose(encoder, pose, into)
      ;(submitted ? commitSubmitted : dropSubmitted)(encoder)
      return ranks
    },
    ...{ poses, roots, sent, reads, room },
    words: () => new Uint32Array((table as unknown as { data: Uint8Array }).data.slice().buffer),
    writer,
    /** An image of `view`, the only one by default. */
    image(posed: readonly number[] = ranks, view?: object, epoch?: number) {
      sent.bytes = reads.poses = 0
      writer.write(roots, posed, source, false, view, epoch)
    },
  }
}
