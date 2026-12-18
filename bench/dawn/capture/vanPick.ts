// The face pixel's pick as the integration makes it (`vanPose.ts`, #1598): the integration's own
// program (`integrateShader`) with one entry more, `vanPick`, dispatched over the integration's own
// group of this image's turn (`ViewProbeView.groups`), the reflection group and a group of its own.
// It writes what the integration computes for the face pixel's cell — its surface, the uniform
// corners' weights and their place (`spInterpolation`), the adaptive probe of each corner's tile
// nearest its plane (`spAdaptiveCorner`), the probes it reads (`spPickProbes`) with each one's light
// along its normal, their irradiance there and their extra ambient occlusion (`spPickedIrradiance`,
// `spPickedExtraAo`) — and, for each rank of each tile of the window, what the tile lists: the number,
// the index, the atlas place, the pixel the probe's word holds against the sample's own
// (`spAdaptivePixel`), the record against the surface at that pixel now, its weights by the plane for
// the face pixel (`spPlaneWeights`). `vanPickReport.ts` says it.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { CaptureGpu } from './captureGpu.ts'
import type { Engine } from './vanPoseProbe.ts'
import type { ProbeWindow } from './vanProbesReport.ts'
import { PICK_HEAD, PICK_SLOT, pickWords } from './vanPickReport.ts'
import { readStaging } from './stagingRead.ts'

const LABEL = 'bench van-pose pick'
const ENTRY = 'vanPick'

/** The entry `vanPick`, appended to the integration's program: its group 2 holds the ask (the cell, the window's tiles) and the words. The
 *  probes are weighed as the program weighs them, with the image's normal (`seen`, `spEyeNormal`); a probe's light along the normal is
 *  its irradiance there alone (`spPickedIrradiance` of the one probe). */
