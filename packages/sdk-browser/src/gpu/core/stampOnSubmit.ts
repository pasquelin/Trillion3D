import { isSubmittedEncoder, onEverySettle } from './frameRetire.ts'

/**
 * THE STAMP OF A HISTORY: what an image wrote into a history it carries to the next — the image it
 * was drawn at (`seen`, which the camera of the image before is asked by: `cameraSeen`), the turn its
 * next image reads, the counts that follow it — is `target`'s once `encoder` is submitted, never
 * where it is dropped: an image asked and not drawn leaves the history the image before wrote, and
 * its retry, the same image, reads it whole. Each encoder's record its own, whatever order the images
 * are submitted in. A history reset between an image's encode and its submit (`resetHistory`: a cut,
 * a release, a history dropped) takes none of that image's stamp — it holds a history no longer there
 * —, and a reset resets the histories linked to it (`linkHistories`: a pass's state and its ring, a
 * view and its textures), so none of a pair is forgotten.
 *
 * The records are pooled a target, one an encoder in flight, its slot free again once its encoder is
 * settled (`onEverySettle`, told every encoder: no list an encoder), which it then no longer holds:
 * a steady frame makes none. A record is emptied (`StampKind.clear`) as its encoder settles — once
 * applied where it was submitted, unapplied where it was dropped —, so a free slot holds nothing of
 * what it carried: a light, a mark or a history let go since is reachable from no pooled record,
 * whichever slots the next encoders take. It is emptied too as its own encoder stamps it again in a
 * later generation of its history: what the history before a reset wrote is never applied.
 */
export type StampKind<T extends object, R> = {
  readonly make: () => R
  readonly clear: (record: R) => void
  readonly apply: (target: T, record: R) => void
}

/** One encoder's record of a site: taken at its first stamp, free again once that encoder settled. */
type Slot<R> = { encoder: GPUCommandEncoder | undefined; generation: number; readonly record: R }

/** The generation a history and those linked to it share: what a reset moves. */
type Generation = { value: number }

/** A target's records, of the kind given at its first stamp, and the one function told an encoder
 *  settled; `pending`, whether one of its slots waits for its encoder (`waiting`). */
type Site<R> = {
  readonly generation: Generation
  readonly slots: Slot<R>[]
  readonly kind: Pick<StampKind<object, R>, 'make' | 'clear'>
  pending: boolean
  readonly settled: (encoder: GPUCommandEncoder) => boolean
}

/** The sites a slot of which waits for its encoder: told every encoder that settles. */
const waiting: Site<unknown>[] = []
onEverySettle((encoder) => {
  for (let k = 0; k < waiting.length;) {
    const site = waiting[k]!
    if (site.settled(encoder)) k++
    else {
      site.pending = false
      waiting[k] = waiting[waiting.length - 1]!
      waiting.length--
    }
  }
})

const sites = new WeakMap<object, Site<unknown>>()
const generations = new WeakMap<object, Generation>()

/** The generation `target` shares with the histories linked to it, made once. */
function generationOf(target: object) {
  let generation = generations.get(target)
  if (!generation) generations.set(target, (generation = { value: 0 }))
  return generation
}

/** `first` and `second` are one history (a pass's state and its ring): a reset of one is one of both.
 *  Linked as they are made, before any stamp. */
export function linkHistories(first: object, second: object) {
  generations.set(second, generationOf(first))
}

/** The history `target` holds is reset — cut, released, dropped —: `initial` written into it, and
 *  the stamps of the images encoded before and not yet submitted into it and into every history
 *  linked to it never applied. */
export function resetHistory<T extends object>(target: T, initial?: Partial<T>) {
  if (initial) Object.assign(target, initial)
  generationOf(target).value++
}

/** The record of `encoder`'s stamp into `target`, of `kind`: the same one at each stamp of that
 *  encoder, empty as it is taken (`StampKind.clear` at its last encoder's settle). */
export function stampRecord<T extends object, R>(
  encoder: GPUCommandEncoder,
  target: T,
  kind: StampKind<T, R>,
): R {
  const site = (sites.get(target) as Site<R> | undefined) ?? siteOf(target, kind)
  const { slots, kind: made } = site,
    generation = site.generation.value
  let free: Slot<R> | undefined
  for (let k = 0; k < slots.length; k++) {
    const slot = slots[k]!
    if (slot.encoder === encoder) {
      if (slot.generation !== generation) made.clear(slot.record)
      slot.generation = generation
      return slot.record
    }
    if (!free && !slot.encoder) free = slot
  }
  if (!free) slots.push((free = { encoder: undefined, generation, record: made.make() }))
  free.encoder = encoder
  free.generation = generation
  if (!site.pending) {
    site.pending = true
    waiting.push(site as Site<unknown>)
  }
  return free.record
}

/** `target`'s site, made once: an encoder settled applies its record where the queue took it and
 *  the history was not reset since, empties it whatever it did, and frees its slot; whether a slot
 *  still waits. */
function siteOf<T extends object, R>(target: T, kind: StampKind<T, R>) {
  const slots: Slot<R>[] = []
  const generation = generationOf(target)
  const site: Site<R> = {
    generation,
    slots,
    kind: kind as unknown as Site<R>['kind'],
    pending: false,
    settled(encoder) {
      let waits = false
      for (let k = 0; k < slots.length; k++) {
        const slot = slots[k]!
        if (slot.encoder === encoder) {
          slot.encoder = undefined
          try {
            if (slot.generation === generation.value && isSubmittedEncoder(encoder))
              kind.apply(target, slot.record)
          } finally {
            kind.clear(slot.record)
          }
        } else if (slot.encoder) waits = true
      }
      return waits
    },
  }
  sites.set(target, site as Site<unknown>)
  return site
}

/** A list of numbers, plain or typed. */
type List = { length: number; [index: number]: number }

/**
 * A plain stamp: the target's own fields, each written by `set` — a list by `list`, filled in place
 * —, applied in the order they were written; emptied as its encoder settles, the values it was given
 * let go, its lists kept for the next. A list is copied into the target's own, never shared.
 */
export class Stamp<T extends object> {
  /** The keys written, the first `count` of them: the list kept, never shortened (a frame makes none). */
  private readonly keys: (keyof T)[] = []
  private count = 0
  private readonly values: Partial<Record<keyof T, unknown>> = {}
  private readonly lists: Partial<Record<keyof T, number[]>> = {}

  /** `key` written: noted once. */
  private note(key: keyof T) {
    for (let k = 0; k < this.count; k++) if (this.keys[k] === key) return
    this.keys[this.count++] = key
  }

  /** `key` takes `value` at the submit. */
  set<K extends keyof T>(key: K, value: T[K]) {
    this.note(key)
    this.values[key] = value
  }

  /** The list `key` takes at the submit, `length` long, to fill. */
  list(key: keyof T, length: number): number[] {
    this.note(key)
    let held = this.lists[key]
    if (!held || held.length !== length) this.lists[key] = held = new Array<number>(length).fill(0)
    this.values[key] = held
    return held
  }

  /** Written nothing (`StampKind.clear`): the values it was given let go, its own lists kept. */
  clear() {
    const { keys, values, lists } = this
    for (let k = 0; k < this.count; k++) {
      const key = keys[k]!
      if (values[key] !== lists[key]) values[key] = undefined
    }
    this.count = 0
  }

  /** Every field written into `target`, a list into its own in place. */
  applyTo(target: T) {
    const into = target as Record<keyof T, unknown>
    for (let k = 0; k < this.count; k++) {
      const key = this.keys[k]!,
        value = this.values[key]
      if (value !== this.lists[key]) {
        into[key] = value
        continue
      }
      const list = value as number[],
        held = into[key] as List | undefined
      if (held && typeof held === 'object' && held.length === list.length)
        for (let at = 0; at < list.length; at++) held[at] = list[at]!
      else into[key] = list.slice()
    }
  }
}

const PLAIN: StampKind<object, Stamp<object>> = {
  make: () => new Stamp(),
  clear: (record) => record.clear(),
  apply: (target, record) => record.applyTo(target),
}

/** `encoder`'s plain stamp into `target` (`Stamp`). */
export const stampFor = <T extends object>(encoder: GPUCommandEncoder, target: T) =>
  stampRecord(encoder, target, PLAIN as unknown as StampKind<T, Stamp<T>>)
