import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import {
  COPY_CODE,
  COPY_ENTRY,
  COPY_LAYOUT,
  COPY_PANORAMA_ENTRY,
  COPY_SCENE_ENTRY,
} from './copyWgsl.ts'
import { surfaceRewritePipeline } from '../../../lighting/deferred/surfaceOverride.ts'
import { askedPipelines, lazily } from '../../../lighting/deferred/askedPipelines.ts'
import { SKY_LIGHT_CUBE_FORMAT } from './layout.ts'

const FRAGMENT = 2

/** The bind group layouts of the cubemap's passes. */
function cubemapLayouts(device: GPUDevice) {
  const layout = (entries: GPUBindGroupLayoutEntry[]) => device.createBindGroupLayout({ entries })
  return {
    /** The host's cube, read bilinearly. */
    source: layout([
      computeTextureEntry(0, 'float', 'cube', FRAGMENT),
      computeSamplerEntry(1, 'filtering', FRAGMENT),
    ]),
    /** The lit image of the scene drawn for a face, read bilinearly. */
    scene: layout([
      computeTextureEntry(2, 'float', '2d', FRAGMENT),
      computeSamplerEntry(3, 'filtering', FRAGMENT),
    ]),
    /** The backdrop's picture, read trilinearly (`backdropSampler`). */
    panorama: layout([
      computeTextureEntry(4, 'float', '2d', FRAGMENT),
      computeSamplerEntry(5, 'filtering', FRAGMENT),
    ]),
    /** The copy's block, one slot to a face, read at a dynamic offset. */
    block: layout([
      computeUniformEntry(
        0,
        { hasDynamicOffset: true, minBindingSize: COPY_LAYOUT.words * 4 },
        FRAGMENT,
      ),
    ]),
  }
}

/**
 * THE LAYOUTS AND PIPELINES OF A SPECIFIED CUBEMAP AND OF A CAPTURED SCENE, the layouts made when
 * the first one is captured, each pipeline when it is first wanted (`ask`) and not before: the
 * copy of the host's cube into the faces of the captured cube (`copyFaceMain`), the copy of the
 * scene's lit image into a face (`copySceneFaceMain`) and the copy of the sky module's backdrop
 * into the faces of a specified cubemap given no cube (`copyPanoramaFaceMain`), with the rewrite of
 * the surfaces the scene's faces draw rough (`surfaceRewritePipeline`): a world compiles
 * the copies its light reads alone, asked before the session's first image, started after it
 * (`askedPipelines`' `swaps`; `compiling`, whether one started still compiles, `landed`, whether
 * one landed since it was last asked). Nothing of them is
 * compiled by a light that captures its sky in real time.
 */
export function createCubemapPipelines(device: GPUDevice, failed: (error: unknown) => void) {
  const layouts = cubemapLayouts(device)
  const { draw, compiled, compiling, landed } = askedPipelines(device, failed, true)
  let module: GPUShaderModule | undefined
  const copy = (groups: GPUBindGroupLayout[], entry: string, label: string) =>
    lazily(() =>
      draw(
        (module ??= device.createShaderModule({
          label: 'Trillion3D sky light cubemap copy',
          code: COPY_CODE,
        })),
        groups,
        entry,
        { format: SKY_LIGHT_CUBE_FORMAT },
        label,
      ),
    )
  return {
    layouts,
    compiling,
    landed,
    /** The copy of a specified cubemap. */
    copy: copy([layouts.source, layouts.block], COPY_ENTRY, 'Trillion3D sky light cubemap copy'),
    /** The copy of a scene's lit image. */
    copyScene: copy(
      [layouts.scene, layouts.block],
      COPY_SCENE_ENTRY,
      'Trillion3D sky light scene copy',
    ),
    /** The rewrite of the surfaces a scene's faces draw rough (`surfaceRewritePipeline`, one for
     *  the device), compiled with the scene's copy. */
    rewrite: lazily(() => compiled(surfaceRewritePipeline(device))),
    /** The copy of a backdrop's picture. */
    copyPanorama: copy(
      [layouts.panorama, layouts.block],
      COPY_PANORAMA_ENTRY,
      'Trillion3D sky light backdrop copy',
    ),
  }
}

/** What `createCubemapPipelines` made. */
export type CubemapPipelines = ReturnType<typeof createCubemapPipelines>
