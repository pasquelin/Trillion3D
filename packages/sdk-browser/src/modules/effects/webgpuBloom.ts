import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { Bloom } from '../../../../sdk-core/src/world/effect/bloom.ts'
import type { PostFrame } from '../../post/finish/finish.ts'
import { createBloomPrograms } from './bloom/bloomPrograms.ts'
import { createBloomComposite } from './bloom/bloomComposite.ts'
import { convolutionArriving } from './bloom/convolution/convolutionPrograms.ts'
import { createBloomSet, type BloomSet } from './bloom/bloomSet.ts'
import { createBloomTargets, type BloomTargets } from './bloom/bloomTargets.ts'
import { dirtLevel, dirtShows } from './bloom/dirtMask.ts'
import type { ValuesOf } from './world/kindSwitches.ts'
import { type FusedBlend, type WebgpuEffectKind } from './webgpuKinds.ts'

/**
 * WHAT THE CHAIN'S BLOOMS DREW THIS IMAGE: whether any drew a setup, a Gaussian glow, a convolution,
 * a dirt mask. What none drew goes back after the last bloom — the setup's image and its chain, the
 * blurs' targets, the convolution's images, the dirt mask.
 */
function createUsage(targets: BloomTargets) {
  let setups = false,
    gaussians = false,
    convolutions = false,
    masks = false
  return {
    /** Notes what the `nth` of `count` blooms drew; after the last, gives back what none did. */
    note(set: BloomSet, masked: boolean, nth: number, count: number) {
      if (!nth) setups = gaussians = convolutions = masks = false
      setups ||= set.usedSetup
      gaussians ||= set.usedGaussian
      convolutions ||= set.usedConvolution
      masks ||= masked
      if (nth < count - 1) return
      if (!setups) targets.freeSetup()
      if (!gaussians) targets.freeBlurs()
      if (!convolutions) targets.freeConvolution()
      if (!masks) targets.freeDirt()
    },
  }
}

/** A blend with nothing drawn yet: the glow is the caller's. */
const newBlend = (glow: GPUTextureView): FusedBlend => ({
  glow,
  keeps: false,
  keep: [1, 1, 1],
  mask: undefined,
  factor: [0, 0, 0],
})

/**
 * WHAT A BLOOM'S GLOW IS ADDED WITH, written into `blend`: the share of the image's light the glow
 * took where the convolution's tint dims it (`set.tint`: the image's colour is then multiplied by
 * it), and, where the dirt mask shows, the mask — read at the level the image's size asks —, its
 * tint times its intensity over the bloom's the factor the glow is multiplied by. The mask is
 * drawn once, on the first image that shows it.
 */
function writeBlend(
  blend: FusedBlend,
  targets: BloomTargets,
  encoder: GPUCommandEncoder,
  set: BloomSet,
  bloom: Bloom,
  size: readonly number[],
) {
  const tint = set.tint
  blend.keeps = tint !== undefined && (tint[0] < 1 || tint[1] < 1 || tint[2] < 1)
  if (blend.keeps) for (let c = 0; c < 3; c++) blend.keep[c] = tint![c]
  const { dirtMask } = bloom
  const shows = dirtShows(dirtMask, bloom.intensity)
  const { image } = dirtMask
  blend.mask = shows ? targets.dirtMask.view(encoder, image!, dirtLevel(image!, size)) : undefined
  if (shows) {
    const scale = dirtMask.intensity / bloom.intensity
    for (let c = 0; c < 3; c++) blend.factor[c] = dirtMask.tint[c] * scale
  }
  return shows
}

/** What the bloom holds across its images (`createWebgpuBloom`): its images, a set of passes and a
 *  blend for each bloom of the chain, the composite and what the chain drew, and the glow the last
 *  `encode` left to the composition. */
type BloomState = {
  readonly targets: BloomTargets
  readonly sets: BloomSet[]
  readonly blends: FusedBlend[]
  readonly composite: ReturnType<typeof createBloomComposite>
  readonly usage: ReturnType<typeof createUsage>
  blend: FusedBlend | undefined
}

/** Every set of passes disposed, the images freed and the composite's looks retired: a bloom drawn
 *  again makes them anew. */
function releaseBloom(s: BloomState) {
  for (const set of s.sets) set.dispose()
  s.sets.length = s.blends.length = 0
  s.blend = undefined
  s.targets.dispose()
  s.composite.release()
}

/** @internal The chain's blooms held to `count`: a set of passes (`make`), a blend and a composite's look for each, those
 *  past it given back — their sets disposed, and their blends dropped with the glow and mask views of those sets they named,
 *  the glow left to the composition by one of them as well. */
export function keepBlooms(s: BloomState, count: number, make: () => BloomSet) {
  const { sets, blends } = s
  while (sets.length < count) sets.push(make())
  while (sets.length > count) sets.pop()!.dispose()
  if (blends.length > count) {
    if (s.blend && blends.indexOf(s.blend) >= count) s.blend = undefined
    blends.length = count
  }
  s.composite.keep(count)
}

/** Draws the nth bloom's glow over `input`, into `output` when there is one, else leaves it to the
 *  composition (`s.blend`), and returns the passes drawn: none where every level is left out. */
function encodeBloom(
  s: BloomState,
  encoder: GPUCommandEncoder,
  bloom: Bloom,
  nth: number,
  input: GPUTextureView,
  output: GPUTextureView | undefined,
  post: PostFrame,
  settings: ValuesOf<'bloom'>,
) {
  s.blend = undefined
  const set = s.sets[nth]
  const drawn = set.encode(encoder, bloom, post, settings, input)
  // Kept for the bloom and its frames: the composition takes the same object each frame.
  const made = (s.blends[nth] ??= newBlend(input))
  const masked = drawn > 0 && writeBlend(made, s.targets, encoder, set, bloom, post.scene.imageSize)
  s.usage.note(set, masked, nth, s.sets.length)
  if (!drawn) return 0
  made.glow = set.view!
  if (!output) {
    s.blend = made
    return drawn
  }
  s.composite.draw(encoder, input, made, output, nth)
  return drawn + 1
}

/**
 * The WebGPU bloom: the images every bloom of the chain draws on (`bloom/bloomTargets.ts`), one
 * after the other, and a set of passes for each bloom (`bloom/bloomSet.ts`), made as the chain
 * asks (`resize`) and kept while it holds. `encode` draws the nth bloom's glow over the image it is
 * handed — the scene's chain shared with the local exposure (`PostFrame`): every bloom of a chain
 * glows from the image the chain was handed, and adds its own — and, with an `output`, adds it to
 * the image there (`composite`); with none it leaves the glow to the composition, which adds it
 * where it applies the exposure (`blend`). Either way the glow comes with the dirt mask over it and
 * the share of the image's light a convolution took: no pass of its own, the pass that adds the
 * glow applies them. Bind groups follow the images and the two history views the input alternates
 * between: none is made per frame.
 */
export async function createWebgpuBloom(
  device: GPUDevice,
): Promise<WebgpuEffectKind<Bloom, ValuesOf<'bloom'>>> {
  const programs = await createBloomPrograms(device)
  const targets = createBloomTargets(device)
  const s: BloomState = {
    targets,
    sets: [],
    blends: [],
    composite: createBloomComposite(device, programs),
    usage: createUsage(targets),
    blend: undefined,
  }
  const { sets } = s
  const release = () => releaseBloom(s)
  // Made once: `resize` runs every frame the bloom is in the chain, and a maker made there would be a closure an image.
  const makeSet = () => createBloomSet(device, programs, targets)
  return joined({
    /** The compile of a convolution's transform the frame asked for while it drew: the image drawn
     *  meanwhile lacks the glow, and is drawn again once it landed. */
    get arriving() {
      return convolutionArriving(device)
    },
    /** Bytes of the blooms' images; zero before the first frame that draws one. */
    get bytes() {
      return sets.reduce((bytes, set) => bytes + set.bytes, targets.bytes)
    },
    /** Holds a set of passes, a blend and a composite's look for each of `count` blooms (`keepBlooms`); none frees them
     *  and the images. A set sizes itself at its first frame, from the scene's chain. */
    resize(_width: number, _height: number, count: number) {
      if (!count) return release()
      keepBlooms(s, count, makeSet)
    },
    /** The glow the last `encode` left to the composition. */
    get blend() {
      return s.blend
    },
    /** Draws the nth bloom's glow over `input`, into `output` when there is one, and returns the
     *  passes drawn: none where every level is left out. */
    encode: (encoder, bloom, nth, input, output, post, settings) =>
      encodeBloom(s, encoder, bloom, nth, input, output, post, settings),
    dispose: release,
  })
}
