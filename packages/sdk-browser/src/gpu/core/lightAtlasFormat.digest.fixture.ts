import { createHash } from 'node:crypto'

/** A short sha256 of a text, or of the JSON of any other value: what the golden digests pin. */
export const digest = (value: unknown) =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex')
    .slice(0, 16)
