// What the backdrop's tests run on: a runtime of what the backdrop reads, and pictures that load.
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { sessionHandle, sessionTag } from '../../gpu/core/sessionHandle.ts'
import { resolveBackdrop } from '../../../../sdk-core/src/modules/sky/backdrop.ts'
import { followSkyBackdrop } from '../../modules/sky/frame/skyBackdrop.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A runtime of what the backdrop reads: the frame's number, its device, what is said. `session`:
 *  its device a session's handle on the kit's (`sessionHandle`), as a page's session draws on —
 *  what the device's own programs compile, its frames wait for none of (`sharedGpuDevice`). */
export function backdropRuntime({ session = false } = {}) {
  const gpu = gatedDevice(BACKEND)
  const device = session ? sessionHandle(gpu.device, sessionTag(1)).device : gpu.device
  const said: string[] = []
  const run = { frame: 0 }
  const rt = {
    run,
    gpu: { device },
    diag: { diagnosticFailure: (code: string) => said.push(code) },
  } as unknown as WebgpuPagesRuntime
  /** One image's look at the part of `fields`, or at none. */
  const follow = (fields: Record<string, unknown> | undefined) => {
    run.frame++
    return followSkyBackdrop(rt, device, fields && resolveBackdrop(fields))
  }
  return { rt, said, follow, ...gpu, device }
}

/** A picture element, loading until `complete` is set. */
export const loadingImage = () => ({ complete: false, naturalWidth: 0, width: 4, height: 2 })

/** A picture element that loads until it lands (`land`: loaded with a size, or failed), telling as
 *  the page's does: its listeners, each let go as its signal aborts, and those still heard (`live`). */
export function landingImage() {
  const heard: { type: string; listener: () => void; signal: AbortSignal }[] = []
  const image = {
    ...loadingImage(),
    src: 'sky.png',
    addEventListener: (type: string, listener: () => void, options: { signal: AbortSignal }) =>
      void heard.push({ type, listener, signal: options.signal }),
  }
  const live = () => heard.filter(({ signal }) => !signal.aborted)
  const land = (type: 'load' | 'error') => {
    Object.assign(image, { complete: true, naturalWidth: type === 'load' ? 4 : 0 })
    for (const { type: told, listener } of live()) if (told === type) listener()
  }
  return { image, land, live }
}
