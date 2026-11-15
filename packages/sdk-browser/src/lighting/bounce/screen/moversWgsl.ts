import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { doubleAsSingle } from '../../../../../math/src/wgsl/f32.ts'
import { rayBoxSpan, rayInverseDirection } from '../../../../../math/src/wgsl/geometry.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { eyeAsSingle } from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import {
  SCENE_CULL_HIGH,
  SCENE_CULL_LEFT_OUT,
  SCENE_CULL_LOW,
  SCENE_CULL_MOVED,
  SCENE_CULL_WORDS,
  sceneTraceParamsWgsl,
} from '../../rays/sceneTrace/sceneTraceWgsl.ts'

/**
 * THE MOVERS' CLUSTERS OF AN IMAGE: the boxes, gathered by the world's cells, of the placements whose pose moved since the last drawn frame,
 * which the radiance cache's rays pass by (`ST_SKIP_MOVING`, `../probeRayTracedWgsl.ts`): a ray of the screen probes that the cache would answer
 * past its reach, and that crosses one of these boxes, is traced on through the scene to where it leaves it (`spMoversReach`), so what a mover
 * gives and hides along it is this image's. No ray tests every placement: it tests the clusters, `MOVER_CLUSTERS` at most.
 *
 * Listed once an image a pose moved, before the scene stage, from the scene trace's culling (`../../rays/sceneTrace/sceneCullWgsl.ts`), which
 * tells each placement's motion beside its word and keeps its world box: a thread a placement (`listMovers`), past the list's clearing
 * (`clearMovers`). A placement that moved, that a ray may meet and whose box is known joins the cluster of its box's centre's cell
 * (`MOVER_CELL` metres a side): the cell's key held by the first free cluster from its hash on, the box its cluster holds grown to hold
 * its own (each corner's coordinate kept as a word whose order is the float's, `moverOrder`, the low ones complemented, so that one
 * `atomicMax` grows either from the cleared zeros). Past `MOVER_CLUSTERS` cells a mover's box grows the cluster its hash names: a hundred
 * movers spread over the world make bigger boxes, which more rays cross and are traced on through, never more boxes a ray tests.
 *
 * Words: the head — the clusters held, a bit each, then three spare —, then `MOVER_WORDS` a cluster: its cell's key, the low corner's
 * words, a spare, the high corner's words. The reader binds them as a uniform (`SpMovers`): two `vec4u` a cluster after the head.
 *
 * THE MOVERS' LIGHT (`MOVER_LIGHT_WORDS`, `moverRaysWgsl.ts`), cleared with the list: what the screen probes' rays that met each cluster
 * found there this image, by the face of its box they entered by — `MOVER_FACES` a cluster, `MOVER_FACE_WORDS` a face (the three channels and
 * the rays' weight, each a sum of 64 bits: its low word, then its high one).
 */
export const MOVER_CLUSTERS = 32
/** The side of the world's cells the movers are gathered by, in metres: the parts of one vehicle in one cluster, two vehicles a cell apart in two. */
const MOVER_CELL = 8
const MOVERS_HEAD = 4,
  MOVER_WORDS = 8
/** The words of the list. */
export const MOVERS_WORDS = MOVERS_HEAD + MOVER_CLUSTERS * MOVER_WORDS
/** The faces of a cluster's box (two an axis: the low one, entered going up the axis, then the high one), and the words of a face's light. */
export const MOVER_FACES = 6,
  MOVER_FACE_WORDS = 8
/** The words of the movers' light. */
export const MOVER_LIGHT_WORDS = MOVER_CLUSTERS * MOVER_FACES * MOVER_FACE_WORDS

/** The listing's bindings, its one group: the list written, the scene trace's parameters and its table, which holds the culling's words, and
 *  the movers' light, which the listing clears. */
export const MOVERS_BINDING = { movers: 0, params: 1, table: 2, light: 3 } as const

