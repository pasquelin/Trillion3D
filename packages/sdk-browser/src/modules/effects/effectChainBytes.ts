import { textureBytesOf } from '../../gpu/core/textureBytes.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { finishBytesAt } from '../../post/finish/finishBytes.ts'
import { bloomBytes } from './bloom/bloomFilter.ts'
import { motionBlurBytes } from './motionBlur/motionBlurLayout.ts'
import { outlineBytes } from './outline/outlineTarget.ts'

/** Pass targets a chain holds at most: each pass writes the next of two, in turn. */
const PASS_TARGETS = 2
/** Pass targets a chain of `passes` passes holds. */
export const effectPassTargets = (passes: number) => Math.min(passes, PASS_TARGETS)

/**
 * Bytes of a chain's `targets` pass targets on a `width × height` image, each made in `HDR_FORMAT`
 * (`webgpuEffects.ts`). Every kind holds its own
 * besides (`KIND_RULES[kind].bytes`). The one rule the renderer counts its targets by and the memory
 * budget reserves them by (`../../session/memory/memoryBudget.ts`).
 */
export const effectTargetBytes = (width: number, height: number, targets: number) =>
  (textureBytesOf({ size: [width, height], format: HDR_FORMAT }) ?? 0) * targets

/**
 * Bytes of every target a chain may hold on a `width × height` image: two pass targets, every
 * kind's own and the display finishing's, which the bloom shares with the local exposure
 * (`../../post/finish/finishBytes.ts`). Kept apart from `KIND_RULES` so the memory budget reads it without
 * the kinds' rules: the depth of field holds nothing until it draws.
 */
export function effectChainBytesAt(width: number, height: number) {
  return (
    effectTargetBytes(width, height, PASS_TARGETS) +
    finishBytesAt(width, height) +
    motionBlurBytes(width, height) +
    bloomBytes(width, height) +
    outlineBytes(width, height)
  )
}
