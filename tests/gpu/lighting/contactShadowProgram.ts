/** The contact shadows' ray run (`contactShadowPage.ts`): the probe cases, the compute program that reads
 *  the engine's own block, and the program that draws the depth image. */
import { shadowBitsOf } from '../../../packages/sdk-browser/src/lighting/direct/lightReachWgsl.ts'
import { DEFERRED_BINDINGS } from '../../../packages/sdk-browser/src/lighting/deferred/bindings.ts'
import {
  DEFERRED_CONTACT_SCENE_WGSL,
  VIEW_BINDING_WGSL,
} from '../../../packages/sdk-browser/src/lighting/deferred/litSurfaceWgsl.ts'
import { directLightWgsl } from '../../../packages/sdk-browser/src/lighting/direct/lightWgsl.ts'
import { THIN_SURFACE_WGSL } from '../../../packages/sdk-browser/src/lighting/direct/lightingWgsl.ts'
import { contactShadowWgsl } from '../../../packages/sdk-browser/src/lighting/contactShadow/contactShadowWgsl.ts'
import { SUBSURFACE_TARGET } from '../../../packages/sdk-browser/src/materials/surface/subsurface.ts'
import { wgslProgram } from '../../../packages/math/src/wgsl/assemble.ts'

/** The image's side, in pixels. */
export const SIDE = 32

/** One probe, its light and its scene. */
export type ContactCase = {
  name: string
  /** The light: whether it casts a shadow, its contact shadow length (screen units, metres with
   *  `world`) and intensities. */
  light: {
    castsShadow: boolean
    length: number
    world?: boolean
    casting?: number
    nonCasting?: number
  }
  /** The light's elevation over the floor, in degrees, along +x from the probe. */
  elevation: number
  /** The probe's x, in metres; its y is 0 and its height the floor's. */
  x: number
  /** The platform's height from x = 0 on, in metres. */
  platform: number
  /** The platform is of the eye model: it casts no contact shadow. */
  platformIsEye?: boolean
  /** The probe's pixel model (`PIXEL_MODEL`), and its opacity where it has one. */
  model?: number
  opacity?: number
  /** The probe is a thin sheet (the two-sided foliage), its opacity in the thin target's alpha. */
  thin?: boolean
  /** The view's override: length, casting and non-casting intensities (below 0, none), metres. */
  override?: [number, number, number, boolean]
  /** The view's switch is off: the lights cast no ray. */
  switchedOff?: boolean
}

/** The probes and the results, on numbers the deferred table leaves free. */
export const PROBES = 10,
  RESULTS = 11
const B = DEFERRED_BINDINGS

// The scene's reads are the production block's (`DEFERRED_CONTACT_SCENE_WGSL`: the words and the depth), on the deferred pass's own numbers.
export const PROGRAM = wgslProgram(
  `
@group(0) @binding(${B.lights}) var<storage,read> directLights:DirectLights;
${SUBSURFACE_TARGET.wgsl}
struct Probe{place:vec4f,state:vec4f,}
@group(0) @binding(${PROBES}) var<storage,read> probes:array<Probe>;
@group(0) @binding(${RESULTS}) var<storage,read_write> results:array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=arrayLength(&probes)){return;}
 let probe=probes[id.x];
 let light=directLights.items[u32(probe.place.w)];
 pixelModel=u32(probe.state.x);
 modelOpacity=probe.state.y;
 thinSubsurface=vec3f(probe.state.z);
 let P=probe.place.xyz;
 results[id.x]=contactShadow(light,P,normalize(light.positionRange.xyz-P),shadowBitsOf(light));
}`,
  [
    VIEW_BINDING_WGSL,
    DEFERRED_CONTACT_SCENE_WGSL,
    directLightWgsl(),
    shadowBitsOf,
    THIN_SURFACE_WGSL,
    contactShadowWgsl('models'),
  ],
)

/** Draws the depth image from a buffer of depths, one a pixel. */
export const DEPTH_PROGRAM = `
@group(0) @binding(0) var<storage,read> depths:array<f32>;
@vertex fn vertexMain(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 var corner=array<vec2f,3>(vec2f(-1.0,-1.0),vec2f(3.0,-1.0),vec2f(-1.0,3.0));
 return vec4f(corner[i],0.0,1.0);
}
struct Out{@builtin(frag_depth) depth:f32,}
@fragment fn fragmentMain(@builtin(position) at:vec4f)->Out{
 return Out(depths[u32(at.y)*${SIDE}u+u32(at.x)]);
}`

/** The device depth of a height: 1 at the camera's z = 10, 0 at z = −10. */
export const depthOf = (z: number) => z / 20 + 0.5
export const half = (value: number) => (value === 1 ? 0x3c00 : value === 0.5 ? 0x3800 : 0)
