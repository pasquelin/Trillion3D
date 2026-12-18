// What the blades' shadow pass tests share (`shadowPass.test.ts`, `shadowPassDevice.test.ts`).
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { ensureGroundClipmap } from './groundClipmap.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { ensurePushField } from './pushers.ts'
import { createBladeSeedValues } from './seed.ts'
import { bladeShadowPrograms, type BladeShadowVariety } from './shadowPass.ts'

/** A device with the shadows' programs made, the maps' resources and a variety's inputs on it. */
export async function kit(lastLevel = 11) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {}
  const programs = bladeShadowPrograms(device)
  await Promise.all(programs.stages.map((s) => s.prepare()))
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  const variety: BladeShadowVariety = {
    values: createBladeSeedValues(),
    draw: device.createBuffer({ size: 512, usage: GPUBufferUsage.UNIFORM }),
    ground: ensureGroundClipmap(device, hillsTerrain(), 1, gpu),
    shadow: {
      ...{ eye: [10, 2, 10], windLevel: 9, lastLevel, reach: 0.6, cached: true },
      ...{ distance: 30, still: [0, 0] },
    },
  }
  const image = {
    wind: device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM }),
    field: ensurePushField(device, gpu),
  }
  return { fake, device, gpu, res, variety, image, key: {} }
}

/** The phases' dispatch the shadows' passes of `fake` write (`bladeShadowPagesArgs`). */
export const phasesArgsOf = (fake: ReturnType<typeof fakeDevice>) =>
  fake.buffers.find(({ label }) => label?.endsWith("shadow pages' dispatch"))!
