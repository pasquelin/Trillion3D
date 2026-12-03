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

/** The device's creators counted, by the kind of resource each makes. */
const CREATORS = {
  createBuffer: 'buffer',
  createTexture: 'texture',
  createQuerySet: 'querySet',
} as const
type Kind = (typeof CREATORS)[keyof typeof CREATORS]

/** The live buffers, textures and query sets of `device`, counted at its creators and their
 *  destroys; and those destroyed, held weakly: one still reachable once the collector ran is named
 *  by something that outlived it — a dead world's, kept by the engine. */
export function countLive(device: GPUDevice) {
  let live = new Map<object, { label: string; kind: Kind }>()
  let destroyed: { resource: WeakRef<object>; label: string }[] = []
  for (const [name, kind] of Object.entries(CREATORS))
    hookAfter(device as unknown as Proto, name, (_device, [descriptor], made) => {
      const resource = made as { destroy(): void }
      const label = (descriptor as GPUObjectDescriptorBase).label ?? 'unlabelled'
      live.set(resource, { label, kind })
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
    labels: () => byLabel(Array.from(live.values(), (entry) => entry.label)),
    /** The live resources by kind, every kind named, at none too. */
    kinds() {
      const counts: Record<Kind, number> = { buffer: 0, texture: 0, querySet: 0 }
      for (const { kind } of live.values()) counts[kind]++
      return counts
    },
    /** How many destroyed resources something still reaches: none once the collector took them
     *  all — read it in a turn after a collection (`collectUntil`). The count's own tables are laid
     *  out again over what they hold now: the live ones' room follows what lives, never the
     *  resources made and destroyed since, which double it once at a steady count — a growth of
     *  the proof's instrument in the heap it reads. */
    reachable() {
      destroyed = destroyed.filter(({ resource }) => resource.deref())
      live = new Map(live)
      return destroyed.length
    },
    /** The destroyed resources something still reaches, by label (`reachable`). */
    reached: () => byLabel(destroyed.map(({ label }) => label)),
  }
}
