import { lightStrengthWgsl } from '../../lighting/direct/lightStrengthWgsl.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { luminance } from '../../../../math/src/wgsl/color.ts'
import { sinFromCosUnclamped } from '../../../../math/src/wgsl/geometry.ts'
import { hgPhase } from '../../../../math/src/wgsl/lighting.ts'
import { FOG_SLOT } from '../../../../sdk-core/src/scene/core/fog.ts'
import { VOLUME_LAMP_WGSL } from '../../lighting/direct/lampSeenWgsl.ts'
import { REACH } from '../../lighting/direct/lightTermsWgsl.ts'
import { FOG_VOLUME_FLAG } from '../../lighting/fog/frame.ts'
import { FOG_TRACED_WORD_BITS } from '../../lighting/fog/layout.ts'
import { FOG_SKY_LIGHT_WGSL } from './skyLightWgsl.ts'
import { FOG_GI_WGSL } from './translucentBounceWgsl.ts'
import { ML_SHADE_WGSL } from '../../lighting/lightSampling/volumeWgsl.ts'

/**
 * THE LIGHT A CELL OF THE VOLUME SCATTERS TOWARD THE EYE: what each light gives it at a point, by
 * the phase function — how the medium scatters toward the eye the light that goes through it.
 * The program declares the light buffer (`directLights`), the light lists (`tileLights`), the frame
 * (`frame`) and a shadow read (`shadowFactor`, `../../lighting/direct/shadowWgsl.ts`), and lists the light
 * structures (`directLightWgsl`), `cellSlice` / `listedLight` (`TILE_SLICE_WGSL`) and `fogSkyVisibility` (`skyVisibilityWgsl.ts`).
 *
 * The phase function is Henyey and Greenstein's, of the cosine between the direction toward the
 * light and the direction toward the eye, and of the medium's distribution `g`: 0 equally every way,
 * toward 1 forward, toward −1 back. It sums to 1 over the sphere, so a light of illuminance `E`
 * gives a radiance `E · phase`.
 *
 * Three lights give light, each times its `fogScattering` (`params.z`; a light of none gives
 * nothing). The sun — the one directional light the volume holds, `frame.lighting.x` its rank, the
 * light store's held sun, the one the analytic fog's lobe follows — by its colour, its shadow
 * (where its `shadowsFog` is set) and the phase function; where the medium's light colours are
 * overridden, by the fog's own directional colour times the luminance of the sun's. The sky light,
 * by its harmonics' first three terms in the direction `−g` times the direction to the eye
 * (`skyLightDiffuseSimple`, times the light's colour), times its volumetric scattering intensity
 * (`skyLightScattering`; none where no sky light shines); where
 * the colours are overridden, by the fog's inscattering colour times the ambient harmonic, times
 * the same intensity (none where no sky light is); either times the sample's sky visibility (`fogSkyVisibility`, `skyVisibilityWgsl.ts`: the share of the sky
 * a cone straight up from the sample sees through the world field). Where the frame leaves the sky light to the
 * static term's pass (`staticLight.y`: stationary, casting shadows, a lightmap with a bent normal), this one adds none of it. Where the image made
 * a translucent light volume (`fogGiShown`), its light along the camera vector (`fogGiLight`, `translucentBounceWgsl.ts`) takes the place of the sky
 * light's whole, the sky's visibility and the fog's colours with it. And the local lights of the cell's list of the
 * light grid (`gridCell`): a point, a spot or a lamp with a size by the inverse square of its
 * distance, or along its tube (`lampSeen`), the squared distance a cell's radius (scaled,
 * `frame.tune.w`) longer, so that no cell spikes near the light — a square centimetre at least,
 * `LAMP_BIAS` —, and the window of its range, the cone of a spot; a rectangle by its form factor
 * with no normal (`rectFormOf`), times the colour of its picture where the cell sees it (`fogRectPicture`, `rectSourceAt`) while the setting
 * `volumetricFogRectLightTexture` is on (`FOG_VOLUME_FLAG.rectTexture`). A local light whose `shadowsFog` is set and that holds a shadow
 * slot is shadowed by one sample of its map at the cell's point, as the sun is, while the setting
 * `volumetricFogLocalShadows` is on (`FOG_VOLUME_FLAG.localShadows`, which also lets a ray traced shadow darken it); where the light is one the volume holds a ray traced shadow of (`volumetricFogInjectRaytracedLights`, `fogTracedHeld`),
 * the cell's bit of it (`fogTracedSeen`, whatever the light's rank) replaces that sample for a local light and multiplies the sun's other shadows. The edge of a spot's
 * cone and of a rectangle's plane fade over a number of cells (`frame.blend.z`, none by default), so
 * that they flicker less. An orthographic view's rays are parallel: the eye's direction is the
 * view's own, its distance the one along the forward.
 *
 * With `sampled` (`sampledLightsVolume`), the local lights and, where the setting says, the sun are lit by the samples the sampled lighting drew in its own froxel grid
 * (`lightSampling/volumeWgsl.ts`): their light is read there (`mlVolumeLight`, shaded for the cell's sample) in place of the walk of the cell's list.
 */
