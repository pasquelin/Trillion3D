// The census of a probe behind the pixel's surface over the whole image (`vanPose.ts`, #1598): the integration's own program
// (`integrationOf`) with one entry more, `walkCensus`, a thread a cell over its own groups of this image (`imageGroupsOf`), counting
// what the plane weight's term for a probe behind the pixel's surface (`spBehind`, read through the image's normal, `spEyeNormal`) does:
// the lit cells, and those whose uniform corners lose more than a 256th, more than an eighth, of their weight to it. Said in one line.
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { BenchGpu } from '../machine/device.ts'
import type { Engine } from './vanPoseProbe.ts'
import { imageGroupsOf, integrationOf } from './vanPick.ts'

const LABEL = 'bench walk census'
const ENTRY = 'walkCensus'
const COUNTS = 3

/** The census's entry, appended to the integration's program: the uniform corners' weights with the term behind the surface and
 *  without, at every lit cell but a sheet's. */
export const CENSUS_WGSL = `@group(2) @binding(0) var<storage,read_write> census:array<atomic<u32>,${COUNTS}>;
@compute @workgroup_size(8,8) fn ${ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=spIntegrateSize())){return;}
 let pixel=spIntegratePixel(id.xy);
 let s=spSurfaceAt(pixel);
 if(!s.lit){return;}
 atomicAdd(&census[0],1u);
 if(s.foliage){return;}
 let depth=spDepthOf(s.P);
 let weighed=spInterpolation(pixel,s.P,s.N,depth,s.foliage,spEyeNormal(pixel,s.P,s.z,s.N)).w;
 let plain=spInterpolation(pixel,s.P,s.N,depth,s.foliage,vec3f(0.0)).w;
 let moved=dot(plain-weighed,vec4f(1.0))/max(dot(plain,vec4f(1.0)),1e-30);
 if(moved>1.0/256.0){atomicAdd(&census[1],1u);}
 if(moved>0.125){atomicAdd(&census[2],1u);}
}`

/** The census's line from its counts (`CENSUS_WGSL`). */
export function censusLine(c: readonly number[]) {
  return (
    `[bench] van-pose   (s) census: ${c[0]} lit cells; ${c[1]} lose more than a 256th of their corners' weight to the term ` +
    `behind the surface, ${c[2]} more than an eighth`
  )
}

/** The census pipeline, made for the integration kernel `of`: made again where the view's kernels were. */
type Census = { of: GPUBindGroupLayout; pipeline: GPUComputePipeline; own: GPUBindGroupLayout }
let made: Census | undefined

/** Counts the image's cells (`CENSUS_WGSL`) from what it left, in one submit after its work, uncounted: its line, or why it counted none. */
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
  const { device } = io
  device.pushErrorScope('validation')
  if (made?.of !== integration.layout) {
    const own = device.createBindGroupLayout({
      label: LABEL,
      entries: [engine.bindings.computeBufferEntry(0, 'storage')],
    })
    const layouts = [integration.layout, engine.reflections.reflectionLayout(device), own]
    const code = `${integration.code}\n${CENSUS_WGSL}`
    const pipeline = device.createComputePipeline({
      label: LABEL,
      layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
      compute: { module: device.createShaderModule({ label: LABEL, code }), entryPoint: ENTRY },
    })
    made = { of: integration.layout, pipeline, own }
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
  return error ? say(`its error: ${error.message.slice(0, 400)}`) : censusLine(counts)
}
