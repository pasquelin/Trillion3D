/**
 * The projection's per-pixel pieces (`projectionWgsl.ts`): a pixel's reconstruction from the depth,
 * and the opaque surfaces' pieces of it.
 */
import { AS_IS_FLAG, SURFACE_MODEL_MASK } from '../../../../materials/surface/surfaceModelWord.ts'
import { PHYSICAL_SURFACE_FLAG } from '../../../../materials/surface/physicalLobes.ts'
import { PIXEL_MODEL } from '../../../../materials/surface/pixelModel.ts'
import { TOON_PROFILE_ROWS } from '../../../../../../sdk-core/src/lighting/toonProfile/rows.ts'

/** Pixel reconstruction from the depth. */
export const PAGED_SHADOW_PROJECTION_PIXEL_WGSL = /* wgsl */ `
/** A fragment's shifted position (projection rect = view rect). */
fn pagedShadowPixelToShifted(sv:vec4f)->vec3f{
 let p=(sv.xy-vec2f(pagedShadowView.projectionRect.xy))*pagedShadowView.viewPixels.zw;
 return unprojectPoint(pagedShadowView.clipToShifted,vec3f(uvToNdc(p),sv.z));
}
`

/** The opaque surfaces' piece of a pixel (`pagedShadowPixelOf`): the shading info from the surface
 *  buffers — `valid` where a light can shade it: in the view rect, a lit surface model —, whose
 *  normal the normal bias and the receiver's depth slope follow. A pixel is clear-coated where its
 *  coat factor of its lobes texel is above zero
 *  (\`packedCoat\`; a cloth's texel holds none), the closest per-pixel form of the clear-coat shading
 *  model, whose pixels the projection does not back-face cull. */
export const PAGED_SHADOW_PROJECTION_OPAQUE_WGSL = /* wgsl */ `
fn pagedShadowCoatedAt(coord:vec2u,flag:u32)->bool{
 return (flag&${PHYSICAL_SURFACE_FLAG}u)!=0u&&packedCoat(textureLoad(pagedShadowLobes,coord)).x>0.0;
}
fn pagedShadowSurfaceOf(coord:vec2u,inRect:bool,normal:vec3f)->PagedShadowSurfaceInfo{
 let flag=textureLoad(pagedShadowFlags,coord,0).r;
 let model=flag&${SURFACE_MODEL_MASK}u;
 var r:PagedShadowSurfaceInfo;
 r.valid=inRect&&!(model<=1u||model==${AS_IS_FLAG}u);
 r.subsurface=pagedShadowSubsurfaceModel(flag);
 r.coated=pagedShadowCoatedAt(coord,flag);
 r.hair=pixelModelOf(flag)==${PIXEL_MODEL.hair}u;
 // A receiver that lets light through its shadow: its opacity, at most 0.99 — it never stops the light
 // whole —, the thin transmission's, in the target's alpha.
 r.opacity=select(-1.0,min(textureLoad(subsurfaceColor,vec2i(coord)).a,0.99),pagedShadowTransmitsShadow(flag));
 // A toon pixel stands for a medium of its profile's extinction (the view's table, by the profile row the thin transmission's first channel holds): its opacity is none.
 r.toon=pixelModelOf(flag)==${PIXEL_MODEL.toon}u;
 if(r.toon){
  let row=min(u32(max(round(textureLoad(subsurfaceColor,vec2i(coord)).x),0.0)),${TOON_PROFILE_ROWS - 1}u);
  r.opacity=0.0;
  r.extinction=pagedShadowView.toonExtinction[row>>2u][row&3u];
 }
 r.firstPerson=isFirstPerson(flag);
 if(r.valid){r.worldNormal=normalize(normal);}
 return r;
}
`
