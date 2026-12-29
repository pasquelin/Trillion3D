// A world's modules over one slot module's life (`createSlotLife`) on the module's own gate
// (`SLOT_MODULES`), for each slot module's tests: the turns it told the world; a world that tells
// its open session as a world does (`worldParts.ts`) — a row's start and stop (`worldSlotLivesOf`), or
// the follow of a module the renderer's own frame fills for (`worldSlotLivesOf`); and the proofs every
// slot module's word shares — its gate turned and the world told, a session opened while off told
// too; a stand-in session following the word; and how a row's session is opened: while its module
// runs, after its stop, served and prepared, turned on after its first image.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { Engine, EngineContext } from '../engine/types.ts'
import type { FamilyName } from '../host/families.ts'
import {
  createWorldModules,
  type ModuleName,
  type SlotGate,
  type SlotLife,
} from './worldModules.ts'
import { createSlotLife } from './slotLife.ts'
import { SLOT_MODULES, type FilledModule, type SlotModule } from './slotModules.ts'
import { standInWorld } from './standInSession.fixture.ts'
import { aMillisecond } from '../../../../../tests/kit/turns.ts'
import {
  drawImages,
  drawnUntil,
  litSession,
  servedFamily,
  type Drawing,
  type FamilyModule,
} from '../../frame/slots/passSlot.fixture.ts'

/** The world's modules over the life of the slot module `name`, on its gate made at the module's
 *  default (`SLOT_MODULES`), each turn told to `turned`; disposed after the test. */
function modulesOver(
  t: TestContext,
  name: SlotModule,
  turned: (drawn: boolean, opened?: boolean) => void,
) {
  const gate: SlotGate = SLOT_MODULES[name].gate()
  const lives: Partial<Record<SlotModule, SlotLife>> = {}
  lives[name] = createSlotLife(gate, turned)
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, lives })
  t.after(() => modules.dispose())
  return { gate, modules }
}

/** A world's modules over the life of the slot module `name`: the turns it told the world, each
 *  with the word it took (`turned`, which a world binds to its open session, `worldSlotLivesOf`). */
export function toldWorld(t: TestContext, name: SlotModule) {
  const told: boolean[] = []
  return { ...modulesOver(t, name, (drawn) => void told.push(drawn)), told }
}

/** The word on the slot module `name` turns its world's gate and tells the world; a session
 *  opened while the module is off is told too, and a word that turns nothing tells nothing. */
