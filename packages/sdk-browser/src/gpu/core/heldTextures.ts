import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { ledgerAdmitted } from './deviceLedger.ts'
import { retire } from './frameRetire.ts'
import { countingAllocator, gpuAllocator, type ResourceAllocator } from './resourceAllocator.ts'

/** The textures a view names (`ResourceAllocator`), with the allocator that holds them and the bytes
 *  they take. */
export type AllocatedTextures<List extends object> = List & {
  readonly allocator: ReturnType<typeof gpuAllocator>
  readonly bytes: number
}

/** The textures `list` names, made on `device` under `label`, with their allocator and their bytes. A
 *  refusal midway leaves nothing behind. */
function allocatedTextures<List extends object>(
  device: GPUDevice,
  label: string,
  list: (allocator: ResourceAllocator) => List,
): AllocatedTextures<List> {
  const allocator = gpuAllocator(device, label)
  try {
    return { ...list(allocator), allocator, bytes: allocator.bytes() }
  } catch (error) {
    allocator.destroy()
    throw error
  }
}

/** The bytes the textures `list` names would take, counted and not made: what a view asks the device's
 *  budget for (`ledgerAdmitted`), the same list as the one it makes them from. */
function listedBytes(list: (allocator: ResourceAllocator) => unknown) {
  const counting = countingAllocator()
  list(counting)
  return counting.bytes()
}

/** What held textures ask to make the textures `list` names (`createHeldTextures`' request): their
 *  bytes, counted and not made; `what` they are, named where the device's budget refuses them; and
 *  their making on `device` under `label`. */
export function textureRequest<List extends object>(
  device: GPUDevice,
  label: string,
  what: string,
  list: (allocator: ResourceAllocator) => List,
) {
  return {
    asked: listedBytes(list),
    what,
    make: () => allocatedTextures(device, label, list),
  }
}

/** What a set of resources is, beside its buffers and textures: the key it was made for (the values it depends on, compared one by
 *  one), its bytes and the means of giving it back. */
export interface HeldSet {
  readonly key: readonly unknown[]
  readonly bytes: number
  dispose(): void
}

/** What `ensureSet` answers for a set it finds held, made once for the set and let go with it: a call that finds its set
 *  allocates nothing. */
const answers = new WeakMap<HeldSet, { readonly resources: HeldSet }>()

/** `ensureSet`'s answer for `held`, found for what is asked: the record held for it (`answers`). What a caller that compares
 *  the parts of its key with `held.key` in place hands back where they are the same, its ask — the key, the options, the
 *  closures that would make the set — not made. */
export function heldAnswer<T extends HeldSet>(held: T): { resources?: T; why?: string } {
  return entryOf(answers, held, answerOf) as { resources: T }
}
const answerOf = (resources: HeldSet) => ({ resources })

/** Whether the key `held` was made for is `key`, part by part, compared in place. */
function sameKey(held: readonly unknown[], key: readonly unknown[]) {
  if (held.length !== key.length) return false
  for (let at = 0; at < key.length; at++) if (held[at] !== key[at]) return false
  return true
}

/**
 * A key a set is asked for, of `length` parts: its asker writes its ask into it in place at each ask, in the one order of the
 * set's key, then compares it with the key of the set it holds (`heldFor`) and, where that set is not for it, hands it to the
 * set's making, which keeps a copy as the key of the set it makes (`keyCopy`) — one list of the parts, where an ask compared
 * them in one order and its making listed them again in a literal of its own. A module keeps one a kind of set, made by
 * `frameRecord`; a part that names an object is let go once the ask is answered.
 */
export const askedKey = (length: number): unknown[] => Array.from({ length }, () => undefined)

/** Whether `held` was made for the key `asked` (`askedKey`), part by part, compared in place. */
export const heldFor = <T extends HeldSet>(
  held: T | undefined,
  asked: readonly unknown[],
): held is T => held !== undefined && sameKey(held.key, asked)

/** The key of the set made for `asked` (`askedKey`): a copy, the asked key being written again at the next ask. */
export const keyCopy = (asked: readonly unknown[]): readonly unknown[] => asked.slice()

/** What a set is asked for (`ensureSet`): the key it is made for, what the budget names where it refuses it, the label of its
 *  allocations, and whether a set held for another key holds what is asked all the same (`fits`). */
