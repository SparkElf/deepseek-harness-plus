# dsh-right-bg-anim

English | [中文](README.zh.md)

> Maintained by SparkElf as a DSH Plus owned plugin; source lives in `downstream/packages/plugins/dsh-right-bg-anim` of [deepseek-harness-plus](https://github.com/SparkElf/deepseek-harness-plus).

A DSH decoration plugin: **it only overlays a transparent fluid animation on the main content area of a new session (right of the sidebar)**; the rest of the UI stays exactly official.

## Effects

- **Fluid film**: WebGL2 real-time fluid that produces ripples, curls, and gradual recovery following mouse direction and speed.
- **Elastic grid**: pushes nodes apart and stretches links when the mouse approaches; auto-sleeps when idle.
- **Light/dark dual theme**: follows the host `body[data-ds-dark-theme]`; recomputes colors instantly on theme switch, no refresh.
- **Only shown on new sessions**: auto-hides after entering an existing conversation; the official background restores as-is.

## Two composition modes (switchable on the settings page)

| Mode | Approach | Look |
| --- | --- | --- |
| **Glass film** (default) | a semi-transparent tinted sheet overlaid on the background; the official base color still dominates | glass texture, adjustable visibility |
| **Modulated fog** | carries no color itself; uses `mix-blend-mode: soft-light` to modulate only the background's light/dark | fog drifting over the page |

> Measured constraint: `soft-light` **does not respond on either extreme base color** — on the official dark base `#151517` mid-gray moves only ~1.6/255, and on pure white `#ffffff` almost 0. So a single blend mode cannot serve both themes: the dark base uses `soft-light` to **brighten** (0xD8 ≈ +19.9), the light base switches to `multiply` to **darken** (0x60 ≈ −127), with the color scale inverted accordingly. This is the adaptation point the plugin handles explicitly.

## Settings

Settings → General → **New-session background animation**:

- Enable switch
- Effect mode: glass film / modulated fog
- Prominence: glass mode = film opacity; modulated mode = fog intensity
- Grid strength: 0–3
- Flow speed: 0.2–3

**Parameters are remembered per "mode × theme"**. The two modes need magnitudes an order of magnitude apart (glass ~0.04 suffices; modulation needs ~0.48 on the dark base to be visible); sharing one value would misalign on switch, so:

- Switching mode → falls back to that mode's last-used value (first time = that mode's default);
- Switching light/dark theme → each kept separately, never overwriting the other.

Defaults:

| Mode | Dark | Light |
| --- | --- | --- |
| Glass film | 0.04 | 0.04 |
| Modulated fog | **0.48** | 0.1 |
| Grid strength | 1 | 1.8 |

> Under the light theme `multiply` on white is much stronger than `soft-light` on dark, so the light fog default takes the lighter 0.1 and thickens the grid to 1.8 as the main visible element.

## Install

```bash
dsh plugin --profile <你的profile> add dsh-right-bg-anim
```

Refresh the page after install.

## What it deliberately does not do

- ❌ Does not override any official CSS (all 89 global rules of the upstream theme plugin are discarded)
- ❌ Does not override `--dsw-*` tokens or lock dark mode
- ❌ Does not modify the sidebar, input box, buttons, or dialogs
- ❌ No fish animation

## Directory

```text
src/
  client.js               # 客户端入口：样式、挂层、阶段/主题观察、设置行
  css.js                  # 唯一一份样式（图层 + 设置行）
  settings.js             # 设置存储与默认值
  wallpaper-profile.js    # 双模式配色：按明暗主题与参数现算
  anim/
    interaction-sources.js  # 指针源，归一化到容器坐标
    pointer-field.js        # WebGL2 流体 host 侧
    fluid-shaders.js        # 流体着色器
    fluid-profile.js        # 流体运动参数
    elastic-grid.js         # Canvas2D 弹性网格
    elastic-grid-profile.js # 网格参数
scripts/build.mjs         # 零依赖单文件打包（含重名守卫）
lib/                      # 构建产物
```

## Build

```bash
node scripts/build.mjs
```

## Acknowledgements

The animation algorithm is forked from [dsh-official-homepage-theme](https://github.com/JohnnyTing/dsh-official-homepage-theme)@1.0.7 (MIT). This project's changes focus on containerization (confined to the right main content area), transparency, de-theming, and parameterization.

## License

MIT
