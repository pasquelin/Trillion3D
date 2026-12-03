/**
 * THE SHADOW MAPS' PAGE MARKING FROM THE SAMPLES (setting `sampledLightsPagedShadowMarkPages`): where a sample's light is shadowed by the paged shadow maps, the page of
 * that light's map the sample's surface falls in is marked, and no other: the lights the sample draw left out mark nothing. One thread a sample of the samples'
 * texture. It marks as the pixel pass does (`pagedShadowPixelPageMarkingWgsl`): the same page functions, imported (`pagedShadowPageMarkingBlock`), the local light's map by its
 * cube face and mip level, a sun's by every clipmap of the view. With the setting off, the pixel pass marks every page its cell's lights might need.
 * Group 0 is the shadow maps' tables (`PAGED_SHADOW_PIXELS_SPECS`); group 1 holds the depth, the view, the lights, the lights' map ids, the marking's
 * parameters, the sampled lighting's uniform and the samples.
 */
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { PAGED_SHADOW_HANDLE_WGSL } from '../shadows/pagedShadow/pageTableWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
  pagedShadowViewDepthOfDeviceZ,
} from '../shadows/pagedShadow/projection/projectionDataWgsl.ts'
import {
  NO_MIN_LEVEL,
  PAGED_SHADOW_MARKING_PARAMS_WGSL,
  PAGED_SHADOW_PIXELS_SPECS,
  pagedShadowPageMarkingBlock,
} from '../shadows/pagedShadow/markingWgsl.ts'
import { pagedShadowBindingsWgsl } from '../shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../shadows/pagedShadow/layout.ts'
import { VIEW_WGSL, WORLD_AT_WGSL } from '../deferred/worldAtWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../direct/lightWgsl.ts'
import { SAMPLED_BINDINGS } from './bindings.ts'
import { SAMPLED_GROUP } from './layout.ts'
import { lightSampleIndex, lightSampleWeight, NO_LIGHT_INDEX } from './lightSamplerWgsl.ts'
import { sampledParamsWgsl } from './paramsWgsl.ts'
import { jitterWgsl } from './jitterWgsl.ts'

/** Group 1 of the marking, by name. */
export const PAGED_SHADOW_SAMPLE_MARKING_BINDING = {
  depth: 0,
  view: 3,
  directLights: 4,
  lightIds: 6,
  sunIds: 7,
  marking: 8,
  samples: SAMPLED_BINDINGS.samples,
} as const

export const PAGED_SHADOW_SAMPLE_MARKING_ENTRY = 'pagedShadowMarkSamples'

const G = PAGED_SHADOW_SAMPLE_MARKING_BINDING
const PARAMS_GROUP_1 = sampledParamsWgsl(1)

export const pagedShadowSampleMarkingWgsl = (layout: PagedShadowLayout, throttled = false) =>
  wgslProgram(
    `
@group(1) @binding(${G.depth}) var depth:texture_depth_2d;
@group(1) @binding(${G.view}) var<uniform> view:View;
@group(1) @binding(${G.directLights}) var<storage,read> directLights:DirectLights;
@group(1) @binding(${G.lightIds}) var<storage,read> pagedShadowLightIds:array<i32>;
@group(1) @binding(${G.sunIds}) var<storage,read> pagedShadowDirectionalLightIds:array<u32>;
@group(1) @binding(${G.marking}) var<uniform> pagedShadowMarking:PagedShadowMarkingParams;
@group(1) @binding(${G.samples}) var samples:texture_2d<u32>;
@compute @workgroup_size(${SAMPLED_GROUP},${SAMPLED_GROUP},1)
fn ${PAGED_SHADOW_SAMPLE_MARKING_ENTRY}(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) groupIndex:u32){
 if(any(id.xy>=params.sampleView)){return;}
 let word=textureLoad(samples,vec2i(id.xy),0).r;
 let index=lightSampleIndex(word);
 if(index==${NO_LIGHT_INDEX}u||lightSampleWeight(word)<=0.0){return;}
 let down=id.xy/params.samples;
 let screen=min(down*params.factor+downsampleJitter(down),vec2u(view.viewport.xy)-vec2u(1u));
 let deviceZ=textureLoad(depth,vec2i(screen),0);
 let sceneDepth=pagedShadowViewDepthOfDeviceZ(deviceZ,pagedShadowMarking.depthFromDeviceZ);
 let world=worldAt(vec2f(screen)+0.5,deviceZ);
 let shifted=(world+pagedShadowMarking.originShiftHigh)+pagedShadowMarking.originShiftLow;
 let marginSide=vec2f(select(-1.0,1.0,(groupIndex&1u)!=0u),select(-1.0,1.0,(groupIndex&2u)!=0u));
 let extraBias=pagedShadowDofResolutionBias(sceneDepth);
 let light=directLights.items[index];
 if(isSun(light)){
  let hasMargin=pagedShadowMarking.pageDilation.x>0.0;
  let marginOffset=pagedShadowMarking.pageDilation.x*marginSide;
  for(var m=0u;m<pagedShadowMarking.sunMapCount;m++){
   pagedShadowMarkPageDirectional(pagedShadowHandleFromId(pagedShadowDirectionalLightIds[m]),shifted,hasMargin,marginOffset,extraBias,${NO_MIN_LEVEL});
  }
  return;
 }
 let handle=pagedShadowHandleFromId(bitcast<u32>(pagedShadowLightIds[index]));
 if(!pagedShadowHandleIsValid(handle)){return;}
 let lightPosition=(light.positionRange.xyz+pagedShadowMarking.originShiftHigh)+pagedShadowMarking.originShiftLow;
 let hasMargin=pagedShadowMarking.pageDilation.y>0.0;
 pagedShadowMarkPageLocal(lightPosition,!isSpot(light),handle,shifted,sceneDepth,hasMargin,pagedShadowMarking.pageDilation.y*marginSide,extraBias);
}`,
    [
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_MARKING_PARAMS_WGSL,
      VIEW_WGSL,
      pagedShadowBindingsWgsl(0, PAGED_SHADOW_PIXELS_SPECS, layout),
      DIRECT_LIGHT_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      pagedShadowViewDepthOfDeviceZ,
      pagedShadowPageMarkingBlock(throttled, layout.prefilteredDistant),
      WORLD_AT_WGSL,
      PARAMS_GROUP_1,
      jitterWgsl(PARAMS_GROUP_1),
      lightSampleIndex,
      lightSampleWeight,
    ],
  )
