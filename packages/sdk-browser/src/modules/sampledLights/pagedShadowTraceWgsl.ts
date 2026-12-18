/**
 * THE PAGED SHADOW MAPS' TRACE OF THE SAMPLES (setting `sampledLightsShadowMethod` 'pagedShadowMap'): for each sample whose light the maps shadow (a shadow slot
 * of its own, `shadowSliceRecord`), ONE ray traced through the light's map (the receiver trace the translucent surfaces read, `pagedShadowFragmentTraceWgsl`, with `rays` 1 for the
 * local lights: the suns keep the view's count), from the sample's surface pushed along its normal, over the depth pyramid's screen segment. A share of the ray under a
 * half shadows the sample (`visible` false). The sample is complete either way: no later trace takes it. One thread a ray of the third compacted list
 * (`compactWgsl.ts`, `MODE` 2), before the compaction of the screen's trace.
 * The ray is the trace's own (its disk and dither drawn from the blue noise), not the sample's place on the light.
 */
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { DEFERRED_BINDINGS } from '../../lighting/deferred/bindings.ts'
import { COLOURS_BINDING_WGSL } from '../../lighting/deferred/litSurfaceWgsl.ts'
import { LIGHTS_BINDING_WGSL } from '../../lighting/deferred/lightPassWgsl.ts'
import { WORLD_AT_WGSL } from '../../lighting/deferred/worldAtWgsl.ts'
import { THIN_SURFACE_WGSL } from '../../lighting/direct/lightingWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../lighting/direct/lightWgsl.ts'
import { pagedShadowConsumerWgsl } from '../../lighting/direct/pagedShadowConsumerWgsl.ts'
import { SHADOW_SLICE_WGSL } from '../../lighting/direct/shadowSlice.ts'
import { pagedShadowFragmentTraceWgsl } from '../../lighting/direct/shadowTraceWgsl.ts'
import { REFLECTION_CONSTANTS_WGSL } from '../../lighting/reflections/constantsWgsl.ts'
import {
  REFLECTION_GROUP,
  reflectionBindingsWgsl,
  reflectionLightViewWgsl,
} from '../../lighting/rays/view/viewLayout.ts'
import { SURFACE_COLOUR_LAYERS } from '../../materials/surface/surfaceOutputs.ts'
import { PAGED_SHADOW_TRACE_KINDS_BOTH } from '../../lighting/shadows/pagedShadow/trace/traceWgsl.ts'
import { SAMPLED_BINDINGS } from '../../lighting/lightSampling/bindings.ts'
import { COMPACT_THREADS, TRACE_TEXEL_WGSL } from './compactWgsl.ts'
import { lightSampleIndex } from '../../lighting/lightSampling/lightSamplerWgsl.ts'
import { CLOSURE_PICK_WGSL } from './closurePickWgsl.ts'
import { SAMPLED_PARAMS_WGSL } from '../../lighting/lightSampling/paramsWgsl.ts'
import { JITTER_WGSL } from '../../lighting/lightSampling/jitterWgsl.ts'
import { SAMPLE_IO_WGSL } from './screenTraceWgsl.ts'

const D = DEFERRED_BINDINGS

/** Where the kernel binds the maps' data (the lit passes' own numbers) and the blue noise. */
export const PAGED_SHADOW_TRACE_BINDING = {
  pageTable: D.pagedShadowPageTable,
  projectionData: D.pagedShadowProjectionData,
  uniforms: D.pagedShadowUniforms,
  pool: D.pagedShadowPool,
  view: D.pagedShadowView,
  noise: SAMPLED_BINDINGS.blue,
} as const

export const PAGED_SHADOW_TRACE_ENTRY = 'pagedShadowTraceSamplesMain'

/** The rays a local light's trace casts here. */
const PAGED_SHADOW_SAMPLE_RAYS = 1

/** `classic`: the shadows are classic shadow maps (`shadowVirtualEnable` off), read by the classic filter as the translucent surfaces read them. `closures`: the ray leaves the normal of the closure the sample's pixel is lit as. */
export const pagedShadowTraceSamplesWgsl = (classic = false, closures = false) =>
  wgslProgram(
    `
@group(0) @binding(${SAMPLED_BINDINGS.compactData}) var<storage,read> compactData:array<u32>;
@group(0) @binding(${SAMPLED_BINDINGS.compactCount}) var<storage,read> compactCount:array<u32>;
@compute @workgroup_size(${COMPACT_THREADS},1,1)
fn ${PAGED_SHADOW_TRACE_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=compactCount[2]){return;}
 let texel=unpackTraceTexel(compactData[2u*params.sampleView.x*params.sampleView.y+id.x]);
 let c=vec2i(texel);
 let index=lightSampleIndex(textureLoad(samples,c).r);
 let slice=i32(directLights.items[index].params.y);
 let down=texel/params.samples;
 let screen=min(down*params.factor+downsampleJitter(down),vec2u(view.viewport.xy)-vec2u(1u));
 let P=worldAt(vec2f(screen)+vec2f(0.5),hizOpaqueDepth(vec2i(screen)));
 let N=normalize(textureLoad(colours,vec2i(screen),${closures ? 'pickedNormalLayer(vec2i(screen))' : SURFACE_COLOUR_LAYERS.normal},0).xyz);
 pagedShadowTraceAt(vec2f(screen)+vec2f(0.5),0.0);
 // Occluded with the chance the share leaves dark: a soft share stays soft over the samples it is averaged in. The noise may read 0 or 1: no share is always dark, a whole one always lit.
 let share=pagedShadowTraceFactor(shadowSliceRecord(slice),P,N);
 completeSample(c,share<1.0&&share<=blueNoiseScalar(screen+vec2u(index*37u,index*61u),pagedShadowView.frameIndex));
}`,
    [
      ...(closures ? [CLOSURE_PICK_WGSL] : []),
      SAMPLED_PARAMS_WGSL,
      JITTER_WGSL,
      TRACE_TEXEL_WGSL,
      SAMPLE_IO_WGSL,
      DIRECT_LIGHT_WGSL,
      LIGHTS_BINDING_WGSL,
      COLOURS_BINDING_WGSL,
      WORLD_AT_WGSL,
      SHADOW_SLICE_WGSL,
      THIN_SURFACE_WGSL,
      REFLECTION_CONSTANTS_WGSL,
      reflectionBindingsWgsl(REFLECTION_GROUP),
      reflectionLightViewWgsl(REFLECTION_GROUP),
      pagedShadowConsumerWgsl(PAGED_SHADOW_TRACE_BINDING),
      pagedShadowFragmentTraceWgsl(
        PAGED_SHADOW_TRACE_BINDING.pool,
        { view: PAGED_SHADOW_TRACE_BINDING.view, noise: PAGED_SHADOW_TRACE_BINDING.noise },
        PAGED_SHADOW_TRACE_KINDS_BOTH,
        PAGED_SHADOW_SAMPLE_RAYS,
        classic,
      ),
      lightSampleIndex,
    ],
  )
