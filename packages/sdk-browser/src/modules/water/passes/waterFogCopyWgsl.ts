import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { DEPTH_ROW_WGSL } from '../../../camera/depthRow.ts'
import { FULLSCREEN_VERTEX } from '../../../gpu/shader/fullscreenTriangle.ts'
import {
  fogOverBareText,
  fogOverModules,
  loadingMistOverText,
  marchedHazeText,
} from '../../../lighting/fog/fogPassWgsl.ts'
import { FOG_SCATTER_AMOUNT_WGSL } from '../../../lighting/fog/scatterShareWgsl.ts'
import { FOG_FREE_SURFACE_FLAG } from '../../../materials/surface/surfaceModel.ts'
import { AS_IS_FLAG, SURFACE_MODEL_MASK } from '../../../materials/surface/surfaceModelWord.ts'
import { SURFACE_WORDS } from '../../../materials/surface/surfaceOutputs.ts'
import { WATER_PARAMS_WGSL } from '../waterLayout.ts'
import { waterTileVertexWgsl } from '../waterTileVertexWgsl.ts'

/** The group 1 of the fog laid on the scene's copy: the water's uniform, the tiles' list, the copy's linear depth, the water's depth and the
 *  tiles' mask.
 *  The group 0 is the fog pass's own. */
export const WATER_FOG_COPY_BINDINGS = {
  params: 0,
  tiles: 1,
  linear: 2,
  water: 3,
  mask: 4,
} as const
const B = WATER_FOG_COPY_BINDINGS

/** The entry of the listed tiles the fog is drawn over. */
export const WATER_SKY_TILE_ENTRY = 'waterSkyTileVertex'
/** The entry of the fog laid on the scene's copy. */
export const WATER_FOG_COPY_ENTRY = 'fsWaterFogCopy'

/**
 * THE FOG BEHIND THE WATER, laid on the copy of the scene the water refracts, in the pass that made it (`encodeColourCopy`), before the
 * image lays its fog over the water: a pixel of the copy is a block of the view's, read at the block's last pixel.
 *
 * - Where no surface lies behind the water (`skyBehindWater`), the image shows the sky under the fog without end. The fog up to the water
 *   comes after, over all the pixel shows: the copy takes the fog without end less that one, so that the two make the first. The light taken
 *   may be negative: the haze up to the water, which the sky already holds, is taken out of it. With the fog in textures of its own
 *   (`water.fogs.x` 2) the copy takes the share of the sky that is left alone: those textures take the light (`fogSeparateMain`).
 * - Where a surface lies there, the fog along the way from the eye to it, at the depth the copy holds, where the setting asks it
 *   (`water.fogs.y`, `thinWaterUnderwaterFogWhenCameraIsAboveWater`).
 *
 * Where the scene is not copied (`water.filters.w`, `WaterFrame.tiled`), the fog of the sky is laid on the lit image itself, read as the copy
 * is, and taken back where no water covers it (`encodeSkyFog`); never that of the surfaces, which the water may read beyond its tiles.
 *
 * A pixel shown as it is and one that opts out of the fog are left.
 */
