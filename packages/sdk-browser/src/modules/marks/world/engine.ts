/**
 * The tyre marks' world door to the core: the module's word on a world's marks — the marks
 * themselves (`createMarksGate`), which the world's switches hold and every session it opens reads,
 * and the module's life turns (a slot module's, `session/world/slotLife.ts`) —, and their binding to
 * the world's scene, clock and settings (`followWorldMarks`). It reaches none of the marks' code:
 * their pass loads behind the code families (`check:module-borders`), and the renderer reads their
 * row through `../engine.ts`.
 */
export { createMarksGate } from './gate.ts'
export { followWorldMarks } from './follow.ts'
