import type { TrackedRoot } from './objectTable.ts'

/** The cut's roots at the head of the lists joined to them: how many. One for as long as each stands
 *  at its rank. */
export interface JoinedHead {
  readonly length: number
}

const heads = new WeakMap<readonly TrackedRoot[], JoinedHead>()

/** `list` names the roots of `head`, then the stand-ins drawn (`createHlodObjects`). */
export function joinedTo(head: JoinedHead, list: readonly TrackedRoot[]) {
  heads.set(list, head)
  return list
}

/** How many roots `list` has in common with the list `read` — then `count` long —, from the first on, each
 *  at the same rank: those of the cut, where the stand-ins alone joined or left. -1 where any may be another. */
export function sharedHead(
  read: readonly TrackedRoot[] | undefined,
  count: number,
  list: readonly TrackedRoot[],
) {
  const head = read !== list && heads.get(list)
  return head && heads.get(read!) === head && count >= head.length ? head.length : -1
}
