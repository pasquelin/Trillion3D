import { wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { PAGED_SHADOW_LOG2_PAGE } from '../constants.ts'

/** A colour from an integer: the finishing mix of a 32-bit word (murmur), three bytes of it, as the views of the paged shadow maps colour a page or a level. */
export const pagedShadowIntToColor = wgslFn(
  'pagedShadowIntToColor',
  [],
  `fn pagedShadowIntToColor(index:u32)->vec3f{
 var h=index;
 h^=h>>16u;
 h*=0x85ebca6bu;
 h^=h>>13u;
 h*=0xc2b2ae35u;
 h^=h>>16u;
 return vec3f(f32(h&255u),f32((h>>8u)&255u),f32((h>>16u)&255u))*(1.0/255.0);
}`,
)

/** The colour of the virtual page that holds the texel `virtualTexel` of a map: the hash of its address (x, y shifted ten bits). */
export const pagedShadowVirtualPageColor = wgslFn(
  'pagedShadowVirtualPageColor',
  [pagedShadowIntToColor],
  `fn pagedShadowVirtualPageColor(virtualTexel:vec2u)->vec3f{
 let page=virtualTexel>>vec2u(${PAGED_SHADOW_LOG2_PAGE}u);
 return pagedShadowIntToColor(page.x+(page.y<<10u));
}`,
)

/** The grey of a colour, by the Rec. 601 weights. */
export const pagedShadowGrayscale = wgslFn(
  'pagedShadowGrayscale',
  [],
  'fn pagedShadowGrayscale(c:vec3f)->f32{return dot(c,vec3f(0.299,0.587,0.114));}',
)