/** The listing's entries: the clearing of the list and of the movers' light, then the listing a thread a placement. */
export const CLEAR_MOVERS = 'clearMovers',
  LIST_MOVERS = 'listMovers'

const MOVERS_CONSTS = wgslBlock(
  'MOVERS_CONSTS',
  [],
  `${wgslConsts({ MOVER_CLUSTERS, MOVERS_HEAD, MOVER_WORDS })}
const MOVER_CELL_INVERSE:f32=${wgslF32(1 / MOVER_CELL)};`,
)

/** The program that lists the movers' clusters (`clearMovers`, then `listMovers`). */
export const MOVERS_WGSL = wgslProgram(
  `${wgslConsts({
    MOVER_CULL_WORDS: SCENE_CULL_WORDS,
    MOVER_CULL_LOW: SCENE_CULL_LOW,
    MOVER_CULL_HIGH: SCENE_CULL_HIGH,
    MOVER_CULL_LEFT_OUT: SCENE_CULL_LEFT_OUT,
    MOVER_CULL_MOVED: SCENE_CULL_MOVED,
  })}
@group(0) @binding(${MOVERS_BINDING.movers}) var<storage,read_write> movers:array<atomic<u32>>;
@group(0) @binding(${MOVERS_BINDING.table}) var<storage,read> stTable:array<u32>;
@group(0) @binding(${MOVERS_BINDING.light}) var<storage,read_write> moverLight:array<atomic<u32>>;
/** The word a coordinate is kept as: its float's order as a word's — a positive float's bits with the top one set, a negative one's complemented. */
fn moverOrder(x:f32)->u32{
 let bits=bitcast<u32>(x);
 return select(bits|0x80000000u,0xffffffffu^bits,(bits&0x80000000u)!=0u);
}
/** The key of the world's cell \`centre\` stands in, never zero (a cluster's zero key is a free one). */
fn moverCellKey(centre:vec3f)->u32{
 let cell=vec3u(vec3i(floor(centre*MOVER_CELL_INVERSE)));
 return ((cell.x*73856093u)^(cell.y*19349663u)^(cell.z*83492791u))|1u;
}
/** The cluster of the cell \`key\`: the one that holds it, else the first free one from its hash on, taken; past them all, its hash's. */
fn moverCluster(key:u32)->u32{
 for(var i=0u;i<MOVER_CLUSTERS;i++){
  let c=(key+i)%MOVER_CLUSTERS;
  let held=atomicCompareExchangeWeak(&movers[MOVERS_HEAD+c*MOVER_WORDS],0u,key);
  if(held.exchanged||held.old_value==key){return c;}
 }
 return key%MOVER_CLUSTERS;
}
@compute @workgroup_size(WORKGROUP_THREADS) fn ${CLEAR_MOVERS}(@builtin(global_invocation_id) id:vec3u){
 if(id.x<arrayLength(&movers)){atomicStore(&movers[id.x],0u);}
 if(id.x<arrayLength(&moverLight)){atomicStore(&moverLight[id.x],0u);}
}
@compute @workgroup_size(WORKGROUP_THREADS) fn ${LIST_MOVERS}(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let w=flatIndex(id,n,WORKGROUP_THREADS);
 if(w>=stParams.placements){return;}
 let at=stParams.cullWord+w*MOVER_CULL_WORDS;
 let word=stTable[at];
 // A placement no ray meets this image is in no ray's way.
 if((word&MOVER_CULL_MOVED)==0u||(word&MOVER_CULL_LEFT_OUT)!=0u){return;}
 let low=bitcast<vec3f>(vec3u(stTable[at+MOVER_CULL_LOW],stTable[at+MOVER_CULL_LOW+1u],stTable[at+MOVER_CULL_LOW+2u]));
 let high=bitcast<vec3f>(vec3u(stTable[at+MOVER_CULL_HIGH],stTable[at+MOVER_CULL_HIGH+1u],stTable[at+MOVER_CULL_HIGH+2u]));
 // A box the culling does not know (unbounded) is in no cluster.
 if(all(low==high)){return;}
 let c=moverCluster(moverCellKey((low+high)*0.5));
 let o=MOVERS_HEAD+c*MOVER_WORDS;
 for(var a=0u;a<3u;a++){
  atomicMax(&movers[o+1u+a],0xffffffffu^moverOrder(low[a]));
  atomicMax(&movers[o+5u+a],moverOrder(high[a]));
 }
 atomicOr(&movers[0],1u<<c);
}`,
  [
    sceneTraceParamsWgsl(0, MOVERS_BINDING.params),
    MOVERS_CONSTS,
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
  ],
)

