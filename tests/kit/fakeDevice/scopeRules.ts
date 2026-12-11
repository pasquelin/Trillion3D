/**
 * WebGPU's usage scopes and binding rules, as a device validates them when an encoder finishes:
 * each dispatch of a compute pass is one scope — the groups set when it runs and the buffer it
 * reads its arguments from —, a render pass is one — every group set in it and every buffer its
 * draws read their arguments from. A buffer read as indirect arguments and bound as writable
 * storage in one scope is refused ("usage (Indirect|Storage(read-write)) includes writable usage
 * and another usage in the same synchronization scope"), and the device is lost with the frame. So
 * is a group set with a number of dynamic offsets other than its layout's dynamic buffers, an
 * indirect buffer made without the INDIRECT usage, and a dispatch whose pipeline layout names a
 * group that is unset or whose layout is not the one set. A pass of the kit (`fakeEncoder.ts`,
 * `fakeRenderPass.ts`) throws that error where the device would refuse it.
 */
import { filingRefusals } from '../gpuErrors.ts'

type Layout = {
  label?: string
  entries?: Array<{ binding: number; buffer?: { type?: string; hasDynamicOffset?: boolean } }>
}
type Group = { layout?: Layout; entries?: Array<{ binding: number; resource?: unknown }> }

/** The buffers `group` (a recorded descriptor) binds as writable storage: its layout's
 *  `storage` entries. */
export function writableBuffers(group: unknown) {
  const { layout, entries = [] } = (group ?? {}) as Group
  const out: unknown[] = []
  for (const entry of entries) {
    const type = layout?.entries?.find((e) => e.binding === entry.binding)?.buffer?.type
    const buffer = (entry.resource as { buffer?: unknown } | undefined)?.buffer
    if (type === 'storage' && buffer) out.push(buffer)
  }
  return out
}

/** A bound view of a texture (`fakeResources.ts`, `createView`): the levels and layers it names. */
type View = {
  texture?: { label?: string; mipLevelCount?: number; depthOrArrayLayers?: number }
  baseMipLevel?: number
  mipLevelCount?: number
  baseArrayLayer?: number
  arrayLayerCount?: number
}
type Bound = { view: View; written: boolean }
type TextureEntry = { binding: number; texture?: object; storageTexture?: { access?: string } }

/** The texture views `group` binds, each whether written: a storage texture's entry but a
 *  read-only one. */
function boundViews(group: unknown): Bound[] {
  const { layout, entries = [] } = (group ?? {}) as Group
  const out: Bound[] = []
  for (const entry of entries) {
    const view = entry.resource as View | undefined
    const kind = (layout?.entries as TextureEntry[] | undefined)?.find(
      (e) => e.binding === entry.binding,
    )
    if (!view?.texture || !kind || !(kind.texture || kind.storageTexture)) continue
    out.push({ view, written: !!kind.storageTexture && kind.storageTexture.access !== 'read-only' })
  }
  return out
}

/** Whether ranges `[a, a + n)` and `[b, b + m)` meet. */
const meet = (a: number, n: number, b: number, m: number) => a < b + m && b < a + n
/** Whether two views name one subresource of one texture: a level and a layer both name. */
function overlap(a: View, b: View) {
  if (a.texture !== b.texture) return false
  const levels = a.texture?.mipLevelCount ?? 1,
    layers = a.texture?.depthOrArrayLayers ?? 1
  const [la, lb] = [a.baseMipLevel ?? 0, b.baseMipLevel ?? 0],
    [ya, yb] = [a.baseArrayLayer ?? 0, b.baseArrayLayer ?? 0]
  return (
    meet(la, a.mipLevelCount ?? levels - la, lb, b.mipLevelCount ?? levels - lb) &&
    meet(ya, a.arrayLayerCount ?? layers - ya, yb, b.arrayLayerCount ?? layers - yb)
  )
}

/** A texture written as storage in `groups` and bound again in them, the same level and layer:
 *  the device refuses the dispatch ("usage (TextureBinding|Storage(write-only)) includes writable
 *  usage and another usage in the same synchronization scope"). */
function textureRefused(groups: readonly unknown[], where: string) {
  const bound = groups.flatMap(boundViews)
  for (const [i, a] of bound.entries())
    for (const b of bound.slice(i + 1))
      if ((a.written || b.written) && overlap(a.view, b.view))
        return new Error(
          `[Texture "${a.view.texture?.label ?? ''}"] usage (TextureBinding|Storage(write-only)) ` +
            `includes writable usage and another usage in the same synchronization scope (${where})`,
        )
  return undefined
}

