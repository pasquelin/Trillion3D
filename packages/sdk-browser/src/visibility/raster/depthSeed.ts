import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { VIS_UNIFORM_BYTES } from '../../gpu/bind/bindLayout.ts'
import { heldGroup } from '../../gpu/bind/bindIdentity.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { VIS_UNIFORMS_WGSL } from '../shader/pageWgsl.ts'
import { pixelOffset } from './pixelWgsl.ts'
import type { GpuRasterInput } from './types.ts'

/** The seed's module and pipeline label, its entry point and the side of its square groups. */
export const DEPTH_SEED_LABEL = 'Trillion3D software depth seed'
const SEED_ENTRY = 'seedDepth',
  SEED_SIDE = 8

/** Pixel `p`'s key: the bits of the hardware raster's depth there, their sign cleared — a negative
 *  zero is the far plane's key, never the greatest. */
const SEED_PIXEL_WGSL = wgslFn(
  'seedPixel',
  [pixelOffset],
  `fn seedPixel(p:vec2u){
 work[pixelOffset(p)]=bitcast<u32>(textureLoad(hwDepth,vec2i(p),0))&0x7fffffffu;
}`,
)

/**
 * THE HARDWARE RASTER'S DEPTH SEEDS THE SOFTWARE RASTER'S, on a device without the 64-bit word:
 * once the main pass's hardware half is drawn, before any software key is written — the plane just
 * cleared to the far plane's —, each pixel's key becomes the bits of the depth the hardware raster
 * stored there (`hwDepth`), by a plain store: the greater of the two, nothing else writing the
 * plane in that dispatch. A software fragment of a cutout row behind a hardware surface then leaves
 * at its depth phase's test (`visPasses`) before its mask, as it did behind a software one.
 *
 * The image's words are the same: the seed is a depth `s` the hardware raster's final one `h`
 * never falls below (the post pass's half only draws nearer). Where the software keys' greatest
 * `k` is not below `h`, the plane ends at `k` as before. Where `h` is the nearer, the plane ends at
 * the greater of `k` and `s`, no greater than `h`: no software key equals it unless the plane holds
 * `k` itself, a key whose identifier the export drops for the nearer hardware raster's as before; at
 * `h` itself — the seed's bits, no software key reaching them —, no software identifier is written
 * and the export, finding both depths equal, takes the greater identifier, the hardware's
 * (`exportWgsl.ts`). The export compares a software key with the depth the hardware raster stored,
 * the very value seeded: a fragment of coplanar layer 0, whose key the rasterizer's depth stands for
 * within one unit (`../shader/visWgsl.ts`), ties, wins or loses as before. The pyramid reads the
 * nearer of the two, which the seed does not move. The post pass's half is not seeded: its clusters
 * are the few the main pass's pyramid showed anew, not worth a second walk of the image. Nor is an
 * image whose resident classes cut nothing (`cutoutsPresent`): a software cluster of an opaque row
 * writes its key blind, the seed would spare it nothing.
 */
export const depthSeedSource = () =>
  wgslProgram(
    `@group(0) @binding(0) var<storage,read_write> work:array<u32>;
@group(0) @binding(1) var<uniform> uni:Uniforms;
@group(0) @binding(2) var hwDepth:texture_depth_2d;
@compute @workgroup_size(${SEED_SIDE},${SEED_SIDE}) fn ${SEED_ENTRY}(@builtin(global_invocation_id) g:vec3u){
 if(g.x>=u32(uni.viewport.x)||g.y>=u32(uni.viewport.y)){return;}
 seedPixel(g.xy);
}`,
    [VIS_UNIFORMS_WGSL, SEED_PIXEL_WGSL],
  )

/** The seed's layout and pipeline, made once a device: its compile started off the frame, no frame
 *  waiting for it — the image is the same without the seed, which runs once it landed. */
const seedStage = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: DEPTH_SEED_LABEL,
    entries: [
      computeBufferEntry(0, 'storage'),
      computeUniformEntry(1, { minBindingSize: VIS_UNIFORM_BYTES }),
      computeTextureEntry(2, 'depth'),
    ],
  })
  const module = device.createShaderModule({ label: DEPTH_SEED_LABEL, code: depthSeedSource() })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const stage = preparedComputeStage(
    device,
    pipelineLayout,
    module,
    SEED_ENTRY,
    undefined,
    DEPTH_SEED_LABEL,
  )
  return { layout, stage: stage.start() }
})

/** The seed of a raster over the plane of keys `work`, its targets `width` × `height`: its group,
 *  made again when the image's uniform or depth moved. */
export function createDepthSeed(device: GPUDevice, work: GPUBuffer, width: number, height: number) {
  const { layout, stage } = seedStage(device)
  const held = heldGroup()
  const columns = ceilDiv(width, SEED_SIDE),
    rows = ceilDiv(height, SEED_SIDE)
  return {
    /** The seed of the image `input` draws, in `compute`, once its pipeline landed: the dispatches
     *  encoded, none before. */
    encode(compute: GPUComputePassEncoder, input: GpuRasterInput) {
      if (!stage.ready) return 0
      const pipeline = stage.get()!
      const { next } = held.identity
      next[0] = input.uniform
      next[1] = input.depthView
      next.length = 2
      if (held.identity.moved() || !held.group)
        held.group = device.createBindGroup({
          label: DEPTH_SEED_LABEL,
          layout,
          entries: sequentialEntries([
            { buffer: work },
            { buffer: input.uniform, size: VIS_UNIFORM_BYTES },
            input.depthView,
          ]),
        })
      compute.setPipeline(pipeline)
      compute.setBindGroup(0, held.group)
      compute.dispatchWorkgroups(columns, rows)
      return 1
    },
  }
}
