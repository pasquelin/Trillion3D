import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { MeshFiles, MeshLight } from './meshFiles.ts'
import { landMeshLight } from './meshLight.ts'

/** `light` landed: the next image of `rt` begins, which its scene's meshes are lit by. */
export function landed(rt: WebgpuPagesRuntime, light: MeshLight) {
  const meshFiles = { take: () => light } as Partial<MeshFiles> as MeshFiles
  Object.assign(rt.context, { meshFiles })
  // A rig that makes no session has no close nor capture of its own.
  Object.assign(rt, {
    signal: rt.signal ?? new AbortController().signal,
    capture: rt.capture ?? { capturing: false },
  })
  landMeshLight(rt)
}
