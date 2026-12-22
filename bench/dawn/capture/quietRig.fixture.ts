// The rig of a world that draws a quiet image at each frame, on a device that does nothing.
import type { FrameRig } from './frames.ts'
import type { Programs, Settles } from './programWait.ts'
import { idleGpu } from './idleGpu.fixture.ts'

/** A rig whose world draws a quiet image at each frame — the k-th held empty on `heldOn[k]` when
 *  given, its metrics carrying `shown[k]` besides —, the calls its readers of the frame time
 *  heard, in order, and when each frame began. */
export function quietRig(heldOn: (string | null)[] = [], shown: Record<string, unknown>[] = []) {
  const heard: string[] = []
  const began: number[] = []
  const listeners = new Set<(frame: { metrics: Record<string, unknown> }) => void>()
  const metrics = { pageLoads: 1, textureTilesServed: 1, pagesLoading: 0 }
  const reader = {
    read: () => (heard.push('read'), null),
    flush: async () => void heard.push('flush'),
    close: () => void heard.push('close'),
  }
  const world = {
    onFrame: (listener: (frame: { metrics: Record<string, unknown> }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: { time: { open: async () => (heard.push('open'), reader) } },
  }
  const gpu = idleGpu()
  const browser = {
    frame: () => {
      began.push(performance.now())
      const k = began.length - 1
      const frame = { ...metrics, heldOn: heldOn[k] ?? null, ...shown[k] }
      listeners.forEach((listener) => listener({ metrics: frame }))
    },
  }
  return { rig: { browser, gpu, world } as unknown as FrameRig, heard, began }
}

/** A quiet rig whose programs `at` describes at its k-th image: those in flight, those landed;
 *  `settles` its engine's word on its joins, none by default, `shown` as `quietRig`'s. */
export function compilingRig(
  at: (image: number) => { flying: string[]; landed: number },
  settles?: (image: () => number) => Settles,
  shown: Record<string, unknown>[] = [],
) {
  const { rig, heard, began } = quietRig([], shown)
  const programs: Programs = {
    flying: () => at(began.length).flying,
    landed: () => at(began.length).landed,
  }
  Object.assign(rig.gpu.answers, { programs })
  rig.settles = settles?.(() => began.length)
  return { rig, heard, began }
}
