// A world on the kit's device whose open session is a stand-in, read where the world reads its
// open one (`runtime.explorer`), so no session opens on the kit: what the world's own releases
// (`worldParts.ts`) reach, and the images they ask, counted.
import type { TestContext } from 'node:test'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import { createWorld } from './world.ts'
import type { WorldOptions } from './options.ts'
import { worldPartsOf } from './session.ts'

/** A world whose open session is a stand-in: its engine's releases of the effects, the particles,
 *  the guides and a pass slot's row answer whether it held some (`held`), each counted
 *  (`released`) and named (`said`, the effects' with the number of kinds given back, a row's by its
 *  family; a row whose code never arrived (`absent`) holds nothing), every start of a pass slot's
 *  module (`started`), every word of the deformation module it follows (`followed`, each answering
 *  `held`), every turn of the light profiles, light functions, rect light pictures, virtual textures
 *  and baked light modules it follows (named `lightProfiles`, `lightFunctions`, `rectLightPictures`,
 *  `virtualTextures`, `bakedLight`, each answering `held`) and every image asked of it counted (`frames`); what else the world asks of it does
 *  nothing, and it is no promise. `open` false: no session is open — an opening under way — until
 *  `opened` puts the stand-in in and tells the world's modules, as a session the world opened does
 *  (`WorldModules.opened`).
 *  `options`: what else the world is made with. */
export function standInWorld(
  t: TestContext,
  { open = true, options = {} }: { open?: boolean; options?: WorldOptions } = {},
) {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'error', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), {
    ...options,
    interactive: false,
    device: gpu.device,
  })
  // `absent`: the rows whose code never arrived in the session, whose release holds nothing.
  const told = {
    held: true,
    released: 0,
    frames: 0,
    started: 0,
    followed: 0,
    said: [] as string[],
    absent: new Set<string>(),
    /** The word each slot release was given (`Engine.releasePassSlot`'s `mark`), by family. */
    marks: [] as string[],
  }
  const release = (name: string) => (off?: readonly unknown[]) => {
    told.released++
    told.said.push(off ? `${name} ${off.length}` : name)
    return told.held
  }
  const engine = {
    releaseEffects: release('effects'),
    releaseParticles: release('particles'),
    releaseGuides: release('guides'),
    releasePassSlot: (family: string, mark = true) => {
      told.marks.push(`${family} ${mark}`)
      return release(family)() && !told.absent.has(family)
    },
    passSlotStarted: () => void told.started++,
    followDeformation: () => (told.followed++, told.held),
    followLightProfiles: release('lightProfiles'),
    followLightFunctions: release('lightFunctions'),
    followRectLightPictures: release('rectLightPictures'),
    followVirtualTextures: release('virtualTextures'),
    followBakedLight: release('bakedLight'),
  }
  const answers: Record<string | symbol, unknown> = {
    engine,
    invalidate: () => void told.frames++,
    then: undefined,
  }
  const session = new Proxy({}, { get: (_, key) => (key in answers ? answers[key] : () => {}) })
  const parts = worldPartsOf(world)!
  let current: object | null = open ? session : null
  Object.defineProperty(parts.runtime, 'explorer', { get: () => current })
  const opened = () => {
    current = session
    parts.modules.opened()
  }
  return { world, told, opened }
}
