import { retire } from '../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { RECT_ATLAS_ADD_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { HostImage } from '../../../../sdk-core/src/contracts/hostImage.ts'
import { levelView } from '../../gpu/core/textureViews.ts'
import { computeSamplerEntry, computeTextureEntry } from '../../gpu/core/computeBindings.ts'

/** The format a picture is held in while it is drawn into the atlas: 8 bits a channel, read as a colour in the working space (sRGB decoded). */
const PICTURE_FORMAT: GPUTextureFormat = 'rgba8unorm-srgb'

const FRAGMENT = 2

const MIP_WGSL = `
@group(0) @binding(0) var above:texture_2d<f32>;
@group(0) @binding(1) var aboveSampler:sampler;
@vertex fn fullscreen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{return vec4f(f32(i32(i&1u)*4-1),f32(i32(i>>1u)*4-1),0.0,1.0);}
@fragment fn halve(@builtin(position) p:vec4f)->@location(0) vec4f{
 // The pixel of the level under, read at the centre of the 2 by 2 texels over it.
 return textureSampleLevel(above,aboveSampler,p.xy/vec2f(max(textureDimensions(above)>>vec2u(1u),vec2u(1u))),0.0);
}`

/** The layout of the level a mip level of a picture is drawn from, once a device. */
const pictureLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'rect light picture mip',
    entries: [
      computeTextureEntry(0, 'float', '2d', FRAGMENT),
      computeSamplerEntry(1, 'filtering', FRAGMENT),
    ],
  }),
)

/** The pipeline that draws a mip level of a picture from the one above, once a device. */
export const pictureProgram = oncePerDevice((device: GPUDevice) => {
  const module = device.createShaderModule({ label: RECT_ATLAS_ADD_PASS, code: MIP_WGSL })
  return preparedPipeline(device, {
    label: RECT_ATLAS_ADD_PASS,
    layout: device.createPipelineLayout({ bindGroupLayouts: [pictureLayout(device)] }),
    vertex: { module, entryPoint: 'fullscreen' },
    fragment: { module, entryPoint: 'halve', targets: [{ format: PICTURE_FORMAT }] },
    primitive: { topology: 'triangle-list' },
  })
})

/** The mip levels of a picture of `width` by `height`: down to one texel. */
const pictureMipCount = (width: number, height: number) =>
  Math.floor(Math.log2(Math.max(width, height))) + 1

/** A host picture as the device holds it from image to image: a texture of its size with its whole
 *  mip chain, the copy of the picture into its first level, the passes and groups that draw each
 *  level from the one above, and the group the add pass reads it through. */
interface HeldPicture {
  readonly texture: GPUTexture
  readonly width: number
  readonly height: number
  readonly view: GPUTextureView
  /** The copy of the picture into the first level, its records made once. */
  readonly copySource: GPUCopyExternalImageSourceInfo
  readonly copyTarget: GPUCopyExternalImageDestInfo
  readonly copySize: readonly [number, number]
  /** Each level past the first: the pass that draws it and the group over the level above. */
  readonly levels: readonly { pass: GPURenderPassDescriptor; group: GPUBindGroup }[]
  /** The update it was last drawn for (`Pictures.update`). */
  drawn: number
  /** The add pass's group over its view, and the layout it was made on. */
  add: GPUBindGroup | undefined
  addLayout: GPUBindGroupLayout | undefined
}

/** The pictures the atlas draws, held by their image, and the count of the updates that drew any. */
export interface Pictures {
  readonly held: Map<unknown, HeldPicture>
  update: number
}

export const heldPictures = (): Pictures => ({ held: new Map(), update: 0 })

/** The texture of `image`, its mip chain's passes and groups and its copy's records. */
function makePicture(device: GPUDevice, image: HostImage): HeldPicture {
  const { width, height } = image
  const count = pictureMipCount(width, height)
  const texture = device.createTexture({
    label: 'Trillion3D rect light picture',
    size: { width, height },
    format: PICTURE_FORMAT,
    mipLevelCount: count,
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const layout = pictureLayout(device)
  const sampler = postSamplers(device).clamped
  const levels: HeldPicture['levels'][number][] = []
  let above = levelView(texture, 0)
  for (let level = 1; level < count; level++) {
    const view = levelView(texture, level)
    levels.push({
      pass: {
        label: RECT_ATLAS_ADD_PASS,
        colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }],
      },
      group: device.createBindGroup({
        layout,
        entries: [
          { binding: 0, resource: above },
          { binding: 1, resource: sampler },
        ],
      }),
    })
    above = view
  }
  return {
    texture,
    width,
    height,
    view: texture.createView(),
    copySource: { source: image as unknown as GPUCopyExternalImageSource },
    copyTarget: { texture, premultipliedAlpha: false },
    copySize: [width, height],
    levels,
    drawn: -1,
    add: undefined,
    addLayout: undefined,
  }
}

/**
 * The group the add pass reads the host picture `image` through on `layout`, its first level the
 * picture as it is now and each level past it the box average of the one above (a bilinear read at
 * the centre of 2 by 2 texels), for the atlas to read at the level a slot's size asks
 * (`SourceTextureMIPBias`): copied and drawn once an update (`Pictures.update`) whatever the slots
 * that show it, into the texture it holds while the picture keeps its size — one made again (the
 * old retired) where the size moved —, the group made again only where the texture or `layout` did.
 * A live picture (a video, a canvas the host draws into) refreshed each image makes nothing.
 */
export function pictureGroup(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pictures: Pictures,
  image: HostImage,
  layout: GPUBindGroupLayout,
  sampler: GPUSampler,
) {
  let held = pictures.held.get(image)
  if (!held || held.width !== image.width || held.height !== image.height) {
    if (held) retire(device, held.texture)
    pictures.held.set(image, (held = makePicture(device, image)))
  }
  if (held.drawn !== pictures.update) {
    held.drawn = pictures.update
    device.queue.copyExternalImageToTexture(held.copySource, held.copyTarget, held.copySize)
    drawMips(encoder, held, pictureProgram(device).get()!)
  }
  if (!held.add || held.addLayout !== layout) {
    held.addLayout = layout
    held.add = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: held.view },
        { binding: 1, resource: sampler },
      ],
    })
  }
  return held.add
}

/** Each level of `held` past the first drawn from the one above, by `pipeline`. */
function drawMips(encoder: GPUCommandEncoder, held: HeldPicture, pipeline: GPURenderPipeline) {
  for (let at = 0; at < held.levels.length; at++) {
    const level = held.levels[at]!
    const pass = encoder.beginRenderPass(level.pass)
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, level.group)
    pass.draw(3)
    pass.end()
  }
}

/** The pictures no slot shows any more (`shown` false) handed to the retire list: a light that
 *  went, or named another. */
export function forgetPictures(
  device: GPUDevice,
  pictures: Pictures,
  shown: (image: unknown) => boolean,
) {
  for (const [image, held] of pictures.held)
    if (!shown(image)) {
      retire(device, held.texture)
      pictures.held.delete(image)
    }
}

/** Every picture handed to the retire list: the atlas let go. */
export function releasePictures(device: GPUDevice, pictures: Pictures) {
  for (const held of pictures.held.values()) retire(device, held.texture)
  pictures.held.clear()
}
