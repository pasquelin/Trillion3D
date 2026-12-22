/**
 * THE ORDER THE SCENE PLACED ITS MESHES IN: the number a mesh takes as a world's members find it entered (`notePlaced`,
 * `../../session/world/members.ts`), one count for every world, a mesh placed again taking a new one. Two coplanar placements
 * of equal `renderOrder` show the later placed (`coplanarLayers.ts`): its order is the scene's, never the order the session's
 * roots joined in — an object waits outside the session while its classes compile or its cut lands (`../append/classGate.ts`),
 * so the one placed first could join last, and the winner would change with the compile's timing.
 */
let last = 0
const placed = new WeakMap<object, number>()

/** `node` entered the scene: it is placed after every mesh placed before. */
export function notePlaced(node: object) {
  placed.set(node, ++last)
}

/** The number `node` took as it was placed (`notePlaced`); one placed where no world's members found it — a node the session
 *  holds of its own — takes the next as it is first asked. */
export function placedOrder(node: object | undefined) {
  if (!node) return ++last
  let at = placed.get(node)
  if (at === undefined) placed.set(node, (at = ++last))
  return at
}
