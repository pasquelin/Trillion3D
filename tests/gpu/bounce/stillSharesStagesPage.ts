// The page of `still-shares-stages.gpu.ts`: the still view of `stillSharesPage.ts`, its light read at each stage of the probes. By uniform and
// adaptive probe standing on the far wall, as a mean radiance over the sphere: what its rays traced (with and without the most a ray adds),
// what the composite gathered (where a texture keeps it), what the filter left; then, on the far wall's pixels, the light integrated this
// image and the light the history holds.
import { openWorld } from '../frame/referenceWorld.ts'
import { heldReading } from '../frame/heldReading.ts'
import { H, W } from '../frame/referenceReads.ts'
import { lampWorld, wallRegions } from '../frame/referenceTruth.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { VIEW_PROBE_CONSTANTS } from '../../../packages/sdk-core/src/bounce/viewProbeLevels.ts'
import { unpackLight } from '../../../packages/sdk-browser/src/gpu/core/smallFloatWgsl.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'
import { preExposureOf } from '../../../packages/sdk-browser/src/post/exposure/pre.ts'
import { equalAreaDecode } from '../../../packages/math/src/wgsl/octahedral.ts'
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { DRAWN, KERNEL } from './stillBounceUnderJitterPage.ts'

/** The words a probe reads into: whether it stands on the wall, its place, the stages' lights, the share of its lanes reused. */
const WORDS = 10
/** Each probe's stages. `rule`: the most a ray adds, the rays and the gather a side, whether the words may hold a guided weight. */
const STAGES = `${wgslModule(unpackLight, equalAreaDecode)}
@group(0) @binding(0) var info:texture_2d<f32>;
@group(0) @binding(1) var rays:texture_2d<u32>;
@group(0) @binding(2) var traced:texture_2d<u32>;
@group(0) @binding(3) var ends:texture_2d<u32>;
@group(0) @binding(4) var first:texture_2d<f32>;
@group(0) @binding(5) var last:texture_2d<f32>;
@group(0) @binding(6) var<storage,read> rule:array<f32>;
@group(0) @binding(7) var<storage,read_write> out:array<f32>;
fn grey(c:vec3f)->f32{return (c.x+c.y+c.z)/3.0;}
@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let probe=textureLoad(info,id.xy,0);
 let side=u32(rule[1]);
 let gather=u32(rule[2]);
 let imported=rule[3]>0.0;
 var whole=0.0;
 var held=0.0;
 var reused=0.0;
 for(var i=0u;i<side*side;i++){
  let at=id.xy*side+vec2u(i%side,i/side);
  let word=textureLoad(rays,at,0).r;
  // A reused ray's end word (SP_REUSED_HIT).
  let again=(textureLoad(ends,at,0).r&0x7f800000u)==0x7f800000u;
  if(imported&&!again&&(word&0x10000u)!=0u){continue;}
  var weight=f32(gather*gather)/f32(side*side);
  if(imported&&!again){
   weight*=exp2(2.0*(f32((word>>12u)&15u)-${VIEW_PROBE_CONSTANTS.importanceLevels}.0));
   let bits=(word>>17u)&0x3fffu;
   if(bits!=0u){weight*=unpack2x16float(bits<<1u).x;}
  }
  let light=grey(unpackLight(textureLoad(traced,at,0).r))*weight;
  whole+=light;
  held+=select(min(light,rule[0]),light,again);
  reused+=select(0.0,1.0,again);
 }
 var raw=0.0;
 var filtered=0.0;
 var facing=0.0;
 for(var i=0u;i<gather*gather;i++){
  let t=vec2u(i%gather,i/gather);
  raw+=grey(textureLoad(first,id.xy*gather+t,0).rgb);
  let light=grey(textureLoad(last,id.xy*gather+t,0).rgb);
  filtered+=light;
  facing+=light*max(equalAreaDecode((vec2f(t)+vec2f(0.5))/f32(gather)).z,0.0);
 }
 let texels=f32(gather*gather);
 let stands=probe.w>0.0&&abs(probe.z)<0.02&&length(probe.xy)>1.64;
 let row=array<f32,${WORDS}>(select(0.0,1.0,stands),probe.x,probe.y,whole/texels,held/texels,raw/texels,filtered/texels,facing*4.0/texels,reused/f32(side*side),probe.w);
 for(var k=0u;k<${WORDS}u;k++){out[(id.y*n.x+id.x)*${WORDS}u+k]=row[k];}
}`

const WIDE = { viewProbeMaxRayDirections: 64 }
const UNHELD = { viewProbeMaxRayIntensity: 1000 }
const FREE = { ...WIDE, ...UNHELD }
const AMORTIZED = { viewProbeAmortizedTracing: true }
const TEN = { ...AMORTIZED, viewProbeAmortizedTracingPeriod: 10 }
const GUIDED = { viewProbeGuidedRays: true }
/** Each run's settings: the references first — the exact mode and the plain probes, no most a ray adds, sixty-four directions a texel. */
const RUNS: Record<string, Record<string, unknown>> = {
  'exact free': { viewProbeExactMode: true, ...FREE },
  'off free': FREE,
  off: {},
  'period 4': AMORTIZED,
  'period 10': TEN,
  guided: GUIDED,
  'guided free': { ...GUIDED, ...FREE },
  both: { ...AMORTIZED, ...GUIDED },
}
/** The two ways a probe draws its rays, held by no most: a probe every eight pixels, sixty-four directions a texel, so that a small lamp stands
 *  in many of them. Without the filter between probes, then with it. */