const fogCopyText = `
@group(1) @binding(${B.params}) var<uniform> water:WaterParams;
@group(1) @binding(${B.linear}) var sceneLinear:texture_2d<f32>;
@group(1) @binding(${B.water}) var waterDepth:texture_depth_2d;
@group(1) @binding(${B.mask}) var<storage,read> tileMask:array<u32>;
// A listed tile, or no area where each of its pixels has a surface behind the water and none of those takes a fog: each would be left.
@vertex fn ${WATER_SKY_TILE_ENTRY}(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->@builtin(position) vec4f{
 let packed=waterTiles[i];
 let at=(packed>>16u)*water.tiles.x+(packed&0xffffu);
 let sky=(tileMask[arrayLength(&tileMask)/2u+(at>>5u)]>>(at&31u))&1u;
 if(sky==0u&&water.fogs.y==0.0){return vec4f(0.0,0.0,0.0,1.0);}
 return waterTileCorner(packed,v);
}
fn skyBehindWater(full:vec2f,flag:u32,eye:vec3f)->vec4f{
 let clear=vec4f(0.0,0.0,0.0,1.0);
 var whole=clear;
 if(flag!=0u){whole=fogOpaque(worldAt(full,0.0),eye,full);}
 else if(fogsBare()){whole=fogOverBare(vec4f(full,0.0,1.0),eye);}
 let depth=textureLoad(waterDepth,vec2i(full),0);
 let P=worldAt(full,max(depth,1e-9));
 // A view of one lighting term shows the water unfogged.
 let laid=depth>0.0&&(view.views.x==0.0||flag!=0u);
 let near=select(clear,fogOpaque(P,eye,full),laid);
 let haze=select(clear,marchedHaze(P,eye),laid);
 if(water.fogs.x>1.0){
  // The haze is laid over the image before the textures: over the sky, under their fog.
  let through=max(haze.a,1e-4);
  return vec4f(-preExposed(haze.rgb)/through,1.0-fogSkyLeft(whole.a,near.a,water.fogs.zw)/through);
 }
 let fogUp=vec4f(preExposed(near.rgb),near.a);
 let misted=select(fogUp,loadingMistOver(near,loadingMistAt(P)),laid);
 let front=vec4f(preExposed(haze.rgb)+misted.rgb*haze.a,misted.a*haze.a);
 let through=max(front.a,1e-4);
 return vec4f((preExposed(whole.rgb)-front.rgb)/through,1.0-whole.a/through);
}
@fragment fn ${WATER_FOG_COPY_ENTRY}(@builtin(position) pixel:vec4f)->@location(0) vec4f{
 let coord=vec2i(pixel.xy);
 let linear=textureLoad(sceneLinear,coord,0).r;
 // The scene's own depth where no copy of it is made: 0 where no surface is.
 let bare=select(linear>=1e29,linear<=0.0,water.filters.w!=0u);
 if(select(water.fogs.y,water.fogs.x,bare)==0.0||view.viewport.z!=0.0){discard;}
 let factor=ceil(f32(textureDimensions(words).x)/f32(textureDimensions(sceneLinear).x));
 let full=min((pixel.xy+0.5)*factor,view.viewport.xy)-0.5;
 let surfaceFlag=textureLoad(words,vec2i(full),${SURFACE_WORDS.flags},0).r;let flag=surfaceFlag&${SURFACE_MODEL_MASK}u;
 if(flag==${AS_IS_FLAG}u||(surfaceFlag&${FOG_FREE_SURFACE_FLAG}u)!=0u||(flag==0u&&!bare)){discard;}
 let eye=view.display.yzw;
 if(bare){return skyBehindWater(full,flag,eye);}
 let a=worldAt(full,1.0);
 let b=worldAt(full,0.5);
 let row=depthRow(view.viewProjection);
 let clipA=dot(row,vec4f(a,1.0));
 let slope=dot(row.xyz,b-a);
 let over=fogOpaque(a+(b-a)*((linear-clipA)/select(slope,1e-12,abs(slope)<1e-12)),eye,full);
 return vec4f(preExposed(over.rgb),1.0-over.a);
}`

/** The program of the fog laid on the scene's copy, over the whole copy (`fullscreen`) or the listed tiles (`waterSkyTileVertex`). */
export const waterFogCopyShader = (fogSphere: boolean) =>
  wgslModule(
    wgslBlock(
      `waterFogCopyWgsl(${fogSphere})`,
      [
        ...fogOverModules(fogSphere),
        DEPTH_ROW_WGSL,
        WATER_PARAMS_WGSL,
        FOG_SCATTER_AMOUNT_WGSL,
        waterTileVertexWgsl(1, B.tiles),
      ],
      `${fogOverBareText}${loadingMistOverText}${marchedHazeText}${fogCopyText}`,
    ),
    FULLSCREEN_VERTEX,
  )