export const PICK_WGSL = `struct VanAsk{cell:vec4u,window:vec4u}
@group(2) @binding(0) var<uniform> vanAsk:VanAsk;
@group(2) @binding(1) var<storage,read_write> vanPicked:array<u32>;
fn vanF(i:u32,v:f32){vanPicked[i]=bitcast<u32>(v);}
fn vanV(i:u32,v:vec3f){for(var k=0u;k<3u;k++){vanPicked[i+k]=bitcast<u32>(v[k]);}}
fn vanV4(i:u32,v:vec4f){for(var k=0u;k<4u;k++){vanPicked[i+k]=bitcast<u32>(v[k]);}}
fn vanPack(p:vec2u)->u32{return p.x|(p.y<<16u);}
fn vanKind(s:SpSurface)->u32{return select(0u,1u,s.lit)|select(0u,2u,s.foliage)|select(0u,4u,s.hair);}
fn vanLight(place:vec2u,N:vec3f)->f32{
 let one=SpPicked(array<vec2u,4>(place,place,place,place),vec4f(1.0,0.0,0.0,0.0),true,false);
 return dot(spPickedIrradiance(one,N,1.0),vec3f(0.2126,0.7152,0.0722));
}
@compute @workgroup_size(1) fn ${ENTRY}(){
 let pixel=spIntegratePixel(vanAsk.cell.xy);
 let s=spSurfaceAt(pixel);
 vanPicked[0]=vanPack(pixel);
 vanPicked[1]=vanKind(s);
 vanV(2u,s.P);vanV(5u,s.N);vanF(8u,s.z);
 let depth=spDepthOf(s.P);
 vanF(9u,depth);
 vanPicked[10]=probeCounts[0];
 var seen=vec3f(0.0);
 if(!s.foliage){seen=spEyeNormal(pixel,s.P,s.z,s.N);}
 let found=spInterpolation(pixel,s.P,s.N,depth,s.foliage,seen);
 vanV4(12u,found.w);vanV4(16u,found.fallback);vanV4(20u,found.near);
 vanPicked[24]=vanPack(found.tile);
 for(var corner=0u;corner<4u;corner++){
  let tile=min(found.tile+vec2u(corner%2u,corner/2u),sp.grid.xy-vec2u(1u));
  let best=spAdaptiveCorner(tile,s,depth,seen);
  let o=25u+4u*corner;
  vanPicked[o]=vanPack(best.place);vanF(o+1u,best.weight.x);vanF(o+2u,best.weight.y);
  vanPicked[o+3u]=select(0u,1u,best.found);
 }
 let picked=spPickProbes(pixel,s,depth);
 var places=picked.atlas;
 for(var corner=0u;corner<4u;corner++){
  vanPicked[41u+corner]=vanPack(places[corner]);
  vanF(50u+corner,select(-1.0,vanLight(places[corner],s.N),picked.weights[corner]>0.0));
 }
 vanV4(45u,picked.weights);
 vanPicked[49]=select(0u,1u,picked.valid)|select(0u,2u,picked.estimated);
 vanV4(54u,found.blend);
 vanPicked[58]=sp.counts.y;vanPicked[59]=sp.grid.w;vanPicked[60]=sp.grid.x;vanPicked[61]=SP_SAMPLES;
 vanF(62u,spPickedExtraAo(picked,s.N));
 vanF(63u,dot(spPickedIrradiance(picked,s.N,1.0),vec3f(0.2126,0.7152,0.0722)));
 let w=vanAsk.window.z;
 for(var t=0u;t<w*vanAsk.window.w;t++){
  let tile=vanAsk.window.xy+vec2u(t%w,t/w);
  let cell=tile.y*sp.grid.x+tile.x;
  for(var rank=0u;rank<SP_SAMPLES;rank++){
   let o=${PICK_HEAD}u+(t*SP_SAMPLES+rank)*${PICK_SLOT}u;
   let spot=spAdaptivePixel(tile,rank);
   vanPicked[o+5u]=vanPack(spot);
   if(all(spot<sp.size.xy)){
    let now=spSurfaceAt(spot);
    vanV(o+14u,now.P);vanPicked[o+17u]=vanKind(now);vanV(o+21u,now.N);
   }
   if(((header[cell]>>rank)&1u)==0u){vanPicked[o]=0u;continue;}
   let number=indices[cell*SP_SAMPLES+rank];
   vanPicked[o+1u]=number;
   if(number>=sp.grid.w){vanPicked[o]=1u;continue;}
   let index=sp.counts.y+number;
   let place=spAtlasOf(index);
   let probe=spReadProbe(place);
   let word=probePixels[index];
   vanPicked[o]=2u;vanPicked[o+2u]=index;vanPicked[o+3u]=vanPack(place);vanPicked[o+4u]=word;
   vanV(o+6u,probe.P);vanF(o+9u,probe.depth);vanV(o+10u,probe.N);vanF(o+13u,probe.speed);
   let weight=spPlaneWeights(s.P,s.N,depth,s.foliage,probe.P,seen);
   vanF(o+18u,weight.x);vanF(o+19u,weight.y);
   vanF(o+20u,vanLight(place,s.N));
  }
 }
}`

/** The pick's pipeline, made for the integration kernel `of` (its group 0's layout): made again where the view's kernels were. */
type PickPipeline = {
  of: GPUBindGroupLayout
  pipeline: GPUComputePipeline
  own: GPUBindGroupLayout
}
let made: PickPipeline | undefined

/** The view's integration kernel as it stands and its program as the engine writes it (the occlusion's reduction and the integral
 *  method the readbacks need not), or why there is none: what a readback appends its entry to. */
export function integrationOf(engine: Engine, rt: WebgpuPagesRuntime) {
  const view = rt.gpu.viewProbes
  const kernels = view?.kernels
  const integration = kernels?.cast.integrate ?? kernels?.cast.integrateEvery
  const g = view?.image
  if (!kernels || !integration || !g) return 'the view integrates no probes yet'
  const { features } = kernels
  const code = engine.integrate.integrateShader(
    1,
    features.integrate,
    0,
    [g.samplesX, g.samplesY],
    false,
    features.extraAo,
    features.gatherMips,
    !!kernels.cast.integrate,
  )
  return {
    layout: integration.layout,
    code,
    integrate: features.integrate,
    size: [g.width, g.height] as const,
  }
}

