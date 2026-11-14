import { retire } from './frameRetire.ts'

/**
 * THE GROWTH OF A RESOURCE BY COPY, IN TWO STEPS — the raster's lists, the vertex pool, the shadow
 * tables, the page pool. Its new buffers are made first and held apart — the device grants them
 * under an out-of-memory scope while the old ones still live —; only once every one is granted
 * does `commit` put them in place and retire those they replace. `destroy` frees them and leaves
 * the table as it was: a refused growth changes nothing. `bytes` is what the new buffers hold.
 */
export type PendingGrowth = { bytes: number; commit(): void; destroy(): void }

/** A resource a growth frees — a buffer, a texture, a pool of them —, or none where none was held. */
type Freed = { destroy(): void } | undefined

/**
 * The growth of `made`, `bytes` large, on `device`: `adopt` installs it and returns what it
 * replaces, which is retired — commands of this image not yet submitted may name it, so it is
 * destroyed after the frame's submit (`frameRetire.ts`) —; `destroy` frees `made` at once instead,
 * never named by any command. The one transaction of every resource grown by copy: made aside,
 * copied, swapped in, the old retired — or freed itself, the old kept.
 */
export function pendingMade(
  device: GPUDevice,
  made: readonly Freed[],
  bytes: number,
  adopt: () => readonly Freed[],
): PendingGrowth {
  return {
    bytes,
    commit: () => grownByCopy(device, adopt()),
    destroy: () => made.forEach((resource) => resource?.destroy()),
  }
}

/**
 * THE ONE RELEASE OF A RESOURCE GROWN: the resources that replace `held` made and swapped in by the
 * caller, what `copy` encodes of `held` into them submitted first — under `label` —, then `held`
 * retired (`retire`): commands of this image not yet submitted may name it, so it is destroyed
 * after the frame's submit. A growth that waits for no refusal calls it at once — a table grown by
 * the CPU (`sizedBuffer.ts`), with no copy; the roots' tables (`../../placement/roots/rootWorlds.ts`) copied —; a pending one at its `commit`. The copy is
 * submitted at once, ahead of the frame's encoder: a growth runs before that encoder records any
 * GPU write to `held`, whose writes the copy would otherwise miss.
 */
export function grownByCopy(
  device: GPUDevice,
  held: readonly Freed[],
  copy?: (encoder: GPUCommandEncoder) => void,
  label?: string,
) {
  if (copy) {
    const encoder = device.createCommandEncoder({ label })
    copy(encoder)
    device.queue.submit([encoder.finish()])
  }
  for (const resource of held) if (resource) retire(device, resource)
}

/** A buffer made as `held` was, empty: what a table copied into run by run replaces it with — a
 *  compaction of the ranks (`../../placement/ranks/rankMap.ts`, `copyRuns`). */
const bufferLike = (device: GPUDevice, held: GPUBuffer) =>
  device.createBuffer({ label: held.label, size: held.size, usage: held.usage })

/** The tables `held` made again as they were (`bufferLike`), none where none was held, what `copy`
 *  encodes of each — the `k`th of `held` — into its new one submitted under `label`, then `held`
 *  retired (`grownByCopy`): a compaction of the ranks, its runs copied (`copyRuns`). Returns the
 *  new tables, in `held`'s order. */
export function remadeByCopy(
  device: GPUDevice,
  held: readonly (GPUBuffer | undefined)[],
  copy: (encoder: GPUCommandEncoder, from: GPUBuffer, to: GPUBuffer, k: number) => void,
  label: string,
) {
  const made = held.map((table) => table && bufferLike(device, table))
  grownByCopy(
    device,
    held,
    (encoder) => held.forEach((table, k) => table && copy(encoder, table, made[k]!, k)),
    label,
  )
  return made
}

/** The bytes `buffers` hold together. */
export const bytesOfBuffers = (buffers: readonly Pick<GPUBuffer, 'size'>[]) =>
  buffers.reduce((total, buffer) => total + buffer.size, 0)

/** The growth of `buffers`: `adopt` installs them and returns those they replace, then retired. */
export const pendingBuffers = (
  device: GPUDevice,
  buffers: readonly GPUBuffer[],
  adopt: () => readonly Freed[],
) => pendingMade(device, buffers, bytesOfBuffers(buffers), adopt)