/** The sun's and a local light's light at a point (`fogSun`, `fogLocal`): with `sampled`, each with a switch for its shadow. */
const fogLightTermsWgsl = (sampled: boolean) =>
  wgslBlock(
    sampled ? 'FOG_LIGHT_TERMS_SAMPLED_WGSL' : 'FOG_LIGHT_TERMS_WGSL',
    [
      luminance,
      hgPhase,
      VOLUME_LAMP_WGSL,
      lightStrengthWgsl('frame.exposure.w'),
      sinFromCosUnclamped,
    ],
    `
// The cell being lit, set by fogLightAt: the traced volume is read at it.
var<private> fogLitCell:vec3u;
// Whether the light of rank 'rank' has its shadow in the volume by a ray traced from the cell (the lights the buffer names, within the words the frame holds).
fn fogTracedHeld(rank:u32)->bool{
 let word=rank/${FOG_TRACED_WORD_BITS}u;
 return word<frame.traced.x&&((fogTracedHeldWords[word]>>(rank%${FOG_TRACED_WORD_BITS}u))&1u)!=0u;
}
// 1 unless the ray from the cell's first sample was stopped by the scene before it reached the light of rank 'rank' (the traced volume holds a bit where it was).
fn fogTracedSeen(rank:u32)->f32{
 let word=rank/${FOG_TRACED_WORD_BITS}u;
 let at=vec3i(i32(fogLitCell.x),i32(fogLitCell.y),i32(fogLitCell.z+word*u32(frame.texture.z)));
 return f32(1u-((textureLoad(fogTracedIn,at).x>>(rank%${FOG_TRACED_WORD_BITS}u))&1u));
}
/** The sun's light at \`P\`: its colour, its shadow, the phase function. */
fn fogSun(P:vec3f,toEye:vec3f${sampled ? ',shadowed:bool' : ''})->vec3f{
 if(frame.lighting.x<0.0){return vec3f(0.0);}
 let light=directLights.items[u32(frame.lighting.x)];
 var colour=light.colorIntensity.rgb*(lightStrength(light)*light.params.z)*fogSunFunctionOf(light,P);
 let fogLobe=directLights.fog[${FOG_SLOT.lobe}].rgb*directLights.fog[${FOG_SLOT.sun}].w;
 if((u32(frame.medium.w)&${FOG_VOLUME_FLAG.fogColors}u)!=0u&&directLights.fog[${FOG_SLOT.cubemap}].w<0.5&&dot(directLights.fog[${FOG_SLOT.sun}].xyz,directLights.fog[${FOG_SLOT.sun}].xyz)>0.0){
  colour=fogLobe*luminance(colour);
 }
 var shade=1.0;
 if(${sampled ? 'shadowed&&' : ''}shadowsFog(light)){
  shade=shadowFactor(i32(light.params.y),light,P,vec3f(0.0),true);
  shade*=cloudShadowOnSurface(u32(frame.lighting.x),P);
  if(fogTracedHeld(u32(frame.lighting.x))){shade*=fogTracedSeen(u32(frame.lighting.x));}
 }${sampled ? '\n // The samples decide the shadow; the clouds above the point still shade the sun.\n else if(!shadowed){shade=cloudShadowOnSurface(u32(frame.lighting.x),P);}' : ''}
 if(shade<=0.0){return vec3f(0.0);}
 return colour*(shade*hgPhase(frame.medium.x,dot(-light.directionCone.xyz,toEye)));
}
/** How much of a spot's light a point keeps near the edge of its cone, over \`fade\` metres: the distance
 *  of the point inside the cone, over the fade; none for a cone as wide as a half space. */
fn fogSpotFade(light:DirectLight,P:vec3f,fade:f32)->f32{
 let cosine=light.directionCone.w;
 if(cosine<=0.0){return 1.0;}
 let offset=P-light.positionRange.xyz;
 let along=dot(light.directionCone.xyz,offset);
 let across=length(offset-light.directionCone.xyz*along);
 return saturate((along*sinFromCosUnclamped(cosine)/cosine-across)/fade);
}
/** The colour of a rectangle's picture where the point sees it, white for a rectangle with none: read along the mean direction of the
 *  rectangle's light (the direction of its form factor with no normal, \`rectIrradianceOf\`) and by the solid angle it covers. */
fn fogRectPicture(light:DirectLight,P:vec3f)->vec3f{
 let r=rectView(light,P);
 let toward=rectIrradianceOf(r,vec3f(0.0)).xyz;
 if(dot(toward,toward)<=0.0){return vec3f(1.0);}
 return rectColour(r,toward);
}
/** One local light's light at \`P\`, \`biasSquared\` the squared distance its inverse square is taken
 *  at longer than the real one, in the way of the cell's size, \`fade\` the distance over which the edge
 *  of its cone or of its plane fades (0 none): its colour times its share, its attenuation as a medium
 *  sees it (\`volumeLamp\`), faded at the cone's edge or in front of the plane, its shadow where it
 *  shadows the fog, and the phase function. */
fn fogLocal(rank:u32,P:vec3f,toEye:vec3f,biasSquared:f32,fade:f32${sampled ? ',shadowed:bool' : ''})->vec3f{
${REACH('vec3f(0.0)')}
 if(isSun(light)||light.params.z<=0.0){return vec3f(0.0);}
 var seen=volumeLamp(light,P,biasSquared);
 if(fade>0.0){
  if(isRect(light)){seen.w*=saturate(dot(P-light.positionRange.xyz,light.directionCone.xyz)/fade);}
  else if(isSpot(light)){seen.w*=fogSpotFade(light,P,fade);}
 }
 if(seen.w>0.0&&${sampled ? 'shadowed&&' : ''}shadowsFog(light)&&(u32(frame.medium.w)&${FOG_VOLUME_FLAG.localShadows}u)!=0u){
  if(fogTracedHeld(rank)){seen.w*=fogTracedSeen(rank);}
  else{seen.w*=shadowFactor(i32(light.params.y),light,P,vec3f(0.0),true);}
 }
 var colour=light.colorIntensity.rgb*lightPatternFogLocalOf(light,P);
 if(seen.w>0.0&&isRect(light)&&(u32(frame.medium.w)&${FOG_VOLUME_FLAG.rectTexture}u)!=0u){colour*=fogRectPicture(light,P);}
 return colour*(lightStrength(light)*light.params.z)*(seen.w*hgPhase(frame.medium.x,dot(seen.xyz,toEye)));
}`,
  )

