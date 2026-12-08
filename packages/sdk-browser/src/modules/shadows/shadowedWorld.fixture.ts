// A world whose shadows module a test turns, the lit quad's session it opens under the sun with the
// shadows' code served behind the test's gate, what the session holds of the shadows, whether its
// image is shadowed, what its frame gate is told, and its objects made to cast body shadows: read
// by the module's stop and wake tests and the set's move's (`shadowsStop.test.ts`,
// `shadowsWake.test.ts`, `shadowsSetMove.test.ts`).
import type { TestContext } from 'node:test'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { rootSource } from '../../placement/hidden.ts'
import { createShadowsGate } from './world/engine.ts'

export type Session = ReturnType<typeof litSession>

/** What the shadows' code makes on a session's handle of the device, by the start of its label: the
 *  maps' pool, tables, masks, readbacks and denoise — the denoise's also apart —; the casters' words,
 *  changes and feed; the contact shadows' march; the body shadows' view and layers, and their
 *  indirect factors. The stand-ins a device keeps for every session of it (`Trillion3D shadow
 *  casters no filter`, `Trillion3D shadow occlusion blank`) are the device's, no session's. */
const SHADOW_LABELS = {
  maps: ['pagedShadow.'],
  denoise: ['pagedShadow.denoise'],
  casters: [
    'Trillion3D shadow cast changes',
    'Trillion3D shadow cast state',
    'Trillion3D shadow casters list',
    'Trillion3D shadow casters decode',
    'Trillion3D shadow placement words',
  ],
  contact: ['Trillion3D contact shadow march'],
  capsule: ['Trillion3D body shadows'],
  factors: ['Trillion3D indirect body shadows'],
}

/** The lit quad's session opened with `settings` under a world's gate on its shadows, its modules
 *  over the shadows' life (`createSlotLife`) told as a world tells its open session — `session`,
 *  once opened: on, its views drawn again; off, what it holds given back —, the family served by
 *  the test behind its gate. */
export function shadowedWorld(t: TestContext, settings: Record<string, unknown> = {}) {
  const served = servedFamily('shadows', () => import('./shadowsCode.ts'))
  const gate = createShadowsGate()
  const released: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('shadows'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { shadows: life },
  })
  t.after(() => {
    modules.dispose()
    session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = litSession({ ...settings, shadowsGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** The buffers and textures of `session` the shadows' code made and not destroyed, by part
 *  (`SHADOW_LABELS`). */
export function shadowsHeld({ gpu }: Session) {
  const alive = (labels: readonly string[]) =>
    [...gpu.buffers, ...gpu.textures].filter(
      (made: { label?: string }) =>
        labels.some((label) => made.label?.startsWith(label)) && !gpu.destroyed.includes(made),
    ).length
  return {
    maps: alive(SHADOW_LABELS.maps),
    denoise: alive(SHADOW_LABELS.denoise),
    casters: alive(SHADOW_LABELS.casters),
    contact: alive(SHADOW_LABELS.contact),
    capsule: alive(SHADOW_LABELS.capsule),
    factors: alive(SHADOW_LABELS.factors),
  }
}

/** Every object `session` draws made to cast an indirect body shadow by one sphere over it — the
 *  nodes the body shadows read through the cut's roots (`capsuleObjectsOf`). */
export function castCapsules({ rt }: Session) {
  for (const root of rt.layout.selectionRoots) {
    const node = rootSource(root)
    if (!node) continue
    node.castCapsuleIndirectShadow = true
    node.shadowCapsules = [{ bone: 'root', kind: 'sphere', center: [0, 0, 0.5], radius: 0.4 }]
  }
}

/** The asynchronous compute compiles of `session` held from `hold` until `land` — or refused, by
 *  `refuse` —, those whose label `apart` names until `landApart`. The kit's device compiles at the call (`BACKEND`, no asynchronous
 *  compile): it is given one, over its own compile, before the session's preparation makes its
 *  handle of the device. */
export function compilesHeld({ gpu }: Session, apart: (label: string) => boolean = () => false) {
  const { device } = gpu
  let holding = false
  let land = () => {}
  let refuse = () => {}
  let landApart = () => {}
  const landed = new Promise<void>((resolve, reject) => {
    land = resolve
    refuse = () => reject(new Error('refused'))
  })
  // Refused with no compile held, the refusal is nobody's.
  landed.catch(() => undefined)
  const apartLanded = new Promise<void>((resolve) => (landApart = resolve))
  device.createComputePipelineAsync = async (descriptor) => {
    if (holding) await (apart(descriptor.label ?? '') ? apartLanded : landed)
    return device.createComputePipeline(descriptor)
  }
  return { hold: () => void (holding = true), land, refuse, landApart }
}

/** How many lights of `session` take a shadow this image: a slice of the maps each. */
export function shadowedLights({ rt }: Session) {
  const { store } = rt.lights
  let shadowed = 0
  for (let slot = 0; slot < store.count; slot++) if (store.sliceOf(slot) !== -1) shadowed++
  return shadowed
}

/** Whether a light of `session` takes a shadow this image. */
export const shadowed = (session: Session) => shadowedLights(session) > 0

/** The causes `session`'s frame gate is told of its resources from now on. */
export function heard({ rt }: Session) {
  const causes: number[] = []
  const { gate } = rt.run
  const told = gate.resourcesChanged.bind(gate)
  gate.resourcesChanged = (cause: number) => {
    causes.push(cause)
    told(cause)
  }
  return causes
}
