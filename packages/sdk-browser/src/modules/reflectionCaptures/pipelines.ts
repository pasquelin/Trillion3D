import {
  COMPUTE,
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import {
  cubeFilterLayouts,
  cubeFilterStages,
} from '../../modules/sky/skyLight/cubeFilterPipelines.ts'
import { askedPipelines } from '../../modules/sky/skyLight/askedPipelines.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { SKY_LIGHT_CUBE_FORMAT } from '../../modules/sky/skyLight/layout.ts'
import {
  CAPTURE_COPY_CODE,
  CAPTURE_COPY_ENTRY,
  CAPTURE_COPY_LAYOUT,
  CAPTURE_DIFFUSE_CODE,
  CAPTURE_DIFFUSE_ENTRIES,
  CAPTURE_DIFFUSE_LAYOUT,
} from './captureWgsl.ts'

/** The groups of a capture's face copy — the lit image, its sampler and depth; the copy's block — and of its diffuse programs. */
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
  }
}

/**
 * THE PIPELINES OF A REFLECTION CAPTURE'S OWN PASSES, compiled off the frame: the face copy and the three diffuse programs
 * (`captureWgsl.ts`), the cube passes every capture shares with the sky light's (`cubeFilterStages`): the mips, the roughness filter and the harmonics' sum,
 * and the rewrite of the surfaces its views draw rough (`surfaceRewritePipeline`, one for the device).
 * Made while the session loads, they are asked — its first image waits for them —; made after it, a capture added later, they are started, no frame held
 * (`askedPipelines`' `swaps`): no capture is drawn while one of them (`all`) compiles (`ReflectionCaptures.due`), the surfaces reading the stand-in of no
 * capture meanwhile, and `landed` is called once they all settled (`askedPipelines`' `settled`), the view drawn again — its image submitted, the capture made.
 */
export function createReflectionCapturePipelines(
  device: GPUDevice,
  failed: (error: unknown) => void,
  landed: () => void,
) {
  const { draw, compute, compiled } = askedPipelines(device, failed, true, landed)
  const layouts = captureLayouts(device)
  const copyModule = device.createShaderModule({
    label: 'Trillion3D reflection capture copy',
    code: CAPTURE_COPY_CODE,
  })
  const diffuseModule = device.createShaderModule({
    label: 'Trillion3D reflection capture diffuse',
    code: CAPTURE_DIFFUSE_CODE,
  })
  const diffuse = (entry: string, label: string) =>
    compute(diffuseModule, layouts.diffuse, entry, label)
  const cubeLayouts = cubeFilterLayouts(device)
  const own = {
    layouts,
    cube: { layouts: cubeLayouts, pipelines: cubeFilterStages(device, compute, cubeLayouts) },
    copy: draw(
      copyModule,
      [layouts.scene, layouts.copy],
      CAPTURE_COPY_ENTRY,
      { format: SKY_LIGHT_CUBE_FORMAT },
      'Trillion3D reflection capture copy',
    ),
    sh: diffuse(CAPTURE_DIFFUSE_ENTRIES.sh, 'Trillion3D reflection capture harmonics cube'),
    reference: diffuse(
      CAPTURE_DIFFUSE_ENTRIES.reference,
      'Trillion3D reflection capture irradiance',
    ),
    halve: diffuse(CAPTURE_DIFFUSE_ENTRIES.halve, 'Trillion3D reflection capture halve'),
    rewrite: compiled(surfaceRewritePipeline(device)),
  }
  // Every pipeline a capture is drawn with: none is drawn before they are all compiled.
  const all = [
    own.copy,
    own.sh,
    own.reference,
    own.halve,
    own.rewrite,
    ...Object.values(own.cube.pipelines),
  ]
  return { ...own, all }
}

/** What `createReflectionCapturePipelines` made. */
export type ReflectionCapturePipelines = ReturnType<typeof createReflectionCapturePipelines>
