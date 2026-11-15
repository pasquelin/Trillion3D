import { createListeners, type Listeners } from './listeners.ts'

/**
 * THE WRITES OF A KIND OF RECORD, as each consumer hears them: a journal is the set of records
 * written since its holder last emptied it. A record's write lands in every open journal, so a
 * consumer visits the records that moved — O(changed) a frame — and never walks the ones that did
 * not. A holder closes its journal when it goes, and the module keeps none alive: one whose holder
 * went without closing it is let go with it, a hearer with the record it hears (a weak reference,
 * a map by the record). A holder that must wake at the write of one record hears
 * that record's writes as they are made (`hear`): a write of any other tells it nothing. One
 * instance per kind: the texture records (`../texture/writes.ts`) and the
 * surface records (`sdk-browser/src/geometry/pages/surfaceWrites.ts`).
 */
export function createWriteJournals<T extends object>() {
  /** The open journals, each held by its holder alone: one whose holder went without closing it
   *  goes with it, its reference let go at the next write. */
  const journals = new Set<WeakRef<Set<T>>>()
  /** Each open journal's reference, by the journal, for its close. */
  const refs = new WeakMap<Set<T>, WeakRef<Set<T>>>()
  /** The hearers of each record heard, by the record, which they go with; none kept for a record
   *  no one hears. */
  const hearers = new WeakMap<T, Listeners>()
  return {
    /** Tells every open journal, and the record's hearers, that `record` was written. */
    written(record: T) {
      for (const ref of journals) {
        const journal = ref.deref()
        if (journal) journal.add(record)
        else journals.delete(ref)
      }
      hearers.get(record)?.emit()
    },
    /** Tells `hearer` of each write of `record` from now on as it is made, until the function it
     *  gives back is called: a holder that must wake at a write — a still view whose picture is
     *  written —, where a journal is read at the next frame. */
    hear(record: T, hearer: () => void) {
      let heard = hearers.get(record)
      if (!heard) hearers.set(record, (heard = createListeners()))
      heard.subscribe(hearer)
      return () => {
        heard.unsubscribe(hearer)
        if (!heard.size) hearers.delete(record)
      }
    },
    /** A journal of the records written from now on; its holder empties it as it reads them. */
    open(): Set<T> {
      const journal = new Set<T>(),
        ref = new WeakRef(journal)
      journals.add(ref)
      refs.set(journal, ref)
      return journal
    },
    /** Stops filling `journal`: its holder is gone. */
    close(journal: Set<T>) {
      const ref = refs.get(journal)
      if (ref) journals.delete(ref)
      refs.delete(journal)
    },
  }
}
