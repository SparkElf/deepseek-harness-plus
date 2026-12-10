# Agent Note: Clamp pkg SEA decompression output length for empty files

Status: implemented

English | [中文](2026-12-10-pkg-sea-empty-file-decompression.zh.md)

## Problem

The `python runtime / release-shaped matrix` CI check fails in `scripts/smoke-python-runtime.py` `smoke_sdk_authoring`: `result.final_response` is the empty string, so the `final_response == EXPECTED_TEXT` assertion raises with an empty message. The turn ends with `finish_reason="error"` and zero model requests; the durable `turn/end` reason is `The value of "options.maxOutputLength" is out of range. It must be >= 1 and <= 9007199254740991. Received 0`.

The packaged executable is built by `@yao-pkg/pkg --sea`. Its SEA bootstrap (`prelude/sea-bootstrap.bundle.js`, `SEAProvider.readFileSync`) decompresses each archived file with `maxOutputLength` set to the manifest's declared uncompressed size `meta.size`. The closure contains legitimately empty JavaScript files — type-only packages such as `@standard-schema/spec/dist/index.js`, which `zod` imports, and several `hono` type modules. For an empty file `meta.size` is `0`, and Node's `zlib` rejects `maxOutputLength: 0` (it requires `>= 1`). Loading any empty file therefore throws, the agent turn errors before its first model request, and the SDK projects an empty `final_response`.

The failure is specific to compressed builds. `--compress None` stores files uncompressed, so `SEAProvider` skips decompression and empty files load normally; `Brotli`, `GZip`, and `Zstd` all decompress and all fail. The build script defaults to `Brotli`, which is why CI fails while an uncompressed local build passes. The node-mode carrier (plain Node over the same closure) also passes because it never enters the SEA decompression path.

## Decision

The `@yao-pkg/pkg@6.21.0` patch clamps the decompression cap to at least one byte: `meta.size >= 0 ? Math.max(meta.size, 1) : null`, in both the live `SEAProvider.readFileSync` code and the embedded bootstrap string the SEA injects. An empty file's compressed frame decompresses to zero bytes, which fits a one-byte cap, so the file loads as an empty buffer. Non-empty files keep their exact declared-size cap, preserving the manifest-bounded allocation guard the upstream comment describes.

The fix lives in the existing `patches/@yao-pkg__pkg@6.21.0.patch` (regenerated with `pnpm patch-commit`), the same mechanism that already carries the `patchChildProcess` removal. No smoke assertion, snapshot baseline, or SDK projection changes: the authoring scenario's semantics are intact, and the empty `final_response` was a real packaged-runtime regression, not snapshot drift.

## Alternatives considered

Switching the build default to `--compress None` avoids the decompression path entirely but roughly doubles the executable size and abandons the compression the release distribution relies on; it masks the defect rather than fixing it. Excluding empty files from the pkg asset globs would break module resolution for the type-only packages that import them. Changing the smoke assertion to tolerate an empty `final_response` would weaken the test and hide a genuine runtime failure. Clamping the cap fixes the actual defect for every compression codec while keeping the allocation guard and the test semantics.

## Consequences

- Compressed (`Brotli`/`GZip`/`Zstd`) single-exe builds load empty closure files correctly; `smoke_sdk_authoring` passes in all three skill modes (default, replacement, disabled) against a Brotli executable, and `sdk-default` passes.
- The manifest-bounded `maxOutputLength` guard still caps non-empty files at their declared size; only the zero-size case relaxes to one byte.
- The patch must be re-applied to both the live code and the embedded bootstrap string on any pkg version bump, because the SEA injects the embedded copy.

## Verification

- Reproduced the empty `final_response` (`finish_reason="error"`, `maxOutputLength … Received 0`) against a Brotli executable built from the unpatched closure; the same closure's node-mode carrier and an uncompressed executable pass.
- After the patch, the Brotli executable returns `final_response == "runtime smoke ok"` with `finish_reason="completed"` and two model requests in all three authoring modes; `--scenario sdk-default` passes.
- The full `--scenario all` run and the arm64 matrix are covered by CI; local full-suite execution is bounded by the office/primary resource downloads.

## Related

- [Single-file executable SDK runtime distribution](2026-07-10-single-file-executable-sdk-runtime-distribution.md)
