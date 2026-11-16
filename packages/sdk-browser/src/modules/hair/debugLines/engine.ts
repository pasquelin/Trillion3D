/**
 * The hair strands' door to the instruments: the pass that draws the debug views' lines over the
 * image (`createDebugLinesGpu`, the text overlay's, `../../../diagnostic/see/textOverlay.ts`), the
 * lines a kernel appended (`DebugAppendedLines`) and the line's structure and spaces a kernel writes
 * them in (`DEBUG_LINE_STRUCT`, `DEBUG_LINE_SPACE`). The pass is the strands' still: it draws in the
 * same buffer the boxes their GPU writes — the deep shadows' frusta, the macro groups' and the
 * voxel nodes' boxes, laid by the strands' own limits —, so it leaves them only once the boxes are
 * given to it by their caller. The part's files stand at the module's root (`../debugLinesPass.ts`,
 * `../debugLinesWgsl.ts`) until the tree move joins them to this folder; every instrument reads
 * them here alone, so that drawing a line reaches no other file of the strands
 * (`check:module-borders`).
 */
export {
  createDebugLinesGpu,
  type DebugAppendedLines,
  type DebugLinesGpu,
} from '../debugLinesPass.ts'
export { DEBUG_LINE_SPACE, DEBUG_LINE_STRUCT } from '../debugLinesWgsl.ts'
