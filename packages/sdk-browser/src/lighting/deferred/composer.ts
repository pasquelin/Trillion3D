import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import { createCompositions, type CompositionSources } from './compositions.ts'
import type { ComposeInput } from './shaders.ts'
import type { ComposedImage, DeferredBindings } from './program.ts'

/** A composition: its group, and the input its pipelines compose (`compositions`). */
type Composition = { group: GPUBindGroup; input: ComposeInput }
/** A composition kept under its colour and flags, with the base colour and the view uniform its
 *  group binds: a base made again under the same flags, or another uniform, makes the group again. */
type Kept = { composition: Composition; base: GPUTextureView | undefined; uniform: GPUBuffer }

/** A composition group's entries: the colour `view`, the view uniform `uniform`, the as-is pixels'
 *  flags and base colour where it holds them (`asIs`), and, for a lit chain, the tone table `table`,
 *  its sampler and its reading uniform (`tone`). */
const entriesOf = (
  view: GPUTextureView,
  uniform: GPUBuffer,
  asIs: readonly GPUTextureView[],
  tone: DeferredBindings['tone'],
  table: GPUTextureView | undefined,
) =>
  sequentialEntries([
    view,
    { buffer: uniform },
    ...asIs,
    ...(tone ? [table!, tone.sampler, { buffer: tone.reading }] : []),
  ])

/**
 * THE COMPOSITION OF THE LIT IMAGE: its pipelines (`createCompositions`) and the bind groups they
 * read the image through. A group reads the lit image or the image composed from it, the surface
 * flags and base colour a debug view's as-is pixels are drawn from (`AS_IS_PIXEL`), and, for a lit
 * chain, the tone table, its sampler and its reading uniform. They are kept weakly keyed by every
 * view they read, and made again when the tone table's texture is another. `bind` names the image
 * and the surface the frame lights — a recomposition binds those of the view it composes again
 * (`recompose`) —; a frame that composes before any is bound composes nothing.
 */
export async function createComposer(
  device: GPUDevice,
  sources: CompositionSources,
  bindings: DeferredBindings,
  label: string,
) {
  const compositions = await createCompositions(device, sources, label)
  let surface: SurfaceBuffer | undefined,
    hdr: GPUTextureView | undefined,
    flags: GPUTextureView | undefined,
    base: GPUTextureView | undefined,
    toneView: GPUTextureView | undefined,
    composed = new WeakMap<GPUTextureView, WeakMap<GPUTextureView, Kept>>()
  return {
    compositions,
    /** The lit image and the surface it was lit from. */
    bind(next: SurfaceBuffer, image: GPUTextureView) {
      surface = next
      hdr = image
      const views = next.views()
      base = views[0]
      flags = views[3]
    },
    /** The group reading the lit image, or `image`, with the surface's flags and base colour, and
     *  the input its pipelines compose (`compositions`); `undefined` before `bind`. A frame that
     *  holds no as-is pixel (`asIs` false) binds the colour alone. `uniform` is the view uniform it
     *  reads: the lighting's, or a view's own copy of it (`viewUniformCopy`). */
    composition(image?: ComposedImage, asIs = true, uniform = bindings.uniform) {
      const view = image?.color ?? hdr,
        // The flagless group is kept under its colour: no flags view is ever a colour one.
        key = asIs ? flags : view
      if (!view || !key || !surface) return undefined
      const tone = sources.lut ? bindings.tone : undefined
      if (sources.lut && !tone) throw new Error('TONE_TABLE_UNAVAILABLE')
      const table = tone?.view()
      if (table !== toneView) {
        toneView = table
        composed = new WeakMap()
      }
      let byFlags = composed.get(view)
      if (!byFlags) composed.set(view, (byFlags = new WeakMap()))
      const kept = byFlags.get(key)
      if (kept && kept.uniform === uniform && (!asIs || kept.base === base))
        return kept.composition
      const input = asIs ? 'asIs' : 'flagless'
      const entries = entriesOf(view, uniform, asIs ? [flags!, base!] : [], tone, table)
      const group = device.createBindGroup({ layout: compositions.layouts[input], entries })
      const composition = { group, input } as const
      byFlags.set(key, { composition, base, uniform })
      return composition
    },
    release() {
      surface = hdr = flags = base = toneView = undefined
      composed = new WeakMap()
    },
  }
}

/** The composition of a lit image. */
export type Composer = Awaited<ReturnType<typeof createComposer>>
