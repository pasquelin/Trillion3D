import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { doubleAsSingle } from '../../../../../math/src/wgsl/f32.ts'
import { rayBoxFrom, rayInverseDirection } from '../../../../../math/src/wgsl/geometry.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import { NODE_FIRST_CHILD, NODE_KIND, TREE_RAY_COUNT } from '../nodeLayout.ts'
import { TREE_GROUP } from '../placement/placementTree.ts'

/** Tree levels a ray walks down at most: a tree of 64-way nodes holds 2⁴² members in seven. */
const TREE_DEPTH = 8
/** Children a level holds ready, nearest first, from one scan of its node (`placementTreeWalk`). */
const WALK_LIST = 4
/** Steps a walk of the placement tree may take: a child a step, the members of every group a ray
 *  meets — a dense field along the ray included. */
export const TREE_STEPS = 1 << 16

/**
 * What differs between the rays that walk the placement tree (`placementTreeWalk`): where its nodes
 * are read, what entering a member does, and the ray's own bounds.
 */
type TreeWalk = {
  /** The tree's top node, an expression. */
  root: string
  /** The name the tree's record table is bound under: the walk reads its nodes' words, their box
   *  corners and its members by the table's own readers (`treeTableWgsl`, `treeTable.ts`). */
  table: string
  /** Statements entering placement `w`, which the walk leaves when they `return`. */
  enter: string
  /** Where the ray starts, an expression: what lies before it is not walked (`rayBoxFrom`). None, from its origin. */
  from?: string
  /** Where the ray enters placement `w`'s world box, an expression of `w` past `best.distance` where it
   *  meets none: a member it misses is passed by before anything of it is read. A host that reads
   *  no member's box leaves it out, and enters each to test its own. */
  entry?: string
  /** A statement before each step, which may end the walk (`done=true;break;`); and one per child read. */
  stop: string
  visit: string
  /** The bound on the walk's steps, an expression. */
  steps: string
  /** Where the ray enters the box of the block of `TREE_BLOCK` members that holds the member slot of the name given, an expression, past the best hit where it misses it.
   *  Unset, the members are tested one by one. */
  block?: (slot: string) => string
  /** What a walk cut short by its steps, not by the tree's end, does: a statement. */
  cut: string
  /** How far a cell's box is grown on every side, an expression of the names of its two corners
   *  (`low`, `high`): what the ray meets lies that near it — a line within its reach. Unset, the
   *  boxes as the tree holds them. */
  grow?: (low: string, high: string) => string
}

/** The constants the walk reads: its depth, the words of a tree node it reads, its group kind, and
 *  the slot no placement holds (`NO_INDEX`), with the functions of its cast (`placementTreeCast`). */
export const PLACEMENT_TREE_WALK_WGSL = wgslBlock(
  'PLACEMENT_TREE_WALK_WGSL',
  [rayBoxFrom, rayInverseDirection, doubleAsSingle, NO_INDEX],
  wgslConsts({
    WALK_DEPTH: TREE_DEPTH,
    WALK_LIST,
    WALK_HELD: TREE_DEPTH * WALK_LIST,
    WALK_NODE_COUNT: TREE_RAY_COUNT,
    WALK_NODE_FIRST: NODE_FIRST_CHILD,
    WALK_NODE_KIND: NODE_KIND,
    WALK_GROUP: TREE_GROUP,
  }),
)

/** The entry `e` of the cell's child the walk's scan reads at `k`, by its box, grown where the walk
 *  grows its cells (`TreeWalk.grow`). A child that holds nothing — the refit's empty box, its bounds
 *  crossed (`../tree/treeRefitWgsl.ts`) — is passed by, as one the ray misses: the slab test takes
 *  each axis's two planes in either order and would read it as the whole world, met from the ray's
 *  start. */
const childEntry = (t: TreeWalk) => {
  const from = t.from ?? '0.0',
    [low, high] = t.grow ? ['cellLow-grown', 'cellHigh+grown'] : ['cellLow', 'cellHigh'],
    grown = t.grow ? `let grown=vec3f(${t.grow('cellLow', 'cellHigh')});\n     ` : ''
  return `let cellLow=${t.table}Low(first+k);
     let cellHigh=${t.table}High(first+k);
     if(any(cellLow>cellHigh)){continue;}
     ${grown}let e=rayBoxFrom(${low},${high},origin,inverse,${from},best.distance);`
}

