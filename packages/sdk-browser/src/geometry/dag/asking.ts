import type { GpuCut } from '../../gpu/core/selection.ts'
import { ASK_ROWS } from './shader/floorWgsl.ts'

/**
 * THE ROWS THE CAMERA'S CUT ASKS FOR AND NEVER DRAWS (`shader/askingWgsl.ts`): a placement parked
 * while it waits on its hand-over — a mesh's new row, joined hidden (`../../session/world/seats.ts`)
 * — is listed by the hand-over that waits on it (`../../placement/append/webgpuAppend.ts`,
 * `webgpuSourceAsked`), with its root node, in a list of `ASK_ROWS` the host writes into `work` as a
 * row enters or leaves, never each frame. The camera's descent walks each listed row for the pages
 * its view asks, so the hand-over waits on those, not on every page of the primitive. A row leaves
 * the list as it is shown (`parkRoot`), as its mover lets it go before its hand-over (`askRoot`,
 * `webgpuSourceLetGo`) — a mover that takes it again enters it anew —, and when no hand-over asked
 * for it over `ASK_IDLE_CUTS` cuts. One past the room waits its turn, asked again until a row
 * leaves. Each readback of the camera's carries the list's revision it was cut on
 * (`askedUnder`): a row is asked by a readback cut after it entered, and after its pages last landed
 * — the descent reaches one level past the pages resident (`encode.ts`, `levelsDispatched`;
 * `hierarchy.ts`, `pageDepths`), so a readback cut before they landed asks nothing past them.
 */
export type AskingRows = {
  /** Where the list lies: `work`, from word `base` (`dagWorkLayout`, `asking`); with the rows it
   *  holds, what the cut's uniform names (`askCount`). */
  readonly device: GPUDevice
  readonly work: GPUBuffer
  readonly base: number
  count: number
  /** A placement and its root node a row, as `work` holds them. */
  readonly pairs: Uint32Array
  /** The list's revision as each row entered — again as its pages landed (`askRow`) —, and the cut
   *  that last asked for it (`owner.serial`). */
  readonly since: Int32Array
  readonly asked: Float64Array
  /** The pages of each row resident as it was last asked for. */
  readonly held: Int32Array
  /** Moves as a row enters, or as its pages land. */
  revision: number
}

/** @internal The cuts a listed row stays without a hand-over asking for it again. Declared, not derived: past
 *  the cuts between two of a world's hand-over steps — a wait's three images, a capture's four, the
 *  views beside the main one —; a row dropped too soon enters again at the next ask, a readback
 *  later. Read by asking.test.ts. */
export const ASK_IDLE_CUTS = 16

/** The empty list, its region in `work` from word `base`. */
export const createAskingRows = (device: GPUDevice, work: GPUBuffer, base: number): AskingRows => ({
  ...{ device, work, base, count: 0, revision: 0 },
  pairs: new Uint32Array(2 * ASK_ROWS),
  since: new Int32Array(ASK_ROWS),
  asked: new Float64Array(ASK_ROWS),
  held: new Int32Array(ASK_ROWS),
})

/** Row `k` written into `work`. */
function send(rows: AskingRows, k: number) {
  const { pairs } = rows
  rows.device.queue.writeBuffer(
    rows.work,
    (rows.base + 2 * k) * 4,
    pairs.buffer,
    pairs.byteOffset + 8 * k,
    8,
  )
}

/** Where placement `w` lies in the list, -1 where it does not. */
function rowOf(rows: AskingRows, w: number) {
  for (let k = 0; k < rows.count; k++) if (rows.pairs[2 * k] === w) return k
  return -1
}

/** Row `k` let go, the last moved to its place: the GPU reads the first `count` alone. */
function dropAt(rows: AskingRows, k: number) {
  const last = --rows.count
  if (k === last) return
  rows.pairs.copyWithin(2 * k, 2 * last, 2 * last + 2)
  rows.since[k] = rows.since[last]
  rows.asked[k] = rows.asked[last]
  rows.held[k] = rows.held[last]
  send(rows, k)
}

/** Placement `w`, of root node `node`, `held` of its pages resident, asked for by the cut `serial`:
 *  listed where it was not and the list has room; listed, at a new revision where it holds more
 *  pages resident than it did as it was last asked for — a readback cut on them asks the level
 *  past them. The list's revision it entered at, none while the list is full. */
export function askRow(rows: AskingRows, w: number, node: number, serial: number, held = 0) {
  let k = rowOf(rows, w)
  if (k < 0) {
    if (rows.count >= ASK_ROWS) return undefined
    k = rows.count++
    rows.pairs[2 * k] = w
    rows.pairs[2 * k + 1] = node
    rows.since[k] = ++rows.revision
    send(rows, k)
  } else if (held > rows.held[k]) rows.since[k] = ++rows.revision
  rows.held[k] = held
  rows.asked[k] = serial
  return rows.since[k]
}

/** Placement `w` leaves the list; whether it was listed. */
export function dropRow(rows: AskingRows, w: number) {
  const k = rowOf(rows, w)
  if (k >= 0) dropAt(rows, k)
  return k >= 0
}

/** The rows no hand-over asked for since cut `serial - ASK_IDLE_CUTS` leave the list; whether one
 *  did. */
export function dropIdle(rows: AskingRows, serial: number) {
  const count = rows.count
  for (let k = count - 1; k >= 0; k--) if (rows.asked[k] < serial - ASK_IDLE_CUTS) dropAt(rows, k)
  return rows.count < count
}

/** The list's revision each readback of the camera's was cut on (`landMain`). */
const cutOn = new WeakMap<GpuCut, number>()

/** `cut`, a readback of the camera's, was cut on the list at `revision`. */
export const stampAsked = (cut: GpuCut, revision: number) => void cutOn.set(cut, revision)

/** The list's revision the readback `cut` was cut on: -1 for none. */
export const askedUnder = (cut: GpuCut | undefined) => (cut && cutOn.get(cut)) ?? -1
