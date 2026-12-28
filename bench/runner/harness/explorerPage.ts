// Settings passed to `openMeasuredWorld` by the measurement page. This module is served to the page
// and imported by its URL, like `series/cutPage.ts`: `measureView` is serialised by Playwright and
// cannot read any module variable.
import type { EngineFactory } from '../../../packages/sdk-browser/src/session/engine/factory.ts'
import type { MeasuredWorldOptions } from '../../../packages/sdk-browser/src/session/options.ts'
import type { MeasureViewOptions } from './measureOptions.ts'

/** The bench's clear colour, `0xrrggbb`: each page writes it with `setClearColor` once opened. */
export const BENCH_BACKGROUND = 0x2a303c

/**
 * MeasuredWorld settings for a series: what the bench asked for, and nothing else. A missing
 * option leaves the engine its own default; none is invented here.
 */
export function explorerOptions(
  options: MeasureViewOptions,
  factory: EngineFactory,
): MeasuredWorldOptions {
  return {
    manifestUrl: options.manifestUrl,
    scope: 'full',
    width: options.width,
    height: options.height,
    pixelRatio: options.pixelRatio,
    // Validated to one of these four values by `harness/options.ts` before it ever reaches the page.
    replicaCount: (options.instances ?? 1) as 1 | 4 | 9 | 12,
    detail: 'source',
    pixelError: options.pixelError,
    // The page ceiling and byte reservoirs: absent (`undefined`), the engine keeps its
    // defaults — the page runs in the browser, nothing is serialised here.
    maxResidentPages: options.maxPages ?? undefined,
    geometryPoolBytes: options.geometryPoolBytes ?? undefined,
    texturePoolBytes: options.texturePoolBytes ?? undefined,
    preload: 'visible',
    engine: factory,
    // An engine DIAGNOSTIC variant, when the bench asks for one: it produces a different
    // image by construction, and the SDK refuses it outside the "trace" detail.
    diagnosticDetail: options.trace ? 'trace' : 'summary',
    // Validated against the known variant list, and against `trace` detail, by the SDK itself
    // (`resolveDiagnosticGpuVariant`) at `openMeasuredWorld`: an unknown name throws there.
    ...(options.variant
      ? { diagnosticGpuVariant: options.variant as MeasuredWorldOptions['diagnosticGpuVariant'] }
      : {}),
    // The EXPERIENCE screen-error metric: absent, the explorer keeps ours.
    // Same for bounce lighting: the engine turns it on by default, the bench turns it on only where it asks.
    bounce: options.bounce === true,
    // Lights the source file carried: the engine declares them alone, the bench can silence them.
    importedLights: options.importedLights !== false,
    // The translucent surfaces' shadow traced, for every light: two switches a world is opened with.
    ...(options.translucentShadows
      ? { shadowTranslucentQuality: 1, shadowTranslucentLocalLights: true }
      : {}),
    // The tile pass's millisecond budget: without the option, the engine keeps its own default.
    ...(typeof options.textureUploadMs === 'number'
      ? { maxTextureUploadMsPerFrame: options.textureUploadMs }
      : {}),
    // Block format of the texture pools; the engine takes `auto` without it.
    ...(options.textureCompression ? { textureCompression: options.textureCompression } : {}),
    // The frame drawn below the display and reconstructed to it; the display without it.
    ...(options.renderScale ? { renderScale: options.renderScale } : {}),
    // Temporal antialiasing at the level asked, when one is; `off` the pre-batch image, sampled at
    // the pixel centre. None asked leaves the scene's level, else the engine's.
    ...(options.temporalAntialiasing ? { temporalAntialiasing: options.temporalAntialiasing } : {}),
    // A converged temporal view drawn every frame, never held: each measured frame costs a draw.
    drawConverged: true,
  }
}
