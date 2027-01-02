// What the encoders of the kit's device are asked, for the tests of the sizes the water's passes draw at
// (`waterTargetSize.test.ts`): WebGPU refuses attachments of two sizes and a depth texture copied in part, which the
// kit takes.
type Size = readonly [number, number]
/** A render pass as it was begun: its attachments' sizes and the viewports it set. */
interface Pass {
  label: string
  sizes: Size[]
  viewports: number[][]
}

/** Records on `device` the render passes, with each attachment's size and the viewports they set, the workgroups each
 *  compute pass dispatched, by its label, and the copies of depth textures that leave a part of one out. */
export function watchPasses(device: GPUDevice) {
  const passes: Pass[] = [],
    dispatched: Record<string, number[][]> = {},
    partial: string[] = []
  const sizes = new WeakMap<object, Size>()
  const createTexture = device.createTexture.bind(device)
  device.createTexture = (descriptor) => {
    const texture = createTexture(descriptor),
      createView = texture.createView.bind(texture)
    texture.createView = (view) => {
      const made = createView(view),
        level = view?.baseMipLevel ?? 0
      sizes.set(made, [Math.max(1, texture.width >> level), Math.max(1, texture.height >> level)])
      return made
    }
    return texture
  }
  const createCommandEncoder = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => {
    const encoder = createCommandEncoder(descriptor)
    const beginRenderPass = encoder.beginRenderPass.bind(encoder)
    encoder.beginRenderPass = (asked) => {
      const views = [...asked.colorAttachments, asked.depthStencilAttachment].map((a) => a?.view)
      const pass: Pass = {
        label: asked.label ?? '',
        sizes: views.flatMap((view) => {
          const size = view && sizes.get(view)
          return size ? [size] : []
        }),
        viewports: [],
      }
      passes.push(pass)
      const begun = beginRenderPass(asked),
        setViewport = begun.setViewport.bind(begun)
      begun.setViewport = (x, y, width, height, near, far) => {
        pass.viewports.push([x, y, width, height])
        setViewport(x, y, width, height, near, far)
      }
      return begun
    }
    const beginComputePass = encoder.beginComputePass.bind(encoder)
    encoder.beginComputePass = (asked) => {
      const begun = beginComputePass(asked),
        dispatch = begun.dispatchWorkgroups.bind(begun)
      begun.dispatchWorkgroups = (x, y = 1, z = 1) => {
        ;(dispatched[asked?.label ?? ''] ??= []).push([x, y, z])
        dispatch(x, y, z)
      }
      return begun
    }
    const copy = encoder.copyTextureToTexture.bind(encoder)
    encoder.copyTextureToTexture = (from, to, extent) => {
      const [width, height] = extent as readonly number[]
      for (const { texture } of [from, to])
        if (
          texture.format.startsWith('depth') &&
          (texture.width !== width || texture.height !== height)
        )
          partial.push(`${texture.label}: ${width}×${height} of ${texture.width}×${texture.height}`)
      copy(from, to, extent)
    }
    return encoder
  }
  return { passes, dispatched, partial }
}
