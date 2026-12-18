// What every store of named scene objects (`createNamedStore`) holds to, proven on the store of one kind.
import assert from 'node:assert/strict'
import type { EngineErrorCode } from '../contracts/errorCodes.ts'

/** The store of one kind, as a test reaches it. */
interface NamedStore<Scene extends { id: string }> {
  readonly revision: number
  add(object: Scene): void
  set(id: string, patch: Partial<Omit<Scene, 'id'>>): void
  remove(id: string): void
}

/** Proves `store`: `object` added, its name held again refused (`duplicate`); `same`, a patch to what it holds, moves nothing;
 *  `changed` moves the revision once; an unknown name refused (`unknown`) by `set` and by `remove`. */
export function provesNamedStore<Scene extends { id: string }>(
  store: NamedStore<Scene>,
  object: Scene,
  same: Partial<Omit<Scene, 'id'>>,
  changed: Partial<Omit<Scene, 'id'>>,
  codes: { duplicate: EngineErrorCode; unknown: EngineErrorCode },
) {
  store.add(object)
  assert.throws(() => store.add(object), { code: codes.duplicate })
  const revision = store.revision
  store.set(object.id, same)
  assert.equal(store.revision, revision, 'the same value changes nothing')
  store.set(object.id, changed)
  assert.equal(store.revision, revision + 1, 'a change counts once')
  assert.throws(() => store.set(`not ${object.id}`, {}), { code: codes.unknown })
  assert.throws(() => store.remove(`not ${object.id}`), { code: codes.unknown })
}
