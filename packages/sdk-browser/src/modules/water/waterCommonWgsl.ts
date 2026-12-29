import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { WATER_BINDINGS, WATER_GROUP } from './waterLayout.ts'
import { WATER_MATH_WGSL } from './waterMathWgsl.ts'
import { waterTileVertexWgsl } from './waterTileVertexWgsl.ts'

/** How far apart ripples may bring the places two texels beside each other are bent to, over level water's, in texels, for the bed to be
 *  read at the nearest texel alone, and from where on it is read between four only; between the two, a share of each, so no edge shows.
 *  The ripple alone is measured, not the bent places: those jump at the edge of whatever stands on the bed, which is where the read
 *  matters. In a model of the proof's view (`tests/gpu/water/water-dots.gpu.ts`) the nearest texel doubles the dots of ripples that
 *  spread 0.17, from 0.08 up; ripples a third as high are dotted alike by both reads (`waterBedRipples.test.ts`). */
const BED_SPREAD = [0.05, 0.1] as const

/**
 * THE WATER PASS'S GROUP in the blend module (`waterLayout.ts`), the draw of its tiles and its two reads of the copy of the
 * scene without the water: the bilateral read of its depth and of its colour.
 *
 * `waterBehind` reads the depth at four texels about `uv` by one gather, weighed bilinearly and by
 * what the surface's depth says: a texel nearer the eye than the water's surface by more than the
 * surface's slope across the pixel belongs to something in front of the water and weighs nothing, and
 * so does one the mask says is no water. Of the others, those of the surface that weighs the most are read alone (`WATER_STEP`): at
 * the edge of an object in the water, a depth between the object's and the bed's stopped the bent ray where nothing stands, and
 * showed the object a second time beside itself. A bed that slopes stays one surface however thin the water over it: what a texel
 * covers (`water.refraction.z`) bounds how far it falls across one. The weights are normalised; their sum too small, all
 * zero, which says the read found nothing. Depths are linear (`water.depthRow`), in metres, and held
 * finite so that a weight of zero kills the sky's. `uv` is a fraction of the view, which takes the corner of
 * the copy's texture (`water.scene`); the mask, at the image's own size, is read at the same place of it. The weights given are taken by each texel's share of the refraction
 * (the mask's), `found` whether they were all zero before.
 * Where the scene is read with no copy of it (`water.filters.w`), the texels are the scene's own, its depth made linear as the copy's is
 * (`waterFourDepths`): the same four texels, the same numbers.
 * `waterBehindColor` reads the colour of the same texels by the same weights.
 * `waterNearest` gives the weights that read it at the nearest of them alone, `place` how far right and down of `uv` that texel lies, in texels, where the read
 * keeps that texel, the weights given elsewhere, dimmed by the share of the refraction the four let through. Between four texels an edge of the bed shows twice, a texel apart: the copy and the water's pixel share the
 * image's jitter, so the two stand where they are image after image, and a display larger than the image shows stairs.
 * `waterBedColor` reads the share `sole` of it so and the rest between four, their mean place told: ripples that bend neighbours apart
 * (`BED_SPREAD`) make them skip or repeat a place of the bed at the nearest texel. Both are one read: the nearest is among the four.
 */
