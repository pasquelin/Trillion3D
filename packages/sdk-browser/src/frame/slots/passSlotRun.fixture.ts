// The stand-in runtime and code the pass slots' runner proofs read (`passSlotRun.test.ts`,
// `passSlotCapture.test.ts`): a runtime the occlusion's row reads and the other rows want nothing
// of, one whose frame gate hears what moves its resources, and a code that records its calls.
import type { UnsettledReason } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { PassSlotCode } from './passSlot.ts'

/** The bit the occlusion's settling sets, as the frame's table gives it. */
export const BITS = { occlusion: 1 << 5 } as Record<UnsettledReason, number>
/** The texture the recording code's reading hands the lit view, and the encoder a frame passes. */
export const view = {} as GPUTextureView
export const encoder = {} as GPUCommandEncoder

/** The surfaces of resident clusters, none: no row wants a target a surface asks for. */
const NO_SURFACES: never[] = []

/** The session's blend state as it opens: no water item, so the water's row wants no image
 *  (`waterWanted`). */
const NO_WATER = { waterItems: [] }

/** The scene's exposure a number, held: the automatic exposure's row wants no image. */
const FIXED_EXPOSURE = { exposure: 1 }

/** The session's visibility as it opens: no displaced surface in its material table, so the
 *  displacement's row wants no image (`displacementWanted`). */
const NO_DISPLACED = { materialTable: { displaced: { count: 0 } } }

/** The world's word on the shadows: off, so the shadows' row wants no image (`shadowsAsked`). */
const SHADOWS_OFF = { drawn: false }

/** The world's word on the sky: off, so the sky's row wants no image (`skyRuns`), which a session
 *  no world opened runs, a raw view's as a lit one's. */
const SKY_OFF = { drawn: false }

/** A runtime the occlusion's row reads (`modules/ambientOcclusion/wanted.ts`): its settings — the defaults, or
 *  `context` —, the bounce off, a lit store, its view lit or raw (`clusters`), and its lighting made;
 *  no surface of a resident cluster nor water item, a fixed exposure, no displaced surface and the
 *  shadows and sky modules off unless `context` says, which the other rows' questions read
 *  (`wantsSubsurface`, `waterWanted`, `exposureMeasureWanted`, `displacementWanted`, `shadowsAsked`,
 *  `skyRuns`). */
export const runtime = (lit = true, context: Record<string, unknown> = {}) =>
  ({
    context: { shadowsGate: SHADOWS_OFF, skyGate: SKY_OFF, ...context },
    bounce: { wanted: false },
    run: { diagnostic: lit ? 'beauty' : 'clusters' },
    lights: { store: { unlit: false, environment: FIXED_EXPOSURE } },
    views: { active: { overrides: { lighting: true } } },
    gpu: { deferred: {} },
    layout: { clusters: { infoEpoch: 0, surfaces: { list: () => NO_SURFACES } } },
    blendState: NO_WATER,
    vis: NO_DISPLACED,
  }) as unknown as WebgpuPagesRuntime

/** A code that records its calls, settling as `settles` says. */
export function recordingCode(calls: string[], settles = true): PassSlotCode {
  return {
    encode: (_rt, point, frame) => void calls.push(`${point} ${frame.encoder === encoder}`),
    resources(_rt, into, lit) {
      into.ambientOcclusion = lit ? view : undefined
    },
    metrics: () => ({ method: 'disc', drawn: true, bytes: 64, why: null }) as never,
    settling: () => settles,
  }
}

/** A runtime whose frame gate hears what moves its resources, into `causes`. */
export const heard = (causes: number[]) =>
  Object.assign(runtime(), {
    run: {
      diagnostic: 'beauty',
      gate: { resourcesChanged: (cause: number) => causes.push(cause) },
    },
  })
