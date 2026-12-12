# HTTP Server

English | [中文](web-server.zh.md)

[dsh-host-webserver](../../packages/host/webserver) is the browser HTTP carrier for the GUI host: a single `node:http` plugin providing `ctx.webServer`, a named-route registry, optional gzip response compression, index.html transform callbacks, and one fallback handler that a plugin may claim. It is not part of the agent loop and not a capability seam; it knows no harness concepts, and another plugin registers every feature route, including the `/api` bridge, plugin bundles, and the HMR event stream ([layering note](../../.agents/notes/implemented/architecture/2026-07-24-web-config-tree-boot-and-transport-layering.md)). It serves browsers only: Electron loads the built files over `file://` and sends fetch requests through an IPC bridge instead of this server.

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

## Routes

```ts type-equiv
/** Route match kind: 'exact' matches the pathname verbatim; 'prefix' p matches p and p/<anything>. */
type WebRouteKind = 'exact' | 'prefix'
```

```ts type-equiv
/** One named route registration. */
interface WebRoute {
  kind: WebRouteKind
  /** Absolute pathname, no trailing slash. */
  path: string
  /** Owns the full response lifecycle (may hold the response open, e.g. SSE). */
  handler: (req: IncomingMessage, res: ServerResponse, peer?: PeerScope) => void | Promise<void>
  /** Defaults to required. Anonymous handlers may receive no Peer. */
  auth?: WebAuthenticationRule
}
```

Match order is fixed: exact table first, then longest matching prefix, then the registered fallback. Registration order carries no request-facing semantics — named routes are composed to be disjoint, and the fallback seat answers anything no named route claims; one owner only, a second registration throws. The shipped Web composition claims the seat with [`dsh-host-frontend-static`](../../packages/host/frontend-static/src/index.ts), the SPA dist server with locked semantics: Connection authenticates the dist root and configured index before their HTML is read; non-index assets remain public; non-GET/HEAD is 405, traversal outside the dist root is 403, existing files are served directly, absent or non-file targets are empty 404 responses, and unknown extensions ship as octet-stream.

## Config

```ts type-equiv
/** Web server listen, TLS, and response-compression config. */
interface Config {
  /**
   * Listen address: a concrete IPv4 or IPv6 literal of one local interface,
   * for example the container's own Pod address from `hostname -i`. A loopback
   * literal (any address in 127/8, `::1`, or a mapped form of either) keeps the
   * server on this machine; any other literal serves the network that address
   * belongs to, over plain HTTP unless `tls` is set. The unspecified address —
   * IPv4 any, IPv6 any, and the IPv4-mapped forms of IPv4 any — is rejected at
   * load: it would expose the port on every interface at once.
   */
  host: string
  /** Listen port; zero requests an OS-assigned port. */
  port: number
  /**
   * Serve HTTPS with this certificate and key instead of plain HTTP. Both files
   * are read once, before the listener binds: an unreadable or empty file,
   * invalid PEM, or a key that does not match the certificate rejects
   * initialization rather than falling back to HTTP. The material is never
   * re-read, so replacing a certificate takes a reload. Omitted or null listens
   * over plain HTTP.
   */
  tls?: TlsConfig
  /** Response compression for socket-backed HTTP requests. @default 'none' */
  compression?: 'none' | 'gzip'
  /** Gzip DEFLATE level from 0 through 9. @default 1 */
  compressionLevel?: number
  /** Minimum known response length eligible for gzip; unknown-length streams are eligible. @default 1024 */
  compressionThresholdBytes?: number
}
```

`host` accepts only `127.0.0.1` (default posture) and `0.0.0.0` (deliberate network exposure). The carrier itself owns no TLS, authentication, or Origin policy, so a non-loopback bind exposes the server unless the composition supplies those controls. `compression` defaults to `none`; the shipped Web bundle selects gzip level 1 with a 1024-byte threshold. The shipped `dsh web` command selects loopback and rejects `--host 0.0.0.0`; its Connection plugin supplies Host/Origin checks plus browser-session authentication for every Host API route and stream. Other compositions own their bind and route-authentication policy. The dist location is an assembly fact of the frontend plugin that claims the seat.

## The service

`WebServer` (`ctx.webServer`) listens immediately on activation; a listen failure (EADDRINUSE…) rejects initialization, and the boot process reports the failed fiber. `register(route)` adds one named route and returns its disposer; a duplicate `(kind, path)` throws because route patterns are a composition-level contract and a collision is a misconfiguration. Gzip wraps eligible socket-backed responses inside the server, so route handlers retain direct `ServerResponse` ownership and no response-writing API is added to the service. Existing content encodings, `Cache-Control: no-transform`, ranges, SSE, ZIP, and the packaged `.gz` Worker image remain identity responses. `collectIndexInjections()` gathers structured `IndexInjection` rows over one `webserver/index-inject` emit, and `renderIndex(html)` renders them into successful root and configured index responses before applying the raw `tapIndex(transform)` escape-hatch transforms in registration order; [dsh-client-modules](../../packages/client/modules) answers the event with the boot manifest rows. `port` reads the listening port, including the port assigned by the OS when `config.port` is 0.

A request whose handling throws (a malformed %-escape hitting `decodeURIComponent`, a client dropping mid-body) is logged as a warning and answered 400 — or the socket destroyed when headers are already out — never a process exit. Disposal pairs `close()` with `closeAllConnections()` because a handler may hold its response open (SSE) and such connections never end on their own; without the force-close, teardown would hang. The package never prints: the URL line belongs to the shell. Per-package operational detail, including the dev-mode bundle watch pipeline, stays in the [README](../../packages/host/webserver/README.md).

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxconnection--hostconnectionhandle"></a>

### `ctx.connection` — `HostConnectionHandle`

Host `ctx.connection` members consumed by transport-independent adapters.

```ts cordis-catalog
/**
 * Compose exact Fetch routes and the shared-channel RPC interceptor.
 * @param channel - shared channel mounted by Connection.
 * @returns Fetch handler for trusted, authenticated requests.
 */
createSharedFetchHandler(channel: '/api'): ConnectionFetchHandler

/**
 * Apply Host/Origin checks and admit the first live Peer returned by a registered credential verifier.
 * @param request - request headers from the HTTP or upgrade request.
 * @returns the credential's Peer, or the rejection status.
 */
admit(request: ConnectionTrustRequest): PeerAdmission

/**
 * Create an independent in-process Peer, disposed with the Context that read `ctx.connection`.
 * @param options - fixed principal and interaction participation (default answer).
 * @returns a new Peer distinct from every other Peer.
 */
createPeer(options: { readonly principal: Principal; readonly interactions?: 'answer' | 'none' }): PeerScope
```

Types: [Principal](typert.md)

Source: [`packages/client/connection/src/rpc.ts`](../../packages/client/connection/src/rpc.ts)

<a id="ctxconnectionauthentication--connectionauthentication"></a>

### `ctx.connection.authentication` — `ConnectionAuthentication`

Credential verifier registry whose registrations belong to the calling plugin.

```ts cordis-catalog
/**
 * Add a credential verifier after the existing registrations.
 * @param provider - verifier owning its credential and Peer selection.
 * @returns disposer withdrawing this registration; the calling scope also withdraws it on unload.
 */
register(provider: AuthenticationProvider): () => Promise<void>

/**
 * Verify credentials without applying an HTTP response or source policy.
 * @param request - current carrier headers and cancellation facts.
 * @returns the first live Peer, 401 if no provider accepts, or 503 when verification failed without success.
 */
authenticate(request: ConnectionTrustRequest): PeerAdmission
```

