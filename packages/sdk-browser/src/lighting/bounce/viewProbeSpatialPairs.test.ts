// The spatial filter's pairs (`spatialWgsl.ts`, `spPairOf`, `spFillPairs`; #1598): what two probes give each other alone — the
// neighbour's record, its depth's weight, and, relaxed, its surface's and its way's on the screen — is made once for each pair a
// workgroup's texels hold, where it was made at every texel of every pass. Each texel reads its pair: what it gathers is the same, bit
// for bit, as what the filter made at the texel itself (the function it ran, kept here as it shipped).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { groupSpan, spatialFilterShader } from '../../modules/bounce/kit.fixture.ts'

/** The neighbour's light for a texel as the filter made it at the texel, every term of the pair with it (`60e411b69c`). */
const AT_THE_TEXEL = `
fn spGatherNeighbourAtTexel(tile:vec2i,t:vec2u,own:SpProbe,pixel:vec2u,direction:vec3f,hit:f32,relax:bool,surface:bool)->SpNeighbour{
 let none=SpNeighbour(vec4f(0.0),0.0);
 if(any(tile<vec2i(0))||any(tile>=vec2i(sp.grid.xy))){return none;}
 let atlas=vec2u(tile);
 let probe=spReadProbe(atlas);
 let position=spFilterPosition(probe.depth,own.depth);
 if(position<=0.0){return none;}
 let kept=textureLoad(gatherIn,vec2i(atlas*SP_GATHER+t),0);
 let keptHit=spHitFromCode(kept.w);
 if(keptHit<0.0){return none;}
 var angleWeight=1.0;
 if(!relax){
  let reach=select(keptHit,min(keptHit,hit),hit>=0.0);
  let toHit=probe.P+direction*reach-own.P;
  let angle=fastAcos(dot(toHit,direction)/max(length(toHit),1e-6));
  angleWeight=1.0-saturate(angle/sp.spatial.y);
 }else if(surface){
  angleWeight=spSameSurface(own,probe);
  if(angleWeight>0.0&&!spSeenOnSurface(own,pixel,probe,spPixelOf(atlas))){angleWeight=0.0;}
 }
 let weight=position*angleWeight;
 let ao=0.0;
 return SpNeighbour(vec4f(kept.rgb*weight,weight),ao);
}`
const SIDE = 4
const program = `${spatialFilterShader(SIDE, [4, 2])}\n${AT_THE_TEXEL}`
/** The offsets of the neighbours the shipped filter reads, in its order (`SP_NEIGHBOUR_OFFSETS`). */
const declared = /SP_NEIGHBOUR_OFFSETS:[^=]+=array<vec2i,12>\(([^;]*)\);/.exec(program)![1]!
const OFFSETS = [...declared.matchAll(/vec2i\((-?\d+),(-?\d+)\)/g)].map((m) => [
  Number(m[1]),
  Number(m[2]),
])

/** The point of the screen at pixel `at` and device depth `z`: a pixel's footprint 5 cm at 10 m (`viewProbeSpatialStep.test.ts`). */
const pointAt = (at: number[], z: number) => [(at[0]! * 0.005) / z, (at[1]! * 0.005) / z, -1 / z]
/** The probes' face at 10 m, 15 cm behind it from pixel 30 on, the sky at pixels 12 and 13. */
const depthAt = (x: number) => (x >= 12 && x < 14 ? 0 : x < 30 ? 10 : 10.15)

/** A 4 × 4 grid of tiles, the probe of tile (x, y) at pixel (20 + 15 (x − 1), 20 + 15 (y − 1)) on the screen; the probe of interest
 *  that of tile (1, 1), a neighbour 15 % deeper at tile (2, 0), none at (0, 2). */
const pixelOf = (tile: number[]) => [20 + 15 * (tile[0]! - 1), 20 + 15 * (tile[1]! - 1)]
const probeOf = (tile: number[], foliage: boolean) => {
  const at = pixelOf(tile)
  const depth =
    tile[0] === 2 && tile[1] === 0 ? 11.5 : tile[0] === 0 && tile[1] === 2 ? -1 : depthAt(at[0]!)
  return {
    P: pointAt([at[0]! + 0.5, at[1]! + 0.5], 1 / Math.abs(depth)),
    depth,
    N: tile[0] === 3 ? [0, 0.6, 0.8] : [0, 0, 1],
    speed: 0.5,
    foliage: foliage && tile[0] === 1 && tile[1] === 1,
    hair: false,
  }
}

