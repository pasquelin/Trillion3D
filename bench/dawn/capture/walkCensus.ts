// The census of a probe behind the pixel's surface over the whole image (`vanPose.ts`, #1598): the integration's own program
// (`integrationOf`) with one entry more, `walkCensus`, a thread a cell over its own groups of this image (`imageGroupsOf`), counting what
// the engine at hand does with the probes behind a step. An engine that walks the way in a pass of its own (`spBehindCorners`, round 12):
// the lit cells, those whose probes disagree, those it lists for the walk — with a probe listed behind the pixel's surface along the view,
// or in front of it only (a crease over the floor, the face's probe for a pixel of the wheel) — and those the walk writes again, a probe
// behind left out or one in front only. An engine whose plane weight reads the image's normal (`spEyeNormal`, round 13): the lit cells,
// and those whose uniform corners lose more than a 256th, more than an eighth, of their weight to the term. Said in one line.
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { BenchGpu } from '../machine/device.ts'
import type { Engine } from './vanPoseProbe.ts'
import { imageGroupsOf, integrationOf } from './vanPick.ts'

const LABEL = 'bench walk census'
const ENTRY = 'walkCensus'
const COUNTS = 8

/** The census of an engine that lists the cells for the walk's pass. */
const WALKED = ` let read=spPickRead(pixel,s);
 let picked=read.picked;
 if(!picked.valid||picked.estimated||s.foliage||!spDisagree(read.spread)){return;}
 atomicAdd(&census[1],1u);
 let corners=spBehindCorners(read,pixel,s);
 if(corners==0u){return;}
 atomicAdd(&census[2],1u);
 let n=spDepthNormal(pixel,s.P,s.z,s.N);
 let eye=select(n,-n,dot(n,viewToEye(s.P))<0.0);
 var places=picked.atlas;
 var listedBehind=false;
 for(var corner=0u;corner<4u;corner++){
  if(((corners>>corner)&1u)!=0u&&dot(spReadProbe(places[corner]).P-s.P,eye)<0.0){listedBehind=true;}
 }
 atomicAdd(&census[select(4u,3u,listedBehind)],1u);
 let walked=spWalkBehind(pixel,s);
 if(!walked.left){return;}
 let kept=walked.read.picked.weights;
 var leftBehind=false;
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0&&!(kept[corner]>0.0)&&dot(spReadProbe(places[corner]).P-s.P,eye)<0.0){leftBehind=true;}
 }
 atomicAdd(&census[select(6u,5u,leftBehind)],1u);`

/** The census of an engine whose plane weight takes the term for a probe behind the pixel's surface. */
const WEIGHED = ` if(s.foliage){return;}
 let depth=spDepthOf(s.P);
 let offset=spJitterOffset(pixel,s,depth);
 let weighed=spInterpolation(pixel,offset,s.P,s.N,depth,s.foliage,spEyeNormal(pixel,s.P,s.z,s.N)).w;
 let plain=spInterpolation(pixel,offset,s.P,s.N,depth,s.foliage,vec3f(0.0)).w;
 let moved=dot(plain-weighed,vec4f(1.0))/max(dot(plain,vec4f(1.0)),1e-30);
 if(moved>1.0/256.0){atomicAdd(&census[1],1u);}
 if(moved>0.125){atomicAdd(&census[2],1u);}`

/** What the engine's program holds of the two: the walk's list, the behind weight, or neither. */
export const kindOf = (code: string) =>
  code.includes('fn spBehindCorners(')
    ? 'walked'
    : code.includes('fn spEyeNormal(')
      ? 'weighed'
      : undefined

const censusWgsl = (
  body: string,
) => `@group(2) @binding(0) var<storage,read_write> census:array<atomic<u32>,${COUNTS}>;
@compute @workgroup_size(8,8) fn ${ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=spIntegrateSize())){return;}
 let pixel=spIntegratePixel(id.xy);
 let s=spSurfaceAt(pixel);
 if(!s.lit){return;}
 atomicAdd(&census[0],1u);
${body}
}`

