// The segments an instrument reads at (#1598): which one plays and the count of its images, and the
// handle every instrument gives back (`segment`, `done`).

/** The segment that plays (`label`, `null` between two) and the images read in it (`index`), and `handle`, which
 *  gives the instrument's `segment` — the segment that plays now, by its label and its name — and its `done`,
 *  which stops the frame hook and waits for the reads still landing. `at` is the segments `--instrument-at` names. */
export function segmentsOf(at: readonly string[]) {
  const playing: { label: string | null; index: number } = { label: null, index: 0 }
  return {
    playing,
    handle(stop: () => void, pending: readonly Promise<unknown>[]) {
      return {
        segment(label: string | null, name = label) {
          playing.label = label !== null && at.includes(name!) ? label : null
          playing.index = 0
        },
        async done() {
          stop()
          await Promise.all(pending)
        },
      }
    },
  }
}
