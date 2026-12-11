// Runner: boot the isolated :3091 carrier from this checkout (built artifacts), run the
// host-side MCP protocol verifier plus the ego External Access panel task under one lock.
//
// Prerequisites (one-time, keepHome preserves them):
//   - built artifacts (pnpm run build, heavy tier)
//   - the isolated web profile mounts @deepseek-ai/dsh-mcp-server and
//     @sparkelf/dsh-dataops-managed: dsh.profile.bundles rows + node_modules symlinks
//     to this checkout's built packages
//   - the isolated home's .credentials.yaml carries a fresh DATAOPS_ACCESS_TOKEN for
//     the local dev backend (3101) so the panel's key proxy works
//   - the local dev backend runs on 3101 (worktree build) with the mock SSO endpoint
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withVerifyTarget } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { code } = await withVerifyTarget(
  {
    repo,
    mode: 'built',
    profile: 'web',
    patches: [resolve(repo, 'tests/fixtures/mcp-unified-verify.patch.yml')],
    keepHome: true,
    readyTimeout: 180,
  },
  [process.execPath, resolve(repo, 'tests/mcp-unified-3091-verify.mjs')],
)
console.log('VERIFY-EXIT:', code)
process.exit(code)