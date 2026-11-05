import { hexOfBytes } from '../../../../math/src/scalar/hex.ts'

/**
 * SHA-256 of a buffer, in lowercase hexadecimal (`hexOfBytes`). A view is digested as it lies, no
 * slice of it made; `crypto.subtle` itself copies what it is given, on the calling thread.
 */
export async function sha256Hex(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  return hexOfBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}