/** The walk's levels declared, its first level, and the head of each step. */
const walkHeadWgsl = (t: TreeWalk) => `
  var at:array<u32,WALK_DEPTH>;
  var held:array<u32,WALK_HELD>;
  var heldEntry:array<f32,WALK_HELD>;
  var size:array<u32,WALK_DEPTH>;
  var taken:array<u32,WALK_DEPTH>;
  var last:array<u32,WALK_DEPTH>;
  var lastEntry:array<f32,WALK_DEPTH>;
  var more:array<bool,WALK_DEPTH>;
  var level=0u;
  var step=0u;
  var done=false;
  at[0]=${t.root};
  size[0]=0u;
  taken[0]=0u;
  last[0]=NO_INDEX;
  more[0]=true;
  while(step<${t.steps}){
   ${t.stop}
   let node=at[level];
   let count=${t.table}Word(node,WALK_NODE_COUNT);
   let first=${t.table}Word(node,WALK_NODE_FIRST);
   let group=${t.table}Word(node,WALK_NODE_KIND)==WALK_GROUP;
   `

/** The members of a group a ray tests one box for before theirs, where a host keeps those boxes (`TreeWalk.block`). */
export const TREE_BLOCK = 8

/** The members of a block the ray misses, passed by as one, its box a step of the walk; none where the host keeps no block's box. */
const blockStep = (t: TreeWalk) =>
  t.block
    ? `
     let slot=first+k;
     if((k==0u||slot%${TREE_BLOCK}u==0u)&&${t.block('slot')}>best.distance){k+=${TREE_BLOCK - 1}u-slot%${TREE_BLOCK}u;continue;}`
    : ''

/** A group's next member, entered in turn, where the ray meets it. */
const walkGroupWgsl = (t: TreeWalk) => `if(group){
    // In one loop: the node's words are read once, a dense group's members being most of a ray's boxes.
    for(var k=0u;k<count&&step<${t.steps};k++){
     ${t.stop}
     step++;
     ${t.visit}${blockStep(t)}
     let w=${t.table}Member(first+k);
     if(w!=NO_INDEX${t.entry ? `&&${t.entry}<=best.distance` : ''}){
      ${t.enter}
     }
    }
    if(done||step>=${t.steps}){break;}
    if(level==0u){done=true;break;}
    level--;
    continue;
   }
`

/** The scan of a node: its nearest children met before the best hit, held in order. */
const walkScanWgsl = (t: TreeWalk) => `   if(taken[level]>=size[level]){
    if(!more[level]){
     if(level==0u){done=true;break;}
     level--;
     continue;
    }
    // The nearest children after the last kept, met before the best hit, held in order.
    var n=0u;
    var over=false;
    for(var k=0u;k<count;k++){
     if(step>=${t.steps}){break;}
     ${t.stop}
     step++;
     ${t.visit}
     ${childEntry(t)}
     let after=last[level]==NO_INDEX||e>lastEntry[level]||(e==lastEntry[level]&&k>last[level]);
     if(!(e<=best.distance)||!after){continue;}
     if(n==WALK_LIST&&!(e<heldEntry[level*WALK_LIST+n-1u])){over=true;continue;}
     if(n==WALK_LIST){over=true;n--;}
     var j=n;
     while(j>0u&&e<heldEntry[level*WALK_LIST+j-1u]){
      held[level*WALK_LIST+j]=held[level*WALK_LIST+j-1u];
      heldEntry[level*WALK_LIST+j]=heldEntry[level*WALK_LIST+j-1u];
      j--;
     }
     held[level*WALK_LIST+j]=k;
     heldEntry[level*WALK_LIST+j]=e;
     n++;
    }
    if(done||step>=${t.steps}){break;}
    size[level]=n;
    taken[level]=0u;
    more[level]=over;
    if(n>0u){last[level]=held[level*WALK_LIST+n-1u];lastEntry[level]=heldEntry[level*WALK_LIST+n-1u];}
    continue;
   }
`

/** The next child held, entered, and the answer of a walk that ran out of steps. */
const walkEnterWgsl = (t: TreeWalk) => `   let slot=level*WALK_LIST+taken[level];
   taken[level]++;
   // Past the best hit: so is every child after it, kept or not.
   if(!(heldEntry[slot]<=best.distance)){taken[level]=size[level];more[level]=false;continue;}
   let k=held[slot];
   if(level+1u<WALK_DEPTH){
    level++;
    at[level]=first+k;
    size[level]=0u;
    taken[level]=0u;
    last[level]=NO_INDEX;
    more[level]=true;
   }
  }
  // A walk that ran out of steps, not of tree, answers nothing it can vouch for.
  if(!done){${t.cut}}`

