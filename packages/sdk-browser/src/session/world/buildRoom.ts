/**
 * THE ROOM LONG BUILDS SHARE: how many may run at once — `slots()`, read as each is admitted — and
 * how large they may be together — `most`, in the builds' own unit —, those past the room waiting,
 * first asked first admitted. One is admitted at once where none holds the room, however large: a
 * build never waits for ever. A build holds its room from its admission until it gives it back
 * (`over`) — once its result is taken, not once it is built, so what results wait to be taken is
 * bounded too. What the coarser levels of a world's meshes are cut in (`cuts.ts`, `refine`).
 */
export function createBuildRoom(slots: () => number, most: number) {
  const room = { count: 0, size: 0, waiting: [] as { size: number; start: () => void }[] }
  const admitWaiting = () => {
    for (let next = room.waiting[0]; next; next = room.waiting[0]) {
      const full = room.count >= slots() || room.size + next.size > most
      if (room.count && full) return
      room.waiting.shift()
      room.count++
      room.size += next.size
      next.start()
    }
  }
  return {
    /** Settles once a build of `size` may run, in the order asked. */
    admit: (size: number) =>
      new Promise<void>((start) => {
        room.waiting.push({ size, start })
        admitWaiting()
      }),
    /** A build of `size` gives its room back: the next waiting take it. */
    over(size: number) {
      room.count--
      room.size -= size
      admitWaiting()
    },
  }
}
