import { POOL_SHADER } from './poolWgsl.ts'

/** The pool's kernels whose threads race for a slot, a free slot or the frame's budget, and the threads each one has. */
const RACED = {
  updateProbes: 'atomicLoad(&work[W_HIGH])',
  allocateProbes: '(entries()+31u)/32u',
  updateAdaptive: 'atomicLoad(&work[W_HIGH])',
  allocateAdaptive: 'entries()',
  emitProbes: 'atomicLoad(&work[W_HIGH])',
} as const

/** Before the first slot is taken: a pool that holds no probe — a full update gave them all back — has its stack written as when it was made
 *  (`freshWork`), so its probes take the same slots whatever the images before it held. */
const FRESH_STACK = `
 let slots=bounce.counts.w;
 if(atomicLoad(&work[W_FREE])==slots){
  for(var at=0u;at<slots;at++){atomicStore(&work[W_STACK+at],slots-1u-at);}
 }`

/** Whether the kernel `name` runs as one thread in the ordered program (`POOL_ORDERED_SHADER`). */
export const runsInOrder = (name: string) => Object.hasOwn(RACED, name)

/** The head of the kernel `name` in `POOL_SHADER`, a thread an item. */
const headOf = (name: string) =>
  `@compute @workgroup_size(WORKGROUP_THREADS)\nfn ${name}(@builtin(global_invocation_id) id:vec3u){`

/** `shader` with the kernel `name` run by one thread over its `count` items, in their order; refused where the kernel's head is not found
 *  once: the program would race unseen. */
function inOrder(shader: string, [name, count]: readonly [string, string]) {
  const [before, body, ...others] = shader.split(headOf(name))
  if (body === undefined || others.length)
    throw new Error(`POOL_ORDER: the pool's kernel ${name} is not written as a thread an item`)
  return `${before}@compute @workgroup_size(1)
fn ${name}(){${name === 'allocateProbes' ? FRESH_STACK : ''}
 let count=${count};
 for(var item=0u;item<count;item++){${name}Of(vec3u(item,0u,0u));}
}
fn ${name}Of(id:vec3u){${body}`
}

/**
 * THE POOL'S KERNELS OF A REFERENCE (`EngineContext.reference`): `POOL_SHADER`, whose kernels that take from a shared count do it in the
 * order of their items, by one thread, never in the order the device runs its threads. Which slot holds a cell places its map in the
 * atlas, and so what the map's dither and its filtered reads round to; which probes of the last bucket the budget takes is what light the
 * image has: raced, both change from one run to the next, by a display step on some pixels (#1573). A play keeps the raced kernels, which
 * cost it less.
 */
export const POOL_ORDERED_SHADER = Object.entries(RACED).reduce(inOrder, POOL_SHADER)
