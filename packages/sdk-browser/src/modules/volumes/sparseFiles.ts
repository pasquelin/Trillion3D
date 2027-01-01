// The volumes files of the caches a scene draws from, read for the scene's part of the volumes' state
// (`SceneState`): each on its own, so that one refused, or slow, takes no other's volumes away.
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { FileVolumes, FollowedVolumes, SparseVolumesReader } from './file/engine.ts'
import type { SparseVolumeEntry } from './file/sparseVolumeFile.ts'
import type { SparseVolumes } from './file/sparseVolumeLoad.ts'
import { dropUploads, type SceneState } from './liveShadingState.ts'

/** The volumes of the files of `followed` that `landed` holds, in their order, each frame read from
 *  its own. */
export function joinedVolumes(
  followed: readonly FollowedVolumes[],
  landed: ReadonlyMap<FollowedVolumes, FileVolumes>,
): SparseVolumes {
  const volumes: SparseVolumeEntry[] = [],
    caches: string[] = [],
    files: FileVolumes[] = []
  for (const file of followed) {
    const read = landed.get(file)
    for (const volume of read?.volumes ?? []) {
      volumes.push(volume)
      caches.push(file.cache)
      files.push(read!)
    }
  }
  return {
    volumes,
    volumeOfNode(node, cache) {
      for (let at = 0; at < volumes.length; at++)
        if (volumes[at].node === node && (cache === undefined || caches[at] === cache))
          return volumes[at]
      return undefined
    },
    frame: (volume, frame) => files[volumes.indexOf(volume)].frame(volume, frame),
  }
}

/** What a file refused brings: nothing, and it is not asked again while it is followed. */
const NONE: FileVolumes = {
  volumes: [],
  frame: () => {
    throw new Error('A refused volumes file holds no frame')
  },
}

/**
 * Reads the files `reader` follows into the scene's part, asked when they changed
 * (`SparseVolumesReader.revision`): those it holds stay, a cache gone leaves at once with the frames
 * the GPU held of its volumes, and each of the others lands when it is read, the view drawn again. One
 * refused is said by its folder. A read whose files changed meanwhile lands nowhere and says nothing:
 * the next image asks again those still followed.
 */
export function readSparse(rt: WebgpuPagesRuntime, scene: SceneState, reader: SparseVolumesReader) {
  const asked = (scene.filesRead = reader.revision()),
    files = reader.files(),
    { landed } = scene
  const over = () => scene.closed || reader.revision() !== asked
  const join = () => (scene.sparse = joinedVolumes(files, landed))
  for (const file of landed.keys()) if (!files.includes(file)) landed.delete(file)
  if (scene.sparse) {
    const { volumes } = join()
    dropUploads(scene, (_, { entry }) => !volumes.includes(entry))
  }
  const land = (file: FollowedVolumes, read: FileVolumes) => {
    landed.set(file, read)
    join()
    rt.run.gate.resourcesChanged(CAUSE.volumeGrid)
  }
  for (const file of files) {
    if (landed.has(file)) continue
    file.read().then(
      (read) => void (over() || land(file, read)),
      (error: unknown) => {
        if (over()) return
        const said = new Error(`the volumes of ${file.cache}: ${String(error)}`, { cause: error })
        rt.diag.diagnosticFailure('sparse-volumes-load-failed', said)
        land(file, NONE)
      },
    )
  }
}
