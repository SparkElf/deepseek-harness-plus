# 粒子待机组件（Particle Standby）

`components/particle-standby.js` 提供一个可嵌入任意驾驶舱的待机屏：蓝色发光粒子沿九层起伏曲面流动，波峰与折叠处叠加出青白高亮，中央显示品牌字标或标题。参考视觉为 RDC26 风格的 3D 噪声流体粒子场。

## 双渲染档

| 档位 | 技术 | 粒子数 | 适用 |
|---|---|---|---|
| GPU | Three.js r128 + 自定义 GLSL（WebGL2） | 153,600 | 有可用 WebGL2 的客户端 |
| CPU | Canvas 2D + JavaScript | 51,200 | 无 WebGL / 软件渲染 / 上下文丢失 |

两档共用同一套曲面控制点、行波相位与周期噪声体（旋度噪声），视觉风格一致。组件自动探测：`window.THREE` 缺失、WebGL2 不可用、着色器编译失败或运行中上下文丢失时，自动切换到 Canvas 2D，不黑屏。GPU 档用加法混合 + mip 链采样实现辉光（Bloom），CPU 档用亮度扩散缓冲实现同等效果。

## 接入步骤

1. 若页面尚未引入 Three.js，先内联 `vendor/three@0.128.0/three.min.js`（r128）。只想要 CPU 档可省略。
2. 内联 `components/particle-standby.js`（经典脚本，注册 `window.CockpitUI.particleStandby`）。
3. 在页头放一个触发按钮，调用组件：

```js
const standby = CockpitUI.particleStandby({
  trigger: document.getElementById('btn-standby'), // 手动进入按钮
  idleMs: 300000,          // 5 分钟无操作自动进入；0 关闭自动
  title: '驾驶舱待机',      // 无 mark 时显示的文字
  // mark: someSvgElement, // 可选：克隆一个 SVG 作为中央字标
  // preview: true,        // 预览模式：立即进入并显示渲染档切换按钮
  // renderer: 'canvas',   // 强制 CPU 档（默认 auto）
  onChange(active) {}      // 进入/退出回调
});
// standby.enter() / standby.wake() / standby.destroy()
// standby.active / standby.renderer ('three' | 'canvas' | null)
```

组件把一个 `<dialog>` 挂到 `document.body`，用 Shadow DOM 隔离样式，不污染宿主主题。进入时设置 `document.documentElement.dataset.standby='on'`，退出时移除。

## 暂停宿主渲染循环

待机期间应暂停驾驶舱自身的重渲染以省资源。对每个递归 `requestAnimationFrame(NAME)` 的渲染函数：

- 若 rAF 是函数体第一条语句：在其后插入
  `if(document.documentElement.dataset.standby==='on')return;`
- 若 rAF 在函数末尾：在函数体开头插入
  `if(document.documentElement.dataset.standby==='on'){requestAnimationFrame(NAME);return;}`

两种写法都保持循环可被重新调度，唤醒后下一帧自动恢复。不要守卫一次性补间（条件式 rAF）。`scripts/` 下的注入脚本已对全部 11 个示例完成此处理。

## 交互与生命周期

- 进入：点击触发按钮，或空闲计时到期。
- 扰动：待机中移动鼠标/触摸，粒子流被局部拨动。
- 暂停：右下角按钮暂停/继续粒子动画（尊重 `prefers-reduced-motion`，默认暂停）。
- 唤醒：点击画面、点击「点击唤醒」、按任意键（Esc/Enter/方向键等）。唤醒后重新计时空闲。
- 渲染档切换：仅 `preview:true` 时左下角显示切换按钮。
- 页面隐藏（`visibilitychange`）时停止 rAF；`pagehide` 时销毁。
- `destroy()` 释放监听器、动画帧、WebGL 上下文与几何/材质/纹理。

## 验收要点

- GPU 档与 CPU 档都须实测粒子随时间移动（逐帧像素差 > 0），暂停后逐帧差为 0。
- 无 WebGL 环境（或强制 `renderer:'canvas'`）下仍正常显示并流动。
- 唤醒后宿主驾驶舱恢复渲染，选区/状态不丢。
- 零外部网络请求；字标/标题清晰可读。
- 自包含预览见 `examples/component_preview.html`。
