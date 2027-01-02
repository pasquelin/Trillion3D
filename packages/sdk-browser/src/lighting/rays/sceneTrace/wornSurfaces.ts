import {
  TRACED_MATERIAL_AT,
  TRACED_MATERIAL_WORDS,
  writeTracedMaterial,
  type TracedMask,
  type TracedSurface,
} from './materialWords.ts'
import { sameStamp } from './sceneCopyWords.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import { sameRange } from '../../../../../math/src/matrix/matrixElements.ts'

/** A root as its material words are made of it: the surface it wears, and its version where it has one. */
export interface WornRoot {
  readonly worn?: { readonly surface: TracedSurface & { readonly version?: number } }
}

/** The cutout of a root's surface — of that surface alone, whichever root wears it —, with the `stamp` of what the cutouts depend on besides it and its version: while the surfaces and the stamp stand, the words made from them stand. A reader without a stamp is asked every time. */
export type TracedMaskReader<Root> = ((root: Root) => TracedMask | undefined) & {
  readonly stamp?: readonly unknown[]
}

/** The cutout words of a material (`TRACED_MATERIAL_AT`), the last of them: the threshold, the base map's slot or graph record, and the bits. */
const CUTOUT = TRACED_MATERIAL_AT.cut

const NO_STAMP: readonly unknown[] = []

/** A surface worn, at its slot: what its words were last made of, how many ranks wear it, and whether its words moved since they were
 *  last written. */
interface Slot {
  worn: WornRoot['worn']
  version: number | undefined
  wearers: number
  moved: boolean
}

/** Whether a slot's words were made of its surface as it stands; one without a version cannot be told. */
const upToDate = ({ worn, version }: Slot) =>
  !worn || (version !== undefined && worn.surface.version === version)

/**
 * THE SURFACES THE ROOTS WEAR, each at a slot with its material words (`writeTracedMaterial`), made once for all its wearers: again where its
 * version or the cutouts' stamp moved. A slot goes with its last wearer. `NONE` is the slot of an entry that holds no
 * surface's words: its words are zero.
 */
export class WornSurfaces {
  readonly #slots: Slot[] = []
  readonly #free: number[] = []
  readonly #bySurface = new Map<TracedSurface | undefined, number>()
  #floats = new Float32Array(16 * TRACED_MATERIAL_WORDS)
  #bits = new Uint32Array(this.#floats.buffer)
  readonly #one = new Float32Array(TRACED_MATERIAL_WORDS)
  readonly #oneBits = new Uint32Array(this.#one.buffer)
  #stamp: readonly unknown[] | undefined

  surfaceAt(at: number) {
    return this.#slots[at].worn?.surface
  }
  moved(at: number) {
    return this.#slots[at].moved
  }
  /** Whether the words of a surface worn moved since they were last written. */
  anyMoved() {
    return this.#slots.some(({ moved }) => moved)
  }

  /** Word `k` of slot `at`; `NONE` holds none. */
  #word(at: number, k: number) {
    return at < 0 ? 0 : this.#bits[at * TRACED_MATERIAL_WORDS + k]
  }

  /** Whether slots `a` and `b` hold other cutouts. */
  otherCutout(a: number, b: number) {
    for (let k = CUTOUT; k < TRACED_MATERIAL_WORDS; k++)
      if (this.#word(a, k) !== this.#word(b, k)) return true
    return false
  }

  /** The slot of what `root` wears, one wearer more; its words made where it is new. */
  wear<Root extends WornRoot>(root: Root, maskOf?: TracedMaskReader<Root>) {
    const surface = root.worn?.surface
    let at = this.#bySurface.get(surface)
    if (at === undefined) {
      at = this.#free.pop() ?? this.#slots.length
      this.#floats = resized(this.#floats, (at + 1) * TRACED_MATERIAL_WORDS)
      this.#bits = new Uint32Array(this.#floats.buffer)
      this.#slots[at] = { worn: root.worn, version: undefined, wearers: 0, moved: false }
      this.#remake(at, maskOf)
      this.#slots[at].moved = false
      this.#bySurface.set(surface, at)
    }
    this.#slots[at].wearers++
    return at
  }

  /** One wearer fewer of slot `at`, let go with the last. */
  shed(at: number) {
    if (at < 0 || --this.#slots[at].wearers) return
    this.#bySurface.delete(this.surfaceAt(at))
    this.#slots[at] = { worn: undefined, version: undefined, wearers: 0, moved: false }
    this.#free.push(at)
  }

  /** Slot `at`'s words made again of its surface, held where they moved; whether its cutout did. */
  #remake<Root extends WornRoot>(at: number, maskOf?: TracedMaskReader<Root>) {
    const slot = this.#slots[at],
      base = at * TRACED_MATERIAL_WORDS
    writeTracedMaterial(this.#one, 0, slot.worn?.surface, maskOf?.({ worn: slot.worn } as Root))
    slot.version = slot.worn?.surface.version
    if (sameRange(this.#bits, this.#oneBits, TRACED_MATERIAL_WORDS, base)) return false
    const cuts = TRACED_MATERIAL_WORDS - CUTOUT
    const cut = !sameRange(this.#bits, this.#oneBits, cuts, base + CUTOUT, CUTOUT)
    this.#bits.set(this.#oneBits, base)
    slot.moved = true
    return cut
  }

  /** Makes again the words of the surfaces that moved since the last call, or of them all where the stamp of `maskOf` is another or
   *  none; whether the cutout of one did, be it one the last wearer leaves at this image. */
  refresh<Root extends WornRoot>(maskOf?: TracedMaskReader<Root>) {
    // A reader that names no stamp cannot be told unchanged.
    const next = maskOf ? maskOf.stamp : NO_STAMP
    const stands = !!next && !!this.#stamp && sameStamp(next, this.#stamp)
    let cut = false
    for (let at = 0; at < this.#slots.length; at++) {
      const slot = this.#slots[at]
      if (slot.wearers && !(stands && upToDate(slot)) && this.#remake(at, maskOf)) cut = true
    }
    if (!stands) this.#stamp = next && [...next]
    return cut
  }

  /** The words that moved are written. */
  settle() {
    for (const slot of this.#slots) slot.moved = false
  }

  /** Slot `at`'s words copied into `out` at `to`. */
  copy(at: number, out: Uint32Array, to: number) {
    for (let k = 0; k < TRACED_MATERIAL_WORDS; k++) out[to + k] = this.#word(at, k)
  }
}
