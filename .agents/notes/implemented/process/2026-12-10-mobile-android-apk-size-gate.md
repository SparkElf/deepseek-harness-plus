# Agent Note: Mobile Android APK size gate

Status: implemented

English | [中文](2026-12-10-mobile-android-apk-size-gate.zh.md)

## Problem

The mobile P0 design (`docs/design/mobile-p0-webview.md`) budgeted ~30 MB for the Android engine, and the P0 measurement overturned that budget: the arm64-v8a GeckoView AAR is 94 MB, with libxul.so alone at 156 MB uncompressed. Without an enforced ceiling, a packaging regression (uncompressed JNI libraries, a second ABI) would silently ship an APK far above the approved distribution budget. The design's decision B deferred the gate value to the lead with measured APK numbers; the shell architecture is recorded in [mobile-p0-native-shells](../architecture/2026-12-10-mobile-p0-native-shells.md).

## Decision

The user approved on 2026-12-10: the single-ABI APK with compressed JNI packaging stays ≤110 MiB (arm64 debug measured 101.4 MiB). `useLegacyPackaging=true` is the default; `-Pdsh.legacyPackaging=false` restores the AGP uncompressed mmap packaging as the comparison flag. The gate value lives in `mobile/android/gradle.properties` (`dsh.apkSizeGateMiB=110`); raising it requires user approval and a PR. The gate logic has one owner, the zero-dependency `mobile/android/apk-size-gate.mjs`; the Gradle `check<Variant>ApkSizeGate` task runs it after every variant's assemble (`finalizedBy`, covering debug/release and every ABI) and fails the build loud with the measured size, the gate, and the decision rationale. Compressed packaging trades download size for install-time extraction (~190 MB, dominated by libxul.so); the distribution description discloses the install footprint.

## Alternatives considered

Keeping the AGP-default uncompressed mmap packaging as the default would grow the APK by roughly the libxul extraction delta (156 MB uncompressed vs ~71 MB compressed inside the APK) while the self-hosted feed distributes APKs; rejected as the default, kept as the comparison flag. Raising the gate to fit uncompressed packaging was rejected by the user's 110 MiB decision. A CI-only size assertion was rejected because no Android CI job exists; wiring the gate into assemble enforces the ceiling on every local and future CI build instead.

## Consequences

Every assemble enforces the same per-APK ceiling; an oversized artifact fails the build instead of reaching distribution. The install footprint (~190 MB) exceeds the download size (≤110 MiB) and must stay disclosed. The gate applies to x86_64 emulator builds as well: the ceiling is per single-ABI APK, not arm64-specific. The gate script needs Node on the Android build host, which the smoke fixture already requires.

## Testing

`node --test mobile/android/apk-size-gate.test.mjs` asserts the committed gate value, rejection of invalid gate configuration, the exact-boundary verdict (110 MiB passes, +1 byte fails with the rationale), CLI behavior on sparse fixtures, the build wiring, and the README disclosure. A real arm64-v8a `assembleDebug` verifies the gate passes on the measured artifact, and `-Pdsh.apkSizeGateMiB=1` verifies the loud failure path.
