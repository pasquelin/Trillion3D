import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { AS_IS_FLAG, SURFACE_MODEL_MASK } from '../../materials/surface/surfaceModelWord.ts'
import { FOG_FREE_SURFACE_FLAG } from '../../materials/surface/surfaceModel.ts'
import { SURFACE_WORDS } from '../../materials/surface/surfaceOutputs.ts'
import { DEFERRED_BINDINGS, DEFERRED_FOG_BINDINGS } from '../deferred/bindings.ts'
import {
  DEPTH_BINDING_WGSL,
  VIEW_BINDING_WGSL,
  WORDS_BINDING_WGSL,
} from '../deferred/litSurfaceWgsl.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../post/exposure/preWgsl.ts'
import { PIXEL_TILE_CLASS_WGSL } from '../deferred/tileClass.ts'
import { WATER_LAID, WORLD_AT_WGSL } from '../deferred/worldAtWgsl.ts'
import { directLightWgsl } from '../direct/lightWgsl.ts'
import { AIR_SHOWN } from '../fogBlockAccess.ts'
import { FOG_VIEW_SLOT } from './viewSlots.ts'
import { VIEW_SLOT } from '../atmosphere/layout.ts'
import { fogBlockOf, type FogResourceBindings } from './readWgsl.ts'

/**
 * THE FOG PASS: the fog laid over the lit image, once, whole — the height fog, the distance fog, the
 * fog spheres, the fog's volume, the haze of the air on the surfaces, the light shafts' mask —,
 * after the lights and the sky. A fullscreen draw that multiplies what lies in the image by the fog's
 * transmittance, written as its coverage (one minus it), and adds its inscattering, pre-exposed like every light (`FOG_OVER`): the pixel of a
 * surface by the fog along the way from the eye to the surface (`fogOpaque`), the pixel no surface drew,
 * where no atmosphere draws a sky, by the fog along its ray to the far depth (`fogBeyondAt`). A
 * surface shown as it is, one that opts out of the fog, and — in a view of one lighting term — a lit
 * surface, are left. The haze is read from its volume as a 3D texture, sampled by the hardware
 * (`hazeSampledWgsl`).
 */
const FOG_LIGHTS_BINDING_WGSL = wgslBlock(
  'FOG_LIGHTS_BINDING_WGSL',
  [directLightWgsl()],
  `@group(0) @binding(${DEFERRED_BINDINGS.lights}) var<storage,read> directLights:DirectLights;`,
)

/** The fog's bindings in this pass: the cubemap, the volume, the light shafts' mask, the lists of the
 *  fog spheres and the sampler they are read through, and the haze's volume. */
export const FOG_PASS_BINDINGS = (fogSphere: boolean): FogResourceBindings => ({
  ...DEFERRED_FOG_BINDINGS,
  fogSphere,
  haze: DEFERRED_BINDINGS.hazeVolume,
})

/** The fog pass's entry point. */
export const HEIGHT_FOG_ENTRY = 'heightFogMain'

/** What a program that lays the fog over a point of the scene is made of (`fogOpaque`, `preExposed`, `worldAt`, the view and the fog's
 *  resources, in the fog pass's group 0): the fog pass's own, and a pass that fogs a layer it draws itself reads the same. */
export const fogOverModules = (fogSphere: boolean) => [
  WORLD_AT_WGSL,
  WORDS_BINDING_WGSL,
  DEPTH_BINDING_WGSL,
  VIEW_BINDING_WGSL,
  FOG_LIGHTS_BINDING_WGSL,
  VIEW_PRE_EXPOSED_WGSL,
  PIXEL_TILE_CLASS_WGSL,
  fogBlockOf(FOG_PASS_BINDINGS(fogSphere)),
]

/** The fog of a pixel no surface drew: whether one lies there — the sky's where an atmosphere is shown, else the background's where the fog
 *  shows over it —, and the fog, for the eye at `eye`. */
export const fogOverBareText = `
fn fogsBare()->bool{return (${AIR_SHOWN})||(view.camera.w!=0.0&&fogsBackground());}
fn fogOverBare(pixel:vec4f,eye:vec3f)->vec4f{
 // The ray of the pixel: from the eye, or, in an orthographic view, parallel to the others, as the
 // sky lies under it (airRay).
 var dir=normalize(worldAt(pixel.xy,0.5)-eye);
 if(view.camera.w==0.0){dir=normalize(worldAt(pixel.xy,0.5)-worldAt(pixel.xy,1.0));}
 return fogBeyondAt(dir,eye,pixel.xy);
}`

/** The haze up to `P` where it is marched on its own over the fog (`opaqueHazeMain`), read in its volume, its light held out there already
 *  where the atmosphere holds it; none elsewhere. */
export const marchedHazeText = `
fn marchedHaze(P:vec3f,eye:vec3f)->vec4f{
 if(!(${AIR_SHOWN})||!opaqueHazeMarched()){return vec4f(0.0,0.0,0.0,1.0);}
 return aerialPerspective(P,eye);
}`

/** The fog of a pixel: the light it scatters toward the eye and, in the alpha, the transmittance of the
 *  way; a pixel the fog leaves is discarded. */
export const fogOverText = `${fogOverBareText}
// Whether nothing was drawn on the pixel: no surface, nor the thin water shaded since (\`view.reflection.z\`), which leaves its depth alone.
fn fogBare(flag:u32,coord:vec2i)->bool{return flag==0u&&(view.reflection.z==${wgslF32(WATER_LAID.none)}||textureLoad(depth,coord,0)<=0.0);}
fn fogOverPixel(pixel:vec4f)->vec4f{
 let coord=vec2i(pixel.xy);
 let surfaceFlag=textureLoad(words,coord,${SURFACE_WORDS.flags},0).r;let flag=surfaceFlag&${SURFACE_MODEL_MASK}u;
 let eye=view.display.yzw;
 var over=vec4f(0.0,0.0,0.0,1.0);
 if(fogBare(flag,coord)){
  // The raw output of a diagnostic view leaves a pixel no surface drew empty.
  if(view.viewport.z!=0.0||!fogsBare()){discard;}
  over=fogOverBare(pixel,eye);
 }else{
  if(flag==${AS_IS_FLAG}u||(surfaceFlag&${FOG_FREE_SURFACE_FLAG}u)!=0u){discard;}
  // A view of one lighting term shows it unfogged.
  if(view.views.x!=0.0&&(flag==0u||pixelTileClass(surfaceFlag)!=0u)){discard;}
  over=fogOpaque(worldAt(pixel.xy,textureLoad(depth,coord,0)),eye,pixel.xy);
 }
 return over;
}`

const heightFogText = `
@fragment fn ${HEIGHT_FOG_ENTRY}(@builtin(position) pixel:vec4f)->@location(0) vec4f{
 let over=fogOverPixel(pixel);
 return vec4f(preExposed(over.rgb),1.0-over.a);
}`

/** The loading mist: its opacity over the point `P` and the fog `over`, unexposed, with a mist of the opacity `m` over it, exposed. */
export const loadingMistOverText = `
fn loadingMistAt(P:vec3f)->f32{
 let m=directLights.fogView[${FOG_VIEW_SLOT.mist}];
 return m.z*clamp((length(P-view.display.yzw)-m.x)/max(m.y-m.x,1e-3),0.0,1.0);
}
fn loadingMistOver(over:vec4f,m:f32)->vec4f{
 let sky=preExposed(directLights.atmosphereView[${VIEW_SLOT.haze}].xyz);
 let colour=select(directLights.fogView[${FOG_VIEW_SLOT.mistColour}].rgb,sky,${AIR_SHOWN});
 return vec4f(colour*m+preExposed(over.rgb)*(1.0-m),over.a*(1.0-m));
}`

/**
 * The fog pass while the world loads (`../../frame/render/loadingMist.ts`): the fog of a pixel, and
 * over it the loading mist, which hides a surface the more the farther it lies past the mist's start
 * (`FOG_VIEW_SLOT.mist`), up to the mist's opacity, in the sky's mean colour where an atmosphere is
 * shown, else in the view's background (`FOG_VIEW_SLOT.mistColour`). A pixel no surface drew keeps
 * its fog alone. Its own program: the one bound once the world has loaded reads nothing of it.
 */
const loadingMistText = `${loadingMistOverText}
@fragment fn ${HEIGHT_FOG_ENTRY}(@builtin(position) pixel:vec4f)->@location(0) vec4f{
 let over=fogOverPixel(pixel);
 let coord=vec2i(pixel.xy);
 let flag=textureLoad(words,coord,${SURFACE_WORDS.flags},0).r&${SURFACE_MODEL_MASK}u;
 var m=0.0;
 if(!fogBare(flag,coord)){m=loadingMistAt(worldAt(pixel.xy,textureLoad(depth,coord,0)));}
 let laid=loadingMistOver(over,m);
 return vec4f(laid.rgb,1.0-laid.a);
}`

/** The fog pass's program. */
export const heightFogWgsl = (fogSphere: boolean, mist = false) =>
  wgslBlock(
    `heightFogWgsl(${fogSphere},${mist})`,
    [...fogOverModules(fogSphere), FULLSCREEN_VERTEX],
    `${fogOverText}${mist ? loadingMistText : heightFogText}`,
  )
