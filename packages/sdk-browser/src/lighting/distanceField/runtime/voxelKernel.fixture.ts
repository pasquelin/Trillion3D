import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import type { VoxelJob } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { createImagePace, createVoxelKernel, imageShareMs } from './voxelKernel.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

installGpuGlobals()

/** The first timestamp of every pass a timing device writes, nanoseconds. */
export const BEGIN = 1_000_000_000n

/** The two timestamps a timing device writes for a pass over `voxels` voxels. */
export type Stamps = (voxels: number) => readonly [bigint, bigint]

/** The timestamps of a device whose passes take `fixedNs` whatever their size, `ns` more a voxel, and `noise(k)` more the k-th read. */
export function deviceOf(ns: number, fixedNs = 0, noise: (k: number) => number = () => 0): Stamps {
  let k = 0
  return (voxels) => [BEGIN, BEGIN + BigInt(fixedNs + voxels * ns + noise(k++))]
}

/** The milliseconds a pass of `voxels` takes on the curve through `points` — voxels and milliseconds, ascending —, each stretch a line,
 *  the first and the last carried on past their ends. */
export function curveMs(points: readonly (readonly [number, number])[], voxels: number) {
  let k = 1
  while (k < points.length - 1 && points[k][0] < voxels) k++
  const [[n0, t0], [n1, t1]] = [points[k - 1], points[k]]
  return t0 + ((voxels - n0) * (t1 - t0)) / (n1 - n0)
}

/** The timestamps of a device whose passes take what the curve through `points` gives (`curveMs`). */
export const curveOf =
  (points: readonly (readonly [number, number])[]): Stamps =>
  (voxels) => [BEGIN, BEGIN + BigInt(Math.round(curveMs(points, voxels) * 1e6))]

/** A device that times its first pass, `ns` a voxel, and writes `then` for every pass after it. */
export function firstTimed(ns: number, then: readonly [bigint, bigint]): Stamps {
  let read = 0
  return (voxels) => (read++ ? then : [BEGIN, BEGIN + BigInt(voxels * ns)])
}

/** How a fake device behaves: `read` told as each read-back is mapped; `stamps`, where it times passes (`timestamp-query`), the two
 *  timestamps at the head of each chunk's read-back for the voxels it dispatched; `map`, where given, what a mapping waits for (at
 *  once otherwise). A buffer destroyed refuses its mapping under way, as a device does. */
export interface FakeDevice {
  read?: () => void
  stamps?: Stamps
  map?: () => Promise<void>
}

/** The two words the fake device writes for a voxel whose point's first float is `x`, over a scene whose first word is `scene`: that
 *  word, and the float's bits — what a chunk's results hold, its scene and its points as the queue holds them when it runs. */
export function fakeValue(scene: number, x: number) {
  return [scene, new Uint32Array(Float32Array.of(x).buffer)[0]] as const
}

/** The values a chunk of `count` voxels holds, its points from `first` of `points`, over a scene whose first word is `scene`
 *  (`fakeValue`). */
function fakeValues(scene: number, points: Float32Array, first: number, count: number) {
  const values = new Uint32Array(2 * count)
  for (let k = 0; k < count; k++) values.set(fakeValue(scene, points[first + 4 * k]), 2 * k)
  return values.buffer
}

/** A device that runs no shader, counting the chunks submitted and what it made that was freed, and keeping the points written to it —
 *  the array, the first float and the floats — and every write: its data and the chunks submitted before it. A chunk's results, copied
 *  into its read-back, are its voxels' `fakeValue` over the scene and the points last written as the queue holds them at its copy. */
