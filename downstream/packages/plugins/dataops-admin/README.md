# @sparkelf/dsh-dataops-admin

English | [中文](README.zh.md)

**Account and permission management** through the Wanxiang data platform's backend HTTP interfaces. **The form is a skill (`SKILL.md` + one-shot scripts), not a DSH tool.**

## Two names, not two things

| Context | Name |
| --- | --- |
| Package name / directory / registry id / file name | `dataops-admin`, `@sparkelf/dsh-dataops-admin` |
| **The name users see in the skill center** | **万相数据AI中台管理** |

- `dataops-admin` is the **internal identifier**: directory name, `package.json` `name`, `SKILL.md` frontmatter `name:`, the provider name in the registry, script file names. **None of these can be changed to Chinese** — the directory name must match `^[a-z0-9]+(?:-[a-z0-9]+)*$`; the skill center **silently skips** non-matching directories.
- `万相数据AI中台管理` is the **display name**, written in `i18n/zh.json`'s `title`. The skill center reads this file (`readSkillTranslation()` reads `i18n/zh.json` beside `SKILL.md`), **not** the frontmatter.

**So renaming only changes `i18n/zh.json`; do not touch the directory name or `name:`.** Changing the directory name makes the skill disappear from the list, without an error.

## Why a skill, not a tool

One management operation is the fixed sequence "log in → call one interface → log out". Making it a DSH tool would mean:

- the token must survive across multiple calls, so the tool manages session state itself;
- the token enters model context, equivalent to exposing credentials to the conversation record.

A one-shot script completes login, action, and logout in one process; **credentials exist only in that process's memory** and vanish on exit. The skill document tells the AI when to call, how to call, and where the boundaries are.

Another reason: the user need is "hand the account password to AI". A tool's arguments are fully recorded in the session log, while a script can read from **environment variables** — the password need not appear in any recorded field.

## Contents

```
SKILL.md                     给 AI 的操作说明（触发时机、动作、权限边界、失败处理）
scripts/dataops-admin.mjs    CLI 入口：登录 + 一个动作
scripts/lib/actions.mjs      白名单动作 → 具体 HTTP 请求（纯函数）
scripts/lib/auth.mjs         登录结果判定、MFA 分支、超管门禁（纯函数）
scripts/lib/redact.mjs       密码/令牌脱敏（纯函数）
tests/                       56 条单测，全部不打网络
```

## Usage

```bash
DATAOPS_ADMIN_USER='admin' \
DATAOPS_ADMIN_PASSWORD="$DATAOPS_ADMIN_PASSWORD" \
  node scripts/dataops-admin.mjs list-users --base-url http://127.0.0.1:3101
```

Run `--dry-run` first to see the request; write operations execute only with `--yes`. Details in `SKILL.md`.

## Backend interface sources (all copied from controllers, not guessed)

| Action | Request | Permission |
| --- | --- | --- |
| Login | `POST /api/auth/login` `{account,password}` → `{accessToken,user}` | anonymous |
| List users | `GET /api/system/users` | `system:user:read` |
| List roles | `GET /api/system/roles` | `system:role:read` |
| Create account | `POST /api/system/users` | `system:user:create` **+** `system:role:update` |
| Change roles | `PATCH /api/system/users/:id` `{roleCodes}` | `system:user:update` **+** `system:role:update` |
| Reset password | `POST /api/system/users/:id/password/reset` `{updatedAt,password}` | `system:user:update` |

Sources: `src/main.ts:51` (`setGlobalPrefix('api')`), `src/auth/auth.controller.ts:116`, `src/system/users/users.controller.ts:24-97`, `src/system/roles/roles.controller.ts:19-40`.

## Install / deploy

The same tarball → profile path as `@sparkelf/dsh-knowledge-base`:

```bash
# 1) 打包
cd packages/dataops-admin
npm pack --pack-destination /tmp/plugins
# → /tmp/plugins/sparkelf-dsh-dataops-admin-0.1.0.tgz

# 2) 装进运行中的 profile（容器内执行）
install-local-plugins.sh /workspace/.dataops/dsh/profiles/dataops-web \
  /tmp/plugins/sparkelf-dsh-dataops-admin-0.1.0.tgz

# 3) 重启
dataops-dsh-service stop; sleep 3; dataops-dsh-service start
```

### ⚠️ Bare install is not enough: this package has no Host half, so the skill is not auto-discovered

**This is the key difference from knowledge-base / genui; read before deploying.**

DSH skill discovery uses `skill-filesystem`'s **scan roots** (`roots()` in `packages/skill/skill-filesystem/src/index.ts`): it scans only the project root's `.dsh/skills`, `.agents/skills`, `$DSH_HOME/skills`, `$AGENTS_HOME/skills`, and `$DSH_BUNDLED_SKILL_DIR`. **`node_modules` is not a scan root** — `npm pack`-installing the package into a profile does not make `SKILL.md` appear in the skill catalog automatically.

knowledge-base and genui work because each has **Host-half code that explicitly registers a provider**:

```ts
// knowledge-base/src/index.ts:4538
hostWithInject.inject(['skills'], (scoped) => {
  scoped.skills.registerProvider(() => knowledgeBaseSkillProvider() as never)
})
```