Types: [AuthenticationProvider](../../packages/client/connection/README.md#browser-authentication-and-request-trust)

Source: [`packages/client/connection/src/authentication.ts`](../../packages/client/connection/src/authentication.ts)

<a id="ctxdevicehub--devicehub"></a>

### `ctx.deviceHub` — `DeviceHub`

Registers provider-attested devices and reports the presence of their authenticated streams.

```ts cordis-catalog
/**
 * Register the issuer responsible for revoking its own device credentials.
 * @param issuer - plugin name included in the logout result.
 * @param provider - credential owner and its logout policy.
 * @returns a disposer scoped to the registering plugin.
 */
registerLogoutProvider(issuer: string, provider: DeviceLogoutProvider): () => void

/**
 * Report a newly associated credential synchronously when its issuer identifies the device.
 * An active logout includes owners reported during discovery. A new owner reported during revocation or a credential reported
 * after its issuer starts revoking leaves that issuer's outcome unconfirmed.
 * @param issuer - registered credential owner.
 * @param deviceId - device now recognized by the issuer.
 */
notifyDeviceCredentialsChanged(issuer: string, deviceId: DeviceId): void

/**
 * Ask participating issuers to revoke their credentials for another device, including when it is offline.
 * @param deviceId - target device known to a credential issuer.
 * @param signal - caller cancellation before the request starts.
 * @returns the outcome for each participating issuer, or the reason the request was refused.
 */
@Remote async requestLogout(deviceId: DeviceId, signal: AbortSignal): Promise<DeviceLogoutResult>

/**
 * Register the one Host policy that can recognize devices behind admitted logins.
 * @param source - stable identity namespace and client evidence collector name.
 * @param verify - optional verifier for the calling Peer's evidence. Honor its abort signal and return a verified key or undefined.
 * @returns a scoped handle for reporting identities verified by the Host and withdrawing the policy.
 */
registerRecognition(source: string, verify?: DeviceRecognitionVerifier): DeviceRecognitionRegistration

/**
 * Bind a login to its provisional identity. Recognition can associate it with an existing device later.
 * Repeated registration updates display details and preserves the provisional ID and login time.
 * @param peer - live Peer supplied by the authentication provider.
 * @param login - admitted login with its provisional ID and any device previously recorded for the same credential.
 */
bindLogin(peer: PeerScope, login: DeviceLogin): void

/**
 * Register an applicant before approval. Binding its Peer supersedes this pending row.
 * @param device - public identity generated by the Host accepting the application.
 * @returns a disposer, or a no-op if the device has an active row or the idle limit has been reached.
 */
pending(device: DeviceIdentity): () => void

/**
 * Associate one verified credential with the Peer chosen by its admitting provider.
 * @param peer - live Peer that owns this credential's connections.
 * @param device - verified device identity and original login time when known.
 * @returns disposer ending presence and retaining the last known status within the directory limit.
 */
bind(peer: PeerScope, device: DeviceLoginIdentity): () => void

/**
 * Observe the current directory and subsequent device and Peer transitions in commit order.
 * @param listener - receives an initial snapshot followed by lifecycle events. A listener's failure is logged independently.
 * @returns an idempotent disposer. Unloading the caller or Hub also ends delivery.
 */
observeLifecycle(listener: (event: DeviceLifecycleEvent) => void | Promise<void>): () => void

/**
 * Claim one directory attribute for this plugin. Disposing the registration removes its values from all devices.
 * @param key - field declared by the contributing plugin in DeviceAttributeMap.
 * @param options - optional rule to resolve conflicting values when a recognized device absorbs a login.
 * @returns the scoped writer for this field on existing device rows.
 */
registerAttribute<K extends DeviceAttributeKey>( key: K, options: DeviceAttributeOptions<Extract<DeviceAttributeMap[K], JsonValue>> = {}, ): DeviceAttributeRegistration<K>

/**
 * Publish the latest status of one provider-owned connection in its bound device's directory entry.
 * @param peer - authenticated Peer whose binding owns these observations.
 * @param source - provider's source name. The Hub reserves dsh/admission and dsh/gateway.
 * @param open - called once at registration. Its stream must end pending reads on abort. Completion or failure withdraws its entry.
 * @returns a disposer that withdraws the entry immediately and waits for the stream to finish.
 */
registerPresence(peer: PeerScope, source: string, open: (signal: AbortSignal) => AsyncIterable<string>): () => Promise<void>

/**
 * Read the public facts associated with the actual Peer instance.
 * @param peer - admitted Peer supplied by the Host.
 * @returns its device and presence, or undefined after unbinding.
 */
lookup(peer: PeerScope): DeviceInfo | undefined

/**
 * Check for an open browser presence stream on this Peer.
 * @param peer - admitted Peer supplied by the Host.
 * @returns true while at least one tab reports presence on this binding.
 */
hasPresence(peer: PeerScope): boolean

/**
 * Read a current directory entry by ID, including pending and retained devices.
 * @param id - device ID in this Host's directory.
 * @returns the current device and its presence, or undefined when the ID is absent.
 */
get(id: DeviceId): DeviceInfo | undefined

/**
 * Observe the current directory row for one ID and changes to its public fields.
 * @param id - ID to follow, including while the row is absent.
 * @param listener - receives a snapshot, followed by updates or removals. Callback failures are logged independently.
 * @returns an idempotent disposer. Unloading the caller or Hub also ends delivery.
 */
observeDevice(id: DeviceId, listener: (event: DeviceObservation) => void | Promise<void>): () => void

/**
 * Observe every current row and subsequent changes to individual rows in commit order.
 * @param listener - receives an initial directory snapshot, then each updated or removed row. Failures are logged independently.
 * @returns an idempotent disposer. Unloading the caller or Hub also ends delivery.
 */
observeDirectory(listener: (event: DeviceDirectoryObservation) => void | Promise<void>): () => void

/**
 * Read all devices visible to the authenticated owner.
 * @param signal - current request cancellation.
 * @returns the Host instance, current rows and polling interval.
 */
@Remote list(signal: AbortSignal): DeviceList

/**
 * Hold Gateway presence for the authenticated Peer. A policy accepting client evidence advertises its source.
 * @param signal - aborts when the stream closes.
 * @returns the Host ID and recognition source after the provider binds this Peer, then updates when the policy changes.
 */
@Remote({ mode: 'stream' }) async *presence(signal: AbortSignal): AsyncIterable<DevicePresence>

/**
 * Add browser-collected display fields to the caller's active login.
 * @param details - the display fields available to the current page.
 * @param signal - cancellation of the report before it changes the directory.
 */
@Remote reportBrowserDetails(details: BrowserDetailsReport, signal: AbortSignal): void

/**
 * Offer client-collected evidence to the active Host verifier for this authenticated Peer.
 * @param source - recognition source advertised by the directory.
 * @param evidence - JSON the selected policy validates before recognizing the device.
 * @param signal - cancellation of this report.
 * @returns once the verifier has finished and any recognized identity has been applied.
 */
@Remote async reportRecognition(source: string, evidence: JsonValue, signal: AbortSignal): Promise<void>
```

Types: [BrowserDetailsReport](../../packages/host/device-hub/README.md#register-devices) · [DeviceAttributeKey](../../packages/host/device-hub/README.md#add-device-attributes) · [DeviceAttributeMap](../../packages/host/device-hub/README.md#add-device-attributes) · [DeviceAttributeOptions](../../packages/host/device-hub/README.md#add-device-attributes) · [DeviceAttributeRegistration](../../packages/host/device-hub/README.md#add-device-attributes) · [DeviceDirectoryObservation](../../packages/host/device-hub/README.md#observe-device-content) · [DeviceId](../../packages/host/device-hub/README.md#register-devices) · [DeviceIdentity](../../packages/host/device-hub/README.md#register-devices) · [DeviceInfo](../../packages/host/device-hub/README.md#read-presence) · [DeviceLifecycleEvent](../../packages/host/device-hub/README.md#observe-device-lifecycle) · [DeviceList](../../packages/host/device-hub/README.md#read-presence) · [DeviceLogin](../../packages/host/device-hub/README.md#register-devices) · [DeviceLoginIdentity](../../packages/host/device-hub/README.md#register-devices) · [DeviceLogoutProvider](../../packages/host/device-hub/README.md#sign-out-a-device) · [DeviceLogoutResult](../../packages/host/device-hub/README.md#sign-out-a-device) · [DeviceObservation](../../packages/host/device-hub/README.md#observe-device-content) · [DevicePresence](../../packages/host/device-hub/README.md#read-presence) · [DeviceRecognitionRegistration](../../packages/host/device-hub/README.md#register-devices) · [DeviceRecognitionVerifier](../../packages/host/device-hub/README.md#register-devices)

Source: [`packages/host/device-hub/src/index.ts`](../../packages/host/device-hub/src/index.ts)

<a id="ctxremoteconnection--remoteconnection"></a>

### `ctx.remoteConnection` — `RemoteConnection`

Owner-authorized browser login through QR codes, private links, or pairing requests.

```ts cordis-catalog
/**
 * Read prerequisites and the state of one invitation without disclosing its credential.
 * @param id - invitation to inspect, or null to inspect only deployment prerequisites.
 * @returns deployment availability and invitation state, with the polling interval.
 */
@Remote status(id: RemoteLoginId | null): RemoteConnectionStatus

/**
 * Authorize a new browser by generating a one-use login invitation; replaces any older invitation.
 * @returns the invitation credential and its fixed expiry.
 */
@Remote create(): RemoteLoginTicket

/**
 * Read the advertised URL carrying the process launch token; QR invitations are unchanged.
 * @returns owner-only login URL, reusable until the Host process restarts; never persist or log it.
 */
@Remote loginUrl(): string

/**
 * Cancel an unused invitation; this never revokes a browser session already issued.
 * @param id - invitation being cancelled; an older ID cannot cancel a replacement.
 * @returns the invitation's final state, including used when a redemption won the race.
 */
@Remote cancel(id: RemoteLoginId): RemoteLoginState

/**
 * Read pending requests without the credentials used to collect their sessions.
 * @param signal - current Remote call's cancellation.
 * @returns pending codes and the deployment's refresh interval.
 */
@Remote pairingRequests(signal: AbortSignal): PairingRequestsValue

/**
 * Approve or deny one displayed code; the first decision is retained across retries.
 * @param id - request selected after comparing its code with the applicant's screen.
 * @param decision - allow or deny full owner access for the requesting browser.
 * @param signal - current Remote call's cancellation before the decision commits.
 * @returns committed decision, or unavailable after cancellation, expiry, or collection.
 */
@Remote decidePairing(id: PairingRequestId, decision: PairingDecision, signal: AbortSignal): PairingDecisionResult
```

Source: [`packages/client/remote-connection/src/index.ts`](../../packages/client/remote-connection/src/index.ts)

<a id="ctxwebapp--webapp"></a>

### `ctx.webApp` — `WebApp`

The Web GUI this process serves, provided by the `web-runtime` row.

```ts cordis-catalog
/**
 * The URL this GUI advertises, also used for `DSH_WEB_URL` and the startup URL line.
 * @returns the configured `publicUrl`, otherwise the listener origin.
 */
getAdvertisedUrl(): string
```

Source: [`packages/bundle/web-app/src/index.ts`](../../packages/bundle/web-app/src/index.ts)

<a id="ctxwebserver--webserver"></a>

### `ctx.webServer` — `WebServer`

The browser HTTP carrier service. Activation loads any configured TLS material, then listens immediately; a material or listen failure rejects initialization, and the boot process reports the failed fiber. Route registration order does not affect requests because configured named routes must be distinct, and a request no named route matches is answered 404 until the fallback owner registers. HTTP and upgrade admission refusals carry `Cache-Control: no-store`.

```ts cordis-catalog
/**
 * The root URL local clients use to reach the bound listener: the protocol,
 * the {@link bindUrlHost} form of the bind address, and the listening port.
 * @returns the origin, for example `http://127.0.0.1:3080`.
 * @throws before `listen` binds a port, or when the bind address has no URL form.
 */
getOrigin(): string

/**
 * Register a named route. Duplicate (kind, path) throws — route patterns are
 * a composition-level contract, so a collision is a misconfiguration.
 * @param route - kind, path, and the owning handler or resource.
 * @returns the disposer removing the route.
 */
register(route: WebRoute | WebResourceRoute): () => void

/**
 * Register an exact-path HTTP upgrade route. Duplicate paths throw because
 * one socket can have only one protocol owner.
 * @param route - pathname and handler owning negotiation plus socket use.
 * @returns the disposer removing the route.
 */
registerUpgrade(route: WebUpgradeRoute): () => void

/**
 * Claim the fallback seat: the handler or resource answering every request
 * no named route matches (the SPA dist server in the shipped Web
 * composition). One owner only — a second registration throws, because two
 * fallbacks cannot compose.
 * @param fallback - a handler owning the full response lifecycle of
 * unmatched requests, or an object declaring `handler` or `resource` and auth.
 * @returns the disposer releasing the seat.
 */
registerFallback(fallback: WebRoute['handler'] | WebFallback): () => void

/**
 * Read the response an HTTP request for the same URL would receive, as the
 * resource computes it for `peer`, without an HTTP exchange. The request
 * path picks the responder by the HTTP match order — exact, longest prefix,
 * then the fallback — and only a resource answers. This method checks no
 * cookie, Host, or Origin: the caller admits the reader before reading.
 * A resolved deny policy returns 403 even for an explicitly admitted Peer.
 * @param request - the read; its URL path selects the responder.
 * @param peer - the Peer the read speaks for, passed to the resource.
 * @returns the resource's response, without a body for HEAD as over HTTP;
 * 405 with `Allow: GET, HEAD` for any other method, checked before matching,
 * where over HTTP a handler route or an unmatched path answers such a
 * method itself; 404 when the path matches a handler route, or reaches the
 * fallback seat while it is unclaimed or holds a handler. A resource that
 * throws rejects the read, where an HTTP request would receive 400.
 */
async readResource(request: Request, peer: PeerScope): Promise<Response>

/**
 * Register a raw-HTML index transform, the escape hatch for markup no
 * {@link IndexInjection} row expresses: {@link renderIndex} applies taps in
 * registration order after rendering the structured rows.
 * @param transform - pure html-to-html function.
 * @returns the disposer removing the transform.
 */
tapIndex(transform: (html: string) => string): () => void

/**
 * Run an index.html body through the registered taps in registration order
 * — called by the fallback owner on every index response it renders.
 * @param html - the raw index.html body.
 * @returns the transformed body.
 */
applyIndexTaps(html: string): string

/**
 * Gather the structured injection table for one Peer: one
 * `webserver/index-inject` emit, every subscriber pushes its current rows.
 * Fresh per call, so subscribers read live state (module graph, theme
 * preference, the Peer's access) at emit time.
 * @param peer - the Peer the page speaks for.
 * @returns rows in subscriber activation order.
 */
collectIndexInjections(peer: PeerScope): IndexInjection[]

/**
 * Render one index.html body for one Peer: the structured injection table
 * first, then the raw `tapIndex` transforms over the result.
 * @param html - the raw index.html body.
 * @param peer - the Peer the page speaks for.
 * @returns the transformed body.
 */
renderIndex(html: string, peer: PeerScope): string
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="connection-events"></a>

### `connection/*` events

<a id="connectionrequest--waterfall"></a>

#### `connection/request` — waterfall

Admit or wrap an authenticated shared API request, including body transfer. Existing requests continue when a listener refuses subsequent requests.

```ts cordis-catalog
/**
 * Admit or wrap an authenticated shared API request, including body transfer.
 * Existing requests continue when a listener refuses subsequent requests.
 * @param request - Authenticated incoming HTTP request.
 * @param response - Response owned until the delegated bridge settles.
 * @param next - Delegate to the next listener or the shared API bridge.
 * @mode waterfall
 */
'connection/request'(request: IncomingMessage, response: ServerResponse, next: () => Promise<void>): Promise<void>
```

Source: [`packages/client/connection/src/index.ts`](../../packages/client/connection/src/index.ts)

<a id="webserver-events"></a>

### `webserver/*` events

<a id="webserverauthorize--bail"></a>

#### `webserver/authorize` — bail

Admit a matched request synchronously; the first decision wins.

```ts cordis-catalog
/**
 * Admit a matched request synchronously; the first decision wins.
 * @param request - headers, target, transport, and available cancellation state.
 * @param policy - resolved route policy; deny never emits this event.
 * @mode bail
 */
'webserver/authorize'(request: WebAuthRequest, policy: WebAuthPolicy): WebAdmission | undefined
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="webserverentry-url--emit"></a>

#### `webserver/entry-url` — emit

Collect complete entry URLs for an advertised server address.

```ts cordis-catalog
/**
 * Collect complete entry URLs for an advertised server address.
 * @param baseUrl - advertised server base URL without provider credentials.
 * @param entries - entries appended synchronously in listener order.
 * @mode emit
 */
'webserver/entry-url'(baseUrl: string, entries: WebEntryUrl[]): void
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="webserverindex-inject--emit"></a>

#### `webserver/index-inject` — emit

Collect the structured index injection table for the page `peer` speaks for. Emitted on every index render and every worker boot-payload request; listeners push their current rows, so a row's data is read fresh at emit time.

```ts cordis-catalog
/**
 * Collect the structured index injection table for the page `peer` speaks
 * for. Emitted on every index render and every worker boot-payload
 * request; listeners push their current rows, so a row's data is read
 * fresh at emit time.
 * @param table - Mutable row table; listeners append in activation order.
 * @param peer - The Peer the rendered page speaks for.
 * @mode emit
 */
'webserver/index-inject'(table: IndexInjection[], peer: PeerScope): void
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="webserverrequest--waterfall"></a>

#### `webserver/request` — waterfall

Handle an HTTP request before named-route and fallback dispatch.

```ts cordis-catalog
/**
 * Handle an HTTP request before named-route and fallback dispatch.
 * @param request - original incoming HTTP request.
 * @param response - response owned by the listener or its delegated handler.
 * @param next - dispatch to the next listener or the matching route.
 * @mode waterfall
 */
'webserver/request'(request: IncomingMessage, response: ServerResponse, next: () => Promise<void>): Promise<void>
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)

<a id="webserverupgrade--waterfall"></a>

#### `webserver/upgrade` — waterfall

Handle an admitted upgrade before its registered protocol handler.

```ts cordis-catalog
/**
 * Handle an admitted upgrade before its registered protocol handler.
 * @param request - original upgrade request.
 * @param socket - transport owned by the upgrade.
 * @param head - bytes received after the HTTP headers.
 * @param peer - authenticated identity, absent for anonymous admission.
 * @param next - delegate to the next listener or protocol handler.
 * @mode waterfall
 */
'webserver/upgrade'( request: IncomingMessage, socket: Duplex, head: Buffer, peer: PeerScope | undefined, next: () => Promise<void>, ): Promise<void>
```

Source: [`packages/host/webserver/src/index.ts`](../../packages/host/webserver/src/index.ts)
<!-- END GENERATED cordis-surface -->
