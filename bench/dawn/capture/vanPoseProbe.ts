// The probe of the van's pose (`vanPose.ts`, #1598): a kernel that reads the global field and the
// surface atlas as the view probes' rays do (`surfaceHitWgsl`), along a line through the face
// of a root — at each offset of `PROBE_OFFSETS` the field's distance, its clipmap and the object
// grid's cell; a march toward the face, and the weight the imprints give its hit; a march away from
// the face, the way a probe on it looks —, then the mesh imprints the cache holds for the root's
// instance. Every engine module is the engine's own, from the tree the page runs
// (`engineModule`): the tables are read in the drawn commit's layouts.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type * as Assemble from '../../../packages/math/src/wgsl/assemble.ts'
import type * as Bindings from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import type * as Filterable from '../../../packages/sdk-browser/src/gpu/core/float32Filterable.ts'
import type * as Records from '../../../packages/sdk-browser/src/gpu/core/recordLayout.ts'
import type * as WorldTable from '../../../packages/sdk-browser/src/geometry/dag/worlds/worldTable.ts'
import type * as Hit from '../../../packages/sdk-browser/src/lighting/surfaceAtlas/hitWgsl.ts'
import type * as CacheFrame from '../../../packages/sdk-browser/src/lighting/surfaceAtlas/frame.ts'
import type * as Light from '../../../packages/sdk-browser/src/lighting/surfaceAtlas/light.ts'
import type * as FieldLayout from '../../../packages/sdk-browser/src/lighting/distanceField/layout.ts'
import type * as Slot from '../../../packages/sdk-browser/src/frame/loop/slot.ts'
import type * as ScreenLayout from '../../../packages/sdk-browser/src/lighting/bounce/screen/viewProbeLayout.ts'
import type * as Integrate from '../../../packages/sdk-browser/src/modules/bounce/viewProbes/kit.fixture.ts'
import type * as Image from '../../../packages/sdk-browser/src/modules/bounce/translucentBounce/kit.fixture.ts'
import type * as Reflections from '../../../packages/sdk-browser/src/lighting/rays/view/layouts.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'

/** A module of the engine's tree `root` by its repository path: the one its page loaded. */
export const engineModule = <T>(root: string, path: string) =>
  import(pathToFileURL(join(root, ...path.split('/'))).href) as Promise<T>

/** What the reads take of the engine, from its own tree. */
export async function loadEngine(root: string) {
  const at = <T>(path: string) => engineModule<T>(root, `packages/${path}`)
  const sdk = 'sdk-browser/src/'
  const [assemble, bindings, filterable, records, table, hit, frame, light, layout, slot, screen] =
    await Promise.all([
      at<typeof Assemble>('math/src/wgsl/assemble.ts'),
      at<typeof Bindings>(`${sdk}gpu/core/computeBindings.ts`),
      at<typeof Filterable>(`${sdk}gpu/core/float32Filterable.ts`),
      at<typeof Records>(`${sdk}gpu/core/recordLayout.ts`),
      at<typeof WorldTable>(`${sdk}geometry/dag/worlds/worldTable.ts`),
      at<typeof Hit>(`${sdk}lighting/surfaceAtlas/hitWgsl.ts`),
      at<typeof CacheFrame>(`${sdk}lighting/surfaceAtlas/frame.ts`),
      at<typeof Light>(`${sdk}lighting/surfaceAtlas/light.ts`),
      at<typeof FieldLayout>(`${sdk}lighting/distanceField/layout.ts`),
      at<typeof Slot>(`${sdk}frame/loop/slot.ts`),
      at<typeof ScreenLayout>(`${sdk}lighting/bounce/viewProbes/viewProbeLayout.ts`),
    ])
  // The integration's program and the reflection group it reads, for the face pixel's pick
  // (`vanPick.ts`): each from its part's kit of the bounce module, none of the family's other code.
  const [integrate, reflectImage, reflections] = await Promise.all([
    at<typeof Integrate>(`${sdk}modules/bounce/viewProbes/kit.fixture.ts`),
    at<typeof Image>(`${sdk}modules/bounce/translucentBounce/kit.fixture.ts`),
    at<typeof Reflections>(`${sdk}lighting/rays/view/layouts.ts`),
  ])
  return {
    assemble,
    bindings,
    filterable,
    records,
    table,
    hit,
    frame,
    light,
    layout,
    slot,
    screen,
    integrate,
    reflections,
    reflectImage,
  }
}
export type Engine = Awaited<ReturnType<typeof loadEngine>>

/** The offsets, centimetres, along the face's normal the probe reads at: inside the root (below
 *  0), on its face, and out of it toward the eye farther than an image of a car's motion. */
