import { runEgoTask } from '/root/projects/dsh-skill-market-wt/scripts/deploy/verify-kit/boot-target.mjs'
const { code } = await runEgoTask({
  repo: '/root/.dsh/releases/plus/plus-162',
  profile: 'plus',
  mockPort: 3999,
  keepHome: true,
  task: '/root/projects/dsh-skill-market-wt/tests/skill-market-3080-verify.mjs',
  readyTimeout: 180,
})
console.log('RUN-EGO-EXIT:', code)
process.exit(code)