/** The side of the pass's workgroup, in render texels. */
export const HOLD_TILE = 8
/** @internal The tile and the texel read around it on each side. */
export const SPAN = HOLD_TILE + 2
/** The most what the layers do to the scene may change over the texels around one whose bed is moved: a share of the brightest of
 *  them, a pre-exposed image's white at the most, for the light they add; a share of the most they let through; and of the whole display
 *  for the display layers. Half a texel of it is some one level of 255 at the most. */
const STEADY = 0.01
/** @internal The most a veil that thickens evenly may change from a texel to where its history lies, as shares of the same. */
export const VEILED = 0.03

/** What the layers do over some texels, on the mean or one by one, and whether they do it alike (`layersPart`): a part of the text of the
 *  pass that holds the bed's texels (`placeHoldWgsl.ts`), whose bindings and texels read it names. */
export const OVER_TEXT = `struct Over{most:f32,lit:vec3f,dim:vec3f,clear:vec3f,veiled:vec3f,tintMost:vec3f,tintLeast:vec3f,addedMost:vec3f,addedLeast:vec3f}
fn overOne(i:u32)->Over{return Over(bright[i],light[i],light[i],through[i],through[i],tint[i],tint[i],added[i],added[i]);}
fn overBoth(a:Over,b:Over)->Over{
 return Over(max(a.most,b.most),max(a.lit,b.lit),min(a.dim,b.dim),max(a.clear,b.clear),min(a.veiled,b.veiled),max(a.tintMost,b.tintMost),min(a.tintLeast,b.tintLeast),max(a.addedMost,b.addedMost),min(a.addedLeast,b.addedLeast));
}
fn layersPartBy(o:Over,much:f32)->bool{
 if(filtersOver()&&any(max(o.tintMost-o.tintLeast,o.addedMost-o.addedLeast)>vec3f(much))){return true;}
 return layersOver()&&(any(o.lit-o.dim>vec3f(much*min(o.most,1.0)))||any(o.clear-o.veiled>much*o.clear));
}
fn layersPart(o:Over)->bool{return layersPartBy(o,${STEADY});}
// The middle of what the layers do over some texels.
fn overMiddle(o:Over)->Over{
 let lit=(o.lit+o.dim)*0.5;let clear=(o.clear+o.veiled)*0.5;let tinted=(o.tintMost+o.tintLeast)*0.5;let more=(o.addedMost+o.addedLeast)*0.5;
 return Over(o.most,lit,lit,clear,clear,tinted,tinted,more,more);
}
// The layers of a target as the four texels about the corner \`corner\` of the image hold them on the mean, at the size they were drawn at.
fn layersAbout(layers:texture_2d<f32>,corner:vec2f,drawn:vec2f)->vec4f{
 let at=clamp(corner*view.render.zw*drawn,vec2f(0.5),drawn-0.5);
 return textureSampleLevel(layers,layersSampler,at/vec2f(textureDimensions(layers)),0.0);
}
// The layers over the four texels about a corner, on the mean, \`most\` the brightness they are held to: those of the tile from \`i\` on.
fn overTile(i:u32,most:f32)->Over{
 let lit=(light[i]+light[i+1u]+light[i+${SPAN}u]+light[i+${SPAN + 1}u])*0.25;
 let clear=(through[i]+through[i+1u]+through[i+${SPAN}u]+through[i+${SPAN + 1}u])*0.25;
 var tinted=vec3f(1.0);var more=vec3f(0.0);
 if(filtersOver()){
  tinted=(tint[i]+tint[i+1u]+tint[i+${SPAN}u]+tint[i+${SPAN + 1}u])*0.25;
  more=(added[i]+added[i+1u]+added[i+${SPAN}u]+added[i+${SPAN + 1}u])*0.25;
 }
 return Over(most,lit,lit,clear,clear,tinted,tinted,more,more);
}
// Those past the tile, read about \`corner\` of the image.
fn overAbout(corner:vec2f,most:f32)->Over{
 var lit=vec3f(0.0);var clear=vec3f(1.0);var tinted=vec3f(1.0);var more=vec3f(0.0);
 if(layersOver()){
  let drawn=select(view.render.xy,view.resurrection.zw,view.resurrection.z>0.0);
  let lay=layersAbout(translucency,corner,drawn);
  lit=lay.rgb;clear=vec3f(lay.a);
  if(textureDimensions(modulation).x>1u){clear*=layersAbout(modulation,corner,drawn).rgb;}
 }
 if(filtersOver()){tinted=layersAbout(filterNow,corner,view.render.xy).rgb;more=layersAbout(addNow,corner,view.render.xy).rgb;}
 return Over(most,lit,lit,clear,clear,tinted,tinted,more,more);
}
`
