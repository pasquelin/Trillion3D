import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { INDIRECT_DIFFUSE_VIEW_GREY } from '../lighting/direct/indirectDiffuseView.ts'
import { LIT_VIEW, LIT_VIEW_WGSL } from '../lighting/direct/litViewWgsl.ts'
import { SURFACE_F0_WGSL } from '../materials/surface/surfaceSpecular.ts'

/**
 * THE SURFACE A TRANSLUCENT LAYER IS LIT AS UNDER A VIEW OF THE LIT IMAGE (`BlendView.lightView`, `LIT_VIEW`): the rules the opaque surfaces
 * are lit by (`LIT_VIEW_WGSL`), applied to the layer's surface before any light, bounce or reflection of it is read — the blend layers'
 * (`blendViewLight`), the transmissive ones' (`thinViewOut`) and the single-layer water's (`waterFragment`) — by `blendViewSurface`:
 * - under the lighting view, the grey of no metal (`litViewSurface`) and no specular (`litViewSpecular`) at every source the stages take it
 *   from: the default a surface keeps (`surfaceSpecular`), its graph's (`BlendSurface.specular`), its lobes' declared one (`blendLobeValues`);
 * - under the view of the indirect diffuse light, the grey of that view with no metal (`INDIRECT_DIFFUSE_VIEW_GREY`), the colour the opaque
 *   passes' diffuse terms take there (`indirectPassWgsl`'s `diffuseView`);
 * - under any view, no emission: the opaque surfaces' colour pass writes none under one (`colourPassWgsl.ts`).
 * The block is named by what its text holds (the lobes' values, the graphs' field), so that the stages of one module hold it once; it reads
 * the host's surface record (`blendSurfaceWgsl`) and, lobed, its lobes' values (`BLEND_PHYSICAL_WGSL`).
 */
export const blendViewSurfaceWgsl = (lobes: boolean, graphs: boolean) =>
  wgslBlock(
    `blendViewSurfaceWgsl(${lobes}, ${graphs})`,
    [LIT_VIEW_WGSL, SURFACE_F0_WGSL],
    `fn blendViewSurface(code:u32,surface:BlendSurface)->BlendSurface{
 var s=surface;
 let viewed=litViewSurface(code,s.rgb,s.metal);
 s.rgb=viewed.rgb;
 s.metal=viewed.w;
 if(code==${LIT_VIEW.indirectDiffuse}u){s.rgb=vec3f(${INDIRECT_DIFFUSE_VIEW_GREY});s.metal=0.0;}
 s.emissive=vec3f(0.0);
 surfaceSpecular=litViewSpecular(code,surfaceSpecular);${graphs ? '\n s.specular=litViewSpecular(code,s.specular);' : ''}${lobes ? '\n if(physicalOn&&blendLobeValues.specular>=0.0){blendLobeValues.specular=litViewSpecular(code,blendLobeValues.specular);}' : ''}
 return s;
}`,
  )