/** The census's line from its counts (`censusWgsl`), for the engine of the kind `kind`. */
export function censusLine(kind: 'walked' | 'weighed', c: readonly number[]) {
  const say = (what: string) => `[bench] van-pose   (s) census: ${c[0]} lit cells; ${what}`
  if (kind === 'weighed')
    return say(
      `${c[1]} lose more than a 256th of their corners' weight to the term behind the surface, ${c[2]} more than an eighth`,
    )
  return say(
    `${c[1]} with probes that disagree; ${c[2]} listed for the walk (${c[3]} with a probe listed behind the surface, ${c[4]} in front only); ` +
      `${c[5] + c[6]} written again (${c[5]} a probe behind left out, ${c[6]} in front only)`,
  )
}

/** The census pipeline, made for the integration kernel `of`: made again where the view's kernels were. */
let made:
  | {
      of: GPUBindGroupLayout
      pipeline: GPUComputePipeline
      own: GPUBindGroupLayout
      kind: 'walked' | 'weighed'
    }
  | undefined

/** Counts the image's cells (`censusWgsl`) from what it left, in one submit after its work, uncounted: its line, or why it counted none. */
export async function readCensus(
  io: { gpu: BenchGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
): Promise<string> {
  const say = (what: string) => `[bench] van-pose   (s) census: ${what}`
  const integration = integrationOf(engine, rt)
  if (typeof integration === 'string') return say(integration)
  const groups = imageGroupsOf(engine, rt)
  if (!groups) return say('the image left no integration group or no reflection group')
  const kind = kindOf(integration.code)
  if (!kind)
    return say(
      'the engine’s integration has neither the walk’s list nor the weight behind the surface',
    )
  const { device } = io
  device.pushErrorScope('validation')
  if (made?.of !== integration.layout) {
    const own = device.createBindGroupLayout({
      label: LABEL,
      entries: [engine.bindings.computeBufferEntry(0, 'storage')],
    })
    const layouts = [integration.layout, engine.reflections.reflectionLayout(device), own]
    const code = `${integration.code}\n${censusWgsl(kind === 'walked' ? WALKED : WEIGHED)}`
    const pipeline = device.createComputePipeline({
      label: LABEL,
      layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
      compute: { module: device.createShaderModule({ label: LABEL, code }), entryPoint: ENTRY },
    })
    made = { of: integration.layout, pipeline, own, kind }
  }
  const census = made
  const usage = GPUBufferUsage
  const bytes = COUNTS * 4
  const out = device.createBuffer({
    size: bytes,
    usage: usage.STORAGE | usage.COPY_SRC | usage.COPY_DST,
  })
  const staging = device.createBuffer({ size: bytes, usage: usage.COPY_DST | usage.MAP_READ })
  let scope!: Promise<GPUError | null>
  io.gpu.quiet(() => {
    const group = device.createBindGroup({
      label: LABEL,
      layout: census.own,
      entries: [{ binding: 0, resource: { buffer: out } }],
    })
    const encoder = device.createCommandEncoder({ label: LABEL })
    const pass = encoder.beginComputePass({ label: LABEL })
    pass.setPipeline(census.pipeline)
    for (const [at, bound] of [...groups, group].entries()) pass.setBindGroup(at, bound)
    const cells = integration.size.map((side) => ceilDiv(ceilDiv(side, integration.integrate), 8))
    pass.dispatchWorkgroups(cells[0]!, cells[1]!)
    pass.end()
    encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  const error = await scope
  await staging.mapAsync(GPUMapMode.READ)
  const counts = [...new Uint32Array(staging.getMappedRange().slice(0))]
  out.destroy()
  staging.destroy()
  return error ? say(`its error: ${error.message.slice(0, 400)}`) : censusLine(census.kind, counts)
}
