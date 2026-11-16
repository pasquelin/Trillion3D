import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { computeTextureEntry, computeUniformEntry } from '../../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'
import { writeChanged } from '../../../../gpu/core/writeChanged.ts'
import { FULLSCREEN_VERTEX } from '../../../../gpu/shader/fullscreenTriangle.ts'
import { DISPLAY_FORMAT } from '../../../../scene/targetFormats.ts'
import { fullscreenDescriptor, preparedPipeline } from '../../../deferred/fullscreen.ts'
import type { TileRect } from '../../visualizeModes.ts'
import { sceneInside } from '../sceneVisualizeWgsl.ts'
import { HARDWARE_RADIANCE_FORMAT } from './answerWgsl.ts'
import { HARDWARE_PARAMS } from './layout.ts'
import { HARDWARE_HIT_FORMAT } from './traceWgsl.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'

const LABEL = 'Trillion3D debug scene visualization draw'

/** The draw that lays the radiance the kernels wrote over the display: the pixels of the draw's rect, the corners of a tile rounded. */
const BLIT_WGSL = wgslProgram(
  `${HARDWARE_PARAMS.wgsl}
@group(0) @binding(0) var<uniform> scene:HardwareParams;
@group(0) @binding(1) var shown:texture_2d<f32>;
@fragment fn hardwareBlit(@builtin(position) at:vec4f)->@location(0) vec4f{
 let local=at.xy-scene.tile.xy;
 if(!sceneInside(local)){discard;}
 return textureLoad(shown,vec2i(min(local,vec2f(scene.size.xy)-vec2f(1.0))),0);
}`,
  [sceneInside, FULLSCREEN_VERTEX],
)

const blitOf = oncePerDevice((device: GPUDevice) => {
  const FRAGMENT = GPUShaderStage.FRAGMENT
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeUniformEntry(0, undefined, FRAGMENT),
      computeTextureEntry(1, 'float', '2d', FRAGMENT),
    ],
  })
  const module = device.createShaderModule({ label: LABEL, code: BLIT_WGSL })
  return {
    layout,
    draw: preparedPipeline(
      device,
      fullscreenDescriptor(
        device,
        module,
        layout,
        'hardwareBlit',
        [{ format: DISPLAY_FORMAT }],
        LABEL,
      ),
    ).ask(),
  }
})

/** A texture of the target, `label` named, of `format`, `width` × `height`. */
const targetTexture = (
  device: GPUDevice,
  label: string,
  format: GPUTextureFormat,
  [width, height]: readonly [number, number],
) =>
  device.createTexture({
    label: `${LABEL} ${label}`,
    size: [width, height],
    format,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })

/** The blit's render pass, its one attachment rewritten at each blit: no descriptor made at a draw. */
const blitAttachment: GPURenderPassColorAttachment = {
  view: undefined as unknown as GPUTextureView,
  loadOp: 'load',
  storeOp: 'store',
}
const blitPass: GPURenderPassDescriptor = { label: LABEL, colorAttachments: [blitAttachment] }

/** Lays the radiance `group` binds over `rect` of `target`, in a pass of its own: nothing while the
 *  blit compiles. */
function blitRadiance(
  pipeline: GPURenderPipeline,
  group: GPUBindGroup,
  encoder: GPUCommandEncoder,
  target: GPUTextureView,
  rect: TileRect,
) {
  blitAttachment.view = target
  const pass = encoder.beginRenderPass(blitPass)
  blitAttachment.view = undefined as unknown as GPUTextureView
  pass.setViewport(rect.x, rect.y, rect.width, rect.height, 0, 1)
  pass.setScissorRect(rect.x, rect.y, rect.width, rect.height)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.draw(3)
  pass.end()
}

/** The textures a draw writes and the views its groups bind of them (`HardwareTarget.texturesOf`):
 *  one record, rewritten where the textures are made again. */