export const PROBE_OFFSETS = [-60, -30, -15, -5, 0, 5, 15, 30, 45, 60, 80, 120]
/** The words a sample of the probe writes, and those after the samples: the root's mesh imprints. */
const SAMPLE_WORDS = 11
const IMPRINTS_WORDS = 10
/** The bytes the probe writes. */
export const PROBE_BYTES = (PROBE_OFFSETS.length * SAMPLE_WORDS + IMPRINTS_WORDS) * 4
/** Where the hit's reads begin among the probe's bindings, after its own three. */
export const HIT_FIRST = 8
/** How far each march of the probe goes, centimetres. */
const REACH = 200
const NONE = 0xffffffff
export const PROBE_LABEL = 'bench van-pose probe'
const ENTRY = 'vanPoseProbe'

/** The format the cache stores its light in (`surfaceAtlasLightOf`). */
export type LightFormat = Parameters<Engine['hit']['surfaceHitWgsl']>[1]

/** The WGSL that writes the bits of `value` to the word `word` of `vanOut`, the instruments' output. */
export const outWord = (word: string, value: string) => `vanOut[${word}]=bitcast<u32>(${value});`

/** The probe's program: its line in group 0 at 0 to 2, the hit's reads from `HIT_FIRST`. */
function probeWgsl(engine: Engine, light: LightFormat, filterableMip: boolean) {
  const { hit } = engine
  const b = hit.surfaceHitBindingsFrom(0, HIT_FIRST)
  return engine.assemble.wgslProgram(
    `struct VanProbe{origin:vec4f,normal:vec4f,counts:vec4u}
@group(0) @binding(0) var<storage,read> vanProbe:VanProbe;
@group(0) @binding(1) var<storage,read> vanOffsets:array<f32>;
@group(0) @binding(2) var<storage,read_write> vanOut:array<u32>;
@compute @workgroup_size(1) fn ${ENTRY}(){
 let n=vanProbe.normal.xyz;
 for(var i=0u;i<vanProbe.counts.x;i++){
  let p=vanProbe.origin.xyz+n*vanOffsets[i];
  let t=gdfTranslated(p);
  let o=i*${SAMPLE_WORDS}u;
  ${outWord('o', 'gdfDistanceToNearestSurface(t)')}
  let clipmap=gdfClipmapAt(t);
  vanOut[o+1u]=clipmap;
  let cell=gdfObjectGridCellOf(t,clipmap);
  for(var k=0u;k<4u;k++){vanOut[o+2u+k]=cell[k];}
  let toward=gdfTraceRay(p,-n,0.01,${REACH}.0,1.0,false,false,vec2u(0u),0.0);
  ${outWord('o+6u', 'toward.hitTime')}
  ${outWord('o+7u', 'f32(-1.0)')}
  vanOut[o+8u]=${NONE}u;
  vanOut[o+9u]=${NONE}u;
  if(toward.hitTime>=0.0){
   let taken=scGlobalTaken(p,-n,toward,0.01,false,-1.0,false);
   ${outWord('o+7u', 'taken.taken.weightSum')}
   vanOut[o+8u]=taken.instance;
   vanOut[o+9u]=select(${NONE}u,taken.taken.best.imprint,taken.taken.best.valid);
  }
  let away=gdfTraceRay(p,n,0.01,${REACH}.0,1.0,false,false,vec2u(0u),0.0);
  ${outWord('o+10u', 'away.hitTime')}
 }
 let c=vanProbe.counts.x*${SAMPLE_WORDS}u;
 for(var k=0u;k<${IMPRINTS_WORDS}u;k++){vanOut[c+k]=0u;}
 let placement=scHitPlacement(vanProbe.counts.y);
 let meshImprints=scPlacementMeshImprints(placement);
 vanOut[c]=placement;
 vanOut[c+1u]=meshImprints;
 if(meshImprints==SC_NONE){return;}
 let m=scMeshImprints(meshImprints);
 ${outWord('c+2u', 'm.origin.x')}${outWord('c+3u', 'm.origin.y')}${outWord('c+4u', 'm.origin.z')}
 vanOut[c+5u]=m.first;
 vanOut[c+6u]=m.count;
 if(m.count==0u){return;}
 let centre=scImprintWorld(scImprint(m.first),vec2f(0.5),0.0);
 ${outWord('c+7u', 'centre.x')}${outWord('c+8u', 'centre.y')}${outWord('c+9u', 'centre.z')}
}`,
    [hit.surfaceHitWgsl(b, light, filterableMip)],
  )
}

/** The probe's kernel: the light it reads the cache in, its bindings, layout and pipeline. */
export interface Kernel {
  light: LightFormat
  b: ReturnType<Engine['hit']['surfaceHitBindingsFrom']>
  layout: GPUBindGroupLayout
  pipeline: GPUComputePipeline
}
/** The kernel, or why it was refused. */
export type Probe = Kernel | { refused: string }

/** The probe's kernel on `device`, for the light the cache of `rt` stores: refused by name where
 *  it does not compile, and the run goes on with the other reads. */
