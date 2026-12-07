// Portal carrier probe: iframe document state behind /ai/dsh.
const { test, login, target } = globalThis.__VERIFY_KIT__
test('portal probe', async ({ page }) => {
  const r = await login.loginPortal(page, { baseUrl: target.portalUrl, credentialsFile: target.credentialsFile })
  await page.goto(target.portalUrl + '/ai/dsh', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('iframe', { timeout: 60000 })
  await page.waitForTimeout(15000)
  const out = await page.evaluate(loginMode => {
    const frame = document.querySelector('iframe')
    let inner = null
    try {
      const doc = frame.contentDocument
      inner = doc ? { ready: doc.readyState, len: doc.body ? doc.body.innerText.length : -1, head: doc.body ? doc.body.innerText.slice(0, 200) : '' } : 'no-doc'
    } catch (error) { inner = 'cross-origin: ' + String(error).slice(0, 80) }
    return { login: loginMode, src: frame.src.replace(/(\/dsh\/t\/).*/u, '$1<redacted>'), inner }
  }, r.mode)
  console.log(JSON.stringify(out, null, 1))
})
