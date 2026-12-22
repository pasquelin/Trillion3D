import type { EffectKind, EffectStage } from '../../../../sdk-core/src/world/effect/chain.ts'
import { bloomBytes } from './bloom/bloomFilter.ts'
import { motionBlurBytes } from './motionBlur/motionBlurLayout.ts'
import { outlineBytes } from './outline/outlineTarget.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { askSelectionMask } from '../../visibility/passes/selectionPrograms.ts'
import { askBloomPrograms } from './bloom/bloomAsk.ts'
import { KIND_SWITCHES, type EffectPassOf, type KindSwitch } from './world/kindSwitches.ts'

/** What the view says of one kind besides how it is drawn (`WEBGPU_KINDS`): what decides whether a
 *  pass of it draws (`KindSwitch`: the settings the view holds of it — read once an image when the
 *  chain holds a pass of it that draws, handed to the kind, a change of them redrawing a view that
 *  rests, `createKindSettings` —, what turns it off and what leaves it idle), and the rest. */
interface KindRules<K extends EffectKind> extends KindSwitch<K> {
  /** The stage the kind's passes run at, as its pass says (`EffectPass.stage`): the one place the
   *  renderer reads it. */
  readonly stage: EffectPassOf<K>['stage']
  /** Bytes the kind holds on a `width × height` image, whatever the number of its passes: they run one
   *  after the other on the same resources (what the budget reserves for it, `effectChainBytesAt`). */
  readonly bytes: (width: number, height: number) => number
  /** Asks the programs a pass of the kind that draws needs beyond its own compile (`askEffectPrograms`):
   *  of `device`, off the frame, the frames held until they landed where `held` (prepare's), else
   *  started, the image drawn without what they give until they land (`arriving`). */
  readonly ask?: (
    pass: EffectPassOf<K>,
    device: GPUDevice,
    rt: WebgpuPagesRuntime,
    held: boolean,
  ) => void
  /** Whether a pass of the kind reads the motion the velocity stage measures. */
  readonly motion?: boolean
  /** Whether no image waits for the kind, the first one included: prepare starts it once every
   *  program the first image binds landed, the image drawn without its passes until it arrives, then
   *  drawn again with them (`MadeKinds.ask`, #1677). */
  readonly ahead?: boolean
}

/**
 * WHAT THE FRAME'S ENTRY KNOWS OF EACH EFFECT KIND, one table, light enough to be read before a kind's
 * code has arrived (`WEBGPU_KINDS` holds the code): its stage, the bytes it holds, what decides
 * whether a pass of it draws (`KIND_SWITCHES`, which the families a frame waits for read too),
 * whether it reads the motion. A kind adds its entry here and in `KIND_SWITCHES`, its values to
 * `KindValues` and its code to `WEBGPU_KINDS`, and no site of its own.
 */
export const KIND_RULES: { readonly [K in EffectKind]: KindRules<K> } = {
  depthOfField: {
    ...KIND_SWITCHES.depthOfField,
    stage: 'before-resolve',
    // Off until a focus distance is set: nothing is reserved for it, its images are held — and counted
    // by the budget as held (`ActiveGpuMemory.effectTargets`) — only while it draws.
    bytes: () => 0,
  },
  motionBlur: {
    ...KIND_SWITCHES.motionBlur,
    stage: 'after-resolve',
    bytes: motionBlurBytes,
    motion: true,
    // The first image is drawn sharp, the blur joining once its programs landed: a still view shows no
    // blur, and a load held on its programs showed nothing at all.
    ahead: true,
  },
  bloom: {
    ...KIND_SWITCHES.bloom,
    stage: 'before-tone-mapping',
    bytes: bloomBytes,
    ask: askBloomPrograms,
  },
  outline: {
    ...KIND_SWITCHES.outline,
    stage: 'after-tone-mapping',
    bytes: outlineBytes,
    ask: (_, device, rt) => askSelectionMask(rt, device),
  },
}

/** Every kind, read off the one table typed by all of them. */
export const EFFECT_KINDS = Object.keys(KIND_RULES) as readonly EffectKind[]

/** The kinds whose passes run at `stage`, read off the table. */
export const kindsAt = (stage: EffectStage) =>
  EFFECT_KINDS.filter((kind) => KIND_RULES[kind].stage === stage)
