/**
 * The listeners of something that tells them: `subscribe` adds one and gives back what removes it (`unsubscribe` removes one by itself),
 * `emit` tells each the arguments (a listener that leaves while it is told is still told this
 * once), `tell` too, a listener's throw reported and the next told, `clear` drops them all. The
 * methods sit on the prototype and use `this`: one handed on unbound throws when it is called.
 * Their types refuse one destructured, but a method passed as a callback or stored in a field
 * compiles, so hand on `(args) => listeners.emit(args)`.
 */
class ListenerSet<Args extends unknown[]> {
  /** Made at the first listener: a material or a geometry nobody hears holds none. */
  #heard: Set<(...args: Args) => void> | null = null
  /** The listeners as they were at the last emit of several or tell, until one comes or goes. */
  #told: ((...args: Args) => void)[] | null = null

  /** How many listeners are held. */
  get size() {
    return this.#heard?.size ?? 0
  }
  subscribe(this: ListenerSet<Args>, listener: (...args: Args) => void) {
    const heard = (this.#heard ??= new Set()),
      held = heard.size
    if (heard.add(listener).size !== held) this.#told = null
    return () => this.unsubscribe(listener)
  }
  unsubscribe(this: ListenerSet<Args>, listener: (...args: Args) => void) {
    if (this.#heard?.delete(listener)) this.#told = null
  }
  emit(this: ListenerSet<Args>, ...args: Args) {
    const heard = this.#heard
    if (!heard) return
    // The common holder has one listener: told in place, with no copy made for a write. A walk of
    // its own for each form: one loop would share its feedback between the set and the list.
    if (heard.size === 1) for (const listener of heard) listener(...args)
    else if (heard.size) for (const listener of (this.#told ??= [...heard])) listener(...args)
  }
  /**
   * `emit` with no arguments, for a value written at each image (`Observed`): it makes nothing —
   * no list of arguments, no walk of the set —, the listeners read by index as they were when it
   * began (`tell`'s walk), one alone too: one added meanwhile waits for the next, one that leaves
   * meanwhile is still told. What a listener throws goes through, as `emit` lets it.
   */
  notify(this: ListenerSet<Args>) {
    const heard = this.#heard
    if (!heard?.size) return
    const told = (this.#told ??= [...heard])
    for (let i = 0; i < told.length; i++) (told[i] as () => void)()
  }
  /**
   * Tells each listener the arguments from inside the engine's own work — a physics tick's
   * contacts, a joint's break —: what one throws goes to `report`, and the next is told all the
   * same, as a DOM event's listeners are, so a page's throw never stops the work that told it. It
   * walks the listeners as they were when it began, one alone too (`emit` tells one alone in
   * place): one added meanwhile waits for the next, one that leaves meanwhile is still told.
   */
  tell(this: ListenerSet<Args>, report: (error: unknown) => void, ...args: Args) {
    const heard = this.#heard
    if (heard?.size)
      for (const listener of (this.#told ??= [...heard]))
        try {
          listener(...args)
        } catch (error) {
          report(error)
        }
  }
  clear(this: ListenerSet<Args>) {
    this.#heard?.clear()
    this.#told = null
  }
}

export function createListeners<Args extends unknown[] = []>(): {
  /** How many listeners are held. */
  readonly size: number
  subscribe(this: object, listener: (...args: Args) => void): () => void
  unsubscribe(this: object, listener: (...args: Args) => void): void
  emit(this: object, ...args: Args): void
  /** Only for listeners that take no arguments. */
  notify(this: object, ...none: Args extends [] ? [] : [never]): void
  tell(this: object, report: (error: unknown) => void, ...args: Args): void
  clear(this: object): void
} {
  return new ListenerSet<Args>()
}

/** The listeners of something that tells them. */
export type Listeners<Args extends unknown[] = []> = ReturnType<typeof createListeners<Args>>