/**
 * THE LIST AS ITS READERS BIND IT, the uniform at `binding` of group 0 (`SpMovers`): the clusters held (`spMovers.held.x`, a bit each) and the
 * world box of cluster `c`, in single precision (`spMoverLow`, `spMoverHigh`: the coordinates its words keep, `moverOrder`'s inverse).
 */
export const spMoversList = (binding: number) =>
  wgslBlock(
    `spMoversList(${binding})`,
    [MOVERS_CONSTS],
    `struct SpMovers{held:vec4u,clusters:array<vec4u,${2 * MOVER_CLUSTERS}>,}
@group(0) @binding(${binding}) var<uniform> spMovers:SpMovers;
/** The coordinate a cluster's word keeps (\`moverOrder\`'s inverse). */
fn spMoverCoordinate(word:u32)->f32{return bitcast<f32>(select(0xffffffffu^word,word&0x7fffffffu,(word&0x80000000u)!=0u));}
fn spMoverLow(c:u32)->vec3f{
 let lows=spMovers.clusters[2u*c];
 return vec3f(spMoverCoordinate(0xffffffffu^lows.y),spMoverCoordinate(0xffffffffu^lows.z),spMoverCoordinate(0xffffffffu^lows.w));
}
fn spMoverHigh(c:u32)->vec3f{
 let highs=spMovers.clusters[2u*c+1u];
 return vec3f(spMoverCoordinate(highs.y),spMoverCoordinate(highs.z),spMoverCoordinate(highs.w));
}`,
  )

/**
 * `spMoversReach(origin,d,end)`: where a ray of the screen probes from \`origin\` (from the eye, as the scene trace takes it) along \`d\`, which the
 * scene stage traces to \`end\` and the radiance cache answers past it, is to be traced to instead: past \`end\` to where it leaves the farthest
 * mover's cluster it crosses there (no further than the furthest a ray looks, \`spMaxTrace\`), the cache holding no mover; \`end\` where it crosses
 * none, and wherever no pose moved since the last drawn frame (\`SP_FLAG_POSES_MOVING\`): the list is then neither read nor listed, a still world's
 * rays the same. Its origin is taken to the world in single precision from the eye, as the tree's boxes and the culling's are
 * (\`eyeAsSingle\`). Cost, where a pose moved: a word, then two \`vec4u\` and a slab test a cluster held, \`MOVER_CLUSTERS\` at most. The
 * list is the uniform at \`binding\` of group 0; the program lists the scene trace (\`stParams\`) and the screen probes' common text.
 */
export const spMoversWgsl = (binding: number) =>
  wgslBlock(
    `spMovers(${binding})`,
    [spMoversList(binding), doubleAsSingle, rayInverseDirection, rayBoxSpan],
    `fn spMoversReach(origin:vec3f,d:vec3f,end:f32)->f32{
 if(!spFlag(SP_FLAG_POSES_MOVING)){return end;}
 let start=${eyeAsSingle('stParams.eyeXY', 'stParams.eyeZ')}+origin;
 let inverse=rayInverseDirection(d);
 let most=spMaxTrace();
 var reached=end;
 var held=spMovers.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let span=rayBoxSpan(spMoverLow(c),spMoverHigh(c),start,inverse);
  if(span.x<=span.y&&span.y>end&&span.x<most){reached=max(reached,min(span.y,most));}
 }
 return reached;
}`,
  )
