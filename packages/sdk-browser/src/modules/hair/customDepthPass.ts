import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { retire, retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { uniformBlock, type UniformBlock } from '../../gpu/core/uniformBlock.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import type { HairNodes } from './compactionPass.ts'
import { HAIR_CUSTOM_DEPTH_WGSL } from './customDepthWgsl.ts'
import { boundGroups } from '../../gpu/bind/boundGroups.ts'
import type { HairTiles } from './tilesPass.ts'
import { HAIR_ALL_TILES_DRAW } from './visibilityMath.ts'

const LABEL = `${HAIR_STRANDS_PASS_PREFIX}custom depth`

const module = oncePerDevice((device) =>
  device.createShaderModule({ label: LABEL, code: HAIR_CUSTOM_DEPTH_WGSL }),
)
const pipeline = oncePerDevice((device) => {
  const code = module(device)
  return preparedPipeline(device, {
    label: LABEL,
    layout: 'auto',
    vertex: { module: code, entryPoint: 'hairTileQuadVs' },
    fragment: { module: code, entryPoint: 'hairCustomDepthFs', targets: [] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    // Reverse-Z: the nearer of two strands' samples a pixel's first holds is the greater.
    depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater-equal' },
  })
})

/** The textures of the image the pass reads (`HairImageTargets`). */
interface HairCustomDepthTargets {
  readonly nodeIndexView: GPUTextureView
  readonly coverageView: GPUTextureView
}

/**
 * THE CUSTOM DEPTH OF A VIEW: a depth target the size of the image, cleared to 0 (no strand) and written, each image the setting
 * `hairRenderCustomDepth` is on, with the depth of the strands that render custom depth (`encodeHairCustomDepth`). A pass that
 * wants to know where those strands are reads `view`; it is made again where the image's size moves and goes with the view,
 * its texture and rule retired with the image that may still name them (`dispose`).
 */
export function createHairCustomDepth(device: GPUDevice, image: GPUBuffer) {
  // Made by the first image, and again by the first after a `dispose`.
  let rule: UniformBlock | undefined
  const depth = createDepthTarget(device)
  const binds = customDepthBinds(image)
  // The pass's depth, the target of the image's size, written in place by each image.
  const target: GPURenderPassDepthStencilAttachment = {
    view: undefined as unknown as GPUTextureView,
    depthLoadOp: 'clear',
    depthClearValue: 0,
    depthStoreOp: 'store',
  }
  const passDescriptor: GPURenderPassDescriptor = {
    label: LABEL,
    colorAttachments: [],
    depthStencilAttachment: target,
  }
  /** Gives the texture back, which no pass reads: the pass's depth and its group, which named it and the image's targets, go
   *  with it, where they kept the retired view reached while the view lived. */
  const release = () => {
    depth.drop()
    target.view = undefined as unknown as GPUTextureView
    binds.clear()
  }
  return {
    /** The depth written the last image it was asked for, none before or once it was given back. */
    get view() {
      return depth.view
    },
    release,
    dispose() {
      release()
      retireOrDestroy(device, rule?.buffer)
      rule = undefined
    },
    /**
     * Draws the tiles with strands of an image of `size` into the custom depth, made at that size: the strands whose
     * first sample renders custom depth and covers the pixel to `coverageThreshold` write their depth. None while the
     * pipeline compiles (the image keeps the depth it had cleared).
     */
    encode(
      device: GPUDevice,
      encoder: GPUCommandEncoder,
      tiles: HairTiles,
      nodes: HairNodes,
      targets: HairCustomDepthTargets,
      size: readonly [number, number],
      coverageThreshold: number,
    ) {
      target.view = depth.sizedTo(device, size)
      const draw = pipeline(device).get()
      rule ??= uniformBlock(device, `${LABEL} rule`, 16)
      rule.words.f[0] = coverageThreshold
      rule.send()
      const pass = encoder.beginRenderPass(passDescriptor)
      if (draw) {
        pass.setViewport(0, 0, size[0], size[1], 0, 1)
        pass.setPipeline(draw)
        pass.setBindGroup(0, binds(device, draw, tiles, nodes, targets, rule.buffer))
        pass.drawIndirect(tiles.drawArgs, HAIR_ALL_TILES_DRAW)
      }
      pass.end()
    },
  }
}

/** The depth target of a view's custom depth (`createHairCustomDepth`): made at the image's size,
 *  made again where that size moves, its texture retired with the image that may still name it. */
function createDepthTarget(device: GPUDevice) {
  let texture: GPUTexture | undefined
  let view: GPUTextureView | undefined
  const drop = () => {
    if (texture) retire(device, texture)
    texture = view = undefined
  }
  return {
    /** The target's view, none before the first image or once it was given back. */
    get view() {
      return view
    },
    drop,
    /** The target's view at `size`, made at that size on `made` where it is not. */
    sizedTo(made: GPUDevice, size: readonly [number, number]) {
      if (!texture || texture.width !== size[0] || texture.height !== size[1]) {
        drop()
        texture = made.createTexture({
          label: LABEL,
          size: { width: size[0], height: size[1] },
          format: DEPTH_FORMAT,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        })
        view = texture.createView()
      }
      return view!
    },
  }
}

/** The bind groups of the pass over the tiles (`createHairCustomDepth`): the image's buffer, the
 *  tiles, the image's nodes and coverage, and the rule — part of what a group is kept for, so the
 *  rule made again after a `dispose` is the one bound. */
const customDepthBinds = (image: GPUBuffer) =>
  boundGroups<HairTiles, HairNodes, HairCustomDepthTargets, GPUBuffer>(
    1,
    (made, layoutOf, tiles, nodes, targets, rule) =>
      made.createBindGroup({
        layout: layoutOf.getBindGroupLayout(0),
        entries: sequentialEntries([
          { buffer: image },
          { buffer: tiles.data },
          targets.nodeIndexView,
          { buffer: nodes.nodeData },
          targets.coverageView,
          { buffer: rule },
        ]),
      }),
  )

/** A view's custom depth (`createHairCustomDepth`). */
export type HairCustomDepth = ReturnType<typeof createHairCustomDepth>
