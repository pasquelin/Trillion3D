// A world whose bounce module a test turns, the lit quad's session it opens with the bounce asked,
// and what the session holds of the bounce: read by the module's test (`bounceModule.test.ts`).
import type { TestContext } from 'node:test'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { draw, litSession, servedFamily, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { createBounceGate } from './world/engine.ts'
import { loadBounceCode } from './kit.fixture.ts'

export type Session = ReturnType<typeof litSession>

/** The room the probes' pool and tables take on the kit's device (`ensureBounceFits`). */
const ROOM = { maxStorageBufferBindingSize: 1 << 30, maxBufferSize: 1 << 30 }

/** What the bounce's code makes on the device, by the start of its label: the probes' pool, tables
 *  and queue, the radiance cache's maps, the screen probes' views and kernels' resources, the
 *  translucency volume, the reservoirs, the irradiance field and its occlusion, and the stand-ins the
 *  screen probes bind where what they read does not exist. */
const LABELS = [
  'Trillion3D bounce',
  'Trillion3D radiance cache',
  'Trillion3D screen probe',
  'Trillion3D translucency GI',
  'Trillion3D reservoir',
  'Trillion3D irradiance field',
  'Trillion3D empty surface vectors',
  'Trillion3D empty poses',
  'Trillion3D empty radiance cache',
]

/** The lit quad's session opened with the bounce asked and `settings` over it, under a world's gate
 *  on its bounce, its modules over the bounce's life (`createSlotLife`) told as a world tells its open
 *  session — `session`, once opened: on, its views drawn again; off, what it holds given back —, the
 *  family served by the test behind its gate, `refusals` loads refused first (`servedFamily`). */
export function bouncedWorld(t: TestContext, settings: Record<string, unknown> = {}, refusals = 0) {
  const served = servedFamily('bounce', loadBounceCode, refusals)
  const gate = createBounceGate()
  const released: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('bounce'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { bounce: life },
  })
  t.after(() => {
    modules.dispose()
    session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = litSession(
      { bounce: true, ...settings, bounceGate: gate },
      undefined,
      ROOM,
    ))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** What `session` holds of the bounce: its buffers and textures the bounce's code made and not
 *  destroyed, whether its probes are rigged, its view's screen probes made, and its word on the
 *  bounce as its images read it. */
export function held({ rt, gpu }: Session) {
  const alive = (made: readonly { label?: string }[]) =>
    made.filter(
      (resource) =>
        LABELS.some((label) => resource.label?.startsWith(label)) &&
        !gpu.destroyed.includes(resource),
    ).length
  return {
    resources: alive(gpu.buffers) + alive(gpu.textures),
    rigged: !!rt.bounce.probes,
    screen: !!rt.gpu.screenProbes,
    wanted: rt.bounce.wanted,
  }
}

/** The compile of the kernel `entryPoint` of `session` held — the probes' pool's first (`clearWork`):
 *  the rig stays under way; the screen probes' placement (`placeUniform`): their kernels stay
 *  compiling — until the returned call lands it. The kit's device compiles at the call (`BACKEND`, no
 *  asynchronous compile): it is given one, over its own compile, before the session's preparation
 *  makes its handle of the device. */
export function holdCompile({ gpu }: Session, entryPoint: string) {
  const { device } = gpu
  let land = () => {}
  const landed = new Promise<void>((resolve) => (land = resolve))
  device.createComputePipelineAsync = async (descriptor) => {
    if (descriptor.compute.entryPoint === entryPoint) await landed
    return device.createComputePipeline(descriptor)
  }
  return land
}

/** Images of `session` drawn, a turn of the event loop after each, so what it asks lands, until its
 *  probes are rigged or fifty; at each image, whether its word on the bounce bounced while no probe
 *  stood — never, where it draws the module off's until they do —, and the compiles its frames
 *  waited for. */
export async function untilRigged(session: Session) {
  const bouncedBare: number[] = []
  const waited: string[] = []
  for (let image = 0; image < 50 && !session.rt.bounce.probes; image++) {
    if (session.rt.bounce.wanted && !session.rt.bounce.probes) bouncedBare.push(image)
    await settleImages(session, 1)
    for (const label of session.waitedFor()) waited.push(label)
  }
  return { bouncedBare, waited }
}

/** A session of `world` opened while its bounce module is off, the compile of its kernel
 *  `entryPoint` held (`holdCompile`), prepared and two images drawn off, then the module started:
 *  the session waking, and the call that lands the held kernel. */
export async function startWaking(world: ReturnType<typeof bouncedWorld>, entryPoint: string) {
  world.modules.page.set('bounce', false)
  const session = world.open()
  const land = holdCompile(session, entryPoint)
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  world.modules.page.set('bounce', true)
  return { session, land }
}
