/** The character codes of the sixteen digits, written once and for all. */
const DIGITS = Uint8Array.from('0123456789abcdef', (digit) => digit.charCodeAt(0))
const ASCII = new TextDecoder()

/** `bytes` in lowercase hexadecimal, two digits a byte: one flat string decoded at once. Glued a
 *  byte at a time, it would hold every piece it was glued from. */
export function hexOfBytes(bytes: ArrayLike<number>) {
  const codes = new Uint8Array(2 * bytes.length)
  for (let i = 0; i < bytes.length; i++) {
    codes[2 * i] = DIGITS[bytes[i] >> 4]
    codes[2 * i + 1] = DIGITS[bytes[i] & 15]
  }
  return ASCII.decode(codes)
}
