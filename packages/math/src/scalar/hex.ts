/** The character code of digit `value`, 0 to 15. */
const digit = (value: number) => value + (value < 10 ? 48 : 87)

/** `bytes` — a digest's, a colour's: a few — in lowercase hexadecimal, two digits a byte: one flat
 *  string made at once. Glued a byte at a time, it would hold every piece it was glued from. */
export function hexOfBytes(bytes: ArrayLike<number>) {
  const codes: number[] = []
  for (let i = 0; i < bytes.length; i++) codes.push(digit(bytes[i] >> 4), digit(bytes[i] & 15))
  return String.fromCharCode(...codes)
}