export const WATER_COMMON_WGSL = wgslBlock(
  'WATER_COMMON_WGSL',
  [WATER_MATH_WGSL, waterTileVertexWgsl(WATER_GROUP, WATER_BINDINGS.tiles)],
  `@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.params}) var<uniform> water:WaterParams;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.color}) var waterColor:texture_2d<f32>;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.depth}) var waterDepth:texture_2d<f32>;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.mask}) var waterMask:texture_2d<f32>;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.point}) var waterPoint:sampler;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.normals}) var waterNormals:texture_2d<f32>;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.specular}) var waterSpecular:texture_2d<u32>;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.waterDepth}) var waterDepthTexture:texture_depth_2d;
@group(${WATER_GROUP}) @binding(${WATER_BINDINGS.sun}) var waterSun:texture_2d<f32>;
// How far two texels of one surface lie apart: so many metres for each a texel of the copy covers there (a bank that steep) or for each the
// water's own depth changes across it, and a share of the depth under it.
const WATER_STEP=vec2f(4.0,0.1);
// \`found\` whether anything weighs in the read; the weights hold each texel's share of the refraction.
struct WaterBehind{depth:f32,weights:vec4f,found:bool,}
// Half a step of the texture units' own rounding, in texels: the four texels a gather takes are then those the weights are of.
const WATER_GATHER=0.5/256.0;
// Where the four texels about \`uv\` are gathered.
fn waterGatherAt(uv:vec2f)->vec2f{return (uv*water.scene.xy+WATER_GATHER)*water.scene.zw;}
// The four depths a gather about \`texel\` read, linear: those of the copy are, those of the scene's own depth (\`water.filters.w\`) are made so
// at the centres of their texels, by what makes the copy.
fn waterFourDepths(texel:vec2f,read:vec4f)->vec4f{
 if(water.filters.w==0u){return min(read,vec4f(WATER_FAR));}
 let first=floor(texel-0.5)+0.5;
 let size=vec2f(water.tiles.zw);
 return vec4f(
  waterLinearDepth(first+vec2f(0.0,1.0),size,read.x),
  waterLinearDepth(first+vec2f(1.0,1.0),size,read.y),
  waterLinearDepth(first+vec2f(1.0,0.0),size,read.z),
  waterLinearDepth(first,size,read.w));
}
// Whether the scene hides the water's fragment at \`position\`: where the water is drawn over a depth that holds the scene's on its tiles
// alone (\`water.filters.w\`), the depth test does not say it elsewhere.
fn waterHidden(position:vec4f)->bool{
 return water.filters.w!=0u&&position.z<textureLoad(waterDepth,vec2i(position.xy),0).r;
}
// The depths of the four texels gathered at \`at\`, a place of the texture (\`waterGatherAt\`).
fn waterDepthsAt(at:vec2f)->vec4f{return waterFourDepths(at/water.scene.zw,textureGather(0,waterDepth,waterPoint,at));}
// The depths of the four texels about \`uv\`.
fn waterDepths(uv:vec2f)->vec4f{return waterDepthsAt(waterGatherAt(uv));}
fn waterBehind(uv:vec2f,surfaceDepth:f32,slope:f32)->WaterBehind{return waterWeighed(waterDepths(uv),uv,surfaceDepth,slope);}
// The same of the depths \`d4\` already read there.
fn waterWeighed(d4:vec4f,uv:vec2f,surfaceDepth:f32,slope:f32)->WaterBehind{
 let texel=uv*water.scene.xy+WATER_GATHER;
 let t=fract(texel-0.5);
 let bilinear=vec4f((1.0-t.x)*t.y,t.x*t.y,t.x*(1.0-t.y),(1.0-t.x)*(1.0-t.y));
 var keep=select(vec4f(0.0),vec4f(1.0),(d4+vec4f(slope))>=vec4f(surfaceDepth));
 var share=vec4f(1.0);
 if(water.modes.y!=0u){
  let packed=textureGather(0,waterMask,waterPoint,texel*f32(water.modes.w)/vec2f(textureDimensions(waterMask)));
  let isWater=packed>=vec4f(WATER_MASK_IS_WATER);
  share=select(vec4f(0.0),(packed-vec4f(WATER_MASK_IS_WATER))/WATER_MASK_REFRACTION,isWater);
  keep*=select(vec4f(0.0),vec4f(1.0),isWater);
 }
 var w=bilinear*keep;
 // One surface alone: a depth between an object's and the bed's is of neither, and a ray would meet it beside the object.
 let most=max(max(w.x,w.y),max(w.z,w.w));
 let main=select(select(select(d4.w,d4.z,w.z==most),d4.y,w.y==most),d4.x,w.x==most);
 let covers=water.refraction.z*select(1.0,main,water.eye.w!=0.0);
 w*=select(vec4f(0.0),vec4f(1.0),abs(d4-main)<=vec4f(WATER_STEP.x*max(slope*f32(water.modes.w),covers)+WATER_STEP.y*(main-surfaceDepth)));
 let total=w.x+w.y+w.z+w.w;
 w*=select(0.0,1.0/total,total>1e-5);
 return WaterBehind(dot(d4,w),w*share,any(w!=vec4f(0.0)));
}
fn waterBehindColor(uv:vec2f,weights:vec4f)->vec3f{
 let at=waterGatherAt(uv);
 return vec3f(
  dot(textureGather(0,waterColor,waterPoint,at),weights),
  dot(textureGather(1,waterColor,waterPoint,at),weights),
  dot(textureGather(2,waterColor,waterPoint,at),weights));
}
struct WaterNearest{weights:vec4f,place:vec2f,}
fn waterNearest(uv:vec2f,behind:WaterBehind)->WaterNearest{
 let texel=uv*water.scene.xy-0.5+WATER_GATHER;
 let past=fract(texel);
 let on=select(vec2f(0.0),vec2f(1.0),past>=vec2f(0.5));
 let one=vec4f((1.0-on.x)*on.y,on.x*on.y,on.x*(1.0-on.y),(1.0-on.x)*(1.0-on.y));
 if(dot(one,behind.weights)<=0.0){return WaterNearest(behind.weights,vec2f(0.0));}
 return WaterNearest(one*dot(behind.weights,vec4f(1.0)),on-past);
}
// How much of the bed is read at one texel alone, where ripples bring the places two texels beside each other are bent to \`spread\` texels
// nearer or farther apart.
fn waterSole(spread:f32)->f32{return 1.0-smoothstep(${wgslF32(BED_SPREAD[0])},${wgslF32(BED_SPREAD[1])},spread);}
// How much the surface's normal \`N\` turns a metre along the surface \`P\`, over the quad: nothing on level water, whatever stands under it.
// Where a texel of the quad drew no water it is any number: both reads are right there.
@diagnostic(off,derivative_uniformity) fn waterTurned(N:vec2f,P:vec2f)->f32{
 let right=dpdxFine(vec4f(N,P));
 let down=dpdyFine(vec4f(N,P));
 return sqrt(max(dot(right.xy,right.xy)/max(dot(right.zw,right.zw),1e-12),dot(down.xy,down.xy)/max(dot(down.zw,down.zw),1e-12)));
}
struct WaterRead{color:vec3f,place:vec2f,}
fn waterBedColor(uv:vec2f,behind:WaterBehind,sole:f32)->WaterRead{
 let one=waterNearest(uv,behind);
 return WaterRead(waterBehindColor(uv,mix(behind.weights,one.weights,sole)),one.place*sole);
}
`,
)
