// The shadow masks an engine's last frame left, word for word: the suns' and the one-pass projection's local lights', read by
// a kernel (the masks hold no copy). What the classic atlas proof counts its rays in (`classicAtlasPage.ts`), what the
// animated caster proof compares between its worlds (`../paged-shadow/animatedCasterPage.ts`) and what the edge proof reads of each
// scene (`../lighting/shadowEdgePage.ts`).
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import type { Masks } from './classicAtlasRays.ts'

/** The words a texel of the local lights' mask holds, by its format. */
export const MASK_CHANNELS = { r32uint: 1, rg32uint: 2, rgba32uint: 4 } as const

/** The words of every texel of `texture`'s first layer, `channels` a texel, read by a kernel (the masks hold no copy). */
export async function maskWords(
  device: GPUDevice,
  texture: GPUTexture,
  kind: 'f32' | 'u32',
  channels: number,
) {
  const view = texture.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 })
  const read =
    kind === 'f32' ? 'bitcast<vec4u>(textureLoad(mask,id.xy,0))' : 'textureLoad(mask,id.xy,0)'
  const code = `@group(0) @binding(0) var mask:texture_2d<${kind}>;
@group(0) @binding(1) var<storage,read_write> words:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(mask);
 if(any(id.xy>=size)){return;}
 let texel=${read};
 for(var c=0u;c<${channels}u;c++){words[(id.y*size.x+id.x)*${channels}u+c]=texel[c];}
}`
  const pipeline = device.createComputePipeline(autoKernel(device.createShaderModule({ code })))
  const groups = [ceilDiv(texture.width, 8), ceilDiv(texture.height, 8)] as const
  const bytes = texture.width * texture.height * channels * 4
  return computeReadback(device, pipeline, bytes, groups, { inputs: [view], words: 'u32' })
}

/** The masks of `runtime`'s last frame: the suns' and the one-pass projection's local lights'. */
export async function masksOf(
  device: GPUDevice,
  runtime: WebgpuPagesRuntime | undefined,
): Promise<Masks> {
  const mask = runtime?.lights.pagedShadow?.mask
  if (!mask?.locals) throw new Error('no local lights’ mask: the lamps drew no shadow')
  const channels = MASK_CHANNELS[mask.localFormat]
  const [suns, locals] = [
    await maskWords(device, mask.suns, 'f32', 1),
    await maskWords(device, mask.locals, 'u32', channels),
  ]
  return { width: mask.suns.width, suns, locals, channels }
}
