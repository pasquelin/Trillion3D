// Programs swapped in as one set (`compiledOrSwapped`): the water's passes and blend pipelines, the
// tessellation's kernels with the displaced shading classes, the shadow maps' chain over it.
import type { PreparedPipeline } from './fullscreen.ts'

/** A pipeline's compile (`PreparedPipeline.prepare`): one function, so a set's prepare names no
 *  closure of its own. */
const prepareOf = (pipeline: PreparedPipeline<unknown>) => pipeline.prepare()

/**
 * Programs compiled and swapped in as one (`compiledOrSwapped`): ready once every one is, pending
 * while one compiles, asked, started and prepared together — so their landing tells the frame gate
 * once, not once a program, and the image does not draw again for each. A program the device
 * refused for good leaves the set never ready. `programs` is read as it stands at each call: an
 * owner whose members change from one image to the next (`../../visibility/tessellation/ready.ts`)
 * refills the list in place, the set the one object the ledger follows. A class: its reads on its
 * prototype.
 */
export class ProgramSet {
  readonly label: string
  readonly #programs: readonly PreparedPipeline<unknown>[]
  constructor(label: string, programs: readonly PreparedPipeline<unknown>[]) {
    this.label = label
    this.#programs = programs
  }
  get ready() {
    for (const program of this.#programs) if (!program.ready) return false
    return true
  }
  get pending() {
    for (const program of this.#programs) if (program.pending) return true
    return false
  }
  ask() {
    for (const program of this.#programs) program.ask()
  }
  start() {
    for (const program of this.#programs) program.start()
  }
  prepare() {
    return Promise.all(this.#programs.map(prepareOf))
  }
}
