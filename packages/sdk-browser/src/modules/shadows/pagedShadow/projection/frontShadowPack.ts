/**
 * THE NEAREST TRANSLUCENT LAYER'S SUN SHADOW WHERE ITS FRAGMENTS READ IT (#1679): one thread a pixel of the layer copies the shares
 * of its first suns (`FRONT_SHADOW_SUNS`) from the layer's denoised mask (`frontSunProjection.ts`, `../denoise/denoisePass.ts`)
 * into the band of the suns' shadow of the front's traced radiance (`lighting/reflections/frontLayer.ts`, `FrontLayer.shadowRow`,
 * the band last), with the front pass's depth there — the bits a fragment matches its own against, as the reflections' band
 * holds them (`frontDepthMatches`) —, zero where the layer holds no flag (the projection traced no pixel there): a fragment of the
 * layer reads its shares in one load (`lighting/direct/frontShadowWgsl.ts`). The blend stage has no binding to spare for a texture
 * of its own. Its texel: the first sun's share, the second's, the depth's bits, the third's; the shares as floats, exact.
 *
 * Cost: one dispatch over the layer, a texel of the traced radiance written a pixel — the band's 16 bytes a pixel —, the mask's
 * first three layers, the flags and the depth read.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import {
  computeStorageTextureEntry,
  computeTextureEntry,
} from '../../../../gpu/core/computeBindings.ts'
import { stageOver } from '../../../../gpu/core/computeStages.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { compiledOrSwapped, type LandingGate } from '../../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { PAGED_SHADOW_PROJECTION_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { FRONT_TRACED_FORMAT } from '../../../../lighting/reflections/frontLayer.ts'
import { FRONT_SHADOW_SUNS } from '../../../../lighting/direct/frontShadowWgsl.ts'

/** The kernel's entry, its group's side and its bindings: the layer's mask, depth and flags read, the traced radiance written. */
const FRONT_SHADOW_PACK_ENTRY = 'frontShadowPack'
const SIDE = 8
const BINDING = { mask: 0, depth: 1, flags: 2, traced: 3 } as const

/** The kernel (`frontShadowPack`): the band's first row is the traced radiance's height less the layer's (the band last). */
export const frontShadowPackWgsl = () =>
  wgslProgram(
    `
@group(0) @binding(${BINDING.mask}) var frontMask:texture_2d_array<f32>;
@group(0) @binding(${BINDING.depth}) var frontDepth:texture_depth_2d;
@group(0) @binding(${BINDING.flags}) var frontFlags:texture_2d<u32>;
@group(0) @binding(${BINDING.traced}) var traced:texture_storage_2d<${FRONT_TRACED_FORMAT},write>;
@compute @workgroup_size(${SIDE},${SIDE},1)
fn ${FRONT_SHADOW_PACK_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(frontFlags);
 if(id.x>=size.x||id.y>=size.y){return;}
 let coord=vec2i(id.xy);
 var share=vec3f(1.0);
 for(var k=0u;k<min(textureNumLayers(frontMask),${FRONT_SHADOW_SUNS}u);k++){share[k]=textureLoad(frontMask,coord,k,0).r;}
 let covered=textureLoad(frontFlags,coord,0).r!=0u;
 let depth=select(0u,bitcast<u32>(textureLoad(frontDepth,coord,0)),covered);
 let row=textureDimensions(traced).y-size.y;
 textureStore(traced,vec2u(id.x,id.y+row),vec4u(bitcast<u32>(share.x),bitcast<u32>(share.y),depth,bitcast<u32>(share.z)));
}`,
    [],
  )

/** The kernel's layout and stage on `device`, made at its first ask. */
const packOf = oncePerDevice((device) => {
  const layout = device.createBindGroupLayout({
    label: PAGED_SHADOW_PROJECTION_PASS,
    entries: [
      computeTextureEntry(BINDING.mask, 'unfilterable-float', '2d-array'),
      computeTextureEntry(BINDING.depth, 'depth'),
      computeTextureEntry(BINDING.flags, 'uint'),
      computeStorageTextureEntry(BINDING.traced, FRONT_TRACED_FORMAT),
    ],
  })
  const stage = stageOver(
    device,
    [layout],
    frontShadowPackWgsl(),
    FRONT_SHADOW_PACK_ENTRY,
    `${PAGED_SHADOW_PROJECTION_PASS}.frontShadowPack`,
  )
  return { layout, stage, group: createCachedGroup() }
})

const PACK_PASS: GPUComputePassDescriptor = { label: PAGED_SHADOW_PROJECTION_PASS }

/** What the kernel reads and writes: the layer's denoised mask, depth and flags, its traced radiance (the band last) and its height. */
export interface FrontShadowPackInputs {
  mask: GPUTextureView
  depth: GPUTextureView
  flags: GPUTextureView
  traced: GPUTextureView
  width: number
  height: number
}

/** The layer's sun shares packed into the band of its traced radiance (`frontShadowPackWgsl`); none while the kernel compiles,
 *  swapped in (`compiledOrSwapped`), its landing telling `gate`. Whether it was encoded. */
export function encodeFrontShadowPack(
  device: GPUDevice,
  steps: ComputeRun,
  inputs: FrontShadowPackInputs,
  gate: LandingGate,
) {
  const { layout, stage, group } = packOf(device)
  if (!compiledOrSwapped(device, stage, gate, CAUSE.programLanded)) return false
  const { mask, depth, flags, traced } = inputs
  const bound = group(
    device,
    layout,
    [mask, depth, flags, traced],
    () => [
      { binding: BINDING.mask, resource: mask },
      { binding: BINDING.depth, resource: depth },
      { binding: BINDING.flags, resource: flags },
      { binding: BINDING.traced, resource: traced },
    ],
    `${PAGED_SHADOW_PROJECTION_PASS}.frontShadowPack`,
  )
  const pass = steps.pass(PACK_PASS)
  pass.setPipeline(stage.get()!)
  pass.setBindGroup(0, bound)
  pass.dispatchWorkgroups(ceilDiv(inputs.width, SIDE), ceilDiv(inputs.height, SIDE), 1)
  return true
}
