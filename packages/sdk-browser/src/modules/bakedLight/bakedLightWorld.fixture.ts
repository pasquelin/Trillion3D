// The baked light module's test world: a lightmap of one brick, the cache's counted reader, and the
// lit quad's session over a world's modules whose baked light's life follows the module's word.
import type { TestContext } from 'node:test'
import type { BakedLightVolumeData } from '../../../../sdk-core/src/lighting/bakedLightVolumeFile.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { litSession } from '../../frame/slots/passSlot.fixture.ts'
import { lightmapAtOpen, type BakedLightVolumeReader } from './fileLoad.ts'
import { createBakedLightGate } from './world/engine.ts'

/** A layer of `texels` texels of `bytes` bytes each, every byte `fill`. */
const layer = <F extends string>(format: F, texels: number, bytes: number, fill: number) => ({
  format,
  bytes: new Uint8Array(texels * bytes).fill(fill),
})

/** A lightmap of one brick of 4³ samples (5³ padded texels) over a box of 4 m, its indirection one
 *  texel, every brick in its layers: no cell to stream. */
export const LIGHTMAP: BakedLightVolumeData = {
  brickSize: 4,
  min: [-2, -2, -2],
  max: [2, 2, 2],
  indirectionSize: [1, 1, 1],
  atlasSize: [5, 5, 5],
  indirection: layer('rgba8uint', 1, 4, 0),
  ambient: layer('rg11b10ufloat', 125, 4, 1),
  coefficients: Array.from({ length: 6 }, () => layer('rgba8unorm', 125, 4, 128)),
}

export type Session = ReturnType<typeof litSession>

/** The lightmap's resources `session`'s device made and has not destroyed: its nine textures, its
 *  view block and the target the lighting's gather leaves its light in. */
export const lightmapHeld = ({ gpu }: Session) =>
  [...gpu.textures, ...gpu.buffers].filter(
    (made) =>
      made.label?.startsWith('Trillion3D baked light volume') && !gpu.destroyed.includes(made),
  ).length

/** The lightmap `session`'s lit image reads, read again at each call: an assertion on it narrows no
 *  later read. */
export const lightmapRead = ({ rt }: Session) => rt.bakedLightVolume

/** The cache's reader of the lightmap: each read counted (`reads`), each `forget` too. */
export function lightmapFile() {
  const counts = { reads: 0, forgets: 0 }
  const read: BakedLightVolumeReader = Object.assign(
    () => (counts.reads++, Promise.resolve({ data: LIGHTMAP })),
    { forget: () => void counts.forgets++ },
  )
  return { read, counts }
}

/** The lit quad's session over a world's modules whose baked light's life (`createSlotLife`) tells
 *  `session`, once opened, to follow the word; `open` makes it as the world's opening would, the
 *  lightmap read beside the manifest while the module runs (`lightmapAtOpen`). */
export function bakedWorld(t: TestContext, context: Partial<EngineContext> = {}) {
  const gate = createBakedLightGate()
  const followed: boolean[] = []
  const file = lightmapFile()
  let session: Session | undefined
  const life = createSlotLife(gate, () => {
    if (session) followed.push(session.backend.followModule('bakedLight'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { bakedLight: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
  })
  const open = async () => {
    const read = await lightmapAtOpen({ bakedLightGate: gate }, file.read)
    session = litSession({
      bakedLightGate: gate,
      bakedLightVolumeFile: file.read,
      bakedLightVolumeData: read?.data,
      ...context,
    })
    modules.opened()
    await session.backend.prepare()
    return session
  }
  return { gate, followed, modules, open, counts: file.counts }
}