const DENSE = { ...FREE, viewProbeDownsampleFactor: 8 }
const APART = { ...DENSE, viewProbeSpatialFilter: false }
const EVERY = { ...GUIDED, viewProbeGuidedRayShare: 1 }
const UNHELD_RUNS: Record<string, Record<string, unknown>> = {
  'off, no filter': APART,
  'guided, no filter': { ...APART, ...GUIDED },
  'guided every ray, no filter': { ...APART, ...EVERY },
  'off, filter': DENSE,
  'guided, filter': { ...DENSE, ...GUIDED },
  'guided every ray, filter': { ...DENSE, ...EVERY },
}

/** The world drawn with the probes' settings `options`, `read` frames of it read after `warm` others. */
async function drawnWith(options: Record<string, unknown>, read: number, warm: number) {
  const lit = await openWorld(undefined, lampWorld(true), options)
  const { device, engine, pipeline } = await heldReading(lit, KERNEL)
  const stages = device.createComputePipeline(
    autoKernel(device.createShaderModule({ code: STAGES })),
  )
  const { far } = wallRegions()
  const lightOf = async (view: GPUTextureView) => {
    const words = (await computeReadback(device, pipeline, W * H * 4, [W / 8, H / 8], {
      inputs: [view],
      words: 'u32',
    })) as number[]
    return mean(far.map((p) => (words[p] ? mean(unpackLightWord(words[p]!)) : 0)))
  }
  const reader = await lit.world.diagnostic.time.open({ drawStill: true })
  const probes: number[][][] = [],
    fresh: number[] = [],
    kept: number[] = []
  let shape = ''
  for (let frame = 0, shown = 0; shown < warm + read && frame < 4 * (warm + read); frame++) {
    lit.world.render()
    await engine.flush({ image: false })
    if (!DRAWN.has(lit.frames.at(-1)!.shown ?? '') || ++shown <= warm) continue
    const rt = lit.runtime()!
    const { viewProbes: v } = rt.gpu
    if (!v?.indirect || !v.image) continue
    const { resources: r, image: g } = v
    const cap = Number(options.viewProbeMaxRayIntensity ?? 10) / preExposureOf(rt).exposure
    const exact = !!options.viewProbeExactMode
    const rule = new Float32Array([cap, g.tracing, g.gather, exact ? 0 : 1])
    shape = `${g.tilesX}x${g.tilesY} of ${g.rows}, tile ${g.tile}, ${g.tracing} rays, ${g.gather} texels, cap ${cap}, pre-exposure ${JSON.stringify(preExposureOf(rt))}`
    const words = (await computeReadback(
      device,
      stages,
      g.tilesX * g.rows * WORDS * 4,
      [g.tilesX, g.rows],
      {
        inputs: [
          r.info[v.turn],
          r.ray,
          r.radiance,
          r.hit,
          r.unfiltered ?? r.gather[0],
          r.gather[exact || options.viewProbeSpatialFilter === false ? 0 : 1],
          rule,
        ],
      },
    )) as number[]
    const rows = Array.from({ length: g.tilesX * g.rows }, (_, i) =>
      words.slice(i * WORDS, (i + 1) * WORDS),
    )
    probes.push(rows.filter((row) => row[0]! > 0))
    fresh.push(await lightOf(r.integrated))
    kept.push(await lightOf(v.indirect))
  }
  reader.close()
  lit.close()
  const half = kept.length >> 1
  const all = probes.flat()
  const of = (k: number) => mean(all.map((row) => row[k]!))
  return {
    shape,
    frames: kept.length,
    standing: all.length / probes.length,
    places: probes[0]!.map((row) => [row[1], row[2]]),
    traced: of(3),
    held: of(4),
    gathered: of(5),
    filtered: of(6),
    facing: of(7),
    reused: of(8),
    fresh: mean(fresh),
    kept: mean(kept),
    halves: [mean(kept.slice(0, half)), mean(kept.slice(half))],
    /** Each probe's light the filter left, over the frames. */
    byProbe: probes[0]!.map((_, p) => mean(probes.map((rows) => rows[p]![6]!))),
  }
}

async function drawn(settings: typeof RUNS, read: number, warm: number) {
  const runs: Record<string, Awaited<ReturnType<typeof drawnWith>>> = {}
  for (const [name, options] of Object.entries(settings))
    runs[name] = await drawnWith(options, read, warm)
  return { runs }
}
export type Stages = Awaited<ReturnType<typeof drawn>>

/** Each share as a page asks it: a turn of the eight directions at the longest period. */
export const run = () => drawn(RUNS, 80, 40)
/** The guided rays beside the plain ones, held by no most: a turn of the sixty-four directions. */
export const unheld = () => drawn(UNHELD_RUNS, 64, 24)