test('each texel reads from its pair what the filter made at the texel, bit for bit', () => {
  const OWN = [1, 1]
  let compared = 0
  const differ = new Set<string>()
  for (const moving of [0, 0.5])
    for (const disoccluded of [0, 1])
      for (const foliage of [false, true])
        for (const code of [200, 0])
          for (const hit of [100, -1]) {
            const pixels = new Array(16).fill(0)
            for (let i = 0; i < 16; i++) {
              const at = pixelOf([i % 4, Math.floor(i / 4)])
              pixels[i] = (at[0]! | (at[1]! << 16)) >>> 0
            }
            const run = shaderRun<{
              spPairOf: (atlas: number[], k: number) => number[]
              spGatherNeighbour: (...args: unknown[]) => { light: number[]; ao: number }
              spGatherNeighbourAtTexel: (...args: unknown[]) => { light: number[]; ao: number }
            }>(program, ['spPairOf', 'spGatherNeighbour', 'spGatherNeighbourAtTexel'], {
              SP_NEIGHBOUR_OFFSETS: OFFSETS,
              sp: {
                grid: [4, 4, 4, 0],
                spatial: [1000, (10 * Math.PI) / 180, 0, 0],
                size: [80, 80, 16, 0],
              },
              spProbeOrDead: (atlas: number[]) => probeOf(atlas, foliage),
              // The list of the probes on a lit surface holds each at its own place (`spListedAtlas`).
              spListed: () => true,
              spListedAtlas: (place: number[]) => place,
              spReadProbe: (atlas: number[]) => probeOf(atlas, foliage),
              spProbeTile: (index: number) => [index % 4, Math.floor(index / 4)],
              probePixels: pixels,
              probeMoving: new Array(16).fill(0).map((_, i) => (i === 5 ? moving : 0)),
              disocclusion: new Array(16).fill(0).map((_, i) => (i === 5 ? disoccluded : 0)),
              gatherIn: {},
              textureLoad: (_texture: object, texel: number[]) => {
                const light =
                  0.05 * (1 + Math.floor(texel[0]! / SIDE) + 4 * Math.floor(texel[1]! / SIDE))
                return [light, light * 0.5, light * 0.25, code]
              },
              spHitFromCode: (c: number) => (c > 0 ? 40 : -1),
              hizOpaqueDepth: (texel: number[]) =>
                depthAt(texel[0]!) > 0 ? 1 / depthAt(texel[0]!) : 0,
              worldAt: pointAt,
            })
            const own = probeOf(OWN, foliage)
            const relax = disoccluded !== 0 || moving > 0.01
            const surface = moving > 0.01 && !own.foliage
            for (let k = 0; k < (moving > 0.01 ? 12 : 4); k++) {
              const tile = [OWN[0]! + OFFSETS[k]![0]!, OWN[1]! + OFFSETS[k]![1]!]
              for (const t of [
                [0, 0],
                [3, 2],
              ]) {
                const direction = [0.3, 0.2, Math.sqrt(1 - 0.13)]
                const pair = run.spPairOf(OWN, k)
                const read = run.spGatherNeighbour(tile, t, own, direction, hit, relax, pair)
                const made = run.spGatherNeighbourAtTexel(
                  tile,
                  t,
                  own,
                  pixelOf(OWN),
                  direction,
                  hit,
                  relax,
                  surface,
                )
                assert.deepEqual(
                  read,
                  made,
                  `moving ${moving}, disoccluded ${disoccluded}, foliage ${foliage}, code ${code}, k ${k}`,
                )
                differ.add(made.light.join(','))
                compared++
              }
            }
          }
  // Sixteen cases of each motion, four neighbours or twelve, two texels; what tells the paths apart among them — kept, none, each
  // weight, the step's none.
  assert.equal(compared, 16 * 4 * 2 + 16 * 12 * 2)
  assert.ok(differ.size >= 8, `${differ.size} distinct readings`)
})

test('a workgroup makes the pairs of every probe its texels lie in, however the gather’s side falls on its eight', () => {
  assert.deepEqual([1, 2, 4, 8, 16, 3, 12].map(groupSpan), [8, 4, 2, 1, 1, 4, 2])
  assert.match(spatialFilterShader(8, [4, 2]), /const SP_GROUP_PAIRS:u32=12u;/)
  assert.match(spatialFilterShader(3, [4, 2]), /const SP_GROUP_PAIRS:u32=192u;/)
})

test('the way on the screen reads each texel it crosses once: a short way, the same answer from fewer reads', () => {
  const walk = (behindFrom: number) => {
    const reads: number[][] = []
    const depth = (x: number) => (x < behindFrom ? 10 : 10.15)
    const { spOnSurfaceOnScreen } = shaderRun<{
      spOnSurfaceOnScreen: (...args: unknown[]) => boolean
    }>(program, ['spOnSurfaceOnScreen'], {
      hizOpaqueDepth: (texel: number[]) => {
        reads.push([...texel])
        return 1 / depth(texel[0]!)
      },
      worldAt: pointAt,
    })
    const to = [14, 8]
    const seen = spOnSurfaceOnScreen(
      [10, 8],
      pointAt([10.5, 8.5], 0.1),
      [0, 0, 1],
      0.1,
      to,
      pointAt([14.5, 8.5], 1 / depth(14)),
    )
    return { seen, reads }
  }
  // Four pixels in sixteen points: the texels 10 to 13, read once each where the fifteen points read fifteen.
  assert.deepEqual(walk(100), {
    seen: true,
    reads: [
      [10, 8],
      [11, 8],
      [12, 8],
      [13, 8],
    ],
  })
  // A step at pixel 12: met at its first point, as before.
  assert.deepEqual(walk(12), {
    seen: false,
    reads: [
      [10, 8],
      [11, 8],
      [12, 8],
    ],
  })
})
