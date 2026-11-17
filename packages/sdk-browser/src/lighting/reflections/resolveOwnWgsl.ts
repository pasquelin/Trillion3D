/**
 * A PIXEL'S OWN RAY in the resolve (`resolveWgsl.ts`, whose block holds this text and the bindings it reads): where the other pixels of a
 * block cast their own rays this image — the outline of what a sharp lobe shows (`../../modules/reflections/trace/ownRaysWgsl.ts`) —, a
 * pixel's light is the ray it cast, alone, as a pixel of a block of one reads its texel: no texel of the grid blended, no neighbour's ray
 * reconstructing it.
 */
export const RESOLVE_OWN_RAY_WGSL = `/** The resolved texel of the pixel \`coord\` from the ray it cast itself, none (zero, not valid) where it cast none: a pixel of the opaque
 *  surface, not its block's picked pixel, whose block's other pixels cast their own rays this image (\`reflectionBlockOwnRays\`), its ray
 *  answered in its own texel (\`reflectionOwnSlot\`). Its light that ray's alone, told so (\`resolvedOwn\`); a mover's where that ray met one,
 *  and told where it went through a place a mover left. */
fn resolveOwnRay(coord:vec2i)->vec4u{
 if(REFLECTION_LAYER!=0u||all(reflectionBlock()==vec2u(1u))){return vec4u(0u);}
 let home=coord/vec2i(reflectionBlock());
 if(all(vec2u(coord)==reflectionPickedPixel(vec2u(home)))||!reflectionBlockOwnRays(home)){return vec4u(0u);}
 let slot=vec2i(reflectionOwnSlot(vec2u(coord)));
 let t=textureLoad(freshIn,slot,0).xy;
 if(!freshValid(t)){return vec4u(0u);}
 var left=false;
 if(reflectionMoversListed()){let ray=reflectionRayData(slot,coord,reflectionRayDepth(slot));left=reflectionThroughLeft(ray.Q,ray.d,freshHit(t));}
 let own=freshPack(reflectionLinear(reflectionDenoised(texelRadiance(t))),freshHit(t),freshMoves(t));
 return own|vec4u(REFLECTION_RESOLVED_OWN|select(0u,REFLECTION_RESOLVED_LEFT,left),0u,0u,0u);
}`
