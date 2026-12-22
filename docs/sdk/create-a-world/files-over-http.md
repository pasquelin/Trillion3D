# Files over HTTP

Part of [Create a world](../create-a-world.md).

Every model file read over HTTP (manifest, tables, binary, images, lights, pages, cooked physics,
WebAssembly modules) goes through one loader and one policy. A request for a range of a file goes
past the browser's HTTP cache (`cache: 'no-store'`): a browser locks its cache entry for an address,
so the ranges of one file asked together would go out one at a time; past it they go together, and
the cache keeps the whole files. A failure that may pass — the network,
a request that brings nothing for 30 s (no answer, then no byte of its body: `TimeoutError`), 408,
425, 429, 5xx, a body cut on its way or short of its range — is asked again, six requests in all,
each after a random wait under a bound that doubles from 250 ms to 4 s, above the server's
`Retry-After` (ten seconds at most). A body cut on its way is taken up where it stopped, by a
`Range` from that byte, the same version of the file (its strong ETag, else its Last-Modified; an
`If-Range` too on the page's own origin — on another it would ask a preflight): bytes come whole
or not at all. A file that changed meanwhile (« the file changed while it was read »), a server
that answers the rest whole (« the server does not resume a body »), or a version or range the
page may not read (« cannot resume: headers not exposed ») fail the read rather than splice two
files: a cache on another origin lets the page read `Content-Range`, the ETag, `Last-Modified` and
`Content-Encoding`, the headers it names in
`Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified, Content-Encoding`; an encoded
body (a visible `Content-Encoding`) is not taken up (« cannot resume an encoded body »). A cut
counts toward its gate's burst, as any failure by the network. Six cuts with no byte between are
judged: the origin answering its probe, the body is at fault — one the browser cannot decode, a
stream reset, a silence after its headers — and the read fails by a cause that may pass (a streamed
page so failing is said `degraded` once and asked again every 2 min at most); offline, or the origin
silent, its gate closes and the read waits there. A slow
body that keeps coming is never cut. A refusal another request would meet again (another 4xx) is
asked once.

Each origin has a connectivity gate, about the network alone. Three different addresses of it
failed by the network within a second — one blocked address is no network down —, one failure
while the browser says it is offline, or a read's six tries spent on the network with its origin
not reached meanwhile close it: its reads wait instead of sending, holding their place, as long as
the network is down, never failed for it — every `loader` read (`texture`, `cubeTexture`,
`imageBitmap`, `data`, `sound`, `lightProfile`; `file` after its `as`) takes an options object
`{ signal }` to get out (`loader.texture(url, { signal })`; a loader handed to `Array.map` takes
its index for nothing; `LoaderReadOptions`), and a `signal` that is no `AbortSignal` of the page's
own realm — not one made in another frame or worker — is refused (`INVALID_OPTIONS`). At the end of
each wait, one that grows to 8 s (8 s while offline), the gate sends its own probe, never a read:
to the last address of its origin that answered, else the first that failed, then its root; each
request past every cache, its address made its own by a query (`t3d-probe=<n>`), so no cache keyed
by address, a service worker's or a proxy's, can answer for its server: a `GET` of its first byte
in `cors` (a single `Range` asks no preflight, and a CORS rule allowing `GET` alone accepts it),
else a `HEAD` in `no-cors` for an address that sends no CORS. A probe gives up after 30 s. A
page isolated cross-origin (COEP `require-corp`) cannot read a `no-cors` answer from another origin
without `Cross-Origin-Resource-Policy`, but reads the first; serve such a page with COEP
`credentialless`, or have the cache send `Cross-Origin-Resource-Policy: cross-origin`; under
`require-corp`, the CDN's error answers need CORS or that header too. On a page so isolated, a
signed address (a presigned URL), whose signature the probe's query breaks, is probed once more as
it is, in `cors`. Any
answer, whatever its status, opens the gate; a failure closes it again. An ordinary answer,
maybe the HTTP cache's or a service worker's, opens none; a gate forgets its closings once it
stayed open 8 s, and a closed one nobody waits on opens again, once its wait ends too, what it
knew of its origin kept. `online` or the page shown again opens every gate. Offline, requests
still go: a local server or a service worker may answer. A read whose six tries the network failed
while its origin was reached meanwhile, the browser online, is judged alone: its address and its
origin's neutral address are probed together — its own answered, however late, CORS or a
refusal; only its origin's, a block (an ad blocker, a firewall on that path); either silent, the
network is down and the read waits at its gate; where the page's Content-Security-Policy refuses
every probe that could tell (`connect-src` leaving out the probed addresses), what waits there is
the probe: the gate opens at the end of each of its waits, never while offline, and what fails
again closes it for the next —; failing twice more by the network, a second apart, and judged so
again — the browser still online, its probes still saying so —, it is cut off: `cannot read
<url>: CORS or refused`, or `blocked or refused` (`details.cutOff`). An http address on an https
page (mixed content), which the browser blocks, is refused at once, but on a local host
(`localhost`, a `.localhost` name, `127.x.x.x`, `[::1]`). A read the page's Content-Security-Policy
blocks (`connect-src` leaving out the files' origin — the engine's own `kernels.wasm` and data
files beside a module loaded from a CDN that `script-src` alone allows) fails as the network would,
but the browser also fires `securitypolicyviolation`, at the page and in each of the engine's
workers: a `connect-src` one heard (or `default-src` standing for it), the read is refused at
once, never waited on nor probed — `RESOURCE_BLOCKED_BY_POLICY` (`details.url`,
`details.directive` the directive applied, `details.written` the one the page wrote — the one its
message tells to edit —, `details.blocked`, `details.cutOff`), every later read of that address,
or of its origin where the browser named the origin alone, refused with no request, a read waiting
at that origin's gate let go to the same refusal. The files a world needs — `kernels.wasm`, the
skin table, the blue noise — ship a copy as a JavaScript module beside them (`<file>.js`): refused
so, each is imported from its copy instead, which `script-src` lets in as it let the engine's code
in, and the world opens with no line of the page's. Its import is judged as an optional family's
code is, below — behind its origin's gate, waiting out an outage —; a copy that does not load
either is `RESOURCE_HTTP_ERROR`, the policy named, asked again at the next read, ten seconds
later at the soonest, as a family is. A copy imported
stays in the page's memory for its life (4 MB for the blue noise). The cloud files (16 MB) and
the physics modules ship none: refused so, they stay refused. A violation of another directive (an image, a
font of the same CDN) refuses no read. A refusal heard in one of the engine's workers started on a
stand-in, which takes the page's policy, is told to the page, which refuses that address too. A
page whose `script-src` lacks `'wasm-unsafe-eval'` may not compile WebAssembly: each module the
engine compiles — `kernels.wasm`, the physics module, the browser compiler — is then refused by
the same code, `details.directive` `script-src`, its message naming the source to add, said at
every ask without compiling again; a `wasm-eval` violation tells it, or an `eval` one heard while
a failed compile waits for it, or the compile error's own words naming the policy. A violation
only reported (`Content-Security-Policy-Report-Only`) blocks nothing. A
browser that fires no such event leaves the read to the network's policy: « blocked or refused »
where other addresses of that origin answer, else « Waiting for <host> (network, or blocked by the
page's policy) ». List the files' origin in `connect-src`. A fetch failing with neither a network
error (a `TypeError`) nor an abort is refused as it came; an abort that is neither the caller's
nor the engine's (a page's `window.stop()`) is the network's. A failed read of an address no
network serves (`file:`, `data:`, `blob:`, an extension's) is refused at once; an app's own scheme
(`app:`, `capacitor:`) goes by the policy above. A relative address is resolved against the page
once, for its requests, its probes and its gate; `details.url` and the messages give it as the
caller wrote it. What still fails is `RESOURCE_HTTP_ERROR` (`details.url`, `details.status`, `null`
for the network), or `RESOURCE_BLOCKED_BY_POLICY` for the page's policy.

The page streamer, the HTTP page source and the baked texture levels keep a page alive past that.
A page the network fails waits at its gate, its part drawn meanwhile by what is resident. A
server's refusal that may pass never gives a page up: it waits 30 s, then 60 s, at most 2 min,
spread, and a `degraded` notice says it once. A page whose address is cut off is refused at once,
its waiters — `world.awaitPages` among them — with `PAGE_STREAM_FAILED` in those words. A cause
that would fail again (a 404, a 403, bytes not those announced) is asked again `streamingRetryCount`
times (3 by default, negative: without end), at once, with no wait but the server's `Retry-After`;
past its last try the page fails for good, its object invalid. Baked texture levels follow the same
rule, asked again by each frame that wants them. `lights.json` and `physics.json` are absent, not
failed, on a 404 or a hiding store's 403. An unreadable `kernels.wasm` leaves the batch kernels to
their JavaScript twins. The blue noise
(`blueNoise.bin`, 3 MB) is asked at a low priority when a lit session opens, and no image waits
for it: until it lands the images read a white noise of the same size, and the light's histories
(surface atlas, view probes, temporal antialiasing) begin once it is in. Unreadable, the white
noise stays.

Optional families — physics, particles, WebGPU transmission and deformation, the effect chain, guides, diagnostic views, the CPU page decoder of `page.decode`, the spline meshes of `object.splineMesh`, the handles of `controls.transform`, the reader of `scene.fromJSON` —, the world stream and each renderer are
chunks imported on first use, each import behind the gate of its chunk's origin, the one the reads
of that origin pass. A failed import carries no status, so it is judged as a read is: an error in
other words than an import's failed fetch (« … dynamically imported module », with its address or
none, Safari's « Importing a module script failed. ») is the module's own, thrown as it evaluates,
and `FAMILY_LOAD_FAILED` at once; a `script-src` (`script-src-elem`) violation of the engine's own
code — the chunk's own address, heard at any time, or, the import being the only one out, one
heard since it was sent, a chunk it depends on (with others out, the network decides) — is
`RESOURCE_BLOCKED_BY_POLICY` at once (`details.family`, the directive to edit in its message), and
a family refused so stays refused at its next rounds. Otherwise the read's judgement above
decides, at the first answer: silent or offline, the gate closes and the import waits there as
long as the network is down — `world.loading` says « Waiting for <host> » (`network`) — and goes
again at the gate's next opening; its origin answered, it goes again at once, and failing again
so, the chunk is absent or broken: `FAMILY_LOAD_FAILED` (`T3D-E090`, `details.family`). Some
browsers keep a failed import's failure and never fetch that module again: an import whose fetch
failed goes again to an address of its chunk's own (a fragment the server never sees) — the chunk
the CDN bundle names for that family, else the module the failure's words name —, and asked so,
the family lands once the network is back. Outside the bundle, where the failure names no module
(Safari's words), the import goes again as it is; a browser that keeps the failure needs a reload.
A module the chunk imports, failed so, no address of the chunk's own renews: an import that fails
again at an address of its own, its origin answering, is refused with what can be told — a module
of this family is absent from the server, or the browser keeps its failed fetch until the page
reloads (`details.maybeKept`). Where the
page's policy lets no probe of that origin tell (`connect-src` leaving it out), the import is its
own probe, sent again at each of the gate's waits; the browser online, once those waits reached
their longest (about half a minute), it is `FAMILY_LOAD_FAILED` too, its message saying no probe
could tell a network outage from a missing file and naming the directive to widen
(`details.directive`, `details.written`); offline, it waits for the browser to be online. Either refusal is told on `world.diagnostic.error` (and
`world.physics.error`), and the family asked again at the next use, ten seconds later at the
soonest. Frames that
need a family wait for it. A page downloads only the renderer it draws with. A family the image is
the same without — the run-time assemblies, which merge a page's static meshes once quiet — is
told instead as a warning notice, `family-load-failed` (`{ kind: 'warning', code, family }`), on
the world's diagnostic channel, never on `world.diagnostic.error`, and asked again at the end of
each pause: its meshes draw one by one meanwhile.

**Debug mode** (`createWorld(target, { debug: true })`, `world.diagnostic.debug = true`, `?profile`
in the address) files frames into `world.cpuSteps` and the frame report (`EngineProfiler`). The pass
mapping (`gpuPassStageOf`, `gpuPassBlockOf`, `gpuPassBlockTotals`) is there from the first frame; a
page reading the frame report from its first frame turns debug mode on before it.
