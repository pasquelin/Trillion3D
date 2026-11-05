/**
 * THE FILTERED READ OF A LIGHT WITH NO RAY (`VsmProjectionView.traceRays` 0, the trace's
 * `vsmTraceLight`): the shadow three.js draws with its soft filter (`PCFSoftShadowMap`), a
 * deliberate departure from the reference, whose light of no ray takes one unfiltered tap. The
 * 4 by 4 texels around the receiver's point in its map, weighted by a 3 by 3 box drawn bilinearly
 * ((1 − f, 1, 1, f) on each axis, f the point's place between texel centres, over 9): the share
 * moves smoothly with the point, so a map's texel steps, stretched along a grazing light, never
 * show, and nothing in it is random — the same receiver and map give the same share every image.
 *
 * The texels are read as a ray's samples are (`vsmRayTexel`): a sun's level through its coarser
 * levels, a local map at its mip through its coarser mips, the page kept from one texel to the
 * next; a texel past the map's edge reads the edge's (a cube face's seam leaks no light), and a
 * texel of no page lets the light through. Each is compared with the receiver's plane carried to
 * its centre (the plane's depth slope in the map's UV, `vsmDepthGradientUv`; a plane stays a plane
 * under an orthographic or perspective projection) and raised by half the climb of the texel read
 * — a coarser level's wider —: a flat receiver never shadows itself across the window, and an
 * occluder standing on it does. The slope is held to the steepest a sun's plane may
 * climb (`VSM_PCF_STEEPEST`, tan 87°, whatever the texel), measured where the receiver stands: a
 * sun's depth and UV a unit of distance, a local map's at the receiver's distance from its light. The occluder distance
 * is the mean of the blocked texels' depths, weighted as they are.
 */
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { perspectiveDivide } from '../../../../../../math/src/wgsl/projection.ts'
import { NO_INDEX } from '../../../../../../math/src/wgsl/constants.ts'
import { VSM_TRACE_RESULT_WGSL } from './traceCommonWgsl.ts'
import { vsmLocalMipAt, vsmTraceMapWgsl } from './traceMapWgsl.ts'
import { VSM_ORTHO_OCCLUDER_WGSL, vsmTraceRayWgsl } from './traceRayWgsl.ts'
import { vsmLocalReceiverWgsl } from './traceTapWgsl.ts'

