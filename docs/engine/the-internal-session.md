# The internal session

A world opens one session on itself (`openMeasuredWorld`, `src/session/explorer.ts`); options
beyond `WorldOptions` serve the bench and the proofs, and a published world runs the defaults.

## One device for every world

Every world that names no device draws on the engine's one WebGPU device (`session/world/sharedDevice.ts`, `shareWorldDevice`):
the first world asks it (`holdWorldDevice`, `session/world/device.ts`), every later one draws on it.
The last one disposed ends the device's tenure — every buffer and texture made in it destroyed
(`gpu/core/deviceTenure.ts`) — and leaves the device resting `DEVICE_REST_MS` (10 s, as long as a
pipeline no module holds lingers, `LINGER_MS`): a world made meanwhile draws on it, every pipeline
the device keeps (`gpu/core/pipelineCache.ts`) found made, so a scene changed compiles none of them
again. The device is given back once its rest runs out, as the page hides, or as it is lost — the
next world then asks one anew, with no wait; one disposed before its device was granted, or on a
hidden page, gives it back at once. The engine's preparation (`prepareEngine`,
`session/world/prepareEngine.ts`) asks it before any world and keeps it resting with no end but
the first world that takes it or the page hidden (`keepWorldDevice`): it opens, on a canvas of no
page, a world of the options given, draws its first image, waits for every compile in flight
(`pipelinesSettled`) and disposes it; the pipelines its session held are held for the first
session a world opens on the device (`holdKeptPipelines`, `holdUntilOpened`), then linger as any
let go — a session opened while it still ran found them made already: nothing is held for it. Its
world runs no hardware benchmark and keeps no result (`prepares`): it compiles at the levels the
first world opens with. A preparation in flight holds the device as a world does (`preparing`):
the last world disposed meanwhile rests it kept, as a prepared device is, until a world takes it
or the page hides. Each world keeps its own sessions, scene, sky, exposure,
display curve, controls, pools and page cache; each session creates through its own handle, whose
tag names it in every label, and its ledger counts what it made beside the device's shared caches
(`gpu/core/sessionHandle.ts`, `gpu/core/deviceLedger.ts`). A session closing destroys what its
handle made and nothing of another's (`sweepSession`): what its holders keep between uses, declared
held by design (`heldBuffers`), and anything its teardown forgot, which is a failure — said on the
console and on the session's diagnostic (`teardown-forgot`, bytes by label) and tallied on the
device's ledger (`GpuDeviceLedger.forgotten`), which the dispose and soak proofs read empty; errors
go to the session their labels name (`gpu/core/deviceOwners.ts`), and one that names none (the
page's own work on its device) is a
warning, `gpu-unowned-error`, that closes no world; the retire list keeps what another session's
open encoders may still bind (`gpu/core/frameRetire.ts`). A world's `world.budget.gpu` holds its
session's own allocations and the device's shared caches, never another world's.

A loss reaches every world on the device: the device is destroyed at once, each world's session
hears it and closes, and each reopens on the next device, asked once for all of them after the
wait the losses in a row set (`REGRANT_WAITS_MS`). A device refused for good (`WEBGPU_UNAVAILABLE`,
`webgpuLost`) is handed to no later world, which asks one anew.

A page may hand its worlds a device of its own (`WorldOptions.device`, `pageWorldDevice`): every
world given it shares it and none destroys it. Lost, the engine asks for no other in the page's
place: each world reopens and fails by name (`WEBGPU_LOST`, `final`).

## One set of texture pages for every world

The worlds on one device read one set of virtual-texture pages (`materials/virtual/streamer/residency.ts`,
`createTileResidency`). The first world's session opens them with its census and, once granted,
leaves them open on the device (`sharePages`, `frame/prepare/joinTextures.ts`); a later session sits
on them (`joinedTextures`): those of the encoding it chose, or any when all its textures are host
pictures, which the lossless lane every encoding has takes. The opening is registered on the device
before its first wait (`openingResidency`): a session preparing meanwhile waits for it and sits on
it once open, or, the opening failed, looks again, one waiter then opening its own. Each texture of
its census takes the slot that already gives its tiles (the same texture record, layout, lane, tap
and source: a host picture, or a cook's chain by its hash), or is appended by the path a texture
created after open takes (`takeWebgpuTexture`).

| Shared by every world on the device                                                 | Each world's own                                    |
| ----------------------------------------------------------------------------------- | --------------------------------------------------- |
| the lane pools, page tables, places' words, slots and their tails                   | the image feedback, its phase and readbacks         |
| the host pictures' working textures and the cooked levels held                      | the requests, the pump and its budgets and clock    |
| the journal of texture writes, the headers, the residency bias                      | the warm-up asks, the counters of its passes        |
| the clock the places are stamped at                                                 | the bind groups, the material table and its records |
| a graph's program (`compileOnce`), its class key and pipelines (`pipelineCache.ts`) | the sampler, the `world.budget` it draws by         |

Why the right column stays a world's: the feedback is what its own views' pixels ask, at its own
phase; its pump spends its own frame's budget; its bind groups name its own targets beside the
shared pages; its material table is indexed by its own rows, a record a few hundred bytes. A
texture worn in two worlds is one slot: its picture sent once, its tail pinned once, each tile
copied once, read by both; a tile one world landed is resident for every world, each told
(`onColorChanged`), and counted as served for every world's imprints (`SHARED_COUNTS`). A write to a
texture is followed once and told to each world; a value written to a material reaches each
world's record. The virtual textures module is a world's word on its own column alone
(`SeatOptions.streams`): a world that switches it off asks, serves and grows nothing, and still
reads the pages the others stream into.

A slot is held by the seats that took it, each with its own source, and given back once none does:
a world letting a texture go, or closing, keeps it resident for the others, a cooked chain then
read through a remaining world's cache (`handOver`). `Texture.dispose` gives its slots back in
every world at the next image of any (`textureDisposals`, `dropDisposed`); a world still wearing it
draws its material without it, said as `texture-disposed-worn`. The pages are made on the device
behind the sessions' handles (`sharedGpuDevice`): no session's end destroys what another reads, the
last seat's end destroys them, and a seat its handle refuses while it opens leaves none behind. A
world's budget never shrinks pages another world sits on (`shrinksShared`); one that grows them
grows them for all.

What cannot share is held twice and said once a texture as `texture-held-twice` (`kind: 'warning'`,
`texture`, `reason`, `heldApart`): worlds on two devices (a page's own device beside the engine's),
whose pages cannot read each other, or pools of two encodings on one device (a world whose cooked
chains choose another block family); pages of one encoding opened apart on one device are said so.
