#!/usr/bin/env node
/**
 * Gate the image's host-shared-build (A2 COPY-only) stage on Node ABI alignment.
 *
 * Dockerfile.plus-cli-src designs an A2 stage that COPYs a host-pre-materialized profile so the
 * image runs zero pnpm / zero apply. That is only sound when the host-built native addons load
 * under the image's Node: the addon ABI (process.versions.modules) must match. Measured
 * 2026-12-14: host node v24.22.3 = ABI 137, image base node v26.13.1 = ABI 147 — mismatch, so A2
 * stays disabled (the COPY line is commented out) until the base is rebuilt on the host's exact
 * node version. This gate makes that precondition mechanical: enabling A2 while the base node
 * version differs from the host's is refused, so a follow-up batch cannot ship host-built addons
 * the image's runtime rejects.
 *
 * The gate reads pins; it never rebuilds or touches the running deployment.
 */
import { readFileSync } from 'node:fs'

/**
 * Assert the A2 precondition: a enabled COPY-only stage requires the image base node version to
 * equal the host node version (same version ⟹ same addon ABI).
 * @param {object} facts - baseNodeVersion (image pin, e.g. "26.13.1"), hostNodeVersion (e.g. "24.22.3"), a2Enabled.
 * @throws when A2 is enabled on a mismatched base.
 */
export function assertA2Precondition({ baseNodeVersion, hostNodeVersion, a2Enabled }) {
  if (a2Enabled && baseNodeVersion !== hostNodeVersion) {
    throw new Error(
      'image-host-abi-gate: A2 COPY-only host-shared build is enabled but the image base node '
      + baseNodeVersion + ' != host node ' + hostNodeVersion
      + '; host-built native addons would be rejected (ABI mismatch). Rebuild the base on node:'
      + hostNodeVersion + '-trixie first, or keep A2 disabled.',
    )
  }
}

/**
 * Read the image base node version pin (NODE_BASE_IMAGE=node:<version>-<suite>) from the base Dockerfile.
 * @param {string} dockerfilePath - base image Dockerfile path.
 * @returns {string} the base node version with any suite suffix stripped.
 */
export function readImageNodeBase(dockerfilePath) {
  const text = readFileSync(dockerfilePath, 'utf8')
  const match = /^ARG NODE_BASE_IMAGE=node:([0-9][0-9A-Za-z.\-]*)/m.exec(text)
  if (match === null) throw new Error('image-host-abi-gate: no ARG NODE_BASE_IMAGE=node:<version> in ' + dockerfilePath)
  // Strip any suite suffix after the version (e.g. "26.13.1-bookworm-slim" → "26.13.1").
  return match[1].split('-')[0]
}

/**
 * Whether the A2 COPY-only profile-materialized line is enabled (uncommented) in the plus-cli-src Dockerfile.
 * @param {string} dockerfilePath - plus-cli-src Dockerfile path.
 * @returns {boolean} true when an uncommented COPY profile-materialized/ line exists.
 */
export function readA2Enabled(dockerfilePath) {
  const text = readFileSync(dockerfilePath, 'utf8')
  return /^COPY profile-materialized\//m.test(text)
}
