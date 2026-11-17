import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { REFLECTION_CONSTANTS_WGSL } from './constantsWgsl.ts'
import { REFLECTION_GROUP, reflectionBindingsWgsl } from '../rays/view/viewLayout.ts'
import { REFLECTION_SURFACES_WGSL } from './surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'
import { REFLECTION_MOVERS_WGSL } from './moversWgsl.ts'

/**
 * A PIXEL'S OWN RAY in the resolve (`resolveWgsl.ts`, whose block lists this one and declares the fresh grid it reads, `freshIn`, and
 * the ray of a texel, `reflectionRayData`): where the pixels of a
 * block cast their own rays this image — the outline of what a sharp lobe shows (`../../modules/reflections/trace/ownRaysWgsl.ts`) —, a
 * pixel's light is the ray it cast, alone, as a pixel of a block of one reads its texel: no texel of the grid blended, no neighbour's ray
 * reconstructing it.
 */
export const RESOLVE_OWN_RAY_WGSL = wgslBlock(
  'RESOLVE_OWN_RAY_WGSL',
  [
    reflectionBindingsWgsl(REFLECTION_GROUP),
    REFLECTION_CONSTANTS_WGSL,
    REFLECTION_SURFACES_WGSL,
    REFLECTION_TEXEL_WGSL,
    REFLECTION_MOVERS_WGSL,
  ],
  `/** The resolved texel of the pixel \`coord\` from the ray it cast itself, none (zero, not valid) where it cast none: a pixel of the opaque
 *  surface whose block's pixels cast their own rays this image (\`reflectionBlockOwnRays\`), its ray answered in its own texel
 *  (\`reflectionOwnSlot\`), the block's picked pixel's in the block's — the block's ray is its own. Its light that ray's alone, told so
 *  (\`resolvedOwn\`); a mover's where that ray met one, and told where it went through a place a mover left. The picked pixel as the
 *  others: blended, it weighed its neighbours' rays beside its own, a mover's among them made its light a mover's in part, and the
 *  accumulation kept there what the mover had left — one pixel of an outline in four, by the jitter's turn. On an image that casts no own
 *  ray (\`REFLECTION_OWN_RAYS\`, the view's word for the whole image: a ray a pixel, no triangles' stage, their kernels compiling) no texel
 *  is read, nor by the front surface, whose word never carries it: its pipeline folds the function away (\`REFLECTION_LAYER\`). */
fn resolveOwnRay(coord:vec2i)->vec4u{
 if(REFLECTION_LAYER!=0u||!reflectionDone(REFLECTION_OWN_RAYS)){return vec4u(0u);}
 let home=coord/vec2i(reflectionBlock());
 if(!reflectionBlockOwnRays(home)){return vec4u(0u);}
 let slot=select(vec2i(reflectionOwnSlot(vec2u(coord))),home,all(vec2u(coord)==reflectionPickedPixel(vec2u(home))));
 let t=textureLoad(freshIn,slot,0).xy;
 if(!freshValid(t)){return vec4u(0u);}
 var left=false;
 if(reflectionMoversListed()){let ray=reflectionRayData(slot,coord,reflectionRayDepth(slot));left=reflectionThroughLeft(ray.Q,ray.d,freshHit(t));}
 let own=freshPack(reflectionLinear(reflectionDenoised(texelRadiance(t))),freshHit(t),freshMoves(t));
 return own|vec4u(REFLECTION_RESOLVED_OWN|select(0u,REFLECTION_RESOLVED_LEFT,left),0u,0u,0u);
}`,
)
