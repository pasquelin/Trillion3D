// The page of the dispose proof: worlds opened, drawn and disposed in a row on ONE device, as a
// site swaps its examples in one page — generated scenes (a blended glass, a mirror floor, bounced
// light, temporal accumulation, effects, particles, guides) and bench scenes (skin, morph, textures,
// blends), one loop over both. The device's creates and destroys are counted from outside the
// engine (`liveResources.ts`), the engine's own ledger is read beside them; once the collector ran,
// nothing reaches the world's runtime nor a resource it destroyed (`watchRuntimes`, `reachable`).
// The heap is read, collected, after each world, again back to back after the second cycle for its
// noise, and written as a heap snapshot there and after the last where
// `TRILLION3D_DISPOSE_SNAPSHOTS` names a folder; the process's resident bytes and the GPU's memory
// in use are read beside it. A world's events go with it but its failures: the proof keeps no log
// of its own that grows world after world.
import { failedEvent, type PageProofEvent } from '../../kit/device/enginePageProof.ts'
import { gpuMemoryInUse } from '../../../bench/dawn/machine/gpuBusy.ts'
import { EffectChain } from '../../../packages/sdk-core/src/world/effect/chain.ts'
import { Bloom } from '../../../packages/sdk-core/src/world/effect/bloom.ts'
import { ParticleEmitter } from '../../../packages/sdk-core/src/modules/particles/kit.fixture.ts'
import { createGuideSet } from '../../../packages/sdk-browser/src/modules/guides/engine.ts'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import type { EngineContext } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import { backdropScene, type Backdrop } from '../../kit/device/backdropScene.ts'
import { sunlitEngine } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { openBenchWorld } from '../paged-shadow/shadowScene.ts'
import { settle } from './proofWorld.ts'
import { countLive } from '../../kit/device/liveResources.ts'
import { watchRuntimes } from '../../kit/device/pagesRuntime.ts'
import type { EngineFactory } from '../../../packages/sdk-browser/src/session/engine/factory.ts'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { heapBytes, heapNoise, writeSnapshot } from '../../kit/device/objectHeap.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { gpuDeviceLedgerOf } from '../../../packages/sdk-browser/src/gpu/core/deviceLedger.ts'

/** A world opened and drawn: what the engine's ledger counts, and its dispose. */
type Open = { bytes(): number; dispose(): Promise<void> | void }

/** A generated world: what stands before the backdrop, and what the engine is asked to draw, made
 *  anew for each world. */
function generated(layout: Backdrop, options: () => Partial<EngineContext> = () => ({})) {
  return async (device: GPUDevice, events: unknown[], factory: EngineFactory): Promise<Open> => {
    const { backend, release } = await sunlitEngine(backdropScene(layout), device, events, {
      images: 6,
      factory,
      ...options(),
    })
    // The ledger outlives the dispose on the runtime: what it still counts is held.
    return { bytes: () => backend.metrics().gpuAllocatedBytes ?? 0, dispose: release }
  }
}

/** A bench scene, its own lights and the bench sun, antialiased over time when `temporal`. */
function bench(scene: string, temporal: boolean) {
  return async (device: GPUDevice): Promise<Open> => {
    const world = await openBenchWorld(scene, [320, 200], {
      gpuDevice: device,
      importedLights: true,
      temporalAntialiasing: temporal,
    })
    world.addLight(SUN)
    await world.awaitPages()
    await settle(world)
    return {
      bytes: () => world.engine.metrics().gpuAllocatedBytes ?? 0,
      async dispose() {
        await world.dispose()
        document.getElementById(scene)?.remove()
      },
    }
  }
}

function effects() {
  const chain = new EffectChain()
  chain.add(new Bloom())
  return chain
}

function particles() {
  const { pool } = new ParticleEmitter({
    capacity: 256,
    color: [1, 0.5, 0.25, 1],
    size: 0.2,
    origin: [0, 0, 0.5],
    shape: { kind: 'box', size: [1.6, 0, 0] },
    speed: 0.1,
    lifetime: 2,
  })
  pool.birth(16)
  pool.advance(1 / 60)
  return [pool]
}

function guides() {
  const set = createGuideSet()
  set.lines({ positions: [-1, -1, 0.5, 1, 1, 0.5], width: 2 })
  set.points({ positions: [0, 0, 0.5], size: 6 })
  return set
}

/** Every world of the loop, by kind: generated, then bench scenes (skinned, morphed, textured,
 *  blended, metal). */