export const fogLightsWgsl = (sampled: boolean) =>
  wgslBlock(
    sampled ? 'FOG_LIGHTS_SAMPLED_WGSL' : 'FOG_LIGHTS_WGSL',
    [
      fogLightTermsWgsl(sampled),
      FOG_SKY_LIGHT_WGSL,
      FOG_GI_WGSL,
      ...(sampled ? [ML_SHADE_WGSL] : []),
    ],
    `
/** The light of every light at the sample of a cell at \`offset\` within it: the sun, the sky light and
 *  the local lights of the cell's list, each taken at the distance its inverse square is read at
 *  (\`fogLocal\`), the cell's radius scaled, where the list holds one. */
fn fogLightAt(cell:vec3u,offset:vec3f)->vec3f{
 let P=fogCellPoint(cell,offset).xyz;
 fogLitCell=cell;
 let toEyeFull=frame.eye.xyz-P;
 var span=max(sqrt(dot(toEyeFull,toEyeFull)),1e-6);
 var toEye=toEyeFull/span;
 if(fogOrtho()){
  // Parallel rays: the eye's direction is the view's own, its distance the one along the forward.
  span=max(span*span/max(dot(-toEyeFull,frame.forward.xyz),1e-6),1e-6);
  toEye=-frame.forward.xyz;
 }
 var light=${sampled ? 'select(fogSun(P,toEye,true),vec3f(0.0),mlp.flags2.x!=0u)' : 'fogSun(P,toEye)'};
 if(fogGiShown()){light+=fogGiLight(P,toEye);}
 else if(frame.staticLight.y<=0.0){
  let sky=fogSky(toEye,span);
  if(any(sky>vec3f(0.0))){light+=sky*fogSkyVisibility(P);}
 }
 let clip=frame.viewProj*vec4f(P,1.0);
 let slice=cellSlice(gridCell((vec2f(cell.xy)+0.5)*frame.grid.w,clip.z/clip.w,vec2u(frame.lighting.yz)));
 if(slice.y>0u){
  let radius=max(length(P-fogCellPoint(cell+vec3u(1u),offset).xyz)*frame.tune.w,sqrt(LAMP_BIAS));
  let biasSquared=radius*radius;
  // The edge fade is a number of cells of the flat grid: the distance to the cell's far corner on its slice.
  let fade=select(0.0,length(P-fogCellPoint(cell+vec3u(1u,1u,0u),offset).xyz)*frame.blend.z,frame.blend.z>0.0);
${
  sampled
    ? `  light+=mlVolumeLight(cell,P,toEye,biasSquared,fade);
  // The simple lights the sampled lighting leaves to the classic pass scatter as the cell's list gives them.
  for(var index=firstSimpleIndex(slice);index<slice.y;index++){
   let rank=listedLight(slice,index);
   if(!listedDrawn(slice,rank)||sampledTakes(rank)){continue;}
   light+=fogLocal(rank,P,toEye,biasSquared,fade,true);
  }`
    : `  for(var index=0u;index<slice.y;index++){
   let rank=listedLight(slice,index);
   if(!listedDrawn(slice,rank)){continue;}
   light+=fogLocal(rank,P,toEye,biasSquared,fade);
  }`
}
 }
 return light;
}`,
  )

export const FOG_LIGHTS_WGSL = fogLightsWgsl(false)