export function device({ read = () => {}, stamps, map }: FakeDevice = {}) {
  const seen = {
    ...{ submits: 0, destroyed: 0, points: [] as [Float32Array, number, number][] },
    writes: [] as [ArrayBufferView, number][],
  }
  let voxels = 0
  let scene = 0
  let points: [Float32Array, number] = [new Float32Array(0), 0]
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups: (groups: number) => void (voxels = groups * WORKGROUP),
    end() {},
  }
  const createBuffer = ({ label }: GPUBufferDescriptor) => {
    let refuse: ((error: Error) => void) | undefined
    return {
      label,
      values: undefined as ArrayBuffer | undefined,
      destroy() {
        seen.destroyed++
        refuse?.(new Error('destroyed'))
      },
      mapAsync: () =>
        new Promise<void>((done, refused) => {
          refuse = refused
          read()
          void (map ?? (async () => {}))().then(done)
        }),
      getMappedRange(at: number, size: number) {
        if (stamps && at === 0) return BigUint64Array.from(stamps(voxels)).buffer
        return this.values?.byteLength === size ? this.values : new ArrayBuffer(size)
      },
      unmap() {},
    }
  }
  const gpu = {
    limits: { maxStorageBufferBindingSize: 1 << 28 },
    features: new Set(stamps ? ['timestamp-query'] : []),
    createShaderModule: () => ({}),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
    createBuffer,
    createQuerySet: () => ({ destroy: () => void seen.destroyed++ }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({
      beginComputePass: () => pass,
      resolveQuerySet() {},
      copyBufferToBuffer(
        _: unknown,
        __: number,
        to: { values?: ArrayBuffer },
        at: number,
        size: number,
      ) {
        // The chunk's values after its two timestamps (`sendChunk`).
        if (at === 16) to.values = fakeValues(scene, points[0], points[1], size / 8)
      },
      finish: () => ({}),
    }),
    queue: {
      writeBuffer(
        to: { label?: string },
        __: number,
        data: ArrayBufferView,
        first: number,
        size: number,
      ) {
        if (to.label === 'distance field scene') scene = (data as Uint32Array)[0]
        if (data instanceof Float32Array) {
          seen.points.push([data, first, size])
          points = [data, first]
        }
        seen.writes.push([data, seen.submits])
      },
      submit: () => void seen.submits++,
    },
  }
  return { gpu: gpu as unknown as GPUDevice, seen }
}

/** A job of `count` voxels, its points all zeros. */
export const job = (count: number): VoxelJob => ({
  words: new Uint32Array(4),
  count,
  points: new Float32Array(4 * count),
})

/** Lets every promise the kernel waits on that can go, go. */
export const settle = () => turns(1)

/** `workgroups`, in voxels. */
export const groups = (...workgroups: number[]) => workgroups.map((count) => count * WORKGROUP)

/** How a build's device and thread behave (`buildOf`): the milliseconds a read-back comes back after it goes, the device's two
 *  timestamps for a pass where it times passes, the nanoseconds the page's thread takes a voxel to take a chunk's results, whether the
 *  session is on the world's clock, and the display's refresh, ms (60 Hz unless said). */
export interface Machine {
  readMs?: number
  stamps?: Stamps
  landNs?: number
  standing?: boolean
  refreshMs?: number
}

/** What a build of `voxels` voxels does on `machine`, on the test's `clock` (`performance.now`, mocked by the test): the voxels of each of
 *  its chunks, and the images it takes. */
export async function buildOf(clock: { now: number }, voxels: number, machine: Machine) {
  const { readMs = 1, stamps, landNs = 0, standing = false, refreshMs = 1000 / 60 } = machine
  const { gpu } = device({ read: () => void (clock.now += readMs), stamps })
  const pace = createImagePace(() => imageShareMs(refreshMs, 10, standing, false))
  const chunks: number[] = []
  let built = false
  const building = createVoxelKernel(gpu, pace)(job(voxels), (_, results) => {
    chunks.push(results.length / 2)
    clock.now += (results.length / 2) * landNs * 1e-6
  })
  void building.then(() => (built = true))
  await settle()
  let images = 0
  for (; !built && images < 4096; images++) {
    pace.submitted()
    await settle()
  }
  await building
  return { chunks, images }
}
