import { createListeners } from './listeners.ts'

/**
 * THE WRITES OF A KIND OF RECORD, as each consumer hears them: a journal is the set of records
 * written since its holder last emptied it. A record's write lands in every open journal, so a
 * consumer visits the records that moved — O(changed) a frame — and never walks the ones that did
 * not. A holder closes its journal when it goes; one that must wake at a write hears it as it is
 * made (`hear`). One instance per kind: the texture records (`../texture/writes.ts`) and the
 * surface records (`sdk-browser/src/geometry/pages/surfaceWrites.ts`).
 */
export function createWriteJournals<T>() {
  const journals = new Set<Set<T>>()
  const hearers = createListeners<[T]>()
  return {
    /** Tells every open journal, and every hearer, that `record` was written. */
    written(record: T) {
      for (const journal of journals) journal.add(record)
      hearers.emit(record)
    },
    /** Tells `hearer` of each record written from now on as it is written, until the function it
     *  gives back is called: a holder that must wake at a write — a still view whose picture is
     *  written —, where a journal is read at the next frame. */
    hear(hearer: (record: T) => void) {
      return hearers.subscribe(hearer)
    },
    /** A journal of the records written from now on; its holder empties it as it reads them. */
    open(): Set<T> {
      const journal = new Set<T>()
      journals.add(journal)
      return journal
    },
    /** Stops filling `journal`: its holder is gone. */
    close(journal: Set<T>) {
      journals.delete(journal)
    },
  }
}
