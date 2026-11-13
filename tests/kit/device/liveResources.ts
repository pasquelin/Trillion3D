// The buffers, textures and query sets a device holds, counted from outside the engine: the leak
// proofs hook the device's creators (`hookAfter`, the bench's one way to wrap a WebGPU call) before
// the engine's own ledger does, so that what it counts is what the device made and nothing destroyed
// since — and what was destroyed is watched until the collector takes it.
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { untag } from '../fakeDevice/fakeWebgpuDevice.ts'

/** What `device` made and holds, counted by label (`labels`), the session's tag taken off. */
const byLabel = (labels: Iterable<string>) => {
  const counts: Record<string, number> = {}
  for (const label of labels) {
    const name = untag(label) ?? 'unnamed'
    counts[name] = (counts[name] ?? 0) + 1
  }
  return counts
}

/** The live buffers, textures and query sets of `device`, counted at its creators and their
 *  destroys; and those destroyed, held weakly: one still reachable once the collector ran is named
 *  by something that outlived it — a dead world's, kept by the engine. */
export function countLive(device: GPUDevice) {
  const live = new Map<object, string>()
  let destroyed: { resource: WeakRef<object>; label: string }[] = []
  for (const name of ['createBuffer', 'createTexture', 'createQuerySet'])
    hookAfter(device as unknown as Proto, name, (_device, [descriptor], made) => {
      const resource = made as { destroy(): void }
      const label = (descriptor as GPUObjectDescriptorBase).label ?? 'unlabelled'
      live.set(resource, label)
      const destroy = resource.destroy.bind(resource)
      resource.destroy = () => {
        if (live.delete(resource)) destroyed.push({ resource: new WeakRef(resource), label })
        destroy()
      }
    })
  return {
    /** Resolves once a whole round of the device's queue changed nothing: a dispose finishes after
     *  its call returns, and what it destroys once the work submitted is done lands by then. */
    async settled() {
      for (let last = -1; last !== live.size;) {
        last = live.size
        await device.queue.onSubmittedWorkDone()
      }
    },
    /** The live resources by label, the session's tag taken off: the same label of two sessions
     *  is one. */
    labels: () => byLabel(live.values()),
    /** How many destroyed resources something still reaches: none once the collector took them
     *  all — read it in a turn after a collection (`collectUntil`). */
    reachable() {
      destroyed = destroyed.filter(({ resource }) => resource.deref())
      return destroyed.length
    },
    /** The destroyed resources something still reaches, by label (`reachable`). */
    reached: () => byLabel(destroyed.map(({ label }) => label)),
  }
}
