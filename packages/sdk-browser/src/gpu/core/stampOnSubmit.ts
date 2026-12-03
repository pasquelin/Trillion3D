import { commitEncoderOnSubmit } from './frameRetire.ts'

/** Each target's commit and what each encoder stamps into it, made at its first image. */
type Stamps<T extends object> = {
  readonly byEncoder: WeakMap<GPUCommandEncoder, Partial<T>>
  readonly commit: (encoder: GPUCommandEncoder) => void
}
const stamps = new WeakMap<object, Stamps<object>>()

/** An array or a typed array of numbers: copied, never shared (`assignStamp`). */
const isList = (value: unknown): value is number[] =>
  Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))

/** `values` into `target`: an array copied into the target's own array of its length, never shared —
 *  the encoder's record is filled again by its next image —, any other value as it is. */
function assignStamp(target: Record<string, unknown>, values: Record<string, unknown>) {
  for (const key in values) {
    const value = values[key],
      held = target[key]
    if (isList(value) && isList(held) && held.length === value.length)
      for (let k = 0; k < value.length; k++) held[k] = value[k]
    else target[key] = isList(value) ? value.slice() : value
  }
}

/** `target`'s commit: what the submitted encoder stamped. */
function stampsOf<T extends object>(target: T) {
  let made = stamps.get(target) as Stamps<T> | undefined
  if (made) return made
  const byEncoder = new WeakMap<GPUCommandEncoder, Partial<T>>()
  made = {
    byEncoder,
    commit(encoder) {
      const values = byEncoder.get(encoder)
      if (values) assignStamp(target as Record<string, unknown>, values as Record<string, unknown>)
      byEncoder.delete(encoder)
    },
  }
  stamps.set(target, made as unknown as Stamps<object>)
  return made
}

/**
 * THE STAMP OF A HISTORY: what an image wrote into a history it carries to the next — the image it
 * was drawn at (`seen`, which the camera of the image before is asked by: `cameraSeen`), the turn its
 * next image reads, the counts that follow it — is `target`'s once `encoder` is submitted
 * (`commitEncoderOnSubmit`), never where it is dropped: an image asked and not drawn leaves the
 * history the image before wrote, and its retry, the same image, reads it whole. One commit a
 * target, the values of each encoder its own, whatever order the images are submitted in. Returns
 * the encoder's record, filled by the caller: the same one at each stamp of that encoder, nothing
 * made on a path that stamps again.
 */
export function stampFor<T extends object>(encoder: GPUCommandEncoder, target: T): Partial<T> {
  const made = (stamps.get(target) as Stamps<T> | undefined) ?? stampsOf(target)
  const record = made.byEncoder.get(encoder)
  return record ?? firstStamp(encoder, made)
}

/** The record of `encoder`'s first stamp into a target, its commit asked. */
function firstStamp<T extends object>(encoder: GPUCommandEncoder, made: Stamps<T>) {
  const record: Partial<T> = {}
  made.byEncoder.set(encoder, record)
  commitEncoderOnSubmit(encoder, made.commit)
  return record
}

/** `values` stamped into `target` once `encoder` is submitted (`stampFor`). */
export const stampOnSubmit = <T extends object>(
  encoder: GPUCommandEncoder,
  target: T,
  values: Partial<T>,
) => void Object.assign(stampFor(encoder, target), values)
