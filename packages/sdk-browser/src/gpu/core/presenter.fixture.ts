import type { createGpuPresenter } from './presentation.ts'

/** The presenter a session holds (`createGpuPresenter`). */
type GpuPresenter = ReturnType<typeof createGpuPresenter>

/**
 * A presenter that draws nothing, with every member the engine calls — a test gives those it
 * watches (`overrides`). Typed as the presenter, never cast to it: a member the presenter gains is
 * a type error here, never a frame that throws in a test that stood a presenter in by hand.
 */
export function standInPresenter(overrides: Partial<GpuPresenter> = {}): GpuPresenter {
  return {
    canvas: {} as HTMLCanvasElement,
    targetView: () => ({}) as GPUTextureView,
    composed() {},
    holds: () => false,
    submitted() {},
    dropped: () => undefined,
    keepWith() {},
    preparePlaced: () => Promise.all([Promise.resolve(), Promise.resolve()]),
    present: () => true,
    dispose() {},
    ...overrides,
  }
}
