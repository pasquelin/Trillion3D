import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { firstPersonBoundsOf } from '../../../lighting/reflections/firstPersonBounds.ts'
import { localMaskMerge, type LocalMaskFormat } from '../localMaskMerge.ts'
import type { PagedShadowProjectionLight } from '../pagedShadow/projection/projectionPass.ts'
import { lightAffectsSphere } from './affects.ts'
import { runSelfShadow, selfShadowRecords as records } from './selfShadowKit.ts'
import type { SelfShadowRect } from './selfShadowWindow.ts'
import { FLAGS_VIEW } from '../../../materials/surface/surfaceOutputs.ts'
import {
  SELF_SHADOW_MAX_LIGHTS,
  SELF_SHADOW_MERGE_BINDINGS as M,
  SELF_SHADOW_MERGE_ENTRY,
  selfShadowMergeProgram,
} from './selfShadowWgsl.ts'

/** One local light to give the first-person objects a self shadow: the light, its rank in the light buffer, and the mask (a view of the format) it is taken into. */
export interface LocalSelfShadow {
  light: PagedShadowProjectionLight
  rank: number
  target: GPUTextureView
  format: LocalMaskFormat
}

const merger = localMaskMerge({
  label: 'Trillion3D first person self shadow merge',
  passLabel: 'pagedShadow.firstPersonSelfShadow.merge',
  entry: SELF_SHADOW_MERGE_ENTRY,
  module: (device) =>
    device.createShaderModule({
      label: 'Trillion3D first person self shadow merge',
      code: selfShadowMergeProgram(),
    }),
  flagsBinding: M.flags,
})

/** The local lights' texture let go (retired). */
export const releaseLocalSelfShadow = merger.release

/** Image `frame` is over: the local lights' layers' keeping window folds it where no light asked. */
export const keepLocalSelfShadow = merger.keep

const bounds = new Float64Array(4)

/** Whether any of the local lights `lights` from index `first` reaches the first-person objects' bounds: the lights that take a self shadow (`lightAffectsSphere`). */
export function localLightsReachFirstPerson(
  rt: WebgpuPagesRuntime,
  lights: readonly PagedShadowProjectionLight[],
  first: number,
) {
  if (firstPersonBoundsOf(rt, bounds)[3]! <= 0) return false
  for (let k = first; k < lights.length; k++)
    if (lightAffectsSphere(lights[k]!, bounds, bounds[3]!)) return true
  return false
}

/**
 * THE FIRST-PERSON SELF SHADOW OF THE LOCAL LIGHTS: for each of `jobs` whose light reaches the first-person objects' bounds (`lightAffectsSphere`; a
 * sun's is traced beside the suns', `encodeFirstPersonSelfShadow`), the kernels (`runSelfShadow`) trace the first-person pixels toward the light, over
 * `scissor` (first column and row, one past the last; the drawn image by default), and its layer is taken into the light's mask by the minimum over the
 * same rectangle, as the square root the masks keep. The lights go in runs of `SELF_SHADOW_MAX_LIGHTS`, none left out. `views` are the surfaces' views (the
 * normals and the flags read at their names' places, `viewOf`). Nothing for a light that does not reach them.
 */
export function encodeLocalSelfShadows(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  settings: ShadowValues,
  jobs: readonly LocalSelfShadow[],
  views: readonly GPUTextureView[],
  scissor?: SelfShadowRect,
) {
  const { device } = rt.gpu
  if (!device || firstPersonBoundsOf(rt, bounds)[3]! <= 0) return
  // Written in place, cut to its count, and let go at the end with its store kept: emptied by
  // `length = 0`, it gave its store back and the next write made one, at each image.
  let n = 0
  for (let k = 0; k < jobs.length; k++)
    if (lightAffectsSphere(jobs[k]!.light, bounds, bounds[3]!)) reached[n++] = jobs[k]!
  if (reached.length !== n) reached.length = n
  rect[0] = scissor ? scissor[0] : 0
  rect[1] = scissor ? scissor[1] : 0
  rect[2] = scissor ? scissor[2] : rt.gpu.targetSize[0]
  rect[3] = scissor ? scissor[3] : rt.gpu.targetSize[1]
  for (let first = 0; first < n; first += SELF_SHADOW_MAX_LIGHTS) {
    const count = Math.min(n - first, SELF_SHADOW_MAX_LIGHTS)
    for (let k = 0; k < count; k++) {
      records[4 * k] = reached[first + k]!.rank
      records[4 * k + 1] = 0
      records[4 * k + 2] = 0
      records[4 * k + 3] = 1
    }
    const out = merger.layersFor(rt.gpu, device, rt.gpu.allocatedSize, count, false, rt.run.frame)
    if (!runSelfShadow(rt, encoder, settings, records, count, out.storage, 0, rect, views)) break
    for (let k = 0; k < count; k++) {
      const job = reached[first + k]!
      merger.merge(device, encoder, job.format, job.target, out.layers[k]!, rect, views[FLAGS_VIEW])
    }
  }
  // Let go at once: the list never holds a job past its image.
  for (let k = 0; k < n; k++) reached[k] = undefined as never
}

/** The jobs whose light reaches the first-person objects, and the rectangle of their runs, written in place (`encodeLocalSelfShadows`). */
const reached: LocalSelfShadow[] = []
const rect: [number, number, number, number] = [0, 0, 0, 0]
