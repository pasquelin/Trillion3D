import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { GROUP_GRID_WGSL } from '../../../gpu/dispatch/grid.ts'
import { COMPUTE, computeBufferEntry } from '../../../gpu/core/computeBindings.ts'
import { COUNTER } from './floorWgsl.ts'

/** The arming group's bindings in group 0: past every binding of the selection's (`bindings.ts`,
 *  `DAG_BINDING`, which ends at `edges`, 13), so no two variables of the module share one. */
export const DAG_ARM_BINDING = { work: 14, args: 15 } as const

/** The arming group's entries: the lists' work and the dispatch arguments. */
export const dagArmEntries = (work: GPUBuffer, args: GPUBuffer): GPUBindGroupEntry[] => [
  { binding: DAG_ARM_BINDING.work, resource: { buffer: work } },
  { binding: DAG_ARM_BINDING.args, resource: { buffer: args } },
]

/**
 * The cut's indirect dispatch arguments, armed inside its pass. Seven lists have no bound the
 * layout knows — the candidates, the visible clusters, the two post lists (`postPassWgsl.ts`) and
 * the three descent queues (`levelWgsl.ts`) —, and the kernels that fill or count them write each
 * list's group count, x and y, in `work` (`armGroups`, `openSlice`). A kernel that dispatches over a
 * list reads its argument from `args`, a buffer the selection's group does not bind: an indirect
 * dispatch may not read a buffer the groups its pipeline uses bind writable, and only this kernel's
 * own group binds `args`, writable.
 *
 * Each run copies the counts, one record each, `[x, y, 1]`: a record is read by the dispatch
 * that follows the run after its list was filled, and a record copied before its list is complete
 * is copied again before anything reads it. z has been one since the buffer was made. The visible
 * list holds one workgroup at least, as a queue does: its first thread writes what an empty list
 * leaves too, and a queue's first thread clears the queue the level after next fills. One lane per
 * list, one workgroup: a dispatch of the pass in place of a copy that cut it.
 *
 * An entry point of the cut's module (`shader.ts`), compiled in the batch of its stages
 * (`../stages.ts`): it never waits behind a compile asked after them. Its group is its own, at
 * bindings the selection's group leaves free (`DAG_ARM_BINDING`), and its list words are the
 * pipeline's overrides, which no other stage reads: the words from the first frame counter
 * (`DAG_ARM_CONSTANTS`), the group binding `work` from there, so every descent arms with one.
 */
/** The lists `dagArm` arms, in the order of their records in `args`: its lanes, one a list. The
 *  descent queues lie in `work` in this order from `QUEUE_GROUPS`. */
const ARMED = [
  'visible',
  'cand',
  'postNodes',
  'postClusters',
  'queue0',
  'queue1',
  'queue2',
] as const
/** Bytes of one indirect record: x, y, z. */
const RECORD_BYTES = 12
const recordOf = (list: (typeof ARMED)[number]) => ARMED.indexOf(list) * RECORD_BYTES
const laneOf = (list: (typeof ARMED)[number]) => ARMED.indexOf(list)
const FIRST_QUEUE = laneOf('queue0')

export const DAG_ARM_WGSL = wgslBlock(
  'DAG_ARM_WGSL',
  [],
  `@group(0) @binding(${DAG_ARM_BINDING.work}) var<storage, read> armWork:array<u32>;
@group(0) @binding(${DAG_ARM_BINDING.args}) var<storage, read_write> armArgs:array<u32>;
override VISIBLE_GROUPS:u32;
override CAND_GROUPS:u32;
override POST_NODE_GROUPS:u32;
override POST_CLUSTER_GROUPS:u32;
override QUEUE_GROUPS:u32;
@compute @workgroup_size(${ARMED.length}) fn dagArm(@builtin(local_invocation_index) list:u32){
 var at=VISIBLE_GROUPS;
 if(list==${laneOf('cand')}u){at=CAND_GROUPS;}
 if(list==${laneOf('postNodes')}u){at=POST_NODE_GROUPS;}
 if(list==${laneOf('postClusters')}u){at=POST_CLUSTER_GROUPS;}
 if(list>=${FIRST_QUEUE}u){at=QUEUE_GROUPS+2u*(list-${FIRST_QUEUE}u);}
 let least=select(0u,1u,list==${laneOf('visible')}u||list>=${FIRST_QUEUE}u);
 armArgs[list*3u]=max(armWork[at],least);
 armArgs[list*3u+1u]=max(armWork[at+1u],least);
}`,
)

/** What the kernels that fill or count a list write for the arming kernel: each list's group
 *  count, x then y, in `work`. */
export const DAG_ARM_LISTS_WGSL = wgslBlock(
  'DAG_ARM_LISTS_WGSL',
  [GROUP_GRID_WGSL],
  `/** THE ONE COUNT TO DISPATCH ARGUMENT: \`groups\` workgroups in rows (\`groupGrid\`), x then y at
 *  \`work[at]\`, as the arming kernel copies them; none for zero. */
fn armGroups(at:u32,groups:u32){let g=groupGrid(groups);atomicStore(&work[at],g.x);atomicStore(&work[at+1u],g.y);}`,
)

/** Byte offset of each list's record in `args`: the order `dagArm` writes them in (`ARMED`). */
export const DAG_ARGS = {
  /** The visible clusters (`finishWgsl.ts`): the longer of the two lists. */
  visible: recordOf('visible'),
  cand: recordOf('cand'),
  /** The post lists' (`postPassWgsl.ts`): no workgroup for an empty one. */
  postNodes: recordOf('postNodes'),
  postClusters: recordOf('postClusters'),
  /** The descent queues', one record each (`levelWgsl.ts`, `queueGroups`). */
  queues: [recordOf('queue0'), recordOf('queue1'), recordOf('queue2')],
} as const
/** `args` as made: a record a list, each one deep, none of them a workgroup yet. */
export const DAG_ARGS_INITIAL = new Uint32Array(ARMED.length * 3).map((_, at) =>
  at % 3 === 2 ? 1 : 0,
)

/** The words of the lists `dagArm` arms, its pipeline's overrides, from the first frame counter
 * its group binds (`COUNTER`): the same for every descent, whatever lies before its counters in
 * `work` — the camera cut binds it from them (`dagWorkLayout`, `base`) —, so one pipeline arms
 * every cut of a module whatever its size, where the words behind its masks compiled one more at
 * each size a growth gave the cut. */
export const DAG_ARM_CONSTANTS = {
  VISIBLE_GROUPS: COUNTER.visibleGroups,
  CAND_GROUPS: COUNTER.candGroups,
  POST_NODE_GROUPS: COUNTER.postNodeGroups,
  POST_CLUSTER_GROUPS: COUNTER.postClusterGroups,
  QUEUE_GROUPS: COUNTER.queueGroups,
} as const

/**
 * What the pipe of `dagArm` is made of in a descent whose `work` starts with the frame counters
 * (`counterBase` 0): its group, which binds the work and the arguments alone, and the words of the
 * lists it arms, its pipeline's overrides (`DAG_ARM_CONSTANTS`).
 */
function armPipeOf() {
  return {
    groups: [
      [
        computeBufferEntry(DAG_ARM_BINDING.work, 'read-only-storage', COMPUTE),
        computeBufferEntry(DAG_ARM_BINDING.args, 'storage', COMPUTE),
      ],
    ],
    constants: DAG_ARM_CONSTANTS,
  }
}

let armPipe: ReturnType<typeof armPipeOf> | undefined
export const dagArmPipe = () => (armPipe ??= armPipeOf())
