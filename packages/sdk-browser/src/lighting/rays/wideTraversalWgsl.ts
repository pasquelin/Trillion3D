import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  rayBoxFrom,
  rayInverseDirection,
  rayTriangleHit,
  triangleRay,
} from '../../../../math/src/wgsl/geometry.ts'

/** The structs a wide tree's reader and traversal share: a box, and a child of a node (its box, the link it leads by, the items it holds, whether
 *  it exists). */
const WIDE_NODE_WGSL = wgslBlock(
  'WIDE_NODE_WGSL',
  [],
  `struct Box{low:vec3f,high:vec3f,}
struct WideChild{box:Box,offset:u32,count:u32,present:bool,}`,
)

/** The slab tests and the triangle test a traversal calls, its ray made ready once (`triangleRay`). */
export const WIDE_TRAVERSAL_WGSL = wgslBlock(
  'WIDE_TRAVERSAL_WGSL',
  [WIDE_NODE_WGSL, rayInverseDirection, rayBoxFrom, triangleRay, rayTriangleHit],
  '',
)

/**
 * What a traversal of a wide tree (`wideTraversal`) is given: the way in, how a node and its children are read, what a triangle test
 * does and what a hit leaves, and the bounds on the walk. Everything else — the slab tests, the nearest child first, the stack, the
 * retest of a popped node against the nearest hit — is written once.
 */
type WideTraversal = {
  name: string
  /** Where the ray starts, an expression: what lies before it is not walked (`rayBoxFrom`). None, from its origin. */
  from?: string
  /** Whether a ray may have no end (1e30 metres): one more than its limit is then that limit, so the nearest child is sought past twice as far. */
  endless?: boolean
  /** Parameters after `limit`, with their leading comma. */
  params: string
  returns: string
  /** The statement making `best`, the result so far. */
  start: string
  /** What a tree with no node answers, a statement. */
  empty: string
  /** The bound on the nodes a ray visits, an expression. */
  steps: string
  /** A node's bounds and a child record of a node's slot, as expressions of `node`, `slot`, `frame`. */
  box: string
  child: string
  /** A statement run once per visited node, before `box` and `child` are read: what a node's words
   *  are loaded by, so that its box and its eight children read them from there. */
  load?: string
  /** A statement run once per visited node whose `box` the ray meets nearer than the best hit, before
   *  its children are read: the words only the children need, which a node the ray misses never loads. */
  open?: string
  /** Statements run once per visited node, and where a bound ends the ray, in each loop. */
  visit: string
  stop: string
  /** The triangle test of the leaf slot `child`, each triangle `index`: the ray made ready for
   *  `rayTriangleHit` once for the walk is `rayFrame`. */
  test: string
  /** What a child the stack has no room for does to the ray, a statement: it is never dropped in
   *  silence, the ray is marked cut short. */
  overflow: string
  /** What the traversal returns. */
  answer: string
  /** The first node, an expression. */
  root: string
  /** The slots a node is read for and the items a leaf child is tested for, expressions of `node` and `child`. */
  children: string
  leaf: string
  /** The nodes the stack holds. */
  stack: number
}

/** The stack's bound a push is checked against. */
const stackBound = (t: WideTraversal) => `${t.stack}u`

/** A hook's statement on its own line at `indent`, or nothing: a traversal without one keeps its text. */
const hook = (statement: string | undefined, indent: number) =>
  statement ? `\n${' '.repeat(indent)}${statement}` : ''

/**
 * The one traversal of a wide tree, from which every ray of the engine is cast: written from this
 * text with the way a tree is read and what a hit is (`WideTraversal`) given by its caller. The ray
 * query's walk of one placement's hierarchy is its instance (`rayPlacementWgsl.ts`), the scene
 * trace's walk of a primitive's compressed tree another (`sceneTrace/sceneTraceWgsl.ts`).
 */
/** The test of a box of the walk (`low`, `high` of `box`) against the ray, from where it starts. */
const boxEntry = (t: WideTraversal, box: string) =>
  `rayBoxFrom(${box}.low,${box}.high,origin,inverse,${t.from ?? '0.0'},best.distance)`

export const wideTraversal = (t: WideTraversal) => `
fn ${t.name}(origin:vec3f,direction:vec3f,limit:f32${t.params})->${t.returns}{
 ${t.start}
 ${t.empty}
 let inverse=rayInverseDirection(direction);
 let rayFrame=triangleRay(origin,direction);
 var stack:array<u32,${stackBound(t)}>;
 var depth=0u;
 var node=${t.root};
 let steps=${t.steps};
 for(var step=0u;step<steps;step++){${hook(t.stop, 2)}${hook(t.visit, 2)}${hook(t.load, 2)}
  let frame=${t.box};
  if(${boxEntry(t, 'frame')}>best.distance){
   if(depth==0u){break;}
   depth--;node=stack[depth];continue;
  }${hook(t.open, 2)}
  var nearest=0u;
  var nearestSpan=${t.endless ? '2.0*' : ''}best.distance+1.0;
  for(var slot=0u;slot<${t.children};slot++){${hook(t.stop, 3)}
   let child=${t.child};
   if(!child.present){continue;}
   let span=${boxEntry(t, 'child.box')};
   if(span>best.distance){continue;}
   if(child.count>0u){
    for(var k=0u;k<${t.leaf};k++){
     if(k>=child.count){break;}${hook(t.stop, 5)}
     let index=child.offset+k;
     ${t.test}
    }
    continue;
   }
   if(span<nearestSpan){
    if(nearestSpan<=best.distance){
     if(depth<${stackBound(t)}){stack[depth]=nearest;depth++;}else{${t.overflow}}
    }
    nearest=child.offset;
    nearestSpan=span;
   }else if(depth<${stackBound(t)}){stack[depth]=child.offset;depth++;}else{${t.overflow}}
  }
  if(nearestSpan<=best.distance){node=nearest;continue;}
  if(depth==0u){break;}
  depth--;node=stack[depth];
 }
 return ${t.answer};
}`