This package currently has **only `SKILL.md` + scripts, no Host half**, so it is not auto-discovered. `ls` shows the files, but the AI's skills cannot reach it.

**Two landing paths, choose one (not yet implemented; confirm before acting):**

1. **Add a minimal Host half** (isomorphic to knowledge-base): `src/index.ts` uses `registerProvider` to register `SKILL.md` into the skill registry, and `cordis.patch.yml` mounts it into `profile.bundles`. The benefit is it ships with the package and survives rebuilds; the cost is adding a tsdown build.
2. **Not in the package; land directly in a scan root**: put `SKILL.md` at `$DSH_HOME/skills/dataops-admin/` (with `scripts/` reachable in the same directory). **In this deployment `$DSH_HOME`'s actual value is `/workspace/.dataops/dsh`** — decided by `dataops-dsh-service`'s `resolve_dsh_home()`: when `DATAOPS_DSH_HOME` is unset it takes `<workspace>/.dataops/dsh`, so the scan root is `/workspace/.dataops/dsh/skills/`. The benefit is zero code; the cost is **it is lost on image rebuild** (see below), and it must be written into the template to persist.

**Until one of these is implemented, "installed" does not mean "AI can use it".** The self-check below only proves the files exist, not that the skill is registered — when registered, `dataops-admin` should be visible in the skill catalog.

### ⚠️ Lost on image rebuild; must also enter the template

`dataops-dsh-service`'s `prepare_profile()` **deletes and rebuilds the entire profile directory** when the template `version+digest` differs from the profile, keeping only `cordis.patch.yml`. So "install into the profile" alone is not enough:

- Put the tarball in **`/opt/dataops-dsh-profile-template/.dataops-extra-plugins/`** and declare a `file:` dependency in the template `package.json`; or
- Through the image build's `--build-context extra-plugins=<dir>` context, let `finalize-extra-plugins.mjs` turn it into a `file:` dependency that travels with the tree.

**This is the pit knowledge-base stepped in**: only `docker cp` into the profile, and it disappears after an image rebuild.

### ⚠️ A "successful" install may still not take effect; verify yourself

This package is **skill-only** (no client bundle, no `dsh.bundle`/`dsh.client` declaration, not in `profile.bundles`), so `REQUIRED_BUNDLES` in `/root/projects/dataops/infra/docker-workspace/align-substituted-profile.mjs` **does not validate it** — that list only validates packages with a bundle row.

**The cost: if it is not installed, or installed into the wrong directory, there is no error and no one notices in the startup log.** knowledge-base missing its client bundle makes the page blank/error; this package missing just means "AI suddenly cannot use it".

After install, confirm in this order (**three layers; missing any one is not installed**):

```bash
PROFILE=/workspace/.dataops/dsh/profiles/dataops-web
PKG="$PROFILE/node_modules/@sparkelf/dsh-dataops-admin"

# 第 1 层：文件在不在
ls -l "$PKG/SKILL.md" "$PKG/scripts/dataops-admin.mjs"

# 第 2 层：脚本能不能跑（这一步不登录，只打印用法）
node "$PKG/scripts/dataops-admin.mjs" --help

# 第 3 层：技能有没有真的进目录（这才是 AI 能不能用）
#   → 若走了上面的「路径 1：最小 Host 半边」，这里能看到 dataops-admin
#   → 若只做了 npm pack + install，这里看不到，说明技能未注册
#   本部署的 DSH_HOME 是 /workspace/.dataops/dsh（见上节），扫描根就在它下面的 skills/
ls -l "${DATAOPS_DSH_HOME:-/workspace/.dataops/dsh}/skills/dataops-admin/SKILL.md" 2>/dev/null
```

**Layer 3 is the point.** Passing the first two only proves "files copied successfully", not "AI can reach it".

Confirm the template copy too (the image rebuild uses it, not the running profile):

```bash
ls -l /opt/dataops-dsh-profile-template/node_modules/@sparkelf/dsh-dataops-admin/SKILL.md
```

**Recommend adding these two checks to the deploy script's closeout**, otherwise it becomes the kind of problem "installed for three months, never actually effective, until someone asks why AI cannot manage accounts".

### Scripts to change in sync

If deploying via the repo scripts (**only when path 1 above is chosen and the package enters `profile.bundles`**):

- `/root/projects/dataops/infra/docker-workspace/workspace-dev.sh` → the `for PKG in dsh-better-sidebar @sparkelf/dsh-knowledge-base;` loops at two places (lines 121, 128), append `@sparkelf/dsh-dataops-admin` at the end

`align-substituted-profile.mjs`'s `REQUIRED_BUNDLES` **does not need adding**: that list only requires packages that "must have a bundle row if installed", and this package currently has no bundle row. **If path 1 adds the Host half + `cordis.patch.yml`, then it should be added to `REQUIRED_BUNDLES`**, otherwise a lost bundle row goes unnoticed.

## Tests

```bash
npx vitest run packages/dataops-admin    # 56 passed
```

The core logic (request construction, login determination, superadmin gate, redaction) is all pure functions; tests make no network calls.
