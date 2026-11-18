/** The one callback that does nothing a module declares, every package's and tree's (a hook made
 *  inside a test's own set-up may stay its own): a promise's handlers, a wait's redraw where the
 *  caller draws itself, an undo with nothing to undo, a refusal nobody waits on, a test's or a
 *  bench's hook it does not read. */
export const nothing = () => {}
