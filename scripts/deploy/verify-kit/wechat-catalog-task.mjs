// Wechat connector catalog quick verify on the isolated :3091 carrier.
// The wechat connector is default-not-mounted; its catalog row must exist in the plugin market
// (Install available once @sparkelf/dsh-wechat@0.1.0 is published). No function change.
const { test } = globalThis.__VERIFY_KIT__

test('wechat connector catalog row present (not enabled)', async ({ page, flows, assert }) => {
  await flows.navPlugins(page)
  const text = String(await page.snapshot({ scope: 'full_page' }))
  if (!/wechat|微信/iu.test(text)) {
    throw new Error(`wechat connector row not found in plugin market (head: ${text.slice(0, 300)})`)
  }
  await assert.assertNoRedBanner(page)
  console.log(JSON.stringify({ wechatCatalogRow: true, mounted: false }))
})