import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { computeTextureEntry, sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { drawFullscreenTriangle, FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { fullscreenDescriptor, preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { loadedView } from '../../gpu/core/passTargets.ts'
import { POST_MATERIAL_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { POST_COPY_WGSL } from './postMaterials.ts'

/**
 * THE COPY OF A MATERIALS' IMAGE INTO THE TARGET A LATER PASS READS: the materials of a place whose
 * image a later pass reads in its own target — the after-depth-of-field translucency the
 * composition reads (`translucencyAfterDof`), back into it; the lit image the next image's
 * reflections read (`ssrInput`), into the reflections' own lit image — draw into their pair of
 * targets (`createPostMaterials`), then their last image is copied over the first
 * `width × height` pixels of that target, texel for texel. A pipeline a
 * format, made off the frame: until it lands the copy is not drawn, and the caller says so (false).
 */
const kit = oncePerDevice((device: GPUDevice) => {
  const fragment = GPUShaderStage.FRAGMENT
  const layout = device.createBindGroupLayout({
    label: `${POST_MATERIAL_PASS} copy back`,
    entries: [computeTextureEntry(0, 'float', '2d', fragment)],
  })
  const module = device.createShaderModule({
    label: `${POST_MATERIAL_PASS} copy back`,
    code: wgslProgram(POST_COPY_WGSL, [FULLSCREEN_VERTEX]),
  })
  const pipelines = new Map<GPUTextureFormat, ReturnType<typeof preparedPipeline>>()
  const pipelineOf = (format: GPUTextureFormat) => {
    let made = pipelines.get(format)
    if (!made) {
      const descriptor = fullscreenDescriptor(
        device,
        module,
        layout,
        'copy',
        [{ format }],
        'copy back',
      )
      pipelines.set(format, (made = preparedPipeline(device, descriptor)))
    }
    return made.get()
  }
  return {
    layout,
    pipelineOf,
    identity: createWebgpuBindIdentity(),
    group: undefined as GPUBindGroup | undefined,
  }
})

/** Copies `source` over the first `width × height` pixels of `target`, of `format`; false while its
 *  pipeline compiles. */
export function copyBack(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  source: GPUTextureView,
  target: GPUTextureView,
  format: GPUTextureFormat,
  [width, height]: readonly number[],
) {
  const made = kit(device)
  const pipeline = made.pipelineOf(format)
  if (!pipeline) return false
  made.identity.next[0] = source
  made.identity.next.length = 1
  if (made.identity.moved() || !made.group)
    made.group = device.createBindGroup({
      layout: made.layout,
      entries: sequentialEntries([source]),
    })
  const pass: GPURenderPassDescriptor = {
    label: `${POST_MATERIAL_PASS} copy back`,
    colorAttachments: [loadedView(target)],
  }
  drawFullscreenTriangle(encoder, pass, pipeline, made.group, width, height)
  return true
}
