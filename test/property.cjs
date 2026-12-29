// The Property Report widget inside the real Property Summary app (map-less), in the portal's own Experience Builder runtime.
// The widget is added to the app only in this browser: the item request is answered locally and nothing is written to the portal.
const fs = require('fs'), path = require('path'), assert = require('assert'), { chromium } = require('playwright-core')
const APP = 'ee14e311846f4f2a8b7dca8e03cd288e', PORTAL = 'https://gis.kalcounty.com/portal'
const LIVE = process.env.WIDGET_HOST, HOST = LIVE || 'https://example.github.io/exb-parcel-widgets/'
const DOCS = path.join(__dirname, '../docs'), OUT = path.join(__dirname, 'out'), ITEM = 'd'.repeat(32)
const REAL = '01-01-101-011', PERSONAL = '01-00-900-24'

function addWidget (app) {
  app.widgets.widget_9001 = {
    id: 'widget_9001', itemId: ITEM, version: '1.0.0', label: 'Property Report',
    useDataSources: [{ dataSourceId: 'dataSource_3-0', mainDataSourceId: 'dataSource_3-0', rootDataSourceId: 'dataSource_3' }],
    config: JSON.parse(fs.readFileSync(path.join(DOCS, 'widgets/property-report/config.json')))
  }
  // Under the Search widget, in the column that holds it at each screen size.
  for (const layout of Object.values(app.layouts)) {
    if (layout.type !== 'COLUMN' || !Object.values(layout.content ?? {}).some(i => i.widgetId === 'widget_839')) continue
    layout.content['9001'] = { type: 'WIDGET', widgetId: 'widget_9001', bbox: { width: '100%', height: '130px' }, setting: { autoProps: { height: 'CUSTOM', width: 'CUSTOM' } } }
    layout.order = [...layout.order, '9001']
  }
  return app
}

// node test/property.cjs --preview opens the app in a Chrome window to try by hand; reports go to Downloads.
const PREVIEW = process.argv.includes('--preview')

async function main () {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: !PREVIEW, args: PREVIEW ? ['--start-maximized'] : ['--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: PREVIEW ? null : { width: 1500, height: 1000 }, acceptDownloads: true })
  if (PREVIEW) {
    const downloads = path.join(require('os').homedir(), 'Downloads')
    page.on('download', d => { d.saveAs(path.join(downloads, d.suggestedFilename())).then(() => console.log('saved', d.suggestedFilename())).catch(e => console.log(e.message)) })
  }
  page.on('console', m => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)) })
  page.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 600)))
  if (!LIVE) await page.route(u => u.href.startsWith(HOST), r => {
    const f = path.join(DOCS, new URL(r.request().url()).pathname.replace('/exb-parcel-widgets/', ''))
    const type = { '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)]
    if (!fs.existsSync(f)) { console.log('[404]', f); return r.fulfill({ status: 404 }) }
    r.fulfill({ body: fs.readFileSync(f), contentType: type, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.route(u => u.pathname.endsWith(`/content/items/${APP}/data`), async r => {
    const json = await (await r.fetch()).json()
    r.fulfill({ json: process.env.UNCHANGED ? json : addWidget(json) })
  })
  await page.route(u => u.pathname.endsWith(`/content/items/${ITEM}`), r => r.fulfill({
    json: { id: ITEM, type: 'Experience Builder Widget', title: 'property-report', url: `${HOST}widgets/property-report/manifest.json`, access: 'public' }
  }))
  const pr = page.locator('.property-report')
  const pick = async pin => {
    const box = page.getByPlaceholder(/Search Property Number/i)
    await box.fill(pin)
    await page.keyboard.press('Enter')
    // The Search widget lists its results; choosing one selects that record in the table.
    const hit = page.getByText(pin, { exact: false }).filter({ hasNot: pr }).last()
    await page.waitForTimeout(2500)
    const results = page.locator('[role=listbox] [role=option], .result-list-item, .search-result-item, li').filter({ hasText: pin })
    if (await results.count()) await results.first().click(); else await hit.click()
    await pr.getByText(pin).waitFor({ timeout: 60000 })
    await pr.getByRole('button', { name: /Download PDF Report/ }).and(page.locator(':not([disabled])')).waitFor({ timeout: 60000 })
  }
  const make = async name => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 180000 }), pr.getByRole('button', { name: /Download PDF Report/ }).click()])
    const f = path.join(OUT, name); await d.saveAs(f)
    await pr.locator('[role=status]').waitFor()
    return { pdf: fs.readFileSync(f, 'latin1'), status: await pr.locator('[role=status]').textContent(), warn: await pr.locator('.alert, [role=alert]').allTextContents() }
  }
  if (PREVIEW) {
    await page.goto(`${PORTAL}/apps/experiencebuilder/experience/?id=${APP}`)
    console.log('Preview open. Close the Chrome window when you are done.')
    await new Promise(resolve => browser.on('disconnected', resolve))
    return
  }
  try {
    await page.goto(`${PORTAL}/apps/experiencebuilder/experience/?id=${APP}`)
    await pr.waitFor({ timeout: 90000 })
    console.log('widget shows:', (await pr.textContent()).trim())

    // SIZES=pin,pin,... makes one report per parcel (test/out/size-<pin>.pdf) to compare map padding by parcel size.
    if (process.env.SIZES) {
      for (const pin of process.env.SIZES.split(',')) {
        try { await pick(pin); const r = await make(`size-${pin}.pdf`); console.log(pin, r.status) } catch (e) { console.log(pin, 'skipped:', e.message.split('\n')[0]) }
      }
      return
    }

    await pick(REAL)
    const real = await make('property-real.pdf')
    console.log('real property:', real.status, real.warn.join(' | '))
    assert.ok(real.pdf.includes('/Subtype /Image'), 'has the map picture')
    for (const t of [`(${REAL})`, '(2026 SEV)', '(2025 Taxable)', '(Legal Description)', '(Parcel boundaries are from the 2026 tax roll. Aerial imagery is from the 2025 flight.)']) assert.ok(real.pdf.includes(t), 'real report has ' + t)
    assert.ok(!real.pdf.includes('(Legend)'), 'no legend')
    // A three-line legal description, a map and a legend fit on one page.
    assert.equal((real.pdf.match(/\/Type \/Page\b(?!s)/g) ?? []).length, 1, 'one page')
    await page.screenshot({ path: path.join(OUT, 'property-app.png') })

    await pick(PERSONAL)
    console.log('personal property panel:', (await pr.textContent()).trim())
    assert.ok((await pr.textContent()).includes("isn't on the parcel map"))
    const personal = await make('property-personal.pdf')
    console.log('personal property:', personal.status)
    const images = pdf => (pdf.match(/\/Subtype \/Image/g) ?? []).length
    console.log('pictures (logo, map, legend swatches): real', images(real.pdf), '| personal', images(personal.pdf))
    assert.equal(images(personal.pdf), 1, 'only the logo, no map picture')
    for (const t of [`(${PERSONAL})`, '(Reference Personal)', '(PERSONAL PROPERTY)']) assert.ok(personal.pdf.includes(t.replace('(Reference Personal)', '(003 - Reference Personal)')), 'personal report has ' + t)
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, 'property-fail.png') }).catch(() => {})
    throw e
  } finally { await browser.close() }
}
main().then(() => console.log(PREVIEW ? 'preview closed' : 'property report test passed')).catch(e => { console.log('FAILED', e.message.slice(0, 1500)); process.exitCode = 1 })
