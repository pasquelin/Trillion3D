/**
 * AN INDEXEDDB IN THIS THREAD'S MEMORY — Node has none —, as much of one as the cut store asks
 * (`cutStoreIndexedDb.ts`): databases by name and version, object stores keyed out of line, indexes
 * on one numeric field walked in their order by a cursor, and transactions, read-only or
 * read-write, whose requests answer one a turn, in order. A transaction starts once those made
 * before it over a store of its own are through, where either writes; it is active where it was
 * made and while a request's answer is heard, and a request asked once it is not throws, as a
 * browser's does: a store that awaits anything else inside one fails here. Values are kept as
 * handed, never copied. `log` lists every transaction: its mode, its stores and the records it read.
 * A connection is held until closed: an open of a newer version tells each other one
 * (`onversionchange`), is blocked (`onblocked`) while one stays, and goes on once the last closes;
 * an open of an older version fails (`VersionError`); `closeConnections` closes them as a browser
 * does when the site's data is cleared (`onclose`); a closed connection makes no transaction.
 */
type Key = string
type Row = { at: number; key: Key }
type Index = { field: string; rows: Row[] }
type Store = { records: Map<Key, unknown>; indexes: Map<string, Index> }
/** A transaction not through: its stores, its mode, and what starts it once those before it are. */
type Open = { scope: string[]; mode: IDBTransactionMode; done: boolean; pump: () => void }
/** An open connection: who hears a newer version asked, or its closing by the browser. */
type Connection = {
  onversionchange: ((event: { oldVersion: number; newVersion: number }) => void) | null
  onclose: (() => void) | null
  close(): void
}
type Database = {
  version: number
  stores: Map<string, Store>
  open: Open[]
  connections: Set<Connection>
  /** The opens waiting for the connections to close. */
  waiting: (() => void)[]
}

/** What a transaction did: its mode, its stores, and the records it read. */
export type TransactionLog = { mode: IDBTransactionMode; stores: string[]; read: number }

/** A request: its answer, its error, and who hears them. */
class Request {
  result: unknown
  error: unknown = null
  onsuccess: (() => void) | null = null
  onerror: (() => void) | null = null
  onupgradeneeded: ((event: { oldVersion: number }) => void) | null = null
  onblocked: (() => void) | null = null
}

/** `work` at a later turn, after the microtasks of this one: one answer a turn. */
const later = (work: () => void) => void setImmediate(work)

/** Whether the row `a` comes before `b` in an index: by its value, then by its key. */
const before = (a: Row, b: Row) => a.at < b.at || (a.at === b.at && a.key < b.key)

/** The rank of the first row of `rows` that `row` does not come after. */
function rankOf(rows: Row[], row: Row) {
  let low = 0,
    high = rows.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (before(rows[mid], row)) low = mid + 1
    else high = mid
  }
  return low
}

/** The row `value` makes in `index` under `key`, none where it holds no number in its field. */
function rowOf(index: Index, key: Key, value: unknown): Row | undefined {
  const at = (value as Record<string, unknown> | undefined)?.[index.field]
  return typeof at === 'number' ? { at, key } : undefined
}

/** `key`'s record replaced by `value` (removed for none), its indexes kept in their order. */
function write(store: Store, key: Key, value: unknown) {
  for (const index of store.indexes.values()) {
    const old = rowOf(index, key, store.records.get(key))
    if (old) index.rows.splice(rankOf(index.rows, old), 1)
    const row = rowOf(index, key, value)
    if (row) index.rows.splice(rankOf(index.rows, row), 0, row)
  }
  if (value === undefined) store.records.delete(key)
  else store.records.set(key, value)
}

function transaction(
  db: Database,
  log: TransactionLog[],
  names: string | string[],
  mode: IDBTransactionMode,
) {
  const scope = typeof names === 'string' ? [names] : [...names]
  const entry: TransactionLog = { mode, stores: scope, read: 0 }
  log.push(entry)
  const before = db.open.filter(
    (other) =>
      (mode !== 'readonly' || other.mode !== 'readonly') &&
      other.scope.some((name) => scope.includes(name)),
  )
  const queue: (() => void)[] = []
  let active = true,
    busy = false
  const open: Open = { scope, mode, done: false, pump }
  db.open.push(open)
  const idle = () => later(() => ((active = false), pump()))
  idle()
  /** The next request answered once those before it are through; the transaction through once it
   *  is idle with none left, and those after it started. */
  function pump() {
    if (open.done || busy || before.some((other) => !other.done)) return
    const next = queue.shift()
    if (next) {
      busy = true
      return later(() => ((busy = false), next(), pump()))
    }
    if (active) return
    open.done = true
    db.open.splice(db.open.indexOf(open), 1)
    for (const other of [...db.open]) other.pump()
  }
  /** `work` answered on `request` at a later turn, after the requests asked before it. */
  const ask = (work: () => unknown, request = new Request()) => {
    if (!active) throw new DOMException('the transaction has finished', 'TransactionInactiveError')
    queue.push(() => {
      try {
        request.result = work()
      } catch (error) {
        request.error = error
      }
      active = true
      ;(request.error ? request.onerror : request.onsuccess)?.()
      idle()
    })
    pump()
    return request
  }
  const writes = () => {
    if (mode === 'readonly') throw new DOMException('a read-only transaction', 'ReadOnlyError')
  }
  /** The rows of `index` from the first, one a step, the records deleted meanwhile passed by. */
  const cursor = (store: Store, index: Index) => {
    let last: Row | undefined
    const request: Request = ask(step)
    function step() {
      const row = index.rows[last ? rankOf(index.rows, { at: last.at, key: `${last.key}\0` }) : 0]
      if (!row) return null
      last = row
      entry.read++
      return {
        primaryKey: row.key,
        value: store.records.get(row.key),
        continue: () => ask(step, request),
        delete: () => (writes(), ask(() => write(store, row.key, undefined))),
      }
    }
    return request
  }
  return {
    objectStore(name: string) {
      const store = db.stores.get(name)
      if (!store || !scope.includes(name)) throw new DOMException(name, 'NotFoundError')
      return {
        get: (key: Key) => ask(() => (entry.read++, store.records.get(key))),
        getAll: () => ask(() => ((entry.read += store.records.size), [...store.records.values()])),
        getAllKeys: () =>
          ask(() => ((entry.read += store.records.size), [...store.records.keys()])),
        put: (value: unknown, key: Key) => (writes(), ask(() => (write(store, key, value), key))),
        delete: (key: Key) => (writes(), ask(() => write(store, key, undefined))),
        index: (indexName: string) => ({
          openCursor: () => cursor(store, store.indexes.get(indexName)!),
        }),
      }
    },
  }
}

