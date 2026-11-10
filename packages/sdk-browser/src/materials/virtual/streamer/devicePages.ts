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

/** The residencies being opened on each device, by their encoding's word: settled once open, or
 *  failed (`openingResidency`). */
const opening = new WeakMap<GPUDevice, Map<string, Promise<void>>>()

/** The opening a session on `device` waits for before it looks again (`residencyOn`): the one in
 *  the encoding it chose, or, `adopting`, any; none when none is under way there. */
export function openingOn(device: GPUDevice, encoding: PoolEncoding, adopting: boolean) {
  const held = opening.get(device)
  const own = held?.get(encodingKey(encoding))
  return own ?? (adopting ? held?.values().next().value : undefined)
}

/**
 * A session opens a residency on `device` in `encoding`, registered before its first wait: a session
 * preparing beside it waits for it (`openingOn`) rather than open a second, whose pages would hold
 * every texture both wear twice. The call returned ends the opening — the residency open
 * (`openResidency`), or failed —: the sessions waiting look again, one of them opening its own when
 * this one failed.
 */
export function openingResidency(device: GPUDevice, encoding: PoolEncoding) {
  const key = encodingKey(encoding)
  let held = opening.get(device)
  if (!held) opening.set(device, (held = new Map()))
  let opened!: () => void
  const pending = new Promise<void>((settled) => (opened = settled))
  held.set(key, pending)
  return () => {
    if (held.get(key) === pending) held.delete(key)
    opened()
  }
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

/** Why two residencies hold one texture apart: on two devices, in two encodings, or opened apart on
 *  one device in one encoding. */
function apartWhy(one: Residency, other: Residency) {
  if (one.device !== other.device)
    return 'its worlds draw on two devices, whose pages cannot read each other'
  const [own, theirs] = [encodingKey(one.encoding), encodingKey(other.encoding)]
  return own === theirs
    ? `its worlds opened their pages apart, in one encoding (${own})`
    : `its worlds sample pools of two encodings (${theirs}, ${own})`
}

/**
 * Why `texture`, held on `residency`, is held on another one too — the case no sharing reaches: a
 * page's own device beside the engine's (`WorldOptions.device`), whose pages cannot read each
 * other's, or pools of another encoding on one device, whose lanes are other formats; or pages of
 * one encoding opened apart on one device, which no sharing meant —, said once a residency; none
 * when it is not, or was said.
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
    return apartWhy(residency, other)
  }
  return undefined
}
