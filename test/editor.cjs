// Checks that the settings files load in the portal's real editor page, which does not have the map library loaded.
// The sign-in redirect is blocked, so this covers loading only, not the settings on screen.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright-core')
const HOST = process.env.WIDGET_HOST || 'https://example.github.io/exb-parcel-widgets/', DOCS = path.join(__dirname, '../docs')
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true }), page = await browser.newPage()
  let bad = 0
  try {
    if (!process.env.WIDGET_HOST) await page.route(u => u.href.startsWith(HOST), r => r.fulfill({ body: fs.readFileSync(path.join(DOCS, new URL(r.request().url()).pathname.replace('/exb-parcel-widgets/', ''))), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }))
    // An empty 204 answer leaves the editor page in place instead of going to sign-in.
    await page.route(u => /oauth2\/authorize|signin/i.test(u.href), r => r.fulfill({ status: 204 }))
    await page.goto('https://gis.kalcounty.com/portal/apps/experiencebuilder/builder/?id=ee14e311846f4f2a8b7dca8e03cd288e').catch(e => console.log('goto', e.message.slice(0, 150)))
    await page.waitForTimeout(8000); console.log('page', page.url().split('?')[0])
    for (const name of ['public-notification', 'parcel-report']) {
      const r = await page.evaluate(async url => {
        const sys = window.System || window.SystemJS; if (!sys) return 'no module loader'
        const limit = new Promise(resolve => setTimeout(resolve, 20000, 'STUCK: nothing after 20 seconds'))
        return Promise.race([limit, sys.import(url).then(m => typeof m.default === 'function' ? 'loaded' : 'no settings in file', e => 'ERROR ' + String(e).slice(0, 400))])
      }, `${HOST}widgets/${name}/dist/setting/setting.js`)
      console.log(name, '|', r); if (r !== 'loaded') bad++
    }
    console.log('map library present:', await page.evaluate(() => !!window.require && !!window.esriConfig || !!window.$arcgis))
  } finally { await browser.close() }
  process.exitCode = bad ? 1 : 0
})()