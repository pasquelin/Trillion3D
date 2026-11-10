/**
 * THE COLLISION GROUP OF A MODEL (ADD's and RAGDOLL's `owner`, `layout.ts`): one number a model,
 * given to its ragdoll's parts and to the static tiles its own skinned nodes placed — the skin at
 * rest that a cook made before a skinned model's collision was its ragdoll held as ground —, which
 * the module keeps apart, as Unreal never lets a skeletal mesh's bodies meet its own component's
 * collision. A number is never given twice: two models never share one, in any session.
 */
const groups = new WeakMap<object, number>()
let next = 0

/** `model`'s collision group, given at its first ask and kept while it lives. */
export function collisionGroupOf(model: object): number {
  let group = groups.get(model)
  if (group === undefined) groups.set(model, (group = next++))
  return group
}
