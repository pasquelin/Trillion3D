// The fine ripples as the programs that draw the water's surface hold them: whether they do, the layout of their group and the
// group itself, lent by the `water` family's code as it loads (`../passes/waterCode.ts`). Always loaded, and light.
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { STAGE } from '../waterLayout.ts'
import { waterRuns } from '../waterRuns.ts'
import { RIPPLE_BINDINGS as B } from './layout.ts'
import type { ripplesFrontGroup, ripplesHeld } from './ripples.ts'

type Group = typeof ripplesFrontGroup

/** What the code lent, none before it arrived. */
let lent: { readonly group: Group; readonly held: typeof ripplesHeld } | undefined

/** Lends the code's group, and what says whether a session holds the images: told once, by the code as its family loads it. */
export const lendWaterRipples = (code: NonNullable<typeof lent>) => void (lent = code)

/** Whether the session holds the ripples' images. */
export const waterRipplesHeld = (rt: WebgpuPagesRuntime) => !!lent?.held(rt)

/** Whether the programs of the water and of the front layer hold the ripples: asked for, the water drawn
 *  (`waterRuns`), and their code here to give the group. */
export const waterRipplesOn = (rt: WebgpuPagesRuntime) =>
  !!lent && !!readThinWaterSetting(rt, 'thinWaterRipples') && waterRuns(rt)

/** Whether `device` holds the ripples' images beside what the water's shading reads: with the volumes that cut the water
 *  (`exclusion`), one texture past the sixteen WebGPU guarantees a stage. */
export const ripplesFit = (device: GPUDevice | undefined, exclusion: boolean) =>
  !exclusion || (device?.limits?.maxSampledTexturesPerShaderStage ?? 16) > 16

const entries = (): GPUBindGroupLayoutEntry[] => [
  computeTextureEntry(B.images, 'float', '2d-array', STAGE.fragment),
  computeSamplerEntry(B.sampler, 'filtering', STAGE.fragment),
]

/** The layout of the ripples' group, at `RIPPLE_GROUP` of the water's shading; and of the front layer's stage, with where they lie. */
export const waterRipplesLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({ label: 'Trillion3D water ripples', entries: entries() }),
)
export const frontRipplesLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D front ripples',
    entries: [...entries(), computeUniformEntry(B.params, {}, STAGE.fragment)],
  }),
)

/** The group the front layer's stage reads the image's ripples from (`ripplesFrontGroup`), for programs that hold them: made while
 *  the code was here. */
export const frontRipplesGroup: Group = (rt, device) => lent!.group(rt, device)