export function wordTurnsGate(t: TestContext, name: SlotModule) {
  const { gate, modules, told } = toldWorld(t, name)
  const { enabled, by } = modules.page.state(name)
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set(name, false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set(name, true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
}

/** What a world reads of the session it opened: its engine's turns, and its close. */
type Opened = {
  backend: Pick<Engine, 'passSlotStarted' | 'releasePassSlot' | 'followModule'>
  close(): unknown
}

/** The slot modules behind a row of the pass slots. */
type RowModule = Exclude<SlotModule, FilledModule>

/** A world over the slot module `name` behind a row of the pass slots, its family `served` by the
 *  test (`servedFamily`, put back after it), its modules over the module's life told as a world
 *  tells its open session (`worldSlotLivesOf`) — on, its views drawn again; off, all the row's code
 *  holds given back (`released`, whether it held any), the views unmarked for a session told as
 *  it opens while off —. `open` opens a session by `make` under the module's gate (the session,
 *  or what holds it as `session`), told it opened (`WorldModules.opened`); closed after the test. */
export function slotWorld<F extends { restore(): void }, S extends Opened | { session: Opened }>(
  t: TestContext,
  name: RowModule,
  served: F,
  make: (gate: SlotGate) => S,
) {
  const { family } = SLOT_MODULES[name]
  const released: boolean[] = []
  let session: Opened | undefined
  const { gate, modules } = modulesOver(t, name, (drawn, opened) => {
    if (drawn) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot(family, !opened))
  })
  t.after(async () => {
    await session?.close()
    served.restore()
  })
  const open = () => {
    const made = make(gate)
    const held: Opened | { session: Opened } = made
    session = 'backend' in held ? held : held.session
    modules.opened()
    return made
  }
  return { served, gate, released, modules, open }
}

/** A world over the row module `name` (`slotWorld`), its family served by the test from `code`
 *  behind its gate (`servedFamily`), whose sessions are the lit quad's (`litSession`) opened with
 *  `settings` under the world's gate on the module (`<name>Gate`). */
export const litSlotWorld = <N extends RowModule & FamilyName>(
  t: TestContext,
  name: N,
  code: () => Promise<Partial<FamilyModule<N>>>,
  settings: Record<string, unknown> = {},
) =>
  slotWorld(t, name, servedFamily(name, code), (gate) =>
    litSession({ ...settings, [`${name}Gate`]: gate } as Partial<EngineContext>),
  )

/** What a step below reads of a world over a row (`slotWorld`). */
type RowWorld<S> = Pick<ReturnType<typeof slotWorld>, 'modules' | 'released'> & { open(): S }

/** The session `world` opens after the stop of its module `name`, told so as it opens, holding
 *  nothing yet. */
export function openedAfterStop<S>(world: RowWorld<S>, name: RowModule) {
  world.modules.page.set(name, false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  return session
}

/** The session `world` opens while its module runs: its gate drawn, asserted. */
export function openedRunning<S>(world: { gate: SlotGate; open(): S }) {
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  return session
}

/** `session`, opened by `world`, its family served (`servedFamily`) and its preparation awaited. */
export async function prepared<S extends { backend: { prepare(): Promise<unknown> } }>(
  world: { served: { open(): void } },
  session: S,
) {
  world.served.open()
  await session.backend.prepare()
  return session
}

/** `session`, prepared and drawn twice, then turned on by `turn` and drawn a millisecond apart until
 *  `drawn` or fifty images, asserted to hold no frame on any compile meanwhile: whether `drawn`
 *  holds. */
export async function turnedOnLater(
  session: Drawing & {
    backend: { prepare(): Promise<unknown> }
    waitedFor(): Iterable<string | undefined>
  },
  turn: () => void,
  drawn: () => boolean,
) {
  await session.backend.prepare()
  await drawImages(session, 2)
  turn()
  const held: (string | undefined)[] = []
  const landed = await drawnUntil(session, drawn, 50, async () => {
    for (const label of session.waitedFor()) held.push(label)
    await aMillisecond()
  })
  assert.deepEqual(held, [], 'no frame waited for any compile')
  return landed
}

/** The session `world` opens after the stop of its module `name` (`openedAfterStop`), its family
 *  served, the module turned on again after its first image (`turnedOnLater`): asserted `drawn`
 *  once its programs landed, no frame held meanwhile. */
export async function turnedOnAfterStop<S extends Parameters<typeof turnedOnLater>[0]>(
  world: RowWorld<S> & { served: { open(): void } },
  name: RowModule,
  drawn: (session: S) => boolean,
) {
  const session = openedAfterStop(world, name)
  world.served.open()
  const turn = () => world.modules.page.set(name, true)
  assert.equal(await turnedOnLater(session, turn, () => drawn(session)), true, 'drawn once landed')
  return session
}

/** A world over the slot module `name` the renderer's own frame fills for, its modules over the
 *  module's life told as a world tells its open session (`worldSlotLivesOf`): each turn followed
 *  (`followed`, whether the follow says the image may change). `open` as `slotWorld`'s. */
export function followedWorld<S extends Opened>(
  t: TestContext,
  name: FilledModule,
  make: (gate: SlotGate) => S,
) {
  const followed: boolean[] = []
  let session: S | undefined
  const { gate, modules } = modulesOver(t, name, () => {
    if (session) followed.push(session.backend.followModule(name))
  })
  t.after(async () => void (await session?.close()))
  const open = () => {
    session = make(gate)
    modules.opened()
    return session
  }
  return { gate, followed, modules, open }
}

/** A world's word on `name`, a module the renderer's own frame fills for, has its open session (a
 *  stand-in, `standInWorld`) follow it, no other module's release; the start asks an image. */
export function wordFollowed(t: TestContext, name: FilledModule) {
  const { world, told } = standInWorld(t)
  const said = told.said.length
  world.modules.set(name, false)
  assert.deepEqual(told.said.slice(said), [name], 'the stop followed, nothing else')
  const frames = told.frames
  world.modules.set(name, true)
  assert.deepEqual(told.said.slice(said), [name, name], 'the start too')
  assert.equal(told.frames, frames + 1, 'an image asked')
}

/** A session opened while `name`, a module the renderer's own frame fills for, is off and held
 *  nothing follows it once and is asked no image. */
export function openedOffFollowed(t: TestContext, name: FilledModule) {
  const { world, told, opened } = standInWorld(t, { open: false })
  told.held = false
  const said = told.said.length
  world.modules.set(name, false)
  opened()
  // The modules off by default (the path tracing, the sampled lighting) are told as it opens too.
  const followed = told.said.slice(said).filter((one) => one === name)
  assert.deepEqual([followed.length, told.frames], [1, 0])
}

/** The stop of the module `name` has the world's open session (a stand-in, `standInWorld`) give
 *  back what it holds of it, and asks it an image only where it held some. */
export function stopAsksImageWhereHeld(t: TestContext, name: ModuleName) {
  const { world, told } = standInWorld(t)
  world.modules.set(name, false)
  assert.deepEqual([told.released, told.frames], [1, 1], 'given back, and an image asked')
  world.modules.set(name, true)
  told.held = false
  world.modules.set(name, false)
  assert.deepEqual([told.released, told.frames], [2, 1], 'none held: no image asked')
}
