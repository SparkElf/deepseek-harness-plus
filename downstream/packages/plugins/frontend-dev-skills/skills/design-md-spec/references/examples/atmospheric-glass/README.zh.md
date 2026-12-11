# Atmospheric Glass

[English](README.md) | 中文

一套玻璃拟态（glassmorphism）驱动的天气应用设计系统。磨砂水晶面板悬浮在鲜艳渐变背景之上，把复杂气象数据化为宁静、高级的视觉体验。采用单色白调色板，以不同 alpha 通道表现明度与层次。

## 文件

| 文件 | 说明 |
|------|-------------|
| `DESIGN.md` | 完整的设计系统规范，DESIGN.md 格式，含结构化 YAML 设计 token（frontmatter）与人类可读的风格指南（markdown 正文）。 |
| `tailwind.config.js` | 由 DESIGN.md frontmatter 设计 token 派生的 Tailwind CSS v3 主题配置，覆盖颜色、字体、圆角与间距。组件 token 有意排除——Tailwind 的 utility-first 方式通过这些原语的组合处理组件样式。 |
| `design_tokens.json` | [Design Tokens Community Group](https://www.designtokens.org/) JSON 文件，含 DESIGN.md frontmatter 的全部设计 token（包括组件级 token）。该格式可与 Figma、Style Dictionary 等 token 流水线互操作。 |
