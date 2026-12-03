import { computeTextureEntry, computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import { standInTexture } from '../../gpu/core/standIns.ts'
import { arrayView } from '../../gpu/core/textureViews.ts'
import { HIZ_FORMAT, HIZ_LEVELS } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { OCCLUSION_BINDING } from './shader/occlusionWgsl.ts'
import { aheadCutOcclusion } from './aheadCut.ts'

/** The pyramid a cut tests against: the view of its texture and its levels uniform. */
export type CutPyramid = { readonly view: GPUTextureView; readonly levels: GPUBuffer }

/** The group-1 layout of the cut's stages that read the pyramid (`../stages.ts`). */
export const cutOcclusionLayout = (device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D cut occlusion',
    entries: [
      computeTextureEntry(OCCLUSION_BINDING.pyramid, 'uint', '2d-array'),
      computeUniformEntry(OCCLUSION_BINDING.levels),
    ],
  })

/**
 * THE PYRAMID THE CUT'S OCCLUSION READS, its group 1 (`shader/occlusionWgsl.ts`): the frame's Hi-Z —
 * its texture's view, which changes identity at every target resize, and a levels uniform: the one
 * the previous image built it with in the main pass, the Hi-Z's own in the post pass
 * (`../../frame/render/cutPyramid.ts`) —, or, before any pyramid is made, a texel and a levels
 * uniform of no level, which hides nothing. A group is held for each levels uniform, made again
 * only when the view it binds with it changes: the two passes of an image alternate none.
 */
export function createCutOcclusion(device: GPUDevice) {
  // The layout of the opening cut's stages asked ahead, where they were (`dagStagesAhead`).
  const layout = aheadCutOcclusion(device) ?? cutOcclusionLayout(device)
  const none = standInTexture(device, 'Trillion3D cut occlusion, no pyramid', HIZ_FORMAT, {
    layers: 3,
  })
  // A zeroed levels uniform counts no level: every footprint lies past the pyramid's last.
  const noLevels = device.createBuffer({
    label: 'Trillion3D cut occlusion, no levels',
    size: HIZ_LEVELS.words * 4,
    usage: GPUBufferUsage.UNIFORM,
  })
  const blank: CutPyramid = { view: arrayView(none), levels: noLevels }
  const groups = new WeakMap<GPUBuffer, { view: GPUTextureView; group: GPUBindGroup }>()
  return {
    /** The group-1 layout of the stages that read the pyramid (`../stages.ts`). */
    layout,
    /** The group the cut's dispatch binds: `pyramid`'s, or the blank one. */
    group(pyramid: CutPyramid | undefined) {
      const next = pyramid ?? blank,
        held = groups.get(next.levels)
      if (held?.view === next.view) return held.group
      const group = makeGroup(device, layout, next)
      groups.set(next.levels, { view: next.view, group })
      return group
    },
    dispose() {
      none.destroy()
      noLevels.destroy()
    },
  }
}

export type CutOcclusion = ReturnType<typeof createCutOcclusion>

function makeGroup(device: GPUDevice, layout: GPUBindGroupLayout, pyramid: CutPyramid) {
  return device.createBindGroup({
    layout,
    entries: [
      { binding: OCCLUSION_BINDING.pyramid, resource: pyramid.view },
      { binding: OCCLUSION_BINDING.levels, resource: { buffer: pyramid.levels } },
    ],
  })
}
