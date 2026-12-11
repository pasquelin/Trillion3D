/**
 * A FRAGMENT OF THE NEAREST TRANSLUCENT LAYER READS ITS SUN SHADOW AS AN OPAQUE PIXEL DOES (#1679): projected and denoised by the
 * opaque surfaces' passes on the layer the front pass wrote, its first suns' shares packed into the band of the suns' shadow of the
 * front's traced radiance (`../../modules/shadows/pagedShadow/projection/frontShadowPack.ts`, `../reflections/frontLayer.ts`). A
 * fragment whose depth is the front pass's there — the reflections' one test (`frontDepthMatches`) —, in an image that packed the
 * band (`uni.frontShadow`, its first row past one, zero for none), reads its sun's share in one load; any other — a layer behind,
 * a sun past the band, a pixel the projection did not trace (its depth's bits zero) — traces its own (`pagedShadowTraceFactor`).
 */
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { frontDepthWgsl } from '../reflections/forward.ts'

/** The suns a texel of the band holds: its first, second and fourth words (the third, the front pass's depth). */
export const FRONT_SHADOW_SUNS = 3

/** The share of sun channel `channel` (its record, the suns first) at the fragment the trace is at (`pagedShadowTracePixel`,
 *  `pagedShadowTraceDepth`), read from the band of the front's traced radiance at binding `traced`; −1 where the fragment reads none
 *  there. The host declares the blend's view (`uni`) and the trace's view (`pagedShadowView`). */
export const frontShadowWgsl = (traced: number) =>
  wgslBlock(
    `frontShadowWgsl(${traced})`,
    [frontDepthWgsl(traced)],
    `
fn pagedShadowFrontShare(channel:u32)->f32{
 if(uni.frontShadow==0u||channel>=${FRONT_SHADOW_SUNS}u||!pagedShadowLightIsDirectional(pagedShadowView.lights[channel])){return -1.0;}
 let at=vec2i(pagedShadowTracePixel)+vec2i(0,i32(uni.frontShadow-1u));
 if(!frontDepthMatches(at,pagedShadowTraceDepth)){return -1.0;}
 let t=textureLoad(frontTraced,at);
 return bitcast<f32>(select(select(t.w,t.y,channel==1u),t.x,channel==0u));
}`,
  )
