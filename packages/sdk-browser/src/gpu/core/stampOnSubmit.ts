import { commitEncoderOnSubmit, isSettledEncoder } from './frameRetire.ts'

/** One encoder's record of a site (`StampSite`): taken at its first stamp, free again once that
 *  encoder is settled — committed, or dropped and abandoned —, and reused by the next. */
type Slot<R> = { encoder: GPUCommandEncoder | undefined; generation: number; readonly record: R }

/** What a target's stamps share: the generation its resets move (`resetStamps`), the records
 *  pooled one an encoder in flight, how a record is made and applied, and the one commit. */
type StampSite<T extends object, R> = {
  generation: number
  readonly slots: Slot<R>[]
  readonly make: () => R
  readonly apply: (target: T, record: R, encoder: GPUCommandEncoder) => void
  readonly commit: (encoder: GPUCommandEncoder) => void
}

const sites = new WeakMap<object, StampSite<object, unknown>>()

/**
 * THE STAMP OF A HISTORY: what an image wrote into a history it carries to the next — the image it
 * was drawn at (`seen`, which the camera of the image before is asked by: `cameraSeen`), the turn its
 * next image reads, the counts that follow it — is `target`'s once `encoder` is submitted
 * (`commitEncoderOnSubmit`), never where it is dropped: an image asked and not drawn leaves the
 * history the image before wrote, and its retry, the same image, reads it whole. Each encoder's
 * record its own, whatever order the images are submitted in; a reset of the history between an
 * image's encode and its submit (`resetStamps`: a cut, a release, a history dropped) leaves that
 * image's stamp unapplied — its record holds a history no longer there. The records are pooled a
 * target, taken again once their encoder is settled: a steady frame makes none.
 *
 * `make` makes a record, `apply` writes one into `target` at its encoder's submit; the site made at
 * the target's first stamp (`stampRecord`). The plain site (`stampFor`) holds the target's own
 * fields and writes them in, a list copied into the target's own in place.
 */
export function stampRecord<T extends object, R>(
  encoder: GPUCommandEncoder,
  target: T,
  make: () => R,
  apply: (target: T, record: R, encoder: GPUCommandEncoder) => void,
): R {
  const site = (sites.get(target) as StampSite<T, R> | undefined) ?? siteOf(target, make, apply)
  const { slots, generation } = site
  let free: Slot<R> | undefined
  for (let k = 0; k < slots.length; k++) {
    const slot = slots[k]!
    if (slot.encoder === encoder) {
      slot.generation = generation
      return slot.record
    }
    if (!free && (!slot.encoder || isSettledEncoder(slot.encoder))) free = slot
  }
  if (!free) slots.push((free = { encoder: undefined, generation, record: make() }))
  free.encoder = encoder
  free.generation = generation
  commitEncoderOnSubmit(encoder, site.commit)
  return free.record
}

/** `target`'s site, made once. */
function siteOf<T extends object, R>(
  target: T,
  make: () => R,
  apply: (target: T, record: R, encoder: GPUCommandEncoder) => void,
) {
  const slots: Slot<R>[] = []
  const site: StampSite<T, R> = {
    generation: 0,
    slots,
    make,
    apply,
    commit(encoder) {
      for (let k = 0; k < slots.length; k++) {
        const slot = slots[k]!
        if (slot.encoder !== encoder) continue
        slot.encoder = undefined
        if (slot.generation === site.generation) apply(target, slot.record, encoder)
        return
      }
    },
  }
  sites.set(target, site as unknown as StampSite<object, unknown>)
  return site
}

/** The history `target` holds was reset — cut, released, dropped —: the stamps of the images
 *  encoded before and not yet submitted are never applied. */
export function resetStamps(target: object) {
  const site = sites.get(target)
  if (site) site.generation++
}

/** A list of numbers, plain or typed: written in place (`assignStamp`). */
const isList = (value: unknown): value is number[] =>
  Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))

/** `values` into `target`: a list copied into the target's own of its length, never shared — the
 *  record is filled again by a later image —, any other value as it is. */
function assignStamp(target: object, values: object) {
  const into = target as Record<string, unknown>,
    from = values as Record<string, unknown>
  for (const key in from) {
    const value = from[key],
      held = into[key]
    if (isList(value) && isList(held) && held.length === value.length)
      for (let k = 0; k < value.length; k++) held[k] = value[k]!
    else into[key] = isList(value) ? value.slice() : value
  }
}

/** A plain record: the target's own fields. */
const plainRecord = () => ({})

/** The record of `encoder`'s stamp into `target` (`stampRecord`): the target's own fields, filled
 *  by the caller, written in at the submit; a list written in place, its record's kept for the next. */
export const stampFor = <T extends object>(encoder: GPUCommandEncoder, target: T) =>
  stampRecord(encoder, target, plainRecord, assignStamp) as Partial<T>
