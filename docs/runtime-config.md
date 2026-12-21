# Desktop runtime configuration

The packaged sidecar reads the OpenMotion v1 Ed25519 envelope from
`https://releases.open-design.ai/opentv/desktop/config/{channel}.json`.
The [OpenMotion reference](https://github.com/nexu-io/openmotion/tree/77490055247ea9da97e675603e7ab4223aaab595/packages/signed-config)
provides canonical JSON and the two-tier verification and cache design. OpenTV validates the signed envelope and consumes a small set of payload fields.
There is no publishing or signing job here.

## Before enabling a channel

1. Have the release owner verify an offline Ed25519 root public key for each channel. Use independent roots and unique operational keys and key IDs. OpenMotion v1 certificates do not restrict what an operational key may sign.
2. Pin the reviewed base64 SPKI DER **public** keys in [runtime-config-roots.json](../desktop/config/runtime-config-roots.json) before building. Keep private keys out of this repository and the client. Changing roots requires another build. A null pin disables fetching and cache use for that channel. Invalid pins fail the build.
3. The existing `OPENTV_API_ENV=test` build uses `test.json` even after an account environment switch. A Prod build uses `stable.json`. Source servers, development shells and hosted mounts do not start a reader. The test config path is public and fixed. Test API mode still forbids the production skill mirror.
4. Coordinate a separately approved signing and publication process. Use a time-bounded root-signed operational certificate and a strictly increasing positive safe integer `sequence` per channel, including renewals and reversions. Use the OpenMotion canonical signing bodies below with OpenTV payload validation. No runtime setting can change the root or URL.

## Wire contract

This example shows only the signed payload. All switches are optional and the values below are the built-in defaults.

```json
{
  "product": "opentv",
  "channel": "stable",
  "featureFlags": {
    "pricingPageEnabled": true,
    "communityContentReady": false,
    "hostedSkillsCatalogEnabled": true
  },
  "notices": []
}
```

- The offline root signs `{keyId, publicKeySpkiBase64, notBefore, notAfter}` and optionally `{issuedAt, revokedKeyIds}`. Each gains a base64 `rootSignature`. Include these as `certificate` and optional `revocations`. A verified revocation is sticky even if the operational signature fails.
- The operational key signs `{formatVersion: 1, sequence, issuedAt, expiresAt?, payload}`. Add the base64 `signature` and the certificate and optional revocation list to this object. Use canonical UTF-8 JSON, sorted keys, and ISO timestamps with time zones. The envelope must be issued during the certificate window. The reader rejects unknown envelope, certificate and revocation fields, incorrect products or channels, and invalid values for known fields.
- The signature covers the entire payload, including future fields. The cache retains that signed body for verification on restart. Only known fields reach the runtime configuration. Older clients ignore additional payload, feature flag and notice properties, including origins, commands and URLs. Validate the complete intended schema before signing to catch typos.
- Clients reject future `issuedAt` timestamps for both envelopes and revocations. Allow for slow clocks by dating issuance up to five minutes before publication, keeping envelope issuance within the certificate window. This does not extend either expiry.
- Pricing off hides the page, wallet, upgrade and checkout links and blocks sidecar wallet requests. Existing Prism content and source policies remain in place. Community readiness controls Academy and Challenge. Disabling hosted skills takes precedence over hosted preferences and caches.
- Up to three plain-text notices replace the promotion even if it was dismissed. Each requires `en` with optional `zh`, 1–240 characters per language. No markup or link actions are interpreted. Other locales use English. Optional `minAppVersion` and `recommendedMinVersion` accept numeric `major.minor.patch` values and are reserved for the updater. They have no enforcement effect here.

## Recovery and checks

Startup re-verifies `<OpenTV home>/signed-config/{channel}.json` locally and serves the snapshot or defaults immediately. After listening, the sidecar refreshes in the background and every 30 minutes, with a five-minute throttle on focus and visibility changes. Requests use a five-second timeout, no redirects, a 64 KiB response limit and cache revalidation. The renderer receives the current snapshot at bootstrap and reads `GET /api/runtime-config` locally every 30 seconds while visible. Only `?wake=1` requests a throttled refresh.

Network or verification failures retain the last verified snapshot until the earlier of certificate or envelope expiry. Expiry or key revocation restores defaults. The per-channel sequence and revoked IDs survive atomic cache replacement. Replacing or deleting all local state can reset these protections. Restore a known policy using a higher signed sequence.

Run `npm run build` and `node --experimental-strip-types --test tests/runtime-config.test.ts` with `CHROME_PATH` set for the browser case. Tests use ephemeral keys and simulated responses. On an approved signed test package, check the channel and snapshot using the origin in `~/.opentv/runtime.json`. With an approved test fixture, verify the banner, direct `/pricing` navigation, and `GET /api/skills` source. Restart offline before expiry, then wake after five minutes with a newer fixture and verify changes without a restart. Leave checkout untouched.
