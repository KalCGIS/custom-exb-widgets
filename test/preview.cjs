// Opens both widgets in a visible Chrome window for trying them by hand. Nothing is written to the portal.
const fs = require('fs'), os = require('os'), path = require('path'), open = require('./portal.cjs')
open(open.PARCELS, true).then(({ browser, page }) => {
  page.on('download', async d => {
    const { name, ext } = path.parse(d.suggestedFilename()), dir = path.join(os.homedir(), 'Downloads')
    let f = path.join(dir, name + ext)
    for (let n = 1; fs.existsSync(f); n++) f = path.join(dir, `${name} (${n})${ext}`)
    await d.saveAs(f).then(() => console.log('saved', f), e => console.log('not saved', e.message))
  })
  page.on('close', () => browser.close())
  browser.on('disconnected', () => process.exit(0))
  page.waitForFunction(() => [...document.querySelectorAll('button')].filter(b => b.textContent === 'Pick parcel' && !b.disabled).length === 2, null, { timeout: 120000 })
    .then(async () => { await page.screenshot({ path: path.join(__dirname, 'out/preview.png') }); console.log('ready') }, e => console.log('not ready', e.message))
}).catch(e => { console.log('FAILED', e.message); process.exit(1) })