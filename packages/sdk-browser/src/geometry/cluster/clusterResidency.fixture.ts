import type { PageRec } from '../selection/types.ts'
import { createClusterResidency } from './clusterResidency.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { CLUSTER_INFO_BYTES } from '../dag/info/clusterInfoLayout.ts'

type ResidencyOptions = Parameters<typeof createClusterResidency>[0]

/** The residency of `pages` over `clusters`, packed in their order and placed by one root, shown:
 *  their records made by `write`, sent to a device that keeps nothing; each class count made
 *  apart but those `more` hands, with any other option it names (`refused`, `onRefused`). */
export function residencyOf(
  pages: PageRec[],
  clusters: ResidencyOptions['clusters'],
  write: ResidencyOptions['write'],
  more: Partial<ResidencyOptions> = {},
) {
  return createClusterResidency({
    clusters,
    packedPages: pages,
    roots: [{ pages }],
    follower: { sync() {}, dirty: false },
    cacheReady: () => true,
    target: () => ({
      device: { queue: { writeBuffer() {} } } as unknown as GPUDevice,
      buffer: { size: pages.length * CLUSTER_INFO_BYTES } as GPUBuffer,
      infoShift: new Uint32Array(1),
      placement: { baseOfRoot: new Int32Array([0]), packedCount: pages.length },
      measure() {},
    }),
    write,
    classes: createPresentClasses(),
    drawnClasses: createPresentClasses(),
    imprintClasses: createPresentClasses(),
    displacedClasses: createPresentClasses(),
    casterClocks: createPresentClasses(),
    onResidenceChange() {},
    ...more,
  })
}
