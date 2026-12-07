// Auth mechanism diagnostic: which credential path actually authenticates the browser on :3091.
const fs = await import('node:fs/promises')
const { test, login } = globalThis.__VERIFY_KIT__

test('auth strategies', async ({ page, target }) => {
  const out = {}
  const base = target.url.replace(/\?.*$/u, '')
  const probe = async label => {
    const response = await page.fetch('/')
    out[label] = { status: response.status, url: await page.url() }
  }
  // 1. cookie jar without Network.enable
  const jarText = await fs.readFile(target.cookieFileUnc, 'utf8')
  const cookies = login.parseNetscapeCookies(jarText)
  out.jar = cookies.map(cookie => ({ name: cookie.name.slice(0, 12), domain: cookie.domain, httpOnly: cookie.httpOnly, expires: cookie.expires }))
  const expanded = cookies.flatMap(cookie => ['localhost', '127.0.0.1'].map(host => {
    const { domain: _recorded, ...rest } = cookie
    return { ...rest, domain: host }
  }))
  await page.cdp('Network.setCookies', { cookies: expanded })
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await probe('jarPlain')
  // 2. Network.enable then setCookies
  await page.cdp('Network.enable')
  await page.cdp('Network.setCookies', { cookies: expanded })
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await probe('jarEnabled')
  // 3. token goto (probe may have consumed it)
  if (target.token) {
    await page.goto(`${base}?token=${target.token}`, { waitUntil: 'commit', timeout: 30000 })
    await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(error => { out.tokenLoadErr = String(error).slice(0, 120) })
    await probe('tokenGoto')
  }
  out.bodyHead = String(await page.snapshot()).slice(0, 300)
  console.log(JSON.stringify(out, null, 1))
})
