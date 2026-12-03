import { gzipSync } from 'node:zlib'
import { alignUp } from '../../packages/math/src/scalar/integers.ts'

/** One tar header block: `name` (ustar, a long one split into its prefix), `size` in octal,
 *  `type` its flag, the checksum the format asks. */
function header(name: string, size: number, type: string) {
  const block = Buffer.alloc(512)
  const cut = name.length > 100 ? name.lastIndexOf('/', 155) : -1
  block.write(cut < 0 ? name : name.slice(cut + 1), 0)
  if (cut >= 0) block.write(name.slice(0, cut), 345)
  block.write('0000644\0', 100)
  block.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
  block.write(type, 156)
  block.write('ustar\0', 257)
  block.write('00', 263)
  block.fill(' ', 148, 156)
  let sum = 0
  for (const byte of block) sum += byte
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  return block
}

/** A gzipped tar holding `files` (path: size) as `npm pack` lays them under `package/`, with a
 *  pax header before the first, as a packer writes for a long or non-ASCII name. */
export function archive(files: Record<string, number>) {
  const blocks: Buffer[] = []
  const pax = Buffer.from('30 comment=a pax record here\n')
  blocks.push(header('PaxHeader/x', pax.length, 'x'), pax, Buffer.alloc(512 - pax.length))
  for (const [path, size] of Object.entries(files)) {
    blocks.push(header(`package/${path}`, size, '0'), Buffer.alloc(alignUp(size, 512)))
  }
  blocks.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(blocks))
}
