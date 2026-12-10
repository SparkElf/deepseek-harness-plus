import { describe, expect, it } from 'vitest'
import { inject } from '../src/index.js'

// cordis 代理对未 inject 服务的属性读一律抛错（0.6.51 事故：缺 agentPresets
// 致 apply 构造失败、整插件卸载）。apply 路径直读的服务必须全部在 inject 内。
describe('kb inject contract', () => {
  it('declares every service the apply path reads directly', () => {
    for (const service of ['credentials', 'webServer', 'tools', 'systemPrompt', 'agentLoop', 'agents', 'sessionTitle', 'agentDefaultModel', 'agentPresets']) {
      expect(inject).toContain(service)
    }
  })
})
