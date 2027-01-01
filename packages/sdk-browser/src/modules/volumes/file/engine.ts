/** The door of the density volumes' file part: the reader of a cache's sparse volumes file
 *  (`sparseVolumes.bin`) a session makes as it opens (`sparseVolumesReader`), which reads nothing
 *  until the volumes' code first asks it, and lets its read go when the module stops (`forget`). */
export {
  sparseVolumesReader,
  type FileVolumes,
  type FollowedVolumes,
  type SparseVolumesReader,
} from './sparseVolumeLoad.ts'
