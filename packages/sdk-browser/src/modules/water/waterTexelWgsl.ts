import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { WATER_WAY_WGSL } from './waterWayWgsl.ts'

/**
 * ONE TEXEL OF THE BED, AND WHERE THE WATER SHOWS IT, for a temporal pass that takes each sample where it lies (`samplePlaceWgsl.ts`).
 *
 * `waterTexel` is the copy's texel the bent ray ends in, and how far off the pixel the water shows its centre: where the ray is as deep in the
 * water as that texel, by its own depth, no mean of its neighbours'. A stone over the bed is bent less than the bed: at its edge the
 * water lays its image over that of the texels beside it, which the copy still shows. Where it so hides the centre of the texel, the stone's
 * own texel is read, at its own place: else a stone and the bed it hides would claim one place, and turn with the image's jitter.
 *
 * None (`share` below 0) where the texel is no bed under the water, or lies more than a texel off: the four about the ray's end are read.
 */
export const WATER_TEXEL_WGSL = (pyramid: boolean) =>
  wgslBlock(
    `WATER_TEXEL_WGSL(${pyramid})`,
    [WATER_COMMON_WGSL, WATER_WAY_WGSL(pyramid)],
    `// How deep the level surface is at \`uv\`, from \`way\`, a place of the ray: one over its depth is even across the view.
fn waterSurfaceAt(e:WaterEye,way:WaterWay,uv:vec2f)->f32{
 let share=dot(uv-e.uv,way.offset)/max(dot(way.offset,way.offset),1e-20);
 if(water.eye.w==0.0){return mix(e.depth,way.surface,share);}
 return 1.0/mix(1.0/e.depth,1.0/way.surface,share);
}
// How far from the pixel, a share of the view, the ray is as far under the surface as what lies \`depth\` deep where that is \`surface\` deep.
fn waterReach(e:WaterEye,ray:WaterRay,surface:f32,depth:f32)->vec2f{
 let along=(depth-surface)/e.straight*select(1.0,e.depth/surface,water.eye.w!=0.0);
 return waterHeld(e.uv,waterBend(ray,along));
}
fn waterCentre(uv:vec2f)->vec2f{return (floor(uv*water.scene.xy+1.0/256.0)+0.5)/water.scene.xy;}
// Whether what was read about a texel's centre is that texel, the gather's last, not a neighbour the read took for want of it.
fn waterOwn(behind:WaterBehind)->bool{return behind.weights.w>0.5;}
fn waterTexelAt(e:WaterEye,uv:vec2f,at:vec2f,behind:WaterBehind)->WaterTexel{
 let place=(uv-e.uv-at)*water.scene.xy;
 return WaterTexel(uv,place,select(-1.0,dot(behind.weights,behind.mask),waterOwn(behind)&&all(abs(place)<=vec2f(1.0))));
}
fn waterTexel(e:WaterEye,bent:vec3f,offset:vec2f)->WaterTexel{
 let ray=waterRay(e,bent);
 let own=waterCentre(e.uv+offset);
 let way=waterWay(e,ray,1.0);
 let surface=waterSurfaceAt(e,way,own);
 let shown=waterBehind(own,surface,e.slope);
 if(!waterOwn(shown)||shown.depth>=WATER_NO_BED){return WATER_NO_TEXEL;}
 let at=waterReach(e,ray,surface,shown.depth);
 let long=length(offset*water.scene.xy);
 if(long>=1.0){
  // The texel before it on the way: does the ray through the centre of \`own\` meet it first?
  let first=waterCentre(own-offset/long);
  let above=waterSurfaceAt(e,way,first);
  let over=waterBehind(first,above,e.slope);
  if(waterOwn(over)&&over.depth<shown.depth){
   let met=waterReach(e,ray,above,over.depth);
   if(all(waterCentre(own-at+met)==first)){return waterTexelAt(e,first,met,over);}
  }
 }
 return waterTexelAt(e,own,at,shown);
}
`,
  )
