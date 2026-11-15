// The drawn view the warm-ups' tests read (`hlodWarmView.ts`): an eye at the origin of a one-pixel
// view whose frustum keeps what lies ahead of it, along -z.

/** The frustum's planes: what lies ahead along -z kept, the five others rejecting nothing. */
const AHEAD = [0, 0, -1, 0, ...[1, 2, 3, 4, 5].flatMap(() => [0, 0, 0, 1])]

/** The parts of a runtime the drawn view is read from: its size, its eye and its frustum. */
export const viewAhead = () => ({
  setup: { viewport: [1, 1] },
  selectionUniforms: { pixelScale: [1, 1], cameraWorld: [0, 0, 0] },
  gate: { cam: { planesRelative: Float64Array.from(AHEAD) } },
})
