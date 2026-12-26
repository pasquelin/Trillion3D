/** The 256 bytes in hexadecimal, written once and for all. */
const HEX: string[] = []
for (let i = 0; i < 256; i++) HEX.push(i.toString(16).padStart(2, '0'))

/** `bytes` in lowercase hexadecimal, two digits a byte: one flat string, joined at once. Glued a
 *  byte at a time, it would hold every piece it was glued from. */
export function hexOfBytes(bytes: ArrayLike<number>) {
  const pairs: string[] = []
  for (let i = 0; i < bytes.length; i++) pairs.push(HEX[bytes[i]])
  return pairs.join('')
}
