import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'

/** The inputs `shaderRun` gives a read of the last image's probes round a point (the temporal filter of the probes'
 *  `spDirectionHistory`, the rays' `spHistoryLighting`) at the middle of the last image: a grid of 4 × 4 probes of 8
 *  texels, the point still, no tile jitter, the longest history ten images. The probes (1, 1) to (2, 2) lie round it,
 *  (2, 2) off its plane; a texel's light is its probe's place, and `wordAt` gives the last word of the history's
 *  radiance at a probe (`SP_DIRECTION_WORD`). */
export function historyReads(wordAt: (probe: number[]) => number) {
  const historyInfo = {},
    historyRadiance = {},
    historyGather = {}
  return {
    sp: { grid: [4, 4, 4, 0], mode: [0, 0, 0, 0], size: [64, 64, 16, 0], counts: [10, 0, 0, 0] },
    reflectionView: {
      radianceViewProj: builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
      radiance: [64, 64, 0, 0],
    },
    historyInfo,
    historyRadiance,
    historyGather,
    spMotionOf: () => ({ ndc: [0, 0], speed: 0 }),
    stillPast: () => [0, 0],
    spTileJitter: () => [0, 0],
    textureLoad: (texture: object, at: number[]) => {
      if (texture === historyInfo) return [0, 0, at[0] === 2 && at[1] === 2 ? 0.6 : 0.5, 1]
      const probe = at.map((x) => Math.floor(x / 8))
      return [probe[0], probe[1], 0, wordAt(probe)]
    },
  }
}