/**
 * THE ONE WALK OF THE PLACEMENT TREE BY A RAY (`../placement/placementTree.ts`): FRONT TO BACK, from its top. One scan of a
 * cell reads its nodes' boxes and keeps the `WALK_LIST` nearest the ray meets before the best hit (`best`), by entry then
 * index — a child that holds nothing, its box crossed, never kept (`childEntry`) —; the walk enters them
 * in that order, and a kept child past the best hit ends the node: every later one is farther. A node with
 * more children met than its list holds is scanned again from after the last one kept. So a ray's budget
 * goes to the surfaces nearest it: in index order, a long ray across a dense field spent it on the far
 * patches it met first. A group's members are entered in turn, once each, the ones a host's box test (`entry`) misses
 * passed by: a ray that crosses the many boxes of a dense group would scan it again for each list of them.
 *
 * A node's children are those a ray walks (`TREE_RAY_COUNT`): the groups of HLOD actors, whose
 * placements no ray meets, cost it no box.
 *
 * A level holds its node, its list (`WALK_LIST` indices and entries), how many it holds and has entered,
 * the last kept and whether the scan left any out: `2 · WALK_LIST + 6` words, `WALK_DEPTH` levels. Cost: a
 * scan is `count` box tests (at most `TREE_SPAN`), a step and a `visit` each — as one child each cost in
 * index order —, entering a child none; a node is scanned again only where more than `WALK_LIST` of its
 * children lie nearer than every hit they hold. The walk is bounded by `steps`, a unit a box.
 *
 * The ray query (`../../../lighting/rays/rayQueryWgsl.ts`) and the scene trace
 * (`../../../lighting/rays/sceneTrace/sceneTraceWgsl.ts`) walk it so, reading the tree in its record
 * table (`treeTable.ts`). The text is a function's body: it reads `origin`, `inverse` and `best`, and
 * declares `at`, `held`, `heldEntry`, `size`, `taken`, `last`, `lastEntry`, `more`, `slot`, `level`,
 * `step` and `done`.
 */
const placementTreeWalk = (t: TreeWalk) =>
  walkHeadWgsl(t) + walkGroupWgsl(t) + walkScanWgsl(t) + walkEnterWgsl(t)

/** What a ray cast through the placement tree is given beside the walk's own hooks
 *  (`placementTreeCast`): the eye's exact position as the words the ray holds it in (`vec4u` of the
 *  x and y doubles, `vec2u` of the z), the ray's origin from the eye (the eye itself when unset), its
 *  direction, and the placements a packing holds. */
type TreeCast = TreeWalk & {
  eyeXY: string
  eyeZ: string
  offset?: string
  direction: string
  placements: string
}

/** The eye, `eyeXY` the words of its x and y doubles and `eyeZ` those of its z, as the tree's boxes and a ray's origin round it. */
export const eyeAsSingle = (eyeXY: string, eyeZ: string) =>
  `vec3f(doubleAsSingle(${eyeXY}.xy),doubleAsSingle(${eyeXY}.zw),doubleAsSingle(${eyeZ}))`

/**
 * THE ONE CAST OF A RAY THROUGH THE PLACEMENT TREE, in a function's body: the ray's origin rounded
 * to single precision from the eye — the tree's boxes are world boxes in single precision, grown past
 * its rounding, so the ray meets them from its origin rounded so, its distances those of the exact
 * origin —, then the walk (`placementTreeWalk`) of the tree from its top; a packing too small for a
 * tree (`root` none) enters its placements in turn. Reads `best`; declares `origin` and `inverse`
 * with the walk's.
 */
export const placementTreeCast = (t: TreeCast) => {
  const eye = eyeAsSingle(t.eyeXY, t.eyeZ)
  return ` let origin=${t.offset ? `${eye}+${t.offset}` : eye};
 let inverse=rayInverseDirection(${t.direction});
 if(${t.root}==NO_INDEX){
  for(var w=0u;w<${t.placements};w++){${t.entry ? `if(${t.entry}<=best.distance){${t.enter}}` : t.enter}}
 }else{
${placementTreeWalk(t)}
 }`
}
