// The stage a change made after the first image is played on, and the ledger of the frames after it
// (`runtimeChangeHolds.test.ts`).
import assert from 'node:assert/strict'
import test from 'node:test'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { createWorldEffects } from '../../../../sdk-core/src/world/effect/defaultChain.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { BACKEND, passCommands } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { heldCompiles, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { createGuideSet, guidesGate } from '../../modules/guides/engine.ts'
import { particleSetOf } from '../../modules/particles/kit.fixture.ts'
import { shown } from './restyle.fixture.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { DESKTOP, ledFrames, ledgerOf } from './programsAhead.fixture.ts'

/** Frames between a compile's ask and its landing, once the session is at rest. */
export const LATE = 6
/** Frames drawn after the change: two rounds of compiles, one asked by what the other landed, end in them. */
const AFTER = 90,
  /** Frames drawn once the change came. */
  SHOWN = 2 * LATE

/** How late a slow program answers as the world opens: many frames. */
const SLOW_MS = 500

type Paint = Parameters<typeof object.mesh>[1]

export type Opened = {
  /** The programs that land late, by name; each one without it. */
  only?: RegExp
  /** How many frames late they land, `LATE` without it. */
  lateBy?: number
  /** The change comes right after the first image, what prepare starts behind it (`BEHIND_FIRST`)
   *  still compiling: it lands `LATE` frames after the change. */
  early?: boolean
  dark?: boolean
  plain?: boolean
  /** The clock moves by the frames drawn, never by the machine's time: two plays read the same one. */
  stepped?: boolean
  /** The programs that answer `SLOW_MS` late while the world opens, by name. */
  slow?: RegExp
  /** The programs a change asks land at once, before the image after it. */
  soon?: boolean
  /** Paints the world opens with, each on a cube of its own. */
  worn?: readonly Paint[]
  /** Any setting the session opens with. */
  settings?: Record<string, unknown>
}
/** What a change right after the first image can meet compiling: the lit programs with the bounce,
 *  narrow and wide, and the motion blur's. Prepare waits for the wide one without the bounce. */
const BEHIND_FIRST = /^BOUNCE_|motion blur/

type World = ReturnType<typeof engineWorld>
/** What a change is made on. */
export type Stage = Omit<Awaited<ReturnType<typeof opened>>, 'changed' | 'opening'>
/** A change made on the stage; what it made, where a row reads it. */
export type Change = (s: Stage) => unknown
/** What tells that the change is in the image. */
export type Seen = {
  /** The programs the images bound for the first time since the change, and those that landed. */
  bound: readonly string[]
  landed: readonly string[]
  made: unknown
  metrics: FrameMetrics | null
  world: World
}

/** A cube over a floor under a shadowed sun (none where `dark`), drawn past its first image; the
 *  world's own effects, or none where `plain`. */
