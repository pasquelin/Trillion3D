import type { HostImage } from '../../../../sdk-core/src/contracts/hostImage.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

/** The writers of a session's rectangle pictures (`ExplorerRuleApi.setRectLightTexture`, `refreshRectLightTexture`). */
type PictureWriters = {
  setRectLightTexture(id: string, image: HostImage | null): void
  refreshRectLightTexture(id: string): void
}

/** What a session was handed of each picture: the image, and the texture's version it was handed at. */
type Handed = { image: unknown; version: number }

const SESSIONS = new WeakMap<PictureWriters, Map<string, Handed>>()

/**
 * THE PICTURES OF THE WORLD'S RECTANGLE LIGHTS (`Light.sourceTexture`) in the session that draws them: each texture a shown rect light
 * holds (`used`, by the id its record names it by, the texture's) is handed to the session's atlas once, again when its image is another,
 * refreshed when the texture was written since (`needsUpdate`, its version), and forgotten once no shown light holds it. Each session
 * keeps its own: a session opened again is handed them all again. Nothing is written while nothing changed.
 */
export function syncLightPictures(session: PictureWriters, used: ReadonlyMap<string, Texture>) {
  let handed = SESSIONS.get(session)
  if (!handed) SESSIONS.set(session, (handed = new Map()))
  for (const [id, texture] of used) {
    const last = handed.get(id)
    const same = last !== undefined && last.image === texture.image
    if (same && last.version === texture.version) continue
    if (same) session.refreshRectLightTexture(id)
    else session.setRectLightTexture(id, texture.image as HostImage)
    handed.set(id, { image: texture.image, version: texture.version })
  }
  for (const id of handed.keys())
    if (!used.has(id)) {
      session.setRectLightTexture(id, null)
      handed.delete(id)
    }
}
