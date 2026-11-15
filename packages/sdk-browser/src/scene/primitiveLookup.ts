import type { Primitive } from '../../../sdk-core/src/contracts/geometry.ts'

/** A finder of primitives by their mesh association (`primitiveFinder`). */
type Finder = (
  association: { meshes?: number; primitives?: number } | undefined,
) => Primitive | undefined

/** The one finder of each primitives array, whoever asks it. */
const finders = new WeakMap<readonly Primitive[], Finder>()

/** What each index made over a primitives array does as one of them leaves it (`leaveManifest`). */
const followers = new WeakMap<readonly Primitive[], ((at: number, gone: Primitive) => void)[]>()

/**
 * Manifest primitives looked up by their mesh association. A `find` per mesh walked the whole
 * manifest: loading a scene with N primitives paid N². The first primitive of a key wins,
 * like `find`; a NaN key finds nothing, like `===`. ONE finder per primitives array, built once
 * for every caller: a primitive pushed on the array since is indexed at the next find, one that
 * left it (`leaveManifest`) is found no more.
 */
export function primitiveFinder(primitives: readonly Primitive[]) {
  let finder = finders.get(primitives)
  if (!finder) {
    const made = createFinder(primitives)
    followManifest(primitives, made.leave)
    finders.set(primitives, (finder = made.find))
  }
  return finder
}

/** `follow` hears each primitive that leaves `primitives` (`leaveManifest`) and the place it held:
 *  an index made over the array, which reads it on from where it stands. */
export function followManifest(
  primitives: readonly Primitive[],
  follow: (at: number, gone: Primitive) => void,
) {
  const list = followers.get(primitives)
  if (list) list.push(follow)
  else followers.set(primitives, [follow])
}

/** `gone` leaves `primitives` — no source of the session draws it any more
 *  (`../placement/append/webgpuRelease.ts`) —: out of the array, the others in their order, and out
 *  of every index made over it (`followManifest`), so a manifest that sources join and leave holds
 *  what they draw. False where the array does not hold it. */
export function leaveManifest(primitives: Primitive[], gone: Primitive) {
  const at = primitives.indexOf(gone)
  if (at < 0) return false
  primitives.splice(at, 1)
  for (const follow of followers.get(primitives) ?? []) follow(at, gone)
  return true
}

function createFinder(primitives: readonly Primitive[]) {
  const byMesh = new Map<unknown, Map<unknown, Primitive>>()
  /** `item` is found from now on, unless its key has a primitive already. */
  const add = (item: Primitive) => {
    if (Number.isNaN(item.mesh) || Number.isNaN(item.primitive)) return
    let byPrimitive = byMesh.get(item.mesh)
    if (!byPrimitive) byMesh.set(item.mesh, (byPrimitive = new Map()))
    if (!byPrimitive.has(item.primitive)) byPrimitive.set(item.primitive, item)
  }
  /** How many of the array's primitives are indexed. */
  let indexed = 0
  const find: Finder = (association) => {
    while (indexed < primitives.length) add(primitives[indexed++])
    const mesh = association?.meshes,
      primitive = association?.primitives ?? 0
    if (Number.isNaN(mesh) || Number.isNaN(primitive)) return undefined
    return byMesh.get(mesh)?.get(primitive)
  }
  /** `gone`, indexed at `at`, left the array: found no more — the first of its key indexed in its
   *  stead, as `find` would answer —, the count indexed following the array. */
  const leave = (at: number, gone: Primitive) => {
    if (at >= indexed) return
    indexed--
    const byPrimitive = byMesh.get(gone.mesh)
    if (byPrimitive?.get(gone.primitive) !== gone) return
    byPrimitive.delete(gone.primitive)
    if (!byPrimitive.size) byMesh.delete(gone.mesh)
    for (let k = 0; k < indexed; k++) {
      const item = primitives[k]
      if (item.mesh !== gone.mesh || item.primitive !== gone.primitive) continue
      add(item)
      return
    }
  }
  return { find, leave }
}

/** The name a page gives the primitive a mesh draws, `mesh/primitive` as in a cluster id; none
 *  for a NaN key, as the finder finds none. */
export function primitiveName(association: { meshes?: number; primitives?: number } | undefined) {
  const mesh = association?.meshes,
    primitive = association?.primitives ?? 0
  if (mesh === undefined || Number.isNaN(mesh) || Number.isNaN(primitive)) return undefined
  return `${mesh}/${primitive}`
}
