// A session of two roots the GPU composes under a parent, for the compose tests: its selection
// counts the world revisions it is told of, its device records what it is asked.
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { encodeComposedRoots } from './gpuComposeEncode.ts'
import { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { createPlacementRows } from '../rows/rows.ts'
import { composeRuntime } from './composeRuntime.fixture.ts'
import { createChangedRuns } from '../../geometry/residency/ranges.ts'
import { fieldStart } from '../../gpu/core/recordLayout.ts'
import { takesLinks } from './gpuComposeFrame.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { WORLD_TABLE } from '../../geometry/dag/worlds/worldTable.ts'

/** A parent's world turned by `angle` about y, moved off the origin. */
export const turn = (angle: number) => {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 2, 0, -3, 1]
}

/** A session of two linked roots, its selection counting the world revisions it is told of. */
export function session() {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  // The recording device's compute pipeline is its stage; the pass binds through its layout.
  const createComputePipeline = device.createComputePipeline.bind(device)
  const compiled = { sync: 0, async: 0 }
  const bindable = (descriptor: GPUComputePipelineDescriptor) =>
    Object.assign(createComputePipeline(descriptor), { getBindGroupLayout: () => ({}) })
  device.createComputePipeline = (descriptor) => (compiled.sync++, bindable(descriptor))
  device.createComputePipelineAsync = async (descriptor) => (compiled.async++, bindable(descriptor))
  const rows = createPlacementRows(2)
  const roots = [0, 1].map((index) => ({
    placement: { rows, index },
    world: { elements: new Float64Array(turn(index)) },
  }))
  let revision = 0
  const selection = {
    // The cut's records (`../../geometry/dag/worlds/worldTable.ts`), whose worlds the roots pass writes.
    worlds: device
      .createTexture({
        size: [fieldStart(WORLD_TABLE), 1, 1],
        format: 'rgba32uint',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      })
      .createView({ dimension: '2d-array' }),
    worldsMovedOnGpu: () => void revision++,
    composedPlacement() {},
    groupOf: () => -1,
    takeTraded() {},
    groupsMoved() {},
  }
  const rt = composeRuntime(roots, {
    frame: 0,
    gpuSelection: selection,
    gpuComputeDispatches: 0,
  })
  // The roots' double worlds the worlds pass writes and the roots pass reads (`../roots/rootWorlds.ts`).
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  rt.rootWorlds = {
    worlds: device.createBuffer({ label: 'Trillion3D root worlds', size: 2 * 128, usage }),
    boxes: device.createBuffer({ label: 'Trillion3D root world boxes', size: 2 * 48, usage }),
    locals: device.createBuffer({ label: 'Trillion3D root local boxes', size: 2 * 56, usage }),
    capacity: 2,
    sent: 2,
    held: 2,
    noted: 0,
    moved: createChangedRuns(),
    localsMoved: createChangedRuns(),
    whole: false,
    worldWords: new Uint32Array(0),
    localWords: new Uint32Array(0),
    roots: { whole: false, ranks: createChangedRuns() },
    pass: undefined,
  }
  const encoder = device.createCommandEncoder(),
    pass = new LazyComputePass('Trillion3D compose roots')
  const frame = () => {
    rt.run.frame++
    encodeComposedRoots(rt, device, pass.begin(encoder))
    pass.end()
    return revision
  }
  /** The compose kernels asked — before the device's first image, as the frames wait for them —,
   *  and compiled. */
  const ready = () => (takesLinks(device), pipelinesSettled(device, true))
  return {
    rt,
    rows,
    frame,
    ready,
    device,
    encoder,
    compiled,
    writes: fake.writes,
    bindGroups: fake.bindGroups,
  }
}
