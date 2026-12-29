import { CLUSTER_INFO_WORDS } from '../geometry/dag/info/clusterInfoLayout.ts'
import type { PageRec } from '../geometry/selection/types.ts'

/** The words a fake device's info buffer holds, as the sync writes them. */
export function infoTarget(records: number) {
  const words = new Uint32Array(records * CLUSTER_INFO_WORDS)
  const device = {
    queue: {
      writeBuffer(_: GPUBuffer, offset: number, data: Uint32Array, from = 0, size?: number) {
        words.set(data.subarray(from, from + (size ?? data.length - from)), offset / 4)
      },
    },
  } as unknown as GPUDevice
  return { words, device }
}

/** A page record at `url`. */
export const page = (url: string, more: Partial<PageRec>) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {}, ...more }) as unknown as PageRec
