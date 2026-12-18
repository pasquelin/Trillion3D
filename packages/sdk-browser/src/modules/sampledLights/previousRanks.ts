/**
 * THE RANK EACH LIGHT HAD IN A VIEW'S IMAGE BEFORE, by which the sampled lighting reads the history of the same light across the changes of order and of count of the lights. A view keeps its own: what it
 * drew last image is not what another view drew. A scene light is followed by its name, a simple light by its identity (`BasicLightEntry.lightId`, none: no history); a light the view did not show last image,
 * or an image that does not follow the one before, has none. The words (the rank before plus one, 0 for none, a word a rank) are written to the GPU only when they differ from those it holds.
 */
import { retire } from '../../gpu/core/frameRetire.ts'
import { followsLast } from '../../frame/loop/imageNumber.ts'
import { writeChanged } from '../../gpu/core/writeChanged.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'

const MIN_SLOTS = 16

/** The ranks the lights of an image had, by name (the scene's) and by identity (the simple lights'). */
interface LightRanks {
  scene: Map<string, number>
  simple: Map<string, number>
}

/** A view's ranks: those of the last image and those of the image being drawn, the words and their buffer. */
interface Held {
  shown: LightRanks
  next: LightRanks
  words: Uint32Array<ArrayBuffer>
  buffer: GPUBuffer | undefined
  slots: number
  lastImage: number
  // The lights' epochs and count the words were last written for, and whether they are the identity (each light at the rank it had: the image before had this very list), so that an unchanged list needs no rewrite.
  signature: { scene: number; simple: number; total: number }
  settled: boolean
}

const lightRanks = (): LightRanks => ({ scene: new Map(), simple: new Map() })

/** The words and their buffer grown to hold `total` lights, the buffer outgrown retired. */
function ensure(device: GPUDevice, held: Held, total: number) {
  if (held.buffer && total <= held.slots) return
  if (held.buffer) retire(device, held.buffer)
  held.slots = grownLength(held.slots, Math.max(total, MIN_SLOTS))
  held.words = new Uint32Array(held.slots)
  held.buffer = device.createBuffer({
    label: 'Trillion3D previous light ranks',
    size: held.slots * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
}

/** The view forgets the image before, so the next image that wants the ranks has no history, as after a cut; its words are zeroed. */
function forget(held: Held) {
  held.shown.scene.clear()
  held.shown.simple.clear()
  held.lastImage = -2
  held.settled = false
  held.words.fill(0)
}

/** Each light's word, the rank it had in the image before plus one, 0 for none (an image that does not follow, a light not shown or a simple light
 *  without identity); the ranks of this image then become the shown ones. */
function writeRanks(held: Held, store: SceneLightStore, total: number, follows: boolean) {
  const scene = store.count
  const { shown, next, words } = held
  next.scene.clear()
  next.simple.clear()
  for (let rank = 0; rank < total; rank++) {
    const simple = rank >= scene
    const key = simple ? store.simple.identityOf(rank - scene) : store.ids[rank]
    const before =
      key === undefined || !follows ? undefined : (simple ? shown.simple : shown.scene).get(key)
    words[rank] = before === undefined ? 0 : before + 1
    if (key !== undefined) (simple ? next.simple : next.scene).set(key, rank)
  }
  // The maps trade places: the one just filled is shown, the other filled next.
  held.shown = next
  held.next = shown
}

export function createPreviousRanks(device: GPUDevice) {
  const held: Held = {
    shown: lightRanks(),
    next: lightRanks(),
    words: new Uint32Array(0),
    buffer: undefined,
    slots: 0,
    lastImage: -2,
    signature: { scene: -1, simple: -1, total: -1 },
    settled: false,
  }
  const { signature } = held
  /** Writes the words to the GPU where they differ from those it holds. */
  const send = () => writeChanged(device, held.buffer!, held.words, 0, held.slots)
  return {
    /**
     * The buffer of the words of image `image`, the lights' ranks being the store's slots then the simple lights'. Idempotent for an image. Where nothing reads the ranks (`wanted` false: no guide by history)
     * nothing is computed and the view forgets the image before, so the first image that wants them has no history, as after a cut.
     */
    encode(store: SceneLightStore, image: number, wanted = true): GPUBuffer {
      if (held.buffer && held.lastImage === image) return held.buffer
      const total = store.count + store.simple.count
      ensure(device, held, total)
      if (!wanted) {
        // The power frame's lookup is not gated off: the words it would read are zeroed, once (nothing is written again while they are).
        forget(held)
        send()
        return held.buffer!
      }
      const follows = followsLast(held.lastImage, image)
      const same =
        follows &&
        signature.scene === store.epoch &&
        signature.simple === store.simple.epoch &&
        signature.total === total
      if (same && held.settled) {
        held.lastImage = image
        return held.buffer!
      }
      writeRanks(held, store, total, follows)
      held.lastImage = image
      // The words are the identity only where the list is the one the image before computed for.
      held.settled = same
      signature.scene = store.epoch
      signature.simple = store.simple.epoch
      signature.total = total
      send()
      return held.buffer!
    },
    dispose() {
      if (held.buffer) retire(device, held.buffer)
      held.buffer = undefined
      held.settled = false
    },
  }
}
