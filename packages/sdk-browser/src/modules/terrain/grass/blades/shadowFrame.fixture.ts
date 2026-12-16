// What the blades' shadows of an image are tested over (`shadowFrame.test.ts` and its sibling): a variety
// planned from the world's settings, a session's kit, the ground, the first image and the eye.
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { GrassBladesEntry } from '../bladesStore.ts'
import { ensureGroundClipmap } from './groundClipmap.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { ensurePushField } from './pushers.ts'
import { createBladeSeedValues } from './seed.ts'
import { type BladeShadowSown } from './shadowFrame.ts'
import type { BladeShadowSun } from './shadowLevels.ts'
import { bladeShadowPrograms } from './shadowPass.ts'

export const varietyOf = (
  blades: Record<string, unknown> = {},
  fields: Record<string, unknown> = {},
) =>
  checkedGrass({ layer: 'grass', varieties: [{ blades, ...fields } as never] }, [
    { name: 'rock' },
    { name: 'grass' },
  ]).blades[0] as CheckedBlades

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** The kit over a terrain of quads `quad` metres a side (`hillsTerrain`). */
export async function kit(context: Record<string, unknown> = {}, prepared = true, quad = 1.5) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {}
  const programs = bladeShadowPrograms(device)
  if (prepared) await Promise.all(programs.stages.map((s) => s.prepare()))
  const boxes: { moving: boolean }[] = [],
    told: { lo: number[]; hi: number[]; moving: boolean }[] = []
  // One sun overhead, its clipmaps about the eye, as the view planned it at the image before; a
  // test moves its origin, an array or a frame's typed row (`BladeShadowSun`).
  const sun: { -readonly [K in keyof BladeShadowSun]: BladeShadowSun[K] } = {
    originWorld: [10, 2, 10],
    lightDirection: [0, -1, 0],
    levelBias: 0,
  }
  const rt = {
    gpu,
    context,
    views: { active: { id: '' } },
    lights: {
      changes: {
        worldChanged: (lo: ArrayLike<number>, hi: ArrayLike<number>, moving = false) => {
          boxes.push({ moving })
          told.push({ lo: Array.from(lo), hi: Array.from(hi), moving })
        },
      },
      pagedShadow: {
        state: { cache: { entryList: [{ view: '', typeTag: 0, clipmap: sun }] } },
      },
    },
  } as unknown as WebgpuPagesRuntime
  const data = hillsTerrain(quad)
  const entry = {
    land: { matrixWorld: { elements: IDENTITY }, _worldVersion: 1 },
    samples: data,
    layer: 1,
    grass: 'meadow',
    variety: varietyOf(),
    pushers: {},
  } as unknown as GrassBladesEntry
  const sown: BladeShadowSown = {
    entry,
    values: createBladeSeedValues(),
    draw: device.createBuffer({ size: 512, usage: GPUBufferUsage.UNIFORM }),
    ground: ensureGroundClipmap(device, data, 1, gpu),
  }
  const image = {
    wind: device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM }),
    field: ensurePushField(device, gpu),
  }
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  return { fake, device, rt, entry, sown, image, res, boxes, told, sun, data }
}

export const GROUND = () => [-3, 9] as const
/** The view's first image (`BladesView.stamp`). */
export const ONE = { stamp: 1 }
export const EYE = [10, 2, 10]
