import { HALF_MAX } from '../../../../../math/src/wgsl/constants.ts'
import { ndcToPixel } from '../../../../../math/src/wgsl/projection.ts'
import { HAZE_READ_WGSL } from '../../../lighting/atmosphere/hazeReadWgsl.ts'
import { SEPARATED_READ_WGSL } from '../../../lighting/atmosphere/separatedWgsl.ts'
import { airProgram, type AirBindings } from '../../../lighting/atmosphere/programs.ts'
import {
  airShapeKey,
  DEFAULT_AIR_SHAPE,
  type AirShape,
} from '../../../lighting/atmosphere/shape.ts'
import { wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { cloudMaterialBindings } from './materialWgsl.ts'
import { CLOUD_FORMAT, DEVICE_DEPTH_FLOOR } from './reconstructLayout.ts'
import { cloudDepthBinding, cloudSceneDepthFn } from './traceDepthWgsl.ts'
import {
  CLOUD_FACES_LAYOUT,
  CLOUD_TRACE_BINDING as B,
  CLOUD_TRACE_LAYOUT,
} from './traceLayout.ts'
import { AIR_FOG_BINDINGS } from '../../../lighting/atmosphere/programs.ts'
import { fogBlockOf } from '../../../lighting/fog/readWgsl.ts'
import { cloudLightWgsl } from './traceLightWgsl.ts'
import { cloudGroundWgsl } from './traceGroundWgsl.ts'
import {
  CLOUD_HOLDOUT_WGSL,
  cloudMarchWgsl,
  CLOUD_RAY_WGSL,
  CLOUD_SHELL_WGSL,
} from './traceMarchWgsl.ts'
import { cloudTraceExtraWgsl } from './traceExtraWgsl.ts'
import { preExposedWgsl } from '../../../post/exposure/preWgsl.ts'
import { cloudTraceKeyText, type CloudTraceKey } from './traceExtraLayout.ts'

/** The tracing's own group: group 0 is the air's. */
const G = 1

/** What the tracing binds of the air, in group 0: the light buffer, the transmittance table and
 *  its sampler, the image's frame, the fog's cubemap and volume, and the volumes of the haze apart
 *  and around a capture (`SEPARATED_READ_WGSL`). */
export const CLOUD_TRACE_AIR: AirBindings = {
  air: 'read',
  transmittance: true,
  frame: true,
  fog: true,
  volumes: true,
}

/** The format of the scene's depth range, two half floats (the nearest and the farthest depth); the
 *  half-size checkerboard depth is written in its first channel. */
export const CLOUD_DEPTH_RANGE_FORMAT: GPUTextureFormat = 'rg16float'

/** The threads of a group along each axis. */
export const CLOUD_TRACE_GROUP_SIZE = 8

/** The type of an image the tracing writes: a layer of an array for each face where it traces the
 *  faces of a cube (`CloudTraceKey.faces`), which writes no depth image (the capture reads none). */
const written = (key: CloudTraceKey) =>
  `texture_storage_2d${key.faces ? '_array' : ''}<${CLOUD_FORMAT},write>`

/** The faces' block and the face the thread traces, where the trace covers the faces of a cube. */
const FACES_BINDING = `
${CLOUD_FACES_LAYOUT.wgsl}
@group(${G}) @binding(${B.faces}) var<uniform> cloudFaces:CloudFaces;
/** The face the thread traces: the dispatch's first one past its slice of threads. */
var<private> cloudFace:u32;`

/** The tracing's layout, the bindings of its group and its structs. */
const traceBindings = (key: CloudTraceKey) => `${CLOUD_TRACE_LAYOUT.wgsl}
@group(${G}) @binding(${B.block}) var<uniform> cloudTrace:CloudTraceBlock;${cloudMaterialBindings(G, B.material)}
${cloudDepthBinding(G, B.depthRange, key.depth)}
@group(${G}) @binding(${B.colour}) var colourOut:${written(key)};${
  key.minMaxDepth
    ? `
@group(${G}) @binding(${B.secondary}) var secondaryOut:${written(key)};`
    : ''
}
${key.faces ? '' : `@group(${G}) @binding(${B.depth}) var depthOut:${written(key)};`}${
  key.closestDepth
    ? `
@group(${G}) @binding(${B.closest}) var closestOut:${written(key)};`
    : ''
}${
  key.holdout
    ? `
@group(${G}) @binding(${B.holdout}) var holdoutOut:${written(key)};`
    : ''
}${key.faces ? FACES_BINDING : ''}
struct CloudRay{origin:vec3f,dir:vec3f,tMin:f32,tMax:f32,tTop:vec2f,tBottom:vec2f,}
struct CloudTraced{colour:vec4f,secondary:vec4f,depth:vec4f,closest:f32,${key.holdout ? 'holdout:f32,' : ''}}
struct CloudDepth{closestCm:f32,furthestCm:f32,km:vec4f,}`

/** The luminance of a finished colour, written multiplied by the image's pre-exposure
 *  (\`cloudTrace.sky.w\`); its transmittance as it is. A debug view (\`cloudDebugValue\`) takes its
 *  channels in place of the luminance's first one (view 1) or first two (view 2). */
const cloudLight = (debugView: number) =>
  `fn cloudLight(c:vec4f)->vec4f{${
    debugView === 1
      ? '\n return vec4f(preExposed(vec3f(cloudDebugValue.x,c.g,c.b)),c.a);\n'
      : debugView === 2
        ? '\n return vec4f(preExposed(vec3f(cloudDebugValue,c.b)),c.a);\n'
        : 'return vec4f(preExposed(c.rgb),c.a);'
  }}`

/** The ray of a traced texel (`cloudViewRay`): cut to the shell, the scene's depth and the longest
 *  march, marched, and its colours finished. An orthographic view draws to its far plane: a pixel
 *  whose ray starts inside the layer's outer sphere shows no cloud, and the scene's depth cuts the
 *  rays that leave the layer before the far plane only (`cloudOrthoFarCm`). */
const traceRay = (
  key: CloudTraceKey,
) => `/** How far the view's far plane stands from the eye along the view's direction \`dir\`, in
 *  centimetres, at the pixel of \`ndc\`: an orthographic view's. */
fn cloudOrthoFarCm(ndc:vec2f,dir:vec3f)->f32{
 return dot(cloudUnproject(ndc,0.0)-frame.eye.xyz,dir)*CLOUD_M_TO_CM;
}
fn cloudRayTrace(p:vec2u)->CloudTraced{
 var out:CloudTraced;
 out.colour=vec4f(0.0,0.0,0.0,1.0);
 out.secondary=vec4f(0.0,0.0,0.0,1.0);
 out.depth=vec4f(HALF_MAX);
 out.closest=HALF_MAX;
${key.holdout ? ' out.holdout=0.0;\n' : ''} let ndc=cloudNdc(p);
 let ortho=frame.eye.w==0.0;
 let seen=cloudViewRay(ndc);
 if(ortho){cloudMoveOrigin(seen.origin);}
 var r:CloudRay;
 r.origin=frame.camera.xyz+(seen.origin-frame.eye.xyz)*CLOUD_M_TO_KM;
 r.dir=seen.dir;
 if(!cloudShell(&r)){return out;}
 if(ortho&&cloudTrace.options.z==1u&&length(r.origin)<cloudTopKm()){return out;}
 if(r.tMax<=r.tMin||r.tMin>cloudTrace.reach.x){return out;}
 let depth=cloudSceneDepth(p,ndc);
 out.depth=depth.km;
 if(cloudTrace.options.z==1u&&(!ortho||r.tMax<cloudOrthoFarCm(ndc,r.dir))){
  if(depth.furthestCm<r.tMin){return out;}
  r.tMax=min(r.tMax,depth.furthestCm);
 }
 if(!cloudMaxDistance(&r,depth.furthestCm)){return out;}
 r.tMin=max(r.tMin,cloudTrace.reach.y);
 r.tMax=max(r.tMin,r.tMax);
 let m=cloudMarch(r,${key.minMaxDepth ? 'depth.closestCm' : '-1.0'},p);
 let seenDepth=cloudMeanDepth(m.seen,r.tMax);
 // The view pixel the texel traces, which the local fog volumes' tile is found by.
 let pixel=ndcToPixel(ndc,frame.size.xy);
 out.colour=cloudLight(cloudFinish(m.seen,seenDepth,r.dir,pixel));${
   key.holdout ? '\n out.holdout=cloudHoldout(m.seen,seenDepth,r.dir,pixel);' : ''
 }
${
  key.minMaxDepth
    ? ` let nearestDepth=cloudMeanDepth(m.nearest,r.tMax);\n out.secondary=${key.debugView ? 'out.colour' : 'cloudLight(cloudFinish(m.nearest,nearestDepth,r.dir,pixel))'};\n out.closest=select(nearestDepth,r.tMax,out.secondary.a>0.99)*CLOUD_CM_TO_KM;\n`
    : ''
} out.depth.x=select(seenDepth,r.tMax,out.colour.a>0.99)*CLOUD_CM_TO_KM;
 return out;
}`

/** The compute entry: one thread to a texel of the traced image — of each face's, the face the
 *  dispatch's first past the thread's third coordinate, where it traces the faces of a cube, and
 *  then no depth written (the capture reads none). */
const traceMain = (key: CloudTraceKey) => {
  // The texel a thread writes: its face's layer where the tracing covers the faces of a cube.
  const at = key.faces ? 'id.xy,cloudFace' : 'id.xy'
  return `@compute @workgroup_size(${CLOUD_TRACE_GROUP_SIZE},${CLOUD_TRACE_GROUP_SIZE},1)
fn cloudTraceMain(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=cloudTrace.traced.x||id.y>=cloudTrace.traced.y){return;}${
   key.faces ? '\n cloudFace=cloudFaces.first.x+id.z;' : ''
 }
 cloudStart();
 cloudLampsStart(id.xy,f32(cloudTrace.mapping.y));
 let traced=cloudRayTrace(id.xy);
 textureStore(colourOut,${at},traced.colour);${
   key.minMaxDepth ? `\n textureStore(secondaryOut,${at},traced.secondary);` : ''
 }${key.closestDepth ? `\n textureStore(closestOut,${at},vec4f(traced.closest));` : ''}${
   key.holdout ? `\n textureStore(holdoutOut,${at},vec4f(traced.holdout,0.0,0.0,0.0));` : ''
 }${key.faces ? '}' : '\n textureStore(depthOut,id.xy,traced.depth);}'}`
}

/** The matrix a trace over the faces of a cube unprojects a thread's rays through: its face's
 *  (`CLOUD_FACES_LAYOUT`), in the place of the trace block's (`CLOUD_RAY_WGSL`'s default). */
const CLOUD_FACE_VIEW = wgslFn(
  'cloudInverseView',
  [],
  'fn cloudInverseView()->mat4x4f{return cloudFaces.inverseView[cloudFace];}',
)

/**
 * THE VIEW TRACING: one thread to a texel of the traced image, a ray from the eye through the view
 * pixel the image traces this time (under an orthographic view, from that pixel's own point on the
 * near plane along the view's direction, `cloudViewRay`), marched through the cloud layer's shell.
 *
 * The ray is cut to the shell, to the scene's depth, to the longest march and the nearest start,
 * and takes as many steps as its length asks (`samples`), the first of each placed by the blue
 * noise of its pixel. At each step the material (`cloudMaterialAt`) gives the extinction, the
 * colour and the emission; where the cloud scatters, the light of the air and the sky is gathered
 * (`traceLightWgsl.ts`) and integrated over the step. The march ends where every channel of what
 * the ray lets through is under the opacity limit.
 *
 * Three images are written (`reconstructLayout.ts`): the luminance and the transmittance, the same
 * for the samples before the nearest depth of the texel's block, and the depths in kilometres. The
 * haze of the air is laid over each once, at the mean distance of the cloud the ray met weighted by
 * what it let through. The fog of the scene is laid here only with the late fog off
 * (\`cloudFogLate\`); with it on, it is laid with the composition. The haze is laid here unless a
 * second pass lays it per pixel (\`options.x\`).
 *
 * The frame's options vary the program (\`traceExtraWgsl.ts\`): the empty-space table, the sun's
 * opaque shadow and the lamps. A reflection or a capture (\`options.y\`) places the first sample of
 * a ray in the middle of its step, not by the blue noise.
 *
 * The sky light's capture traces the faces of its cube a frame draws in one dispatch
 * (\`CloudTraceKey.faces\`): a face is a slice of threads along the third axis, its rays
 * unprojected through its own matrix (\`CLOUD_FACES_LAYOUT\`), its colour its layer of an image
 * array, no depth written, which the capture reads none of; every other value of the trace block
 * and of the air's frame the trace reads is the same for every face. Its dispatch holds a few
 * thousand threads a face, each a long march: one face alone leaves most of the device idle while
 * its longest rays run, and the faces of one dispatch run beside each other.
 *
 * Lengths are centimetres; the shell is intersected in kilometres from the planet's centre.
 */
const traceOwn = (key: CloudTraceKey) =>
  [
    traceBindings(key),
    CLOUD_SHELL_WGSL,
    cloudSceneDepthFn(key.depth),
    cloudMarchWgsl(key.debugView !== 0),
    ...(key.holdout ? [CLOUD_HOLDOUT_WGSL] : []),
    cloudLight(key.debugView),
    traceRay(key),
    traceMain(key),
  ].join('\n')

const programs = new Map<string, string>()

/** The view tracing's whole program for `key` (`CLOUD_TRACE_ENTRY`) under the air's `shape`: the
 *  scene's depth it reads, the second surface it traces or not, and the options make the program; one
 *  is made for each and kept. */
export function cloudTraceProgram(key: CloudTraceKey, shape: AirShape = DEFAULT_AIR_SHAPE) {
  const text = `${cloudTraceKeyText(key)}#${airShapeKey(shape)}`
  let code = programs.get(text)
  if (code === undefined) {
    code = airProgram(
      { ...CLOUD_TRACE_AIR, lights: key.localLights },
      traceOwn(key),
      [
        cloudLightWgsl(key.volumeShadowMap, key.debugView !== 0, key.localLights),
        cloudGroundWgsl(key.volumeShadowMap, key.debugView !== 0, key.localLights),
        cloudTraceExtraWgsl(key),
        fogBlockOf({ ...AIR_FOG_BINDINGS, localFog: shape.localFog }),
        HALF_MAX,
        ndcToPixel,
        DEVICE_DEPTH_FLOOR,
        preExposedWgsl('cloudTrace.sky.w'),
        CLOUD_RAY_WGSL,
        ...(key.faces ? [CLOUD_FACE_VIEW] : []),
        HAZE_READ_WGSL,
        SEPARATED_READ_WGSL,
        blueNoiseWgsl(G, B.blueNoise),
      ],
      shape,
    ).code
    programs.set(text, code)
  }
  return code
}
export const CLOUD_TRACE_ENTRY = 'cloudTraceMain'
