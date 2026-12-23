import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { NOISE_WGSL } from '../../../materials/graph/noiseWgsl.ts'
import {
  RIPPLE_BINDINGS as B,
  RIPPLE_FORMAT,
  RIPPLE_GAIN,
  RIPPLE_GROUP,
  RIPPLE_LAYERS,
  RIPPLE_LAYOUT,
  RIPPLE_OCTAVES,
  RIPPLE_RATIO,
  RIPPLE_SHARE,
  RIPPLE_SIDE,
  RIPPLE_TURNS,
} from './layout.ts'

const vec = (values: readonly number[]) => `vec${values.length}f(${values.map(wgslF32).join(',')})`
const way = (turn: number) => [Math.cos(turn), Math.sin(turn)]
const [near, wide] = [way(RIPPLE_TURNS[0]), way(RIPPLE_TURNS[1])]

/** Where the layers are read for a point of the water, and the slope and the normal what they hold makes (`layout.ts`). */
export const RIPPLE_SLOPE_WGSL = wgslBlock(
  'RIPPLE_SLOPE_WGSL',
  [],
  `const RIPPLE_NEAR=${vec(near!)};
const RIPPLE_WIDE=${vec(wide!)};
/** The point at (metres of x and z) along each layer's own tile, in the near one's metres: the near layer's (xy), the wide one's (zw). */
fn rippleFrames(at:vec2f)->vec4f{
 return vec4f(dot(at,RIPPLE_NEAR),dot(at,vec2f(-RIPPLE_NEAR.y,RIPPLE_NEAR.x)),
  vec2f(dot(at,RIPPLE_WIDE),dot(at,vec2f(-RIPPLE_WIDE.y,RIPPLE_WIDE.x)))*${wgslF32(RIPPLE_RATIO)});
}
/** The slope of the water, along x and z, the slopes of the near and wide layers make, each given along its tile. */
fn rippleSlope(near:vec2f,wide:vec2f)->vec2f{
 return (near.x*RIPPLE_NEAR+near.y*vec2f(-RIPPLE_NEAR.y,RIPPLE_NEAR.x)+
  wide.x*RIPPLE_WIDE+wide.y*vec2f(-RIPPLE_WIDE.y,RIPPLE_WIDE.x))*${wgslF32(RIPPLE_SHARE)};
}
/** The normal n of the water (either side's), its surface sloped by slope more; a wall's is left. */
fn rippledNormal(n:vec3f,slope:vec2f)->vec3f{
 return normalize(vec3f(n.x-slope.x*n.y,n.y,n.z-slope.y*n.y));
}`,
)

/** What a fragment of the water reads of its ripples: its normal (xyz) and its roughness (w). The slopes too fine for the pixel
 *  are gone from the level it reads, and widen the roughness by what they spread: a far water shines wide, and never flickers. */
export const RIPPLE_SURFACE_WGSL = wgslBlock(
  'RIPPLE_SURFACE_WGSL',
  [RIPPLE_SLOPE_WGSL],
  `${RIPPLE_LAYOUT.wgsl}
@group(${RIPPLE_GROUP}) @binding(${B.images}) var rippleImages:texture_2d_array<f32>;
@group(${RIPPLE_GROUP}) @binding(${B.sampler}) var rippleSampler:sampler;
fn rippledSurface(ripples:WaterRipples,n:vec3f,rough:f32,at:vec3f,ddx:vec3f,ddy:vec3f)->vec4f{
 // The water of a sheet the waves carry, by its height: a glass of water lies still.
 if(!any(abs(vec4f(at.y)-ripples.rippleLevels)<=ripples.rippleReaches)){return vec4f(n,rough);}
 let p=rippleFrames(at.xz)*ripples.ripplePerMetre+ripples.rippleSlide;
 let px=rippleFrames(ddx.xz)*ripples.ripplePerMetre;
 let py=rippleFrames(ddy.xz)*ripples.ripplePerMetre;
 let near=textureSampleGrad(rippleImages,rippleSampler,p.xy,0,px.xy,py.xy).xyz;
 let wide=textureSampleGrad(rippleImages,rippleSampler,p.zw,1,px.zw,py.zw).xyz;
 let slope=rippleSlope(near.xy,wide.xy)*ripples.rippleStrength;
 let lost=max(near.z-dot(near.xy,near.xy)+wide.z-dot(wide.xy,wide.xy),0.0)*${wgslF32(RIPPLE_SHARE ** 2)};
 let spread=lost*ripples.rippleStrength*ripples.rippleStrength;
 let square=rough*rough;
 return vec4f(rippledNormal(n,slope),sqrt(sqrt(saturate(square*square+spread))));
}`,
)

/** The same for the front layer's stage, which reads where the ripples lie from their group. */
export const RIPPLE_FRONT_WGSL = wgslBlock(
  'RIPPLE_FRONT_WGSL',
  [RIPPLE_SURFACE_WGSL],
  `@group(${RIPPLE_GROUP}) @binding(${B.params}) var<uniform> frontRipples:WaterRipples;`,
)

/** The images' first level: a texel holds the slope of its layer's noise along the tile (xy) and that slope squared (z), whose
 *  mean over a coarser texel tells what the texel's mean slope lost. */
const RIPPLE_IMAGE_WGSL = wgslBlock(
  'RIPPLE_IMAGE_WGSL',
  [NOISE_WGSL],
  `@group(0) @binding(0) var rippleImage:texture_storage_2d_array<${RIPPLE_FORMAT},write>;
/** The noise of cells cells across the tile at the texel t, wrapped round it. */
fn rippleNoise(t:vec2i,cells:f32,layer:f32)->f32{
 let at=(vec2f((t+${RIPPLE_SIDE})%${RIPPLE_SIDE})+0.5)*(cells/${RIPPLE_SIDE}.0);
 return mgNoiseGradientAlu(vec3f(at,layer+0.5),true,cells);
}
fn rippleTexel(t:vec2i,layer:f32)->vec3f{
 var slope=vec2f(0.0);
${RIPPLE_OCTAVES.map(
  ({ cells, slope }) =>
    ` slope+=vec2f(rippleNoise(t+vec2i(1,0),${cells}.0,layer)-rippleNoise(t-vec2i(1,0),${cells}.0,layer),rippleNoise(t+vec2i(0,1),${cells}.0,layer)-rippleNoise(t-vec2i(0,1),${cells}.0,layer))*${wgslF32((RIPPLE_GAIN * slope * RIPPLE_SIDE) / (2 * cells))};`,
).join('\n')}
 return vec3f(slope,dot(slope,slope));
}
@compute @workgroup_size(8,8) fn csRippleImage(@builtin(global_invocation_id) id:vec3u){
 if(id.z>=${RIPPLE_LAYERS}u){return;}
 textureStore(rippleImage,id.xy,id.z,vec4f(rippleTexel(vec2i(id.xy),f32(id.z)),0.0));
}`,
)

export const rippleImageShader = () => wgslModule(RIPPLE_IMAGE_WGSL)