const refused = (buffer: unknown, where: string) =>
  new Error(
    `[Buffer "${(buffer as { label?: string }).label ?? ''}"] usage (Indirect|Storage(read-write)) ` +
      `includes writable usage and another usage in the same synchronization scope (${where})`,
  )

/** `GPUBufferUsage.INDIRECT`, the spec's bit: a scope runs where no WebGPU global is installed. */
const INDIRECT = 0x100

/** The dynamic buffers of `group`'s layout, or undefined for a group the test made without one. */
function dynamicBuffers(group: unknown) {
  const entries = (group as Group | undefined)?.layout?.entries
  return entries && entries.filter((e) => e.buffer?.hasDynamicOffset).length
}

/** Each layout's text (`entriesKey`), made once: a layout's entries never change once it is made,
 *  and every dispatch compares its groups' layouts with its pipeline's. */
const keys = new WeakMap<Layout, string | undefined>()

/** A layout's entries as one comparable text: two layouts with equal entries are one group. */
function entriesKey(layout: Layout | undefined) {
  if (!layout) return undefined
  if (keys.has(layout)) return keys.get(layout)
  const key =
    layout.entries &&
    JSON.stringify(
      [...layout.entries]
        .sort((a, b) => a.binding - b.binding)
        .map((e) => JSON.stringify(e, Object.keys(e).sort())),
    )
  keys.set(layout, key)
  return key
}

/** The scope of a compute pass's dispatches (`compute`) or of a render pass, fed as the pass is
 *  encoded: `setBindGroup`, `indirect`, `dispatch` and `end` throw what the device would refuse,
 *  filed against the running test (`filingRefusals`). */
export function createUsageScope(kind: 'compute' | 'render') {
  const set: unknown[] = [],
    everySet: unknown[] = [],
    indirect: unknown[] = []
  let layouts: Layout[] | undefined
  const writableIn = (groups: readonly unknown[], buffer: unknown) =>
    groups.some((group) => writableBuffers(group).includes(buffer))
  return filingRefusals({
    setBindGroup(index: number, group: unknown, offsets: readonly number[] = [], taken?: number) {
      // Dawn takes a typed array of offsets only with its start and length; alone, it matches no
      // overload, where a browser would read it as a sequence.
      if (!Array.isArray(offsets) && taken === undefined)
        throw new TypeError(
          'no overload matched for setBindGroup: a typed array of dynamic offsets without its start and length',
        )
      const count = taken ?? offsets.length
      const dynamic = dynamicBuffers(group)
      if (dynamic !== undefined && dynamic !== count)
        throw new Error(
          `The number of dynamic offsets (${count}) does not match the number of dynamic ` +
            `buffers (${dynamic}) in [BindGroupLayout "${(group as Group).layout?.label ?? ''}"]`,
        )
      set[index] = group
      everySet.push(group)
    },
    /** The pipeline set: its layout's groups, when the device recorded them. */
    pipeline(p: unknown) {
      const layout = (p as { layout?: { bindGroupLayouts?: Layout[] } } | undefined)?.layout
      layouts = layout?.bindGroupLayouts && [...layout.bindGroupLayouts]
    },
    /** A dispatch or draw runs: every group its pipeline layout names is set, with that layout; a
     *  dispatch writes no texture its groups bind again. */
    dispatch(what: string) {
      const texture =
        kind === 'compute' && textureRefused(set.slice(0, layouts?.length ?? set.length), what)
      if (texture) throw texture
      if (!layouts) return
      layouts.forEach((layout, k) => {
        const group = set[k] as Group | undefined
        if (!group) throw new Error(`${what}: bind group ${k} is not set`)
        // One layout is one group; two are compared by their entries.
        if (group.layout === layout) return
        const want = entriesKey(layout),
          have = entriesKey(group.layout)
        if (want && have && want !== have)
          throw new Error(
            `${what}: the layout of bind group ${k} does not match the pipeline's [BindGroupLayout "${layout.label ?? ''}"]`,
          )
      })
    },
    /** A dispatch or draw reads its arguments from `buffer`. */
    indirect(buffer: unknown, what: string) {
      const usage = (buffer as { usage?: unknown }).usage
      if (typeof usage === 'number' && !(usage & INDIRECT))
        throw new Error(
          `[Buffer "${(buffer as { label?: string }).label ?? ''}"] usage doesn't include BufferUsage::Indirect (${what})`,
        )
      if (kind === 'compute' && writableIn(set, buffer)) throw refused(buffer, what)
      indirect.push(buffer)
    },
    end() {
      if (kind === 'render')
        for (const buffer of indirect)
          if (writableIn(everySet, buffer)) throw refused(buffer, 'render pass')
    },
  })
}