type Opener = (device: GPUDevice, events: unknown[], factory: EngineFactory) => Promise<Open>
const OPENERS: [string, Opener][] = [
  ['opaque', generated({})],
  ['glass', generated({ glass: {} })],
  ['mirror', generated({ mirror: true })],
  ['bounce', generated({ mirror: true }, () => ({ bounce: true }))],
  ['temporal', generated({}, () => ({ temporalAntialiasing: true }))],
  ['bloom', generated({}, () => ({ effects: effects() }))],
  ['particles', generated({}, () => ({ particles: particles() }))],
  ['guides', generated({}, () => ({ guides: guides() }))],
  ['animated-morph-cube', bench('animated-morph-cube', true)],
  ['cesium-man', bench('cesium-man', false)],
  ['damaged-helmet', bench('damaged-helmet', true)],
  ['alpha-blend-mode-test', bench('alpha-blend-mode-test', false)],
  ['metal-rough-spheres', bench('metal-rough-spheres', true)],
]
const KINDS = OPENERS.map(([kind]) => kind)
/** The times each kind of world is opened and disposed: the first compiles the code the worlds run,
 *  the second holds what a world leaves, the six after show whether it stays there — a trend over
 *  six cycles, not the noise of one. */
export const CYCLES = 8
/** The cycle whose end the heap's growth is read from, and its noise there: the second. */
export const SETTLED_CYCLE = 2
/** The folder the heap snapshots are written into, after `SETTLED_CYCLE` and after the last cycle
 *  (`dispose-cycle-<n>.heapsnapshot`); none by default. */
const SNAPSHOTS = process.env.TRILLION3D_DISPOSE_SNAPSHOTS ?? null

/** What a dispose leaves of a world: the resources the device still holds by label, the bytes the
 *  engine's ledger still counts, what the teardowns of the sessions closed on the device so far
 *  forgot, bytes by label (`GpuDeviceLedger.forgotten`: the close's sweep destroys them, a failure
 *  all the same), and, once the collector ran, the runtimes something still reaches,
 *  the destroyed resources it reaches, by label, the heap's bytes in use — its objects,
 *  compiled code left out, and in all —, the bytes behind its array buffers and what the program
 *  keeps, both (`heapBytes`), and the process's resident ones. */
export type Round = {
  kind: string
  labels: Record<string, number>
  bytes: number
  forgotten: Record<string, number>
  runtimes: number
  reached: Record<string, number>
  objects: number
  heap: number
  buffers: number
  kept: number
  rss: number
}
/** The rounds, the spread of the heap read back to back at the end of `SETTLED_CYCLE`, and the
 *  GPU's memory in use, machine-wide, at the end of each cycle (`gpuMemoryInUse`, `null` where none
 *  says). */
export type Disposals = {
  kinds: readonly string[]
  rounds: Round[]
  noise: number
  gpu: (number | null)[]
}

/** At the end of cycle `cycle`, counted from one: the GPU's memory in use; after `SETTLED_CYCLE`
 *  and after the last, the heap read back to back, collected — its noise, after `SETTLED_CYCLE` —,
 *  then a snapshot. Both snapshots follow the same reads, so what a registry's cleanup owes after
 *  the last collection (a buffer's record the device's shim keeps until its cleanup runs) has run
 *  alike at both. */
async function cycleEnd(cycle: number, result: Partial<Disposals>) {
  result.gpu!.push(gpuMemoryInUse())
  if (cycle !== SETTLED_CYCLE && cycle !== CYCLES) return
  const noise = await heapNoise(result.rounds!.at(-1)!.kept)
  if (cycle === SETTLED_CYCLE) result.noise = noise
  writeSnapshot(SNAPSHOTS, `dispose-cycle-${cycle}`, 'dispose')
}

export const run = (worlds = CYCLES * OPENERS.length) =>
  runOnDevice<Disposals>(async (device, events, result) => {
    const counter = countLive(device)
    const runtimes = watchRuntimes()
    const rounds: Round[] = (result.rounds = [])
    result.kinds = KINDS
    result.gpu = []
    for (let i = 0; i < worlds; i++) {
      const [kind, open] = OPENERS[i % OPENERS.length]
      // The world opened and disposed in a call of its own: once it returns, the proof names nothing of it.
      const { labels, bytes } = await (async () => {
        const told: unknown[] = []
        const world = await open(device, told, runtimes.factory)
        await world.dispose()
        await counter.settled()
        appendAll(
          events,
          told.filter((event) => failedEvent(event as PageProofEvent)),
        )
        return { labels: counter.labels(), bytes: world.bytes() }
      })()
      await collectUntil(() => runtimes.held() === 0 && counter.reachable() === 0)
      const forgotten = Object.fromEntries(gpuDeviceLedgerOf(device)?.forgotten ?? [])
      rounds.push({
        ...{ kind, labels, bytes, forgotten },
        ...{ runtimes: runtimes.held(), reached: counter.reached() },
        ...heapBytes(),
        rss: process.memoryUsage().rss,
      })
      if ((i + 1) % OPENERS.length === 0) await cycleEnd((i + 1) / OPENERS.length, result)
    }
  })
