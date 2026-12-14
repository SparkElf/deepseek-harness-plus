# Agent Note: Plus shipped profile lockfile and apply write one pnpmfile

Status: implemented

English | [中文](2026-12-14-plus-shipped-lockfile-pnpmfile-single-source.zh.md)

## Problem

The personal `profile-lockfile` shipped inside `@sparkelf/dsh-plus@0.2.9-alpha.280` records a `pnpmfileChecksum` computed from a generator-owned `.pnpmfile.cjs` template: its own header comment, no xlsx hook, and the official roster of the fork repository's working tree (486 `@deepseek-ai/*` workspaces). Every consumer writes the CLI's template instead — a different header, an xlsx CDN hook whose vendored path was resolved at write time from the host's `/opt/dsh-vendor` presence, and the roster of the official source checkout (477 workspaces). The two byte sequences can never match, so `pnpm fetch` and `pnpm install --frozen-lockfile --offline` against the shipped lockfile refuse with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` naming `pnpmfileChecksum`. Measured on the plus-204 host build: reconstructing the generator template with the fork roster reproduces the shipped checksum byte-exactly, while the post-apply CLI pnpmfile does not match it. Local-distribution builds never hit the refusal because they install online without a shipped lockfile. Release 280 is already published; its shipped lockfile is unusable for frozen consumers.

## Decision

**The CLI owns one pnpmfile template, and its bytes are deterministic given the official roster.** `writeProfilePnpmfile(profileDirectory, omittedOfficialPackages)` in `src/profile-pnpmfile.ts` always writes the same content for the same roster; the vendored-xlsx path resolves inside the hook at pnpm runtime (`DSH_PLUS_VENDORED_XLSX` override, then the default path, guarded by `existsSync`), never at write time. `readOfficialRoster(root)` enumerates a checkout's `@deepseek-ai/*` workspaces through `pnpm -r list --json --depth -1`, the same command `apply` uses. `dsh-plus manifest --official-roster-from <checkout>` writes the pnpmfile through that writer and reports the roster count in its JSON output; the lockfile generator archives the pinned `sourceBase.revision` from the fork repository (`git archive`, read-only) and passes the extracted tree, so generation and apply enumerate the same roster of the same revision. `dsh-plus install --dry-run --dsh-root <checkout>` seeds the skeleton pnpmfile with the live roster, so the host builder's pre-apply `pnpm fetch` sees the bytes the lockfile was generated with. The write-time `vendoredXlsxPath` parameter is retired.

## Alternatives considered

**Keep the generator template and teach consumers to reproduce it.** Rejected: two templates drift again on the next edit, and the fork working roster still differs from the official checkout roster apply links.

**Strip or relax the lockfile's pnpmfile checksum check.** Rejected: it bypasses pnpm's configuration guard instead of making the configurations agree.

**Move `pnpm fetch` inside apply after the pnpmfile rewrite.** Rejected as unnecessary: with the skeleton carrying the live roster, the builder's existing fetch placement already sees matching bytes.

**Build the host release online without the shipped lockfile.** Rejected by the deployment owner: it loses the frozen-offline reproducibility proof and registers drift debt instead of fixing the bake chain.

## Consequences

- Shipped lockfiles of releases up to 0.2.9-alpha.280 are unusable for frozen consumers; 0.2.9-alpha.281 regenerates them with the single-source pnpmfile, and `latest` moves to 281.
- Every profile's `.pnpmfile.cjs` bytes change (runtime-resolved xlsx path); the hook's behavior is preserved — the override and the tarball presence guard still apply, evaluated by pnpm instead of the writer.
- `manifest --check --official-roster-from` is refused rather than silently ignoring the roster flag.
- The generator requires the fork repository to hold the `sourceBase` revision (fetch the official tag first) and refuses a distribution that declares none.

## Testing

`packages/bundle/plus/tests/install-merge.spec.ts` runs real pnpm frozen installs: a lockfile whose `pnpmfileChecksum` matches the written pnpmfile is accepted; differing bytes are refused with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` naming `pnpmfileChecksum`. It also pins roster-deterministic bytes under an environment override, roster deduplication and sorting, and `readOfficialRoster` on a bare checkout without `node_modules`. `scripts/release/generate-profile-lockfile.spec.ts` pins generation/apply checksum parity and the negative controls (a roster superset and the retired generator template each change the checksum). `packages/bundle/plus/tests/cli.spec.ts` exercises the built CLI: `manifest --official-roster-from` writes the apply-identical bytes, `install --dry-run --dsh-root` seeds the skeleton roster, and `--check` refuses the combination.

## Related

The [distribution Agent Note](../architecture/2026-08-29-ranged-plus-patchset-distribution.md) owns the apply phases; the [republish-retired upgrade guide](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-republish-retired/guide.md) owns the single-install frozen/offline profile flow this note repairs.
