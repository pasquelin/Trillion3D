// A world whose shadows module a test turns, the lit quad's session it opens under the sun with the
// shadows' code served behind the test's gate, what the session holds of the shadows, whether its
// image is shadowed, what its frame gate is told, and its objects made to cast body shadows: read
// by the module's stop and wake tests and the set's move's (`shadowsStop.test.ts`,
// `shadowsWake.test.ts`, `shadowsSetMove.test.ts`).
import type { TestContext } from 'node:test'
import { draw, type litSession } from '../../frame/slots/passSlot.fixture.ts'
import { rootSource } from '../../placement/hidden.ts'
import { litSlotWorld } from '../../session/world/slotWorld.fixture.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'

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

/** The lit quad's session opened with `settings` under a world's gate on its shadows
 *  (`litSlotWorld`), the family served by the test behind its gate. */
export const shadowedWorld = (t: TestContext, settings: Record<string, unknown> = {}) =>
  litSlotWorld(t, 'shadows', () => import('./shadowsCode.ts'), settings)

/** The buffers and textures of `session` the shadows' code made and not destroyed, by part
 *  (`SHADOW_LABELS`). */
export function shadowsHeld({ gpu }: Session) {
  const alive = (labels: readonly string[]) =>
    madeAlive(gpu, (name) => labels.some((label) => name?.startsWith(label))).length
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
export function heard({ rt }: Pick<Session, 'rt'>) {
  const causes: number[] = []
  const { gate } = rt.run
  const told = gate.resourcesChanged.bind(gate)
  gate.resourcesChanged = (cause: number) => {
    causes.push(cause)
    told(cause)
  }
  return causes
}

/** A session of `world` opened while its shadows module is off, its first images drawn, the compiles
 *  asked from then on held (`compilesHeld`): the session, and the calls that end those compiles. */
export async function firstImageDrawnOff(world: ReturnType<typeof shadowedWorld>) {
  world.modules.page.set('shadows', false)
  const session = world.open()
  const { hold, land, refuse } = compilesHeld(session)
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  hold()
  return { session, land, refuse }
}
