// The noise node's lattice directions (`packages/sdk-browser/src/materials/graph/noiseWgsl.ts`): on
// Dawn, the map's direction at every one of its 128 × 128 texels and the volume's at every residue of
// its 15³ cells — negative ones too, which wrap as the volume reads them — are, bit for bit, what
// `develop`'s private tables and composed steps gave: kept below as `develop` wrote them. The draw now
// steps the seed by literals and the edge is computed, no table a thread fills; every other line of the
// noise is unchanged and reads its directions through these two functions alone, so the noise is the
// same at every point.
//
//   node bench/dawn/proofs.ts tests/gpu/math/noise-lattice.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeOnDawn } from '../../kit/device/computeRun.ts'
import { NOISE_WGSL } from '../../../packages/sdk-browser/src/materials/graph/noiseWgsl.ts'
import { wgslProgram } from '../../../packages/math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../packages/math/src/wgsl/number.ts'

/** `develop`'s tables, made as it made them: the twelve edges, the map's 0 a byte of 136, and the
 *  steps of the stream 2^i at once. */
const EDGES = [
  [0, 1, 1],
  [1, 0, 1],
  [1, 1, 0],
  [0, 1, -1],
  [1, 0, -1],
  [1, -1, 0],
  [0, -1, 1],
  [-1, 0, 1],
  [-1, 1, 0],
  [0, -1, -1],
  [-1, 0, -1],
  [-1, -1, 0],
]
const MAP_MIDDLE = Math.fround(Math.fround(136 / 255) * 2 - 1)
const table = (name: string, middle: number) =>
  `var<private> ${name}:array<vec3f,12>=array<vec3f,12>(${EDGES.map(
    (edge) => `vec3f(${edge.map((c) => wgslF32(c === 0 ? middle : c)).join(',')})`,
  ).join(',')});`
const STEPS = (() => {
  const steps: { mul: number; add: number }[] = []
  let mul = 196314165,
    add = 907633515
  for (let i = 0; i < 15; i++) {
    steps.push({ mul, add })
    add = (Math.imul(mul, add) + add) >>> 0
    mul = Math.imul(mul, mul) >>> 0
  }
  return steps
})()
const steps = (name: string, word: 'mul' | 'add') =>
  `var<private> ${name}:array<u32,15>=array<u32,15>(${STEPS.map((step) => `${step[word]}u`).join(',')});`

/** The map's and the volume's directions as `develop` read them. */
const DEVELOP_WGSL = `${table('wasMapEdges', MAP_MIDDLE)}
${table('wasVolumeEdges', 0)}
${steps('wasStepMul', 'mul')}
${steps('wasStepAdd', 'add')}
fn wasDraw(n:u32,seed:u32,bits:i32)->u32{
 var a=1u;var c=0u;
 for(var i=0;i<bits;i++){
  if(((n>>u32(i))&1u)==1u){c=wasStepMul[i]*c+wasStepAdd[i];a=wasStepMul[i]*a;}
 }
 let m=(a*seed+c)>>9u;
 return u32(f32(m)*(1.0/8388608.0)*12.0);
}
fn wasMap(at:vec2f)->vec3f{
 let t=vec2i(floor(at+0.5))&vec2i(127);
 return wasMapEdges[wasDraw(u32((t.y<<7u)|t.x)+1u,12345u,15)];
}
fn wasVolume(c:vec3i)->vec4f{
 let s=c%vec3i(15);
 let g=wasVolumeEdges[wasDraw(u32(s.x+s.y*15+s.z*225)+1u,4660u,12)];
 return vec4f(g,dot(g,vec3f(c)));
}`

/** The map's texels, then the volume's residues on each axis, -14 to 14. */
const TEXELS = 128 * 128,
  SIDE = 29,
  RESIDUES = SIDE ** 3,
  THREADS = TEXELS + RESIDUES

/** Per thread: a texel of the map — its coordinate moved by whole periods, which the read folds —
 *  or a residue of the volume, read now and as `develop` read it; the reads that differ counted, and
 *  the reads made. */
const SHADER = wgslProgram(
  `${DEVELOP_WGSL}
@group(0) @binding(0) var<storage,read_write> tally:array<atomic<u32>,4>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;
 if(i<${TEXELS}u){
  let period=128.0*f32(i32(i%9u)-4);
  let at=vec2f(f32(i&127u),f32(i>>7u))+vec2f(period,-period)+0.25;
  atomicAdd(&tally[2],1u);
  if(any(bitcast<vec3u>(mgNoiseMap(at))!=bitcast<vec3u>(wasMap(at)))){atomicAdd(&tally[0],1u);}
  return;
 }
 let r=i-${TEXELS}u;
 if(r>=${RESIDUES}u){return;}
 let c=vec3i(i32(r%${SIDE}u),i32((r/${SIDE}u)%${SIDE}u),i32(r/${SIDE * SIDE}u))-14;
 atomicAdd(&tally[3],1u);
 if(any(bitcast<vec4u>(mgNoiseVolume(c))!=bitcast<vec4u>(wasVolume(c)))){atomicAdd(&tally[1],1u);}
}`,
  [NOISE_WGSL],
)

test('the noise reads each lattice direction of its map and its volume as develop did, bit for bit', async () => {
  const { values, errors } = await computeOnDawn(SHADER, 16, Math.ceil(THREADS / 64), {
    words: 'u32',
  })
  assert.deepEqual(errors, [])
  assert.deepEqual(values, [0, 0, TEXELS, RESIDUES])
})