export async function openProbe(
  engine: Engine,
  device: GPUDevice,
  rt: WebgpuPagesRuntime,
): Promise<Probe> {
  const light = engine.light.surfaceAtlasLightOf(rt, device)
  const filterableMip = engine.filterable.hasFloat32Filterable(device.features)
  const b = engine.hit.surfaceHitBindingsFrom(0, HIT_FIRST)
  const { computeBufferEntry } = engine.bindings
  device.pushErrorScope('validation')
  const layout = device.createBindGroupLayout({
    label: PROBE_LABEL,
    entries: [
      computeBufferEntry(0, 'read-only-storage'),
      computeBufferEntry(1, 'read-only-storage'),
      computeBufferEntry(2, 'storage'),
      ...engine.hit.surfaceHitLayoutEntries(b, light, filterableMip),
    ],
  })
  const code = probeWgsl(engine, light, filterableMip)
  return closeKernel(device, { label: PROBE_LABEL, entryPoint: ENTRY, code }, { light, b, layout })
}

/** Makes the pipeline of `program` over the kernel's layout and closes the validation scope its device pushed: the kernel,
 *  or why the device refused it. */
export async function closeKernel(
  device: GPUDevice,
  program: { label: string; entryPoint: string; code: string },
  kernel: Omit<Kernel, 'pipeline'>,
): Promise<Probe> {
  const { label, entryPoint, code } = program
  const module = device.createShaderModule({ label, code })
  const pipeline = device.createComputePipeline({
    label,
    layout: device.createPipelineLayout({ bindGroupLayouts: [kernel.layout] }),
    compute: { module, entryPoint },
  })
  const error = await device.popErrorScope()
  if (error) return { refused: error.message.slice(0, 400) }
  return { ...kernel, pipeline }
}

/** The probe's line: a point on the face, world centimetres, its outward normal, and the field's
 *  instance of the root. */
export interface ProbeLine {
  origin: readonly number[]
  normal: readonly number[]
  instance: number
}

/** Encodes the probe of `line` on `encoder`, its words copied into `staging` at `at`: the buffers
 *  it made, which the caller destroys once the read landed. */
export function encodeProbe(
  engine: Engine,
  device: GPUDevice,
  rt: WebgpuPagesRuntime,
  kernel: Kernel,
  line: ProbeLine,
  copy: { encoder: GPUCommandEncoder; staging: GPUBuffer; at: number },
) {
  const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const made = [48, PROBE_OFFSETS.length * 4, PROBE_BYTES].map((size, k) =>
    device.createBuffer({ size, usage: k < 2 ? storage : storage | GPUBufferUsage.COPY_SRC }),
  )
  const [params, offsets, out] = made
  const words = new Float32Array(12)
  words.set(line.origin, 0)
  words.set(line.normal, 4)
  new Uint32Array(words.buffer).set([PROBE_OFFSETS.length, line.instance], 8)
  device.queue.writeBuffer(params, 0, words)
  device.queue.writeBuffer(offsets, 0, Float32Array.from(PROBE_OFFSETS))
  const reads = engine.frame.surfaceHitReads(rt, device, undefined, kernel.light)
  const group = device.createBindGroup({
    label: PROBE_LABEL,
    layout: kernel.layout,
    entries: [
      { binding: 0, resource: { buffer: params } },
      { binding: 1, resource: { buffer: offsets } },
      { binding: 2, resource: { buffer: out } },
      ...engine.hit.surfaceHitEntries(kernel.b, reads.field, reads.hit),
    ],
  })
  const pass = copy.encoder.beginComputePass({ label: PROBE_LABEL })
  pass.setPipeline(kernel.pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(1)
  pass.end()
  copy.encoder.copyBufferToBuffer(out, 0, copy.staging, copy.at, PROBE_BYTES)
  return made
}

/** The probe's samples at `offsets`, then the mesh imprints it found for the instance. */
export function probeOf(bytes: ArrayBuffer, offsets: readonly number[]) {
  const f = new Float32Array(bytes),
    u = new Uint32Array(bytes)
  const samples = offsets.map((s, i) => {
    const o = i * SAMPLE_WORDS
    const [distance, toward, weight, away] = [f[o], f[o + 6], f[o + 7], f[o + 10]]
    const cell = Array.from(u.subarray(o + 2, o + 6))
    const [clipmap, instance, imprint] = [u[o + 1], u[o + 8], u[o + 9]]
    return { s, distance, clipmap, cell, toward, weight, instance, imprint, away }
  })
  const c = offsets.length * SAMPLE_WORDS
  const imprints = {
    placement: u[c],
    meshImprints: u[c + 1],
    origin: [f[c + 2], f[c + 3], f[c + 4]],
    first: u[c + 5],
    count: u[c + 6],
    imprintCentre: [f[c + 7], f[c + 8], f[c + 9]],
  }
  return { samples, imprints }
}
export type ProbeRead = ReturnType<typeof probeOf>
