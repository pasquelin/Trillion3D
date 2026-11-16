/** An upload image's words from an offset to its end, read three ways. */
type WordViews = {
  u: Uint32Array<ArrayBuffer>
  i: Int32Array<ArrayBuffer>
  f: Float32Array<ArrayBuffer>
}

const VIEWS = new WeakMap<ArrayBuffer, Map<number, WordViews>>()

/** The unsigned, signed and float word views of `image` from `byteOffset` to its end, made once
 *  per image and offset: a writer that fills the image every frame allocates nothing. */
export function wordViews(image: ArrayBuffer, byteOffset = 0): WordViews {
  let at = VIEWS.get(image)
  if (!at) VIEWS.set(image, (at = new Map()))
  let views = at.get(byteOffset)
  if (!views)
    at.set(
      byteOffset,
      (views = {
        u: new Uint32Array(image, byteOffset),
        i: new Int32Array(image, byteOffset),
        f: new Float32Array(image, byteOffset),
      }),
    )
  return views
}

const UNSIGNED = new WeakMap<Float32Array, Uint32Array>()

/** The unsigned view of a float array's words, made once per array: a writer that fills the same
 *  array every frame allocates nothing. */
export function wordsOf(floats: Float32Array<ArrayBuffer>): Uint32Array<ArrayBuffer>
export function wordsOf(floats: Float32Array): Uint32Array
export function wordsOf(floats: Float32Array) {
  let words = UNSIGNED.get(floats)
  if (!words)
    UNSIGNED.set(floats, (words = new Uint32Array(floats.buffer, floats.byteOffset, floats.length)))
  return words
}

/** `a`, `b`, `c` and `d` written into `into` from `at`: one four-word row of an upload. */
export function put4(
  into: { [index: number]: number },
  at: number,
  a: number,
  b: number,
  c: number,
  d: number,
) {
  into[at] = a
  into[at + 1] = b
  into[at + 2] = c
  into[at + 3] = d
}