interface SetAsk<Held> {
  key: readonly unknown[]
  what: string
  label: string
  fits?: (held: Held) => boolean
}

/**
 * The resources `allocate` names, for `key`: `held` where it is for that key, else made, those held given back (retired,
 * the image being encoded may still name them) — where the device's budget leaves room (`ledgerAdmitted`); none where it
 * does not, with the reason. Asked for anew, `held` is given back whichever answers: its caller holds what is answered, none
 * included, never `held` again. The bytes the budget is asked for are the allocations themselves, counted. `extend` adds to
 * what is made what is not an allocation (an upload, the writers over its buffers): it runs only on a making.
 * `fits`, given, keeps `held` too when it says the held set already holds what is asked (a set that only grows). Found
 * held, the set is answered by a record held for it (`heldAnswer`), nothing made.
 */
export function ensureSet<S extends object, X extends object = Record<never, never>>(
  held: (S & X & HeldSet) | undefined,
  device: GPUDevice,
  ask: SetAsk<S & X & HeldSet>,
  allocate: (allocator: ResourceAllocator) => S,
  extend?: (resources: S) => X,
): { resources?: S & X & HeldSet; why?: string } {
  if (held && (sameKey(held.key, ask.key) || ask.fits?.(held))) return heldAnswer(held)
  return makeSet(held, device, ask, allocate, extend)
}

/** The set `ensureSet` makes. A function of its own: the closures that make it read the arguments, which would put them in
 *  a context every call made, the call that finds its set held too. */
function makeSet<S extends object, X extends object>(
  held: (S & X & HeldSet) | undefined,
  device: GPUDevice,
  { key, what, label }: SetAsk<S & X & HeldSet>,
  allocate: (allocator: ResourceAllocator) => S,
  extend: ((resources: S) => X) | undefined,
): { resources?: S & X & HeldSet; why?: string } {
  const bytes = listedBytes(allocate)
  const { value, why } = ledgerAdmitted(device, {
    held,
    asked: bytes,
    what,
    make: () => {
      const allocator = gpuAllocator(device, label)
      const resources = allocate(allocator)
      return {
        ...resources,
        ...extend?.(resources),
        key,
        bytes,
        // Retired whole, the bytes its textures hold declared (`retiredBytes`).
        dispose: () => retire(device, allocator),
      } as S & X & HeldSet
    },
  })
  return { resources: value, why }
}

/**
 * The textures a volume holds, made again, the old ones retired, when what it asks of them changes — the device's budget
 * to refuse them (`ledgerAdmitted`): the one place a volume's textures live and are given back. `release` retires them
 * (this image's commands may still name them); `generation` counts the makings, which the bind groups over them follow.
 */
export function createHeldTextures<List extends object>(device: GPUDevice) {
  let textures: AllocatedTextures<List> | undefined
  let generation = 0
  const release = () => {
    if (!textures) return
    retire(device, textures.allocator)
    textures = undefined
  }
  /** Destroys them at once: their holder is itself given back after the image that may name them
   *  (`retireDisposable`), so a second retire would declare their bytes again and hold them one more
   *  image. */
  const destroy = () => {
    textures?.allocator.destroy()
    textures = undefined
  }
  return {
    /** How many times the textures were made. */
    get generation() {
      return generation
    },
    /** Bytes the textures held take. */
    get bytes() {
      return textures?.bytes ?? 0
    },
    release,
    destroy,
    /** The held textures where `keeps` says they are what is asked; else new ones, as `request` makes them from the ones
     *  held — `asked` bytes, named `what` where the budget says no, `make` — and none where the device's budget refuses
     *  them. The volume is an optional allocation, an analytic one its fallback: made under the ledger's tentative
     *  admission, the memory it replaces counted out. */
    texturesOf(
      keeps: (held: AllocatedTextures<List>) => boolean,
      request: (held: AllocatedTextures<List> | undefined) => {
        asked: number
        what: string
        make: () => AllocatedTextures<List>
      },
    ) {
      if (textures && keeps(textures)) return textures
      const { asked, what, make } = request(textures)
      const held = textures && { bytes: textures.bytes, dispose: release }
      textures = ledgerAdmitted(device, { held, asked, what, make }).value
      if (textures) generation++
      return textures
    },
  }
}
