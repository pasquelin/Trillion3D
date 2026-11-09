import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import type { PoolEncoding } from '../../texture/blockFormats.ts'

/** What the registry reads of a residency (`residency.ts`): its device, its encoding and its seats. */
type Residency = {
  readonly device: GPUDevice
  readonly encoding: PoolEncoding
  readonly seats: number
}

/** The residencies open on each device — the one behind every session's handle —, a residency once
 *  each encoding its pools take. */
const open = new WeakMap<GPUDevice, Set<Residency>>()

/** The encoding's whole word: two residencies of one word lay every lane in one format. */
const encodingKey = (encoding: PoolEncoding) =>
  `${encoding.name}|${encoding.hdrBlocks}|${encoding.channelPool}|${encoding.hdr32}`

/**
 * The residency a session on `device` sits on: the one open there in the encoding it chose, or,
 * for a session `adopting` any — whose textures are all host pictures, laid in the lossless lane
 * every encoding has —, the first open there. None when none is: the session opens one
 * (`openResidency`).
 */
export function residencyOn<R extends Residency>(
  device: GPUDevice,
  encoding: PoolEncoding,
  adopting: boolean,
): R | undefined {
  const key = encodingKey(encoding)
  let first: Residency | undefined
  for (const held of open.get(device) ?? []) {
    if (!held.seats) continue
    if (encodingKey(held.encoding) === key) return held as R
    first ??= held
  }
  return adopting ? (first as R | undefined) : undefined
}

/** `residency` is open on its device: a later session there sits on it (`residencyOn`). */
export function openResidency(residency: Residency) {
  let held = open.get(residency.device)
  if (!held) open.set(residency.device, (held = new Set()))
  held.add(residency)
}

/** `residency` ended: no session sits on it any more. */
export const closeResidency = (residency: Residency) =>
  void open.get(residency.device)?.delete(residency)

/** The residencies each texture record has a slot on, and how many slots on each. */
const holding = new WeakMap<Texture, Map<Residency, number>>()
/** The residencies each texture was said held apart on, once each. */
const said = new WeakMap<Texture, WeakSet<Residency>>()

/** `texture` takes one more slot on `residency`. */
export function holdsTexture(texture: Texture, residency: Residency) {
  let held = holding.get(texture)
  if (!held) holding.set(texture, (held = new Map()))
  held.set(residency, (held.get(residency) ?? 0) + 1)
}

/** `texture` gives one slot back on `residency`. */
export function letGoTexture(texture: Texture | undefined, residency: Residency) {
  const held = texture && holding.get(texture),
    count = held?.get(residency)
  if (!held || count === undefined) return
  if (count > 1) held.set(residency, count - 1)
  else held.delete(residency)
}

/**
 * Why `texture`, held on `residency`, is held on another one too — the case no sharing reaches: a
 * page's own device beside the engine's (`WorldOptions.device`), whose pages cannot read each
 * other's, or pools of another encoding on one device, whose lanes are other formats —, said once
 * a residency; none when it is not, or was said.
 */
export function heldApart(texture: Texture, residency: Residency) {
  const held = holding.get(texture)
  if (!held || held.size < 2) return undefined
  let seen = said.get(texture)
  if (seen?.has(residency)) return undefined
  for (const other of held.keys()) {
    if (other === residency) continue
    if (!seen) said.set(texture, (seen = new WeakSet()))
    seen.add(residency)
    return other.device !== residency.device
      ? 'its worlds draw on two devices, whose pages cannot read each other'
      : `its worlds sample pools of two encodings (${encodingKey(other.encoding)}, ${encodingKey(residency.encoding)})`
  }
  return undefined
}