export async function opened(
  t: test.TestContext,
  { dark, plain, early, only, lateBy = LATE, slow, stepped, soon, worn = [], settings }: Opened,
) {
  const camera = new Camera('perspective')
  camera.position.set(2.2, 1.8, 3.2)
  camera.lookAt(0, 0.4, 0)
  const effects = plain ? new EffectChain() : createWorldEffects()
  const { pools, set: particles } = particleSetOf()
  const display: Record<string, unknown> = {}
  const guides = createGuideSet(() => {})
  guidesGate(guides)!.switch(true, true)
  const given = { effects, particles: pools, guides, ...settings }
  const backend = { ...BACKEND, asyncPipelines: true, limits: DESKTOP }
  const world = engineWorld(t, undefined, backend, { given, camera, display })
  const paint = material.meshStandard({ color: '#3c8ce0' })
  const cube = object.mesh(geometry.box(1, 1, 1), paint)
  cube.position.set(0, 0.5, 0)
  const floor = object.mesh(geometry.box(6, 0.1, 6), material.meshStandard({ color: '#8a8f99' }))
  world.scene.add(cube, floor)
  if (!dark)
    world.scene.add(light.directional({ intensity: 3, position: [4, 5, -1], castShadow: true }))
  for (const paint of worn) put({ world }, paint)
  let late = false
  const due: { at: number; name: string; land: () => void }[] = []
  const { asked, at, names } = ledgerOf(t, world.gpu.device, (name) =>
    (late && (!only || only.test(name))) || (early && BEHIND_FIRST.test(name))
      ? new Promise<void>((land) => due.push({ at: at.frame + lateBy, name, land }))
      : !late && slow?.test(name)
        ? new Promise<void>((land) => setTimeout(land, SLOW_MS))
        : undefined,
  )
  if (stepped) t.mock.method(performance, 'now', () => 1000 + 16 * at.frame)
  const led = ledFrames(world, at, () => world.draws(cube))
  /** Draws a frame. Its work is left a while, not awaited: it waits for compiles only a later one lands. */
  const next = async () => {
    const metrics = world.runtime.render()
    void world.runtime.settled()
    await new Promise((resolve) => setTimeout(resolve, 8))
    return metrics
  }
  if (early) {
    assert.ok(await world.runtime.drawable())
    let tries = 0
    while (!(shown(await next()) && world.draws(cube))) assert.ok(tries++ < 200, 'a first image')
    assert.ok(due.length, 'programs compile behind the first image')
    for (const compile of due) compile.at = at.frame + LATE
  } else {
    while (led.read.first < 0 && at.frame < 120) await led.frame()
    for (let i = 0; i < 12; i++) await led.frame()
  }
  /** What each frame does first: a camera or an emitter that moves. */
  const moving = { step: () => {} }
  /** Makes `change` with every compile late, and draws `AFTER` frames: what held each frame held, how
   *  many programs it asked, and the frame its image first shows the change in (`arrived`), whether a page's
   *  read waits for it meanwhile (`awaited`), read of
   *  the programs the images since bound for the first time and of what `change` made. */
  const changed = async (
    change: Change,
    shows: (seen: Seen) => boolean = () => false,
    note: (frame: number) => void = () => {},
  ) => {
    late = !soon
    const { passes, computePasses } = world.gpu
    const held: string[] = [],
      bound: string[] = [],
      landed: string[] = [],
      lands: number[] = [],
      before = asked.length,
      known = new Set<unknown>()
    const binds = (from: readonly number[]) =>
      passCommands(
        [...passes.slice(from[0]), ...computePasses.slice(from[1])],
        (name, [pipeline]) => (name === 'setPipeline' ? [pipeline as object] : []),
      )
    for (const pipeline of binds([0, 0])) known.add(pipeline)
    const made = change(stage)
    if (soon) {
      world.runtime.beforeFrame()
      await new Promise((resolve) => setTimeout(resolve, 8))
    }
    let arrived = -1,
      awaited = false
    for (let i = 0; i < (arrived < 0 ? AFTER + lateBy : arrived + SHOWN); i++) {
      at.frame++
      for (let k = due.length - 1; k >= 0; k--)
        if (due[k].at <= at.frame) {
          landed.push(due[k].name)
          if (arrived < 0) lands.push(i)
          due.splice(k, 1)[0].land()
        }
      moving.step()
      const from = [passes.length, computePasses.length]
      const metrics = world.runtime.render()
      if (metrics?.frameVerdict === 'heldOnAnswer')
        held.push(`frame ${i}: ${heldCompiles(world.gpu.device).join(', ')}`)
      for (const pipeline of binds(from))
        if (!known.has(pipeline)) bound.push(names.get(known.add(pipeline) && pipeline) ?? '?')
      if (arrived < 0 && shows({ bound, landed, made, metrics, world })) arrived = i
      if (i === LATE - 1) awaited = !!swapsSettled(world.gpu.device)
      // Not awaited: it waits for compiles only the frames below land.
      void world.runtime.settled()
      await new Promise((resolve) => setTimeout(resolve, 8))
      // An image asked while code of its own is on its way is drawn once it came, in this wait.
      note(i)
    }
    return { held, arrived, awaited, lands, bound, asked: asked.length - before }
  }
  const stage = { world, names, camera, effects, particles, guides, display, paint, cube, moving }
  /** The first image's frame, and the frames held until the world was at rest. */
  const opening = { first: led.read.first, held: [...led.read.held] }
  return { ...stage, opening, changed }
}

export const near = [1, 2, 1] as [number, number, number]
export const add = (s: Stage, lamp: Object3D) => void s.world.scene.add(lamp)
export const rayed = () =>
  light.point({ position: near, castShadow: true, contactShadowLength: 0.1 })
export const pattern = () => material.lightPattern({ emissive: '#ff0000' })
export const particles = (s: Stage, given: object = {}) =>
  s.particles.add({ capacity: 64, origin: [0, 1, 0], ...given }).burst(16)
export const picture = () =>
  new Texture({ width: 4, height: 4, data: new Uint8Array(64).fill(128) } as never)
export const sun = () => light.directional({ intensity: 3, position: [4, 5, -1], castShadow: true })
/** A second cube of `paint` put in the world. */
export function put(s: Pick<Stage, 'world'>, paint: Paint) {
  const mesh = object.mesh(geometry.box(1, 1, 1), paint)
  mesh.position.set(1, 1, 1)
  s.world.scene.add(mesh)
  return mesh
}
