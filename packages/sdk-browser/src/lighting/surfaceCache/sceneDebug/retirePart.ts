import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'

/** A debug view's part given back with the image that may still name what it holds — at the
 *  views' release, or as its own view turns off while another stays shown —: its whole dispose run
 *  once no encoder open may bind its buffers and textures (`retire`), at once where the session has
 *  no device. */
export const retirePart = (device: GPUDevice | undefined, part: { dispose(): void } | undefined) =>
  part && retireOrDestroy(device, { destroy: () => part.dispose() })