export interface HardwareTextures {
  radiance?: GPUTexture
  hits?: GPUTexture
  radianceView?: GPUTextureView
  hitsView?: GPUTextureView
}

/**
 * WHAT THE TRIANGLE TRACE OF THE SCENE VIEW WRITES TO, kept between images: the hits' texture and the radiance texture of the size of the draw (made again when it changes), a parameters' uniform for each draw of
 * an image, and the blit that lays the radiance over the display, its group for each draw kept while the radiance stands. The kernels of both the trace and the dedicated reflection rays view
 * (`../dedicatedRays.ts`) write the radiance. Nothing is made at an image whose draws keep their size.
 */
export function createHardwareTarget(device: GPUDevice) {
  const params: GPUBuffer[] = []
  /** The blit's group of each draw, over its parameters and the radiance: dropped with the radiance. */
  const blits: GPUBindGroup[] = []
  const size = [0, 0]
  const textures: HardwareTextures = {}
  // The textures of another size given back, retired with the image that may still name them —
  // on `on`, the device the owner holds now at a dispose —, and the views and groups over them.
  const free = (on: GPUDevice | undefined) => {
    retireOrDestroy(on, textures.radiance)
    retireOrDestroy(on, textures.hits)
    textures.radiance = textures.hits = textures.radianceView = textures.hitsView = undefined
    blits.length = 0
  }
  return {
    /** The uniform of draw number `draw`, written with `words`. */
    paramsOf(draw: number, words: Uint32Array<ArrayBuffer>) {
      const buffer = (params[draw] ??= uniformBuffer(
        device,
        `${LABEL} parameters ${draw}`,
        HARDWARE_PARAMS.words * 4,
      ))
      writeChanged(device, buffer, words, 0, words.length)
      return buffer
    },
    /** The textures for a draw `drawSize` pixels across and down, and their views; the hits' only
     *  where `withHits`. One record, the target's. */
    texturesOf(drawSize: readonly [number, number], withHits: boolean): HardwareTextures {
      if (size[0] !== drawSize[0] || size[1] !== drawSize[1]) {
        free(device)
        size[0] = drawSize[0]
        size[1] = drawSize[1]
      }
      if (!textures.radiance) {
        textures.radiance = targetTexture(device, 'radiance', HARDWARE_RADIANCE_FORMAT, drawSize)
        textures.radianceView = textures.radiance.createView()
      }
      if (withHits && !textures.hits) {
        textures.hits = targetTexture(device, 'hits', HARDWARE_HIT_FORMAT, drawSize)
        textures.hitsView = textures.hits.createView()
      }
      return textures
    },
    /** Whether the blit is compiled. */
    get ready() {
      return !!blitOf(device).draw.get()
    },
    /** Lays the radiance over `rect` of `target`, by the uniform of draw number `draw`
     *  (`blitRadiance`): nothing while the blit compiles or no radiance is made. */
    blit(encoder: GPUCommandEncoder, target: GPUTextureView, rect: TileRect, draw: number) {
      const { layout, draw: blit } = blitOf(device)
      const pipeline = blit.get()
      const view = textures.radianceView
      if (!pipeline || !view) return
      const group = (blits[draw] ??= device.createBindGroup({
        layout,
        entries: [
          { binding: 0, resource: { buffer: params[draw]! } },
          { binding: 1, resource: view },
        ],
      }))
      blitRadiance(pipeline, group, encoder, target, rect)
    },
    /** Gives the textures and the uniforms back, each retired on `on` — the device the owner holds
     *  now — with the image that may still name it, destroyed at once where it holds none. */
    dispose(on: GPUDevice | undefined) {
      free(on)
      for (const buffer of params) retireOrDestroy(on, buffer)
      params.length = 0
    },
  }
}

/** The target of the scene view's draws (`createHardwareTarget`). */
export type HardwareTarget = ReturnType<typeof createHardwareTarget>