/** The handle a database is opened by: its stores' names, its transactions, and, while it is
 *  upgraded, the making and dropping of stores. */
function handleOf(db: Database, log: TransactionLog[]) {
  let closed = false
  const connection = {
    onversionchange: null,
    onclose: null,
    close() {
      if (closed) return
      closed = true
      db.connections.delete(connection)
      for (const go of db.waiting.splice(0)) go()
    },
    get objectStoreNames() {
      const names = [...db.stores.keys()]
      return Object.assign(names, { contains: (name: string) => names.includes(name) })
    },
    createObjectStore(name: string) {
      if (db.stores.has(name)) throw new DOMException(name, 'ConstraintError')
      const store: Store = { records: new Map(), indexes: new Map() }
      db.stores.set(name, store)
      return {
        createIndex: (indexName: string, field: string) =>
          void store.indexes.set(indexName, { field, rows: [] }),
      }
    },
    deleteObjectStore: (name: string) => void db.stores.delete(name),
    transaction(names: string | string[], mode: IDBTransactionMode = 'readonly') {
      if (closed) throw new DOMException('the connection is closed', 'InvalidStateError')
      return transaction(db, log, names, mode)
    },
  }
  db.connections.add(connection)
  return connection
}

/** `request` answered on `db` at `version`: the connection made, the database upgraded first where
 *  it is older. */
function answer(request: Request, db: Database, log: TransactionLog[], version: number) {
  request.result = handleOf(db, log)
  if (db.version < version) {
    const oldVersion = db.version
    db.version = version
    request.onupgradeneeded?.({ oldVersion })
  }
  request.onsuccess?.()
}

/** An IndexedDB of its own, empty, and what it logged. `records(name, store)` reads a store as it
 *  stands; `settled()` waits until every open not blocked is answered, and every transaction made
 *  is through. */
export function memoryIndexedDb() {
  const databases = new Map<string, Database>()
  const log: TransactionLog[] = []
  /** The opens asked, and those on their way to an answer — not those blocked. */
  let opens = 0,
    flying = 0
  const factory = {
    open(name: string, version = 1) {
      const request = new Request()
      opens++
      flying++
      later(() => {
        let db = databases.get(name)
        if (!db)
          databases.set(
            name,
            (db = { version: 0, stores: new Map(), open: [], connections: new Set(), waiting: [] }),
          )
        const held = db
        const answered = () => (flying--, answer(request, held, log, version))
        if (version < held.version) {
          flying--
          request.error = new DOMException(`${name} is at ${held.version}`, 'VersionError')
          return request.onerror?.()
        }
        if (version === held.version || !held.connections.size) return answered()
        for (const other of [...held.connections])
          other.onversionchange?.({ oldVersion: held.version, newVersion: version })
        if (!held.connections.size) return answered()
        // Blocked: no longer in flight until the last connection closes.
        flying--
        request.onblocked?.()
        const retry = () => {
          if (held.connections.size) return void held.waiting.push(retry)
          flying++
          later(answered)
        }
        held.waiting.push(retry)
      })
      return request
    },
  }
  return {
    indexedDB: factory as unknown as IDBFactory,
    log,
    records: (name: string, store: string) => databases.get(name)?.stores.get(store)?.records,
    /** How many opens were asked. */
    opens: () => opens,
    /** Every connection to `name` closed, as a browser closes them: each told (`onclose`) where
     *  `told`. */
    closeConnections(name: string, told: boolean) {
      for (const connection of [...(databases.get(name)?.connections ?? [])]) {
        connection.close()
        if (told) connection.onclose?.()
      }
    },
    async settled() {
      while (flying || [...databases.values()].some((db) => db.open.length))
        await new Promise((resolve) => later(() => resolve(undefined)))
    },
  }
}

/** Runs `body` with `db` as this thread's `indexedDB`, and none after. */
export async function withIndexedDb<T>(db: IDBFactory, body: () => Promise<T>) {
  const global = globalThis as { indexedDB?: IDBFactory }
  global.indexedDB = db
  try {
    return await body()
  } finally {
    delete global.indexedDB
  }
}