/** The pick `entry` of `wgsl`, compiled after the integration's own program (`integration.code`), over the integration's group, the
 *  reflection group and one of its own — a uniform and the storage it writes —, and that group's layout. */
export function pickOver(
  engine: Engine,
  device: GPUDevice,
  integration: { layout: GPUBindGroupLayout; code: string },
  label: string,
  wgsl: string,
  entry: string,
) {
  const { computeBufferEntry } = engine.bindings
  const own = device.createBindGroupLayout({
    label,
    entries: [computeBufferEntry(0, 'uniform'), computeBufferEntry(1, 'storage')],
  })
  const layouts = [integration.layout, engine.reflections.reflectionLayout(device), own]
  const pipeline = device.createComputePipeline({
    label,
    layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
    compute: {
      module: device.createShaderModule({ label, code: `${integration.code}\n${wgsl}` }),
      entryPoint: entry,
    },
  })
  return { own, pipeline }
}

/** The groups the integration of this image read — its own of the turn the hand-over turned from, as its records are
 *  (`readViewProbes`), and the reflection group —, or none. */
export function imageGroupsOf(engine: Engine, rt: WebgpuPagesRuntime) {
  const view = rt.gpu.viewProbes
  const inputs = rt.bounce.screen?.inputs
  const integrate = view && inputs && view.groups?.((1 - view.turn) as 0 | 1, inputs).integrate
  const reflection = engine.reflectImage.reflectionGroupOf(rt)
  return integrate && reflection ? ([integrate, reflection] as const) : undefined
}

/** The pipeline over the view's integration as it stands, or why there is none. */
function pickPipeline(engine: Engine, device: GPUDevice, rt: WebgpuPagesRuntime) {
  const integration = integrationOf(engine, rt)
  if (typeof integration === 'string') return integration
  if (made?.of === integration.layout) return made
  const { own, pipeline } = pickOver(engine, device, integration, LABEL, PICK_WGSL, ENTRY)
  return (made = { of: integration.layout, pipeline, own })
}

/** Reads the face pixel's pick and the window's adaptive lists (`PICK_WGSL`) from what the image left, in one submit after its work,
 *  uncounted: the words and the read's error, or why it read none. */
export async function readPick(
  io: { gpu: CaptureGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
  window: ProbeWindow,
): Promise<{ words?: Uint32Array; error: string | null }> {
  const groups = imageGroupsOf(engine, rt)
  if (!groups) return { error: 'the image left no integration group or no reflection group' }
  const [integrate, reflection] = groups
  const { device } = io
  device.pushErrorScope('validation')
  const pick = pickPipeline(engine, device, rt)
  if (typeof pick === 'string') {
    void device.popErrorScope()
    return { error: pick }
  }
  let scope!: Promise<GPUError | null>
  const bytes = pickWords(window) * 4
  const usage = GPUBufferUsage
  const buffers = [
    device.createBuffer({ size: 32, usage: usage.UNIFORM | usage.COPY_DST }),
    device.createBuffer({ size: bytes, usage: usage.STORAGE | usage.COPY_SRC }),
    device.createBuffer({ size: bytes, usage: usage.COPY_DST | usage.MAP_READ }),
  ]
  const [ask, out, staging] = buffers
  io.gpu.quiet(() => {
    const [tx, ty, w, h] = window.tiles
    const asked = [window.pixel[2], window.pixel[3], 0, 0, tx, ty, w, h]
    device.queue.writeBuffer(ask, 0, new Uint32Array(asked))
    const own = device.createBindGroup({
      label: LABEL,
      layout: pick.own,
      entries: [
        { binding: 0, resource: { buffer: ask } },
        { binding: 1, resource: { buffer: out } },
      ],
    })
    const encoder = device.createCommandEncoder({ label: LABEL })
    const pass = encoder.beginComputePass({ label: LABEL })
    pass.setPipeline(pick.pipeline)
    for (const [at, group] of [integrate, reflection, own].entries()) pass.setBindGroup(at, group)
    pass.dispatchWorkgroups(1)
    pass.end()
    encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  const read = await readStaging(scope, staging)
  for (const buffer of buffers) buffer.destroy()
  return read
}
