/**
 * THE AUDIO FAMILY (`session/host/families.ts`, `audio`): the audio module's code, a chunk of its
 * own in the CDN bundle, fetched by the first sound a world plays — a page that plays none
 * downloads none. It holds each world's sound (`WorldAudio`), mixed into the page's one
 * `AudioContext`, which the page's audio holds (`api/pageAudioCode.ts`, no module's: `loader.sound`
 * decodes on it without this family); the world's listener asks the two families at once, so the
 * page's audio this code imports is never found only once this code arrived.
 */
import { onPageAudioClose } from '../../api/pageAudioCode.ts'
import { forgetTails } from './reverbTail.ts'

export { WorldAudio } from './runtime.ts'

// The reverb tails are drawn at the page's context's rate: they go when it closes.
onPageAudioClose(forgetTails)
