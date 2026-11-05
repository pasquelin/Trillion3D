import { FULLSCREEN_VERTEX } from '../../../gpu/shader/fullscreenTriangle.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslStruct } from '../../../../../math/src/wgsl/decl.ts'
import { SELECTION_SHOWN_ABOVE } from '../../../visibility/passes/selectionMaskWgsl.ts'

/** Bytes of one outline's uniform, the `Outline` struct: its colour, the selection mask's corner on
 *  the display and its size, the line's width and the reach of its scans, in display pixels. */
export const OUTLINE_UNIFORM_BYTES = 48

const OUTLINE_STRUCT = wgslStruct(
  'Outline',
  [],
  `struct Outline{color:vec4f,origin:vec2i,extent:vec2i,width:f32,reach:i32,}`,
)

/**
 * The outline's programs (`../webgpuOutline.ts`), a separable exact distance to the selection in two
 * passes at the display's size:
 * - `across` reads, for each pixel, the selection's mask along its row out to the line's reach —
 *   the chosen roots drawn again at the display's size with no jitter, whole, and where the scene
 *   shows them (`../../../visibility/passes/selectionMask.ts`), so the edge is the same in every
 *   image —, and writes how far the nearest covered pixel lies and whether the scene shows it
 *   (`OUTLINE_FORMAT`), nearest first, so a pixel on or beside the selection stops at once; past the
 *   mask's rectangle nothing is covered;
 * - `over` takes, down its column, the nearest of those, `√(dx² + dy²)`, and lays the colour over
 *   the display image where it is within the line's width, its last pixel weighed by the share it
 *   covers: a pixel of the selection itself is left as it is, so only the silhouette's outside is
 *   lined — the whole silhouette, as Unreal's editor lines its selection: where the scene hides the
 *   nearest selected pixel, the line is its occluded border, fainter.
 * `overPresent` writes the canvas the composition presented to as well.
 */
export const OUTLINE_WGSL = wgslProgram(
  `
@group(0) @binding(0) var mask:texture_2d<f32>;
@group(0) @binding(1) var<uniform> outline:Outline;
@group(1) @binding(0) var near:texture_2d<f32>;
// The mask at a display pixel: whether the selection covers it, and whether the scene shows it there
// (\`SELECTION_HIDDEN\`, shown past \`SELECTION_SHOWN_ABOVE\`); past the mask's rectangle, nothing.
fn maskAt(pixel:vec2i)->vec2f{
 let texel=pixel-outline.origin;
 if(any(texel<vec2i(0))||any(texel>=outline.extent)){return vec2f(0.0);}
 let held=textureLoad(mask,texel,0).r;
 return vec2f(select(0.0,1.0,held>0.0),select(0.0,1.0,held>${SELECTION_SHOWN_ABOVE}));
}
@fragment fn across(@builtin(position) pixel:vec4f)->@location(0) vec4f{
 let at=vec2i(pixel.xy);
 var k=0;var shown=0.0;
 loop{
  if(k>outline.reach){break;}
  let right=maskAt(at+vec2i(k,0));let left=maskAt(at-vec2i(k,0));
  if(right.r>0.0||left.r>0.0){shown=max(right.g*right.r,left.g*left.r);break;}
  k++;
 }
 return vec4f(f32(k)/255.0,shown,0.0,0.0);
}
// How far across the selection lies from a pixel of the scan, and whether the scene shows it there.
fn acrossAt(pixel:vec2i)->vec2f{
 let held=textureLoad(near,pixel,0);
 return vec2f(round(held.r*255.0),held.g);
}
fn lineAt(pixel:vec4f)->vec4f{
 let at=vec2i(pixel.xy);
 if(acrossAt(at).x==0.0){return vec4f(0.0);}
 let rows=i32(textureDimensions(near).y);
 var nearest=f32(1e9);var shown=0.0;
 for(var dy=-outline.reach;dy<=outline.reach;dy++){
  let y=at.y+dy;
  if(y<0||y>=rows){continue;}
  let held=acrossAt(vec2i(at.x,y));
  if(held.x<=f32(outline.reach)){
   let d=held.x*held.x+f32(dy*dy);
   if(d<nearest){nearest=d;shown=held.y;}else if(d==nearest){shown=max(shown,held.y);}
  }
 }
 // Where the scene hides the selection, Unreal's occluded border: a diagonal pattern at half the
 // display's resolution, 0.2 and 0.68 of the line (\`PostProcessSelectionOutline.usf\`).
 let pattern=f32(((u32(at.x)>>1u)+(u32(at.y)>>1u))%2u)*0.6;
 let seen=mix(mix(0.2,1.0,pattern),1.0,shown);
 let share=clamp(outline.width+1.0-sqrt(nearest),0.0,1.0)*outline.color.a*seen;
 return vec4f(outline.color.rgb*share,share);
}
@fragment fn over(@builtin(position) pixel:vec4f)->@location(0) vec4f{
 let line=lineAt(pixel);
 if(line.a<=0.0){discard;}
 return line;
}
struct Shown{@location(0) display:vec4f,@location(1) canvas:vec4f,}
@fragment fn overPresent(@builtin(position) pixel:vec4f)->Shown{
 let line=lineAt(pixel);
 if(line.a<=0.0){discard;}
 return Shown(line,line);
}`,
  [OUTLINE_STRUCT, FULLSCREEN_VERTEX],
)
