import {
  COMPUTE,
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { askedPipelines } from '../../lighting/deferred/askedPipelines.ts'
import { cubeFilterLayouts, cubeFilterStages } from '../sky/skyLight/engine.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { SKY_LIGHT_CUBE_FORMAT } from '../sky/read/engine.ts'
import { CAPTURE_DISTANCE_FORMAT } from '../../lighting/cubeCapture/layout.ts'
import {
  CAPTURE_COPY_CODE,
  CAPTURE_COPY_ENTRY,
  CAPTURE_COPY_LAYOUT,
  CAPTURE_DIFFUSE_CODE,
  CAPTURE_DIFFUSE_ENTRIES,
  CAPTURE_DIFFUSE_LAYOUT,
} from './captureWgsl.ts'
import { SEEN_FOLD_CODE, SEEN_FOLD_ENTRY } from './seenWgsl.ts'

/** The groups of a capture's face copy — the lit image, its sampler and depth; the copy's block —, of its diffuse programs and of
 *  the fold of what it saw (`seenWgsl.ts`). */
function captureLayouts(device: GPUDevice) {
  const FRAGMENT = GPUShaderStage.FRAGMENT
  const layout = (entries: GPUBindGroupLayoutEntry[]) => device.createBindGroupLayout({ entries })
  return {
    scene: layout([
      computeTextureEntry(0, 'float', '2d', FRAGMENT),
      computeSamplerEntry(1, 'filtering', FRAGMENT),
      computeTextureEntry(2, 'depth', '2d', FRAGMENT),
    ]),
    copy: layout([
      computeUniformEntry(
        0,
        { hasDynamicOffset: true, minBindingSize: CAPTURE_COPY_LAYOUT.words * 4 },
        FRAGMENT,
      ),
    ]),
    diffuse: layout([
      computeUniformEntry(0, { minBindingSize: CAPTURE_DIFFUSE_LAYOUT.words * 4 }, COMPUTE),
      computeBufferEntry(1, 'uniform', COMPUTE),
      computeTextureEntry(2, 'float', '2d-array', COMPUTE),
      computeStorageTextureEntry(3, SKY_LIGHT_CUBE_FORMAT, 'write-only', '2d-array'),
    ]),
    seen: layout([
      computeTextureEntry(0, 'unfilterable-float', '2d-array', COMPUTE),
      computeBufferEntry(1, 'storage', COMPUTE),
    ]),
  }
}

/**
 * THE PIPELINES OF A CUBE CAPTURE'S OWN PASSES, compiled off the frame: the face copy and the three diffuse programs
 * (`captureWgsl.ts`), the fold of what it saw (`seenWgsl.ts`), the cube passes every capture shares with the sky light's (`cubeFilterStages`): the mips, the roughness filter and the harmonics' sum,
 * and the rewrite of the surfaces its views draw rough (`surfaceRewritePipeline`, one for the device).
 * Made while the session loads, they are asked — its first image waits for them —; made after it, a capture added later, they are started, no frame held
 * (`askedPipelines`' `swaps`): no capture is drawn while one of them (`all`) compiles (`CubeCaptures.due`), the surfaces reading the stand-in of no
 * capture meanwhile, and `landed` is called once they all settled (`askedPipelines`' `settled`), the view drawn again — its image submitted, the capture made.
 */
export function createCubeCapturePipelines(
  device: GPUDevice,
  failed: (error: unknown) => void,
  landed: () => void,
) {
  const { draw, compute, compiled } = askedPipelines(device, failed, true, landed)
  const layouts = captureLayouts(device)
  const copyModule = device.createShaderModule({
    label: 'Trillion3D cube capture copy',
    code: CAPTURE_COPY_CODE,
  })
  const diffuseModule = device.createShaderModule({
    label: 'Trillion3D cube capture diffuse',
    code: CAPTURE_DIFFUSE_CODE,
  })
  const seenModule = device.createShaderModule({
    label: 'Trillion3D cube capture seen',
    code: SEEN_FOLD_CODE,
  })
  const diffuse = (entry: string, label: string) =>
    compute(diffuseModule, layouts.diffuse, entry, label)
  const cubeLayouts = cubeFilterLayouts(device)
  const own = {
    layouts,
    cube: { layouts: cubeLayouts, pipelines: cubeFilterStages(device, compute, cubeLayouts) },
    // Two targets: the face of the captured cube and the face of its distances.
    copy: draw(
      copyModule,
      [layouts.scene, layouts.copy],
      CAPTURE_COPY_ENTRY,
      [{ format: SKY_LIGHT_CUBE_FORMAT }, { format: CAPTURE_DISTANCE_FORMAT }],
      'Trillion3D cube capture copy',
    ),
    sh: diffuse(CAPTURE_DIFFUSE_ENTRIES.sh, 'Trillion3D cube capture harmonics cube'),
    reference: diffuse(CAPTURE_DIFFUSE_ENTRIES.reference, 'Trillion3D cube capture irradiance'),
    halve: diffuse(CAPTURE_DIFFUSE_ENTRIES.halve, 'Trillion3D cube capture halve'),
    seen: compute(seenModule, layouts.seen, SEEN_FOLD_ENTRY, 'Trillion3D cube capture seen'),
    rewrite: compiled(surfaceRewritePipeline(device)),
  }
  // Every pipeline a capture is drawn with: none is drawn before they are all compiled.
  const all = [
    own.copy,
    own.sh,
    own.reference,
    own.halve,
    own.seen,
    own.rewrite,
    ...Object.values(own.cube.pipelines),
  ]
  return { ...own, all }
}

/** What `createCubeCapturePipelines` made. */
export type CubeCapturePipelines = ReturnType<typeof createCubeCapturePipelines>
