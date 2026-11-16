// The lit frames of a deferred lighting on the kit's device, drawn with shadowed local lights lit one by one (`drawLights`): what each
// frame drew — its passes, the pipelines each set by kind, the masks encoded between them, the groups it bound.
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import type { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { PerLightLights } from '../../modules/shadows/vsm/projection/perLightPass.ts'
import { SURFACE_COLOUR_PASS } from '../../diagnostic/time/stage/passLabels.ts'

type Gpu = ReturnType<typeof fakeDevice>

/** Two shadowed local lights the frame lights one by one: with a mask of their own (`perLight`), or reading the one-pass projection's
 *  packed mask (`packed`). `projected.ready` says whether their projection's pipeline is compiled; a mask encoded is a command. */
export function perLightLights(gpu: Gpu) {
  const records = gpu.device.createBuffer({
    size: 512,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const projected = { ready: true }
  const perLight: PerLightLights = {
    count: 2,
    records,
    stride: 256,
    strideWords: 64,
    ints: Int32Array.from(
      { length: 128 },
      (_, k) => [0, 0, 8, 8, 8, 8, 16, 16][k < 4 ? k : k - 60] ?? 0,
    ),
    offsets: new Uint32Array([0, 256]),
    mask: {} as GPUTextureView,
    ready: () => projected.ready,
    encodeMask: (_encoder, i) => void gpu.commands.push(`mask ${i}`),
    markStale: () => {},
  }
  const packed: PerLightLights = { ...perLight, mask: undefined }
  return { perLight, packed, projected }
}

/** The kinds of pass the pipelines a pass drew with belong to, in order, the surface colour's (named by no pass of the lights) left out. */
export const kindsOf = (pipelines: string[]) => [
  ...new Set(
    pipelines
      .map((label) => /_(SUN|LOCAL_UNBATCHED|LOCAL_ONE|LOCAL|PER_LIGHT|INDIRECT)_/.exec(label)?.[1])
      .filter((kind) => kind !== undefined),
  ),
]

/** What the frame `draw` draws on `gpu` drew: whether it was lit, the order of its passes and the masks between them, the `loadOp` of
 *  each pass, the pipelines each set and the groups the frame bound. */
export function frameOf(gpu: Gpu, draw: () => boolean) {
  const passes = gpu.passes.length,
    commands = gpu.commands.length
  const lit = draw()
  const drawn = gpu.passes.slice(passes)
  return {
    lit,
    order: gpu.commands
      .slice(commands)
      .filter((c) => c === `render ${SURFACE_COLOUR_PASS}` || c.startsWith('mask')),
    loads: drawn.map((pass) => pass.colors[0]?.loadOp),
    labels: drawn.map((pass) =>
      commandArgs(pass.commands, 'setPipeline').map(
        ([pipeline]) => (pipeline as { label?: string }).label ?? '',
      ),
    ),
    groups: drawn.flatMap((pass) =>
      commandArgs(pass.commands, 'setBindGroup').map(
        ([, group]) => group as GPUBindGroupDescriptor,
      ),
    ),
  }
}

/** Whether one of `groups` binds `resource`: a view, or a buffer at any range. */
export const binds = (groups: readonly GPUBindGroupDescriptor[], resource: object) =>
  groups.some((group) =>
    [...group.entries].some(
      (entry) =>
        entry.resource === resource || (entry.resource as GPUBufferBinding).buffer === resource,
    ),
  )
