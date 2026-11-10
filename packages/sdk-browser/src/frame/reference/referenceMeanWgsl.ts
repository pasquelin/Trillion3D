import { HDR_FORMAT } from '../../scene/targetFormats.ts'

/** The side of the pass's workgroups. */
export const GROUP = 8

/**
 * The pass: the lit image's light added to the three sums, a 32-bit float a channel, and their mean
 * (`share`: one over the samples summed) written as the lit image is, its alpha the sample's
 * (`referenceMean.ts`).
 * `r32float` is the one format a storage texture is read and written in place in core WebGPU, no
 * feature asked, and three of them and the mean stay within the default four a stage binds.
 */
export const REFERENCE_MEAN_WGSL = `@group(0) @binding(0) var lit:texture_2d<f32>;
@group(0) @binding(1) var red:texture_storage_2d<r32float,read_write>;
@group(0) @binding(2) var green:texture_storage_2d<r32float,read_write>;
@group(0) @binding(3) var blue:texture_storage_2d<r32float,read_write>;
@group(0) @binding(4) var mean:texture_storage_2d<${HDR_FORMAT},write>;
@group(0) @binding(5) var<uniform> share:vec4f;
@compute @workgroup_size(${GROUP},${GROUP}) fn main(@builtin(global_invocation_id) id:vec3u){
if(any(id.xy>=textureDimensions(mean))){return;}
let p=vec2i(id.xy);
let c=textureLoad(lit,p,0);
let sum=vec3f(textureLoad(red,p).x,textureLoad(green,p).x,textureLoad(blue,p).x)+c.rgb;
textureStore(red,p,vec4f(sum.r));
textureStore(green,p,vec4f(sum.g));
textureStore(blue,p,vec4f(sum.b));
textureStore(mean,p,vec4f(sum*share.x,c.a));
}`
