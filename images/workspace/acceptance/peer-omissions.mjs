/**
 * Intentional peer omissions the workspace image peer sweep must tolerate.
 *
 * The team image deliberately does not carry the computer-use capability (it ships only as an
 * 11-byte placeholder, and the boot assertion proves neither computer-use package mounts). The
 * cua driver packages still declare a hard, non-optional peer on it, so a full peer sweep sees
 * that peer as MISSING even though the running image is correct. Each entry names the omitted
 * peer, the exact packages allowed to declare it, and why the absence is harmless; a MISSING peer
 * outside this list still fails the gate.
 */

/**
 * One tolerated peer absence.
 * @typedef {object} PeerOmission
 * @property {string} peer - the peer package the image intentionally omits.
 * @property {readonly string[]} declaredBy - packages allowed to declare the omitted peer.
 * @property {string} reason - why the absence is runtime-harmless for this image.
 */

/**
 * Peer absences the team image tolerates because the capability is intentionally omitted.
 * @type {readonly PeerOmission[]}
 */
export const INTENTIONAL_PEER_OMISSIONS = [
  {
    peer: '@deepseek-ai/dsh-computer-use',
    declaredBy: [
      '@deepseek-ai/dsh-cua-macos',
      '@deepseek-ai/dsh-cua-windows',
      '@deepseek-ai/dsh-experimental-computer-use-cua-driver-native',
    ],
    reason: 'The team image intentionally omits the computer-use capability (placeholder discipline); '
      + 'the boot assertion proves neither computer-use package mounts, so the hard peer these cua '
      + 'driver packages declare is runtime-harmless.',
  },
]

/**
 * Whether a missing peer is an intentional omission for the declaring package.
 * @param {string} peer - the peer package that did not resolve.
 * @param {string} declarer - the installed package that declares the peer.
 * @param {readonly PeerOmission[]} [allowlist] - tolerated omissions; defaults to the team image list.
 * @returns {boolean} true only when both the peer and the declarer match one entry.
 */
export function isIntentionalPeerOmission(peer, declarer, allowlist = INTENTIONAL_PEER_OMISSIONS) {
  return allowlist.some(entry => entry.peer === peer && entry.declaredBy.includes(declarer))
}