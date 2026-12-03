// The skin table is read once for the page and asked by each session: one opened while another's
// read is in flight is drawn again when it lands, and a read that failed is asked again by the next.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SKIN_TABLE_FILE_BYTES } from '../../../../sdk-core/src/lighting/skinTable.ts'
import { askSkinTable } from './skinTableSource.ts'

/** A session asking the table: the causes its image is drawn again for, what it is told. */
function session() {
  const drawn: number[] = [],
    told: string[] = []
  const asker = {
    run: { gate: { resourcesChanged: (cause: number) => void drawn.push(cause) } },
    diag: { engineDiagnostic: (phase: string) => void told.push(phase) },
  } as unknown as Parameters<typeof askSkinTable>[0]
  return { asker, drawn, told }
}
const turns = async () => {
  for (let turn = 0; turn < 3; turn++) await new Promise((resolve) => setImmediate(resolve))
}

test('a read that failed is said to its session once, and asked again by the next session', async () => {
  const first = session()
  let reads = 0
  const broken = async () => (reads++, new Uint8Array(3))
  askSkinTable(first.asker, broken)
  askSkinTable(first.asker, broken)
  await turns()
  assert.deepEqual([reads, first.told], [1, ['skin-table-unreadable']], 'said once')
  askSkinTable(session().asker, broken)
  await turns()
  assert.equal(reads, 2, 'the next session reads it again')
})

test('a session that asks while another read is in flight is drawn again when it lands', async () => {
  let land!: (bytes: Uint8Array<ArrayBuffer>) => void
  const slow = () => new Promise<Uint8Array<ArrayBuffer>>((resolve) => (land = resolve))
  const [first, second] = [session(), session()]
  askSkinTable(first.asker, slow)
  askSkinTable(second.asker, slow)
  land(new Uint8Array(SKIN_TABLE_FILE_BYTES))
  await turns()
  assert.equal(first.drawn.length, 1)
  assert.equal(second.drawn.length, 1, 'the second session drawn again too')
})
