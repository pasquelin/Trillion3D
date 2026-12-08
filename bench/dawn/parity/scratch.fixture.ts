// The fresh folders the parity tests write in, each removed after its test.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'node:test'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A fresh folder named after `name`, removed after the test. */
export function scratchFolder(name: string) {
  const dir = mkdtempSync(join(tmpdir(), `${name}-`))
  made.push(dir)
  return dir
}
