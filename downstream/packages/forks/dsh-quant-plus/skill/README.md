# dsh-quant skill system: full official reference + workflow mapping

English | [中文](README.zh.md)

dsh's skill system is open source (the `packages/skill/` capability family of `deepseek-ai/deepseek-harness` + the `.agents/skills/` official skill library). This directory **fully references** the official skills into dsh-quant and **maps** them onto dsh-quant workflows, landing on two planes: **tool use** (how tools are used) and **planning** (how research is planned).

## 1. The official skill system (reference)

The four capability-family packages: `skill` (registration/lookup `ctx.skills`), `skill-badge` (built-in badge), `skill-filesystem` (local directory discovery `<name>/SKILL.md`), `tool-skill` (the model-visible catalog/load tools). Specification: `docs/subsystems/skills.md` — kebab-case naming, frontmatter `name` + `description`, optional `disable-model-invocation` / `user-invocable`.

## 2. Full list of the 11 official skills × dsh-quant mapping

| Official skill | Official purpose | dsh-quant mapping (tool use) | dsh-quant mapping (planning) |
|---|---|---|---|
| dsh-pre-push-checks | minimal pre-push check set | before release `npm run build && npm test && npm run gen:tools && verify.ts` (see `quant-release-cycle`) | release plan: change surface → minimal verification set → tag → automatic publication |
| dsh-code-review | PR review standard | review PRs against domain contracts (null alignment/no look-ahead/isConcurrencySafe) | review plan: contracts before implementation, tests before code |
| dsh-prose-standard | prose standard | wording of ML_GUIDE/domain READMEs/tool descriptions (model perspective, no marketing words) | documentation plan: every version adds the CHANGELOG + log + README trio |
| dsh-doc-standards | documentation structure standard | tutorial vs reference separation: README=reference, docs/ML_GUIDE=tutorial, log/=process records | documentation planning: new features fix their documentation home first |
| dsh-translate-docs | bilingual documentation workflow | translation and pairing verification of Chinese-English bilingual docs | release plan: X copy in Chinese and English in parallel |
| dsh-doc-site-sync | documentation site sync | link verification after dsh-quant-ui pages.dev deployment | UI release plan: demo screenshots + site sync |
| dsh-archive-agent-notes | Agent Notes lifecycle | log/ archival judgment (v0.x records vs process notes) | knowledge management plan: conclusions enter the store, process is disposable |
| dsh-find-simplifications | find simplification points | tool pure-function review (repeated computation/dead branches) | iteration plan: one simplification scan after each major version |
| dsh-merging-stacked-prs | landing dependent PR stacks | the awesome-dsh-plugin fork sync/force-push convention (upstream rebase) | PR plan: sync upstream before changing branches |
| dsh-trim-cot-leakage | trim reasoning residue | strip "I tried/later changed" narration from commit messages/docs | writing plan: conclusions first, process into log |
| record-browser-gif | browser demo GIF | UI demo animations (replacing static-screenshot scenarios) | product plan: UI changes always ship a demo |

## 3. dsh-quant's own skills

| skill | Location | Purpose |
|---|---|---|
| quant-research | `skill/quant-research/SKILL.md` | the full quant research flow: toolchain order + alignment conventions + verification gold standard |
| quant-release-cycle | `skill/quant-release-cycle/SKILL.md` | release discipline: the dsh-quant landing of the official pre-push-checks |

## 4. Seven-dimension folder mapping (established 0.9.0, upgraded to a mapping index this time)

| Dimension | Official skill | dsh-quant tools/workflows |
|---|---|---|
| skill/ | all 11 (this README §2) | this directory's two own skills |
| tool-use/ | pre-push-checks, find-simplifications | the call chains of the 43 quant_* tools (see quant-research) |
| memory/ | archive-agent-notes | log/ version records + domain READMEs (long-term memory) |
| rag/ | — (data retrieval) | the quant_data_guide channel knowledge base = built-in RAG corpus |
| benchmark/ | code-review, pre-push-checks | 162 hand-computed baseline unit tests (benchmark is the tests) |
| eval/ | prose-standard, trim-cot-leakage | factorEvaluate/walkForward OOS evaluation = research evaluation |
| plan/ | doc-standards, merging-stacked-prs | research pipeline planning (PDAT→PET) + one-subagent-per-asset parallel plans |

Each folder's README.md gives the single-dimension detail table.

## 5. Loading (inside a dsh session)

- `skill-filesystem` points at this directory (or after npm install at `node_modules/dsh-quant/skill`) → `quant-research` / `quant-release-cycle` enter the catalog;
- the model loads via the `skill` tool: after `skill(name="quant-research")`, execute tool use and planning per the guide.
