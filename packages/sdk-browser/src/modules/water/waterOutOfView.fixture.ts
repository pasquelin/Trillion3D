// The sessions of the water out of view: the grid's floor and caster with the water, the bounce on, drawn under a camera turned to the
// water or from it, with the commands each image encodes and what its probes' pools are asked.
import { servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { camera, flushedImage } from '../../frame/backend/testScenes.fixture.ts'
import { gridModuleSession } from '../../frame/restGridModuleSession.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import { POOL_PARAMS } from '../../lighting/bounce/pool/poolLayout.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { loadWaterCode } from './kit.fixture.ts'

export type Session = ReturnType<typeof gridModuleSession>
const { floor, caster } = MEMBERS

/** The front camera turned by `turn` radians. */
export function eye(turn: number) {
  const seen = camera()
  seen.rotation.y = turn
  seen.updateMatrixWorld()
  return seen
}
/** The water in the image; past its edge, and within the cells the volume starts again in; behind the camera. */
export const FRONT = 0,
  ASIDE = Math.PI / 2,
  AWAY = Math.PI

/** The commands one image under a camera turned by `turn` encodes, in order. */
export async function commandsUnder({ backend, gpu }: Session, turn: number) {
  const from = gpu.commands.length
  await flushedImage(backend, eye(turn))
  return gpu.commands.slice(from)
}
export const times = (commands: readonly string[], label: string) =>
  commands.filter((command) => command.endsWith(` ${label}`)).length

/** Runs `use` over the grid's floor and caster with `members`, the bounce on, drawn under `turn` until all it asks has landed. */
export async function over(
  members: readonly (typeof MEMBERS.water | typeof MEMBERS.pane)[],
  turn: number,
  use: (session: Session) => Promise<void>,
  context: Parameters<typeof gridModuleSession>[2] = {},
) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = gridModuleSession(
    [floor(), caster(), ...members.map((member) => member())],
    {},
    { bounce: true, ...context },
  )
  Object.assign(session.gpu.device.limits, {
    maxStorageBufferBindingSize: 1 << 30,
    maxBufferSize: 1 << 30,
  })
  watchPools(session)
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    for (let k = 0; k < 30; k++) await commandsUnder(session, turn)
    await use(session)
  })
}

/** The settings of the session written, as a page writes them. */
export function write({ rt }: Session, settings: object) {
  Object.assign(rt.context, settings)
  settingsWritten(rt.context)
}

/** How many times the volume's own probes are given back whole from now on, whatever the budget they are traced again at. */
export function givenBack({ rt }: Session) {
  const probes = rt.bounce.translucency!.probes!,
    { discard, resume } = probes,
    count = { times: 0 }
  Object.assign(probes, {
    discard: () => (count.times++, discard()),
    resume: (stale: boolean) => (stale && count.times++, resume(stale)),
  })
  return count
}

/** What an image that gives every probe of a pool back asks of it: its budget in cost, no limit in a full update. */
const GIVEN_BACK_WRITES = new WeakMap<object, number[]>()

/** The budget of each pass that gave every probe of a pool back, in order, since the session was opened. */
export const giveBackRooms = (session: Session) => GIVEN_BACK_WRITES.get(session)!

/** Reads the parameters each pool is written, whoever writes them. */
function watchPools(session: Session) {
  const { queue } = session.gpu.device,
    write = queue.writeBuffer.bind(queue),
    rooms: number[] = []
  GIVEN_BACK_WRITES.set(session, rooms)
  queue.writeBuffer = (...sent: Parameters<typeof write>) => {
    const [buffer, , data] = sent
    // The whole image of the words comes with every write of a part of it (`writeChanged`).
    if (buffer.label === 'Trillion3D bounce pool parameters v1') {
      const words = data as unknown as Uint32Array
      if (words[POOL_PARAMS.at.fullUpdate]) rooms.push(words[POOL_PARAMS.at.room]!)
    }
    return write(...sent)
  }
}
