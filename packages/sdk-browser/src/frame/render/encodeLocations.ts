import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { BlendableLocation } from '../../../../sdk-core/src/world/material/postProcessMaterial.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { copyBack } from '../../post/materials/postCopy.ts'
import { keepsLitImage } from '../../lighting/reflections/frame.ts'
import { callOf, COMPILING, materialsAt } from './encodeBlendables.ts'

/**
 * THE POST-PROCESS MATERIALS OF THE PLACES WHOSE IMAGE A LATER PASS READS IN ITS OWN TARGET: drawn
 * over that image into the materials' own pair of targets, the last copied into the target that pass
 * reads (`copyBack`), so it finds them there.
 * - `translucencyAfterDof`: the translucency target, once the transparents drew into it and before
 *   it is composed — by the depth of field or after it —: what the layers add (red, green, blue)
 *   and the share of the scene they let through (alpha), the image `postProcessInput0` reads; the
 *   lit image is `sceneColor`. An image whose transparents drew nothing draws none.
 * - `ssrInput`: the lit image the next image's reflections read, once every pass of this image read
 *   it, copied into the reflections' own lit image (`LitImage.written`): the HDR target keeps what
 *   this image shows, which a held frame and a read of the image compose again (`canvasOnly`). An
 *   image whose reflections keep no lit image draws none.
 * A chain whose copy pipeline compiles leaves its image as it was, and the frame drawn again.
 */

/** Draws the materials of `location` over `target` — `size` pixels of a texture of `extent`, of the
 *  HDR format —, copied into `into`, a texture of its size and format (`target` itself by default);
 *  returns the draws encoded. */
function overTarget(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  location: BlendableLocation,
  target: GPUTextureView,
  size: readonly number[],
  extent: readonly number[],
  into = target,
) {
  const at = materialsAt(rt, device, location)
  if (!at || !rt.gpu.hdrView || !rt.gpu.depthView) return 0
  const call = callOf(rt, encoder, location, at.materials, target, HDR_FORMAT, size, extent)
  const output = at.effects.materials.apply(call, at.all)
  if (output === target) return 0
  if (!copyBack(device, encoder, output, into, HDR_FORMAT, size)) {
    rt.gpu.effectsRevision = COMPILING
    return 0
  }
  return at.materials.length + 1
}

/** The materials over the after-depth-of-field translucency (`translucencyAfterDof`), drawn once
 *  the transparents are and before any composition reads them: the draws encoded. */
export function encodeTranslucencyBlendables(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const layers = rt.gpu.translucency
  if (!layers?.active || layers.phase !== 'drawn') return 0
  const location = 'translucencyAfterDof'
  return overTarget(rt, device, encoder, location, layers.colorView, layers.drawn, layers.extent)
}

/** The materials over the lit image the next image's reflections read (`ssrInput`), drawn once
 *  every pass of this image read it, into the reflections' own lit image, which keeps them
 *  (`LitImage.written`, `adoptLitImage`): the HDR target stays what this image showed. The draws
 *  encoded. */
export function encodeSsrInputBlendables(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { hdrView, targetSize, allocatedSize } = rt.gpu
  const lit = rt.gpu.reflection?.lit
  // A lit image held as beauty lights it under a view of a lighting term is beauty's whole: the
  // HDR target holds the view's term (`lightSurfaces`, `surfaceLighting.ts`).
  if (!hdrView || !lit?.fresh || lit.written || !keepsLitImage(rt)) return 0
  const into = lit.image.view
  const draws = overTarget(
    rt,
    device,
    encoder,
    'ssrInput',
    hdrView,
    targetSize,
    allocatedSize,
    into,
  )
  lit.written = draws > 0
  return draws
}