/** The sun's and a local light's filtered reads, sampling the pages of `pool`; `visualize` as the ray's (`vsmTraceRayWgsl`). */
export const vsmTraceFilteredWgsl = (pool: WgslDecl, visualize = false) =>
  wgslBlock(
    visualize ? 'vsmTraceFilteredWgsl(visualize)' : 'vsmTraceFilteredWgsl',
    [
      VSM_TRACE_RESULT_WGSL,
      vsmTraceMapWgsl(pool),
      vsmLocalMipAt,
      vsmLocalReceiverWgsl(pool),
      vsmTraceRayWgsl(pool, visualize),
      VSM_ORTHO_OCCLUDER_WGSL,
      perspectiveDivide,
      NO_INDEX,
    ],
    /* wgsl */ `
/** The 4 by 4 window around \`point\` (UV and depth) of map \`h\` read through \`ray\` (its kind, mip and kept page set): the
 *  blocked weight (x), that weight times the stored depths (y), and the weight of the texels of it that are mapped (z), 9 where all are: a texel of no page is no light, and a window that holds less than one texel's weight says little of the shadow. */
fn vsmPcfWindow(ray:ptr<function,VsmRay>,h:VsmHandle,point:vec3f,slope:vec2f)->vec3f{${visualize ? '\n vsmSeen.map=NO_INDEX;' : ''}
 let size=f32(vsmTexelsAtLevel((*ray).mip));
 let position=point.xy*size-0.5;
 let f=fract(position);
 let wx=vec4f(1.0-f.x,1.0,1.0,f.x);
 let wy=vec4f(1.0-f.y,1.0,1.0,f.y);
 // The window's first texel centre and a texel's step, in UV; the centres held inside the map.
 let texel=1.0/size;
 let first=(floor(position)-0.5)*texel;
 let inside=vec2f(0.5*texel);
 // Half a texel of the plane's climb, whichever way it climbs: a texel of a coarser level climbs as many times more.
 let halfClimb=0.5*(abs(slope.x)+abs(slope.y))*texel;
 var r=vec3f(0.0);
 for(var y=0u;y<4u;y++){
  for(var x=0u;x<4u;x++){
   let centre=clamp(first+vec2f(f32(x),f32(y))*texel,inside,1.0-inside);
   let t=vsmRayTexel(ray,h,centre);
   if(!t.valid){continue;}
   r.z+=wx[x]*wy[y];
   let stored=vsmClipmapTexelDepth(t,vsmPoolDepth(t.poolTexel));
   if(stored>point.z+dot(slope,centre-point.xy)+halfClimb*t.span){
    let w=wx[x]*wy[y];
    r.x+=w;
    r.y+=w*stored;
   }
  }
 }
 return r;
}
/** A sun's filtered read: the level that maps its receiver (\`m.handle\`) around \`startInMap\`, the receiver moved along the
 *  light by its screen segment, under the plane of \`normal\`. The page its level was read at (\`m.page\`) is kept for the window. */
fn vsmSunFiltered(m:VsmLightMap,startInMap:vec3f,normal:vec3f)->VsmTraceResult{
 let pd=vsmProjectionOf(m.handle);
 let start=(pd.shiftedToMapUv*vec4f(startInMap,1.0)).xyz;
 // The plane's slope held to \`VSM_PCF_STEEPEST\`: depth per unit along the light over UV per unit across it.
 let uvPerUnit=length(vec3f(pd.shiftedToMapUv[0][0],pd.shiftedToMapUv[1][0],pd.shiftedToMapUv[2][0]));
 let steepest=VSM_PCF_STEEPEST*vsmMapDepthScale(m)/uvPerUnit;
 let slope=clamp(vsmDepthGradientUv(pd,m.pInMap,normal),vec2f(-steepest),vec2f(steepest));
 var ray:VsmRay;
 ray.clipmap=true;
 ray.mip=0u;
 ray.pages.map=NO_INDEX;
 // Keyed as it was read (\`vsmClipmapBasePage\`): on the map's last edge the window's key differs, and reads its page again.
 if(m.level.id==m.handle.id){ray.pages=VsmPageCache(m.handle.id,vsmClipmapBasePage(m.levelPoint.xy),m.page);}
 let w=vsmPcfWindow(&ray,m.handle,start,slope);
 var result=vsmEmptyTrace();
 result.rayCount=1u;
 result.shadowFactor=1.0-w.x/max(w.z,1.0);
 if(w.x>0.0){result.occluderDistance=vsmOrthoOccluderDistance(pd.lightViewToClip,w.y/w.x,start.z);}
 return result;
}
/** A local light's filtered read: its map at the mip the receiver's footprint at \`sceneDepth\` asks (\`vsmLocalMipAt\`; the
 *  finest without one), under the plane of \`normal\` through the receiver, lowered by the ray start \`rayStart\` along the
 *  ray towards the light. None (the empty trace) where no page maps a texel of the window. */
fn vsmLocalFiltered(m:VsmLightMap,rayStart:f32,normal:vec3f,sceneDepth:f32)->VsmTraceResult{
 let pd=vsmProjectionOf(m.handle);
 let uvz=perspectiveDivide(m.mapPoint);
 var mip=pd.finestMip;
 if(sceneDepth>=0.0){mip=vsmLocalMipAt(pd,m.pInMap,sceneDepth,vsmView.viewToClip,vsmView.viewPixels.xy,0.0);}
 // The plane's slope held to \`VSM_PCF_STEEPEST\` at the receiver: the map's depth a unit of distance there
 // (\`vsmDepthPerDistance\`) over its UV a unit across there, half the projection's first term over the clip w.
 let steepest=VSM_PCF_STEEPEST*vsmDepthPerDistance(pd,dot(m.pInMap,m.pInMap))*abs(m.mapPoint.w)/(0.5*abs(pd.lightViewToClip[0][0]));
 let slope=clamp(vsmDepthGradientUv(pd,m.pInMap,normal),vec2f(-steepest),vec2f(steepest));
 let startBias=-max(rayStart,0.0)*pd.lightViewToClip[2][2]/m.mapPoint.w;
 var ray:VsmRay;
 ray.clipmap=false;
 ray.mip=mip;
 ray.pages.map=NO_INDEX;
 let w=vsmPcfWindow(&ray,m.handle,vec3f(uvz.xy,uvz.z+startBias),slope);
 var result=vsmEmptyTrace();
 if(w.z==0.0){return result;}
 result.rayCount=1u;
 result.shadowFactor=1.0-w.x/max(w.z,1.0);
 if(w.x>0.0){result.occluderDistance=vsmLocalOccluderDistance(pd.lightViewToClip,w.y/w.x,uvz.z,length(m.pInMap));}
 return result;
}
`,
  )
