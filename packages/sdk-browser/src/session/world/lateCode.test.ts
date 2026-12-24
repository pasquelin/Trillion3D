// A world whose session's code arrives late, or is refused then asked again (#1652): the session it
// opens draws its scene as it stands, whatever changed meanwhile.
import test, { type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { families } from '../host/families.ts'
import { contentsOn } from './contents.ts'
import type { Cut } from './cuts.ts'
import { regrantedDevice, worldOn } from './worldOpening.fixture.ts'

/** A download the test ends. */
function download() {
  let resolve!: (code: unknown) => void, reject!: (error: Error) => void
  const promise = new Promise((done, failed) => ((resolve = done), (reject = failed)))
  return { promise, resolve, reject }
}

/** A world of nothing whose session's code is on its way: `land` brings it, `refuse` fails the
 *  download under way, the next ask starting another. */
function lateWorld(t: TestContext) {
  const { session } = families
  const told: (() => void)[] = []
  let asked: ReturnType<typeof download> | undefined
  t.mock.property(session, 'arrived', false)
  t.mock.method(session, 'get', () => {})
  t.mock.method(session, 'waitArrival', (holder: never, tell: (...told: never[]) => void) => {
    told.push(() => tell(holder, { contentsOn } as never))
  })
  t.mock.method(session, 'load', () => (asked ??= download()).promise)
  const failed: unknown[] = []
  const world = worldOn(regrantedDevice().device, () => undefined, {
    failed: (error) => failed.push(error),
  })
  t.after(() => world.runtime.dispose())
  // Its sessions hold every page: what replaces a row draws at the next frame.
  let opened = () => {}
  const openMeasuredWorld = async (...given: Parameters<typeof world.openMeasuredWorld>) => {
    opened()
    const session = await world.openMeasuredWorld(...given)
    return new Proxy(session, {
      get: (target, key) =>
        key === 'sourceResident' || key === 'sourceAsked' ? () => true : Reflect.get(target, key),
    })
  }
  return {
    ...{ ...world, failed },
    /** `hears` runs as each session opens, on what the world hands it. */
    onOpen: (hears: () => void) => void (opened = hears),
    /** Whether a download is under way. */
    asked: () => asked !== undefined,
    refuse() {
      if (session.arrived) return // a module that arrived is kept
      asked?.reject(new Error('the network is down'))
      asked = undefined
    },
    land() {
      if (session.arrived) return
      Object.assign(session, { arrived: true })
      for (const tell of told) tell()
      asked ??= download()
      asked.resolve({ contentsOn, openMeasuredWorld })
    },
  }
}

const box = (width: number) =>
  object.mesh(geometry.box(width, 1, 1), material.meshStandard()) as Mesh

/** The width of the geometry `mesh` is drawn from, none while it draws nothing. */
function drawnWidth({ runtime }: ReturnType<typeof lateWorld>, mesh: Mesh) {
  const cut = runtime.drawnFrom(mesh) as Cut | undefined
  if (!cut) return undefined
  let most = 0
  const { positions } = cut.drawn
  for (let at = 0; at < positions.length; at += 3) most = Math.max(most, positions[at] * 2)
  return most
}

test('a world whose code arrives late opens a session that draws its scene', async (t) => {
  const world = lateWorld(t)
  const mesh = box(3)
  world.scene.add(mesh)
  await turns(20)
  assert.equal(world.runtime.explorer, null)
  world.land()
  assert.ok(await world.runtime.drawable())
  assert.equal(world.given.length, 1, 'one session')
  assert.equal(drawnWidth(world, mesh), 3)
  assert.deepEqual(world.failed, [])
})

// The pass that was to read the mesh ended with the refusal. Mutant: the pass asked in
// `worldOpening` (`runtimeParts.ts`, `owes`) dropped, red: the session opens without the mesh.
test('a world whose code was refused draws its scene once a wait for its image asked it again', async (t) => {
  const world = lateWorld(t)
  const mesh = box(3)
  world.scene.add(mesh)
  await until(world.asked)
  world.refuse()
  await until(() => world.failed.length > 0)
  assert.equal(world.failed.length, 1, 'the refusal said once')
  const drawable = world.runtime.drawable()
  await until(world.asked)
  world.land()
  assert.ok(await drawable)
  assert.equal(drawnWidth(world, mesh), 3)
})

/** What the slowest digest takes, ms: longer than the cut of a box. */
const SLOWEST_MS = 40

/** The digests of the page answered after a drawn time: an older read may end last. */
function lateDigests(t: TestContext, random: () => number) {
  const real = crypto.subtle.digest.bind(crypto.subtle)
  t.mock.method(crypto.subtle, 'digest', async (name: string, data: BufferSource) => {
    await sleep(random() < 0.3 ? SLOWEST_MS : random() * 3)
    return real(name, data)
  })
}

const SEEDS = 40
const STEPS = 25

test('whatever its scene lived before its code arrived, the session draws the scene alone, each mesh its last geometry', async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++)
    await t.test(`seed ${seed}`, async (t) => {
      const random = mulberry32(seed)
      lateDigests(t, random)
      const world = lateWorld(t)
      const { scene } = world
      const standing: Mesh[] = [],
        gone: Mesh[] = []
      const widths = new Map<Mesh, number>()
      let width = 0
      const released: number[] = []
      world.onOpen(() => {
        for (const mesh of standing) {
          const seat = scene._link!.seat!(mesh) as unknown as { batch: { cut: Cut } } | undefined
          if (seat?.batch.cut.released) released.push(widths.get(mesh)!)
        }
      })
      const drawn = (list: Mesh[]) => Math.floor(random() * list.length)
      const add = () => {
        const mesh = box(++width)
        widths.set(mesh, width)
        standing.push(mesh)
        scene.add(mesh)
      }
      const acts = [
        add,
        add,
        () => {
          const [mesh] = standing.splice(drawn(standing), 1)
          if (mesh) gone.push(mesh)
          mesh?.removeFromParent()
        },
        () => {
          const [mesh] = gone.splice(drawn(gone), 1)
          if (mesh) standing.push(mesh)
          if (mesh) scene.add(mesh)
        },
        () => {
          const mesh = standing[drawn(standing)]
          if (!mesh) return
          widths.set(mesh, ++width)
          mesh.geometry = geometry.box(width, 1, 1)
        },
        () => standing[drawn(standing)]?.position.set(random() * 9, 0, 0),
        () => world.refuse(),
        () => void world.runtime.drawable(),
      ]
      // One seed in two, the code lands once the scene is done with, its last download refused.
      const last = seed % 2 === 0
      const arrives = last ? STEPS : Math.floor(random() * STEPS)
      add()
      for (let step = 0; step < STEPS; step++) {
        if (step === arrives) world.land()
        acts[Math.floor(random() * acts.length)]()
        await turns(Math.floor(random() * 4))
      }
      if (last) {
        void world.runtime.drawable()
        await until(world.asked)
        world.refuse()
        await turns(20)
      }
      const drawable = world.runtime.drawable()
      if (last) await until(world.asked)
      world.land()
      assert.ok(await drawable, 'a session open')
      assert.deepEqual(released, [], 'every resource the session opens on is held')
      await world.runtime.settled()
      // A mesh given another geometry, or gone as another came, draws as it stood till what replaces
      // it draws: frames are lived till no such change is left.
      const wrong = () => [
        ...standing.filter((mesh) => drawnWidth(world, mesh) !== widths.get(mesh)),
        ...gone.filter((mesh) => drawnWidth(world, mesh) !== undefined),
      ]
      await until(() => (world.runtime.beforeFrame(), !wrong().length))
      // The slowest read still under way ends.
      await sleep(SLOWEST_MS * 2)
      for (const mesh of standing) {
        const cut = world.runtime.drawnFrom(mesh) as Cut
        assert.ok(!cut.released, 'the resource it draws is held')
      }
      for (const mesh of standing) {
        const seat = scene._link!.seat!(mesh) as unknown as {
          row: number
          batch: { rows: { matrices: Float32Array } }
        }
        const x = seat.batch.rows.matrices[seat.row * 16 + 12]
        assert.ok(Math.abs(x - mesh.position.x) < 1e-5, 'drawn where it stands')
      }
    })
})
