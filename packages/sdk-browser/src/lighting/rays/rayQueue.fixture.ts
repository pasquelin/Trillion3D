// The ray query's queue on the kit's device (`createRayQueue`) as its tests drive it: a session's
// tables, as the queue reads them, and a ray down −z.
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeDeviceOptions } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createRayQueue } from './rayQueue.ts'

/** A session's tables on the kit's device, as the queue reads them: `placements` placements, two
 *  rows, the cut's record tables one texel each, `always` members the tree lists as drawn whatever
 *  the view; `kernel`, a test's double of a kernel. */
export function rig(
  placements = 1,
  {
    kernel,
    selectionRoots = [],
    context = {},
    always = 0,
  }: Pick<FakeDeviceOptions, 'kernel'> & {
    selectionRoots?: unknown[]
    context?: object
    always?: number
  } = {},
) {
  const gpu = fakeDevice({ kernel, deferred: true })
  const buffer = (label: string) =>
    gpu.device.createBuffer({
      label,
      size: 4096,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
  // The culling's record tables, read where they lie.
  const view = (label: string, format: GPUTextureFormat) =>
    gpu.device
      .createTexture({ label, size: [1, 1, 1], format, usage: GPUTextureUsage.TEXTURE_BINDING })
      .createView({ dimension: '2d-array' })
  const tables = {
    views: {
      nodes: view('nodes', 'rgba32uint'),
      frames: view('frames', 'r32uint'),
      worlds: view('worlds', 'rgba32uint'),
      tree: view('tree', 'r32uint'),
    },
    treeRoot: NO_INDEX,
    placements,
    cutLinks: [],
    shares: [],
    recordShift: new Uint32Array(placements),
    recordCount: 1,
    infoShift: new Uint32Array(placements),
    infoCount: 1,
    // The main view's block as the cut wrote it: no member drawn whatever the view.
    // The members the tree's list holds as written (`TreeTable.alwaysWritten`).
    always,
  }
  const rt = {
    run: {
      lost: false,
      gpuSelection: { cutTables: () => tables, visible: buffer('visible'), visibleCap: 2 },
    },
    gpu: { cache: { buffer: buffer('pool') } },
    vis: { pageTable: buffer('pages'), concatPos: buffer('positions'), zeroRows: buffer('zero') },
    layout: {
      clusters: { offsetOf: () => -1 },
      selectionRoots,
      rootIndex: { revision: 0 },
      packedPages: [],
      recordOf: () => undefined,
    },
    blendState: {},
    context,
  } as unknown as WebgpuPagesRuntime
  return { gpu, queue: createRayQueue(rt, gpu.device) }
}

/** A ray down −z from `(x, 0, 5)`. */
export const ray = (x: number) => new Ray(new Vector3(x, 0, 5), new Vector3(0, 0, -1))
