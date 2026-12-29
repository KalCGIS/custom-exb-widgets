// Runs both widgets in the portal's real Experience Builder runtime. Saves real owner addresses to test/out, which Git ignores.
const fs = require('fs'), path = require('path'), assert = require('assert'), open = require('./portal.cjs')
const LAYER = 'https://gis.kalcounty.com/server/rest/services/Hosted/Parcels_2026/FeatureServer/0'
const rest = async p => (await fetch(LAYER + '/query', { method: 'POST', body: new URLSearchParams({ f: 'json', ...p }) })).json()
const nearby = async (pin, feet) => {
  const s = await rest({ where: `pelnumber='${pin}'`, returnGeometry: true, outSR: 2253 })
  const r = await rest({ where: '1=1', geometry: JSON.stringify({ ...s.features[0].geometry, spatialReference: { wkid: 2253 } }), geometryType: 'esriGeometryPolygon', distance: feet, units: 'esriSRUnit_Foot', spatialRel: 'esriSpatialRelIntersects', outFields: 'pelnumber,acres,sar1_mbor,tax', returnGeometry: false })
  return r.features.map(f => f.attributes)
}
const ready = (page, cls) => page.waitForFunction(c => [...document.querySelectorAll(`.${c} button`)].some(b => b.textContent === 'Pick parcel' && !b.disabled), cls, { timeout: 90000 })
const search = async (w, pin) => {
  await w.locator('input[type=search]').fill(pin)
  await w.locator('.suggestions button').first().click({ timeout: 30000 })
  await w.locator('.subjects li').first().waitFor()
}
const distance = async (page, w, n) => { await w.getByRole('spinbutton', { name: 'Distance' }).fill(String(n)); await page.keyboard.press('Tab') }
const PIN = '03-19-301-050'

async function main () {
  const { browser, page, OUT } = await open()
  const shot = n => page.screenshot({ path: path.join(OUT, n + '.png') })
  const saveAs = async (button) => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), button.click()])
    const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f); console.log('saved', path.basename(f), fs.statSync(f).size); return f
  }
  try {
    const pn = page.locator('.public-notification'), pr = page.locator('.parcel-report')
    await ready(page, 'public-notification'); await ready(page, 'parcel-report')

    // ---- labels ----
    const server = await nearby(PIN, 300)
    await search(pn, PIN)
    const pick = async (label, text) => { await pn.getByRole('combobox', { name: label }).click(); await page.getByRole('option').filter({ hasText: text }).click() }
    await pn.getByRole('button', { name: 'Find parcels' }).click()
    const status = pn.getByRole('status'); await status.waitFor({ timeout: 60000 }); console.log('owner:', await status.innerText())
    assert.ok((await status.innerText()).startsWith(`${server.length} parcels`))
    for (const t of ['Owner, at the property address', 'Current resident, at', 'Owner and current resident']) { await pick('Address labels to', t); console.log(t + ':', await status.innerText()) }
    assert.match(await status.innerText(), /12 labels/)
    await pn.getByRole('spinbutton', { name: 'Start at label' }).fill('5'); await page.keyboard.press('Tab')
    const labels = fs.readFileSync(await saveAs(pn.getByRole('button', { name: 'Download' })), 'latin1')
    assert.ok(Number(/1 0 0 1 ([\d.]+)/.exec(labels)[1]) > 200, 'first label starts in column 2')
    await page.waitForTimeout(2500); await shot('1-labels')
    await pick('Export format', 'CSV')
    const csv = fs.readFileSync(await saveAs(pn.getByRole('button', { name: 'Download' })), 'utf8')
    assert.deepEqual([...new Set(csv.match(/\d\d-\d\d-\d{3}-\d{3}/g))].sort(), server.map(a => a.pelnumber).sort())
    await pn.getByRole('button', { name: 'Clear all' }).click()

    // ---- report ----
    const create = pr.getByRole('button', { name: 'Create report' }), summary = pr.getByText('Include a summary with totals')
    const made = async () => { const f = await saveAs(create); await pr.getByRole('status').waitFor({ timeout: 30000 }); return f }
    await search(pr, PIN); await page.waitForTimeout(1500)
    assert.equal(await summary.count(), 0, 'no summary choice for one parcel')
    fs.renameSync(await made(), path.join(OUT, 'report-basic.pdf'))
    assert.match(await pr.getByRole('status').innerText(), /1 parcel\./)
    await pr.getByText('Include values').click(); fs.renameSync(await made(), path.join(OUT, 'report-values.pdf'))
    await pr.getByText('Use the current map view').click(); fs.renameSync(await made(), path.join(OUT, 'report-view.pdf'))
    await pr.getByText('Use the current map view').click(); await pr.getByText('Include values').click()
    await distance(page, pr, 300); await summary.click()
    const many = await made(); fs.renameSync(many, path.join(OUT, 'report-summary.pdf'))
    assert.match(await pr.getByRole('status').innerText(), new RegExp(`${server.length} parcels`))
    const raw = fs.readFileSync(path.join(OUT, 'report-summary.pdf'), 'latin1')
    for (const f of ['sar1_mbor', 'tax']) { const sum = '$' + server.reduce((s, a) => s + (a[f] || 0), 0).toLocaleString('en-US'); console.log(f, 'server total', sum); assert.ok(raw.includes(`(${sum})`), f) }
    await page.waitForTimeout(2500); await shot('2-report')
    await distance(page, pr, 20000); await create.click(); await pr.getByText('The limit is 250').waitFor({ timeout: 60000 }); console.log('limit message shown')

    // ---- settings ----
    // Esri's map picker needs the app editor around it, so it is stubbed. Everything else is real.
    await page.route(u => u.pathname.endsWith('/dist/setting/setting.js'), r => {
      const name = /([\w-]+)\/dist\/setting/.exec(r.request().url())[1]
      const js = fs.readFileSync(path.join(__dirname, `../docs/widgets/${name}/dist/setting/setting.js`), 'utf8')
      const stubbed = js.replace(/MapWidgetSelector=\w+\.MapWidgetSelector/, 'MapWidgetSelector=()=>null'); assert.notEqual(js, stubbed)
      r.fulfill({ body: stubbed, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } })
    })
    for (const [id, name] of [['widget_2', 'public-notification'], ['widget_3', 'parcel-report']]) {
      const r = await page.evaluate(async ([id, url]) => {
        const sys = window.System || window.SystemJS, core = await sys.import('jimu-core'), m = await sys.import(url)
        const dom = await sys.import('jimu-core/react-dom').catch(() => null)
        const E = core.React.createElement, state = core.getAppStore().getState()
        document.getElementById('setting-test')?.remove(); window.__changes = []
        const el = document.createElement('div'); el.id = 'setting-test'; el.style.cssText = 'position:fixed;inset:0 auto 0 0;width:300px;overflow:auto;background:#fff;z-index:500'; document.body.append(el)
        const Host = () => {
          const [w, setW] = core.React.useState(state.appConfig.widgets[id])
          return E(m.default, { id, config: w.config, useMapWidgetIds: w.useMapWidgetIds, useDataSources: w.useDataSources, onSettingChange: c => { window.__changes.push(JSON.parse(JSON.stringify(c))); setW(old => old.merge(c)) } })
        }
        class Catch extends core.React.Component { constructor (p) { super(p); this.state = {} } static getDerivedStateFromError (e) { return { e: String(e) } } render () { return this.state.e ? E('p', null, 'CRASH ' + this.state.e) : this.props.children } }
        const tree = E(Catch, null, E(core.ReactRedux.Provider, { store: core.getAppStore() }, E(core.IntlProvider || core.ReactIntl.IntlProvider, { locale: 'en', messages: {}, onError: () => {} }, E(Host))))
        const R = (dom && (dom.createRoot ? dom : dom.default)) || core.ReactDOM
        R.createRoot ? R.createRoot(el).render(tree) : R.render(tree, el)
        return 'mounted'
      }, [id, `${open.HOST}widgets/${name}/dist/setting/setting.js`]).catch(e => 'not mountable: ' + e.message.slice(0, 300))
      await page.waitForTimeout(4000); await shot(`3-settings-${name}`)
      const s = page.locator('#setting-test'); console.log('settings', name, r, '|', (await s.innerText()).replace(/\s*\n+\s*/g, ' / ').slice(0, 700))
      if (name === 'parcel-report') {
        await s.getByRole('button', { name: 'Move Owner Name down' }).click()
        await s.getByRole('button', { name: 'Remove Municipality' }).click()
        await s.getByRole('combobox', { name: 'Owner city' }).click(); await page.getByRole('option').filter({ hasText: 'govunit' }).first().dispatchEvent('click') // the test panel covers the menu
       
        const c = await page.evaluate(() => window.__changes); const last = c[c.length - 1].config
        console.log('changes', c.length, last.fields.slice(0, 4).map(f => f.label), last.addressFields.ownerCity)
        assert.deepEqual(last.fields.slice(0, 4).map(f => f.label), ['Parcel Number', 'Parcel Address', 'Owner Name', 'Owner Address']); assert.equal(last.addressFields.ownerCity, 'govunit')
      }
      // A real click in Esri's layer picker must reach the widget.
      await s.locator('.component-data-source-selector').getByRole('button', { name: 'Remove' }).click(); await page.waitForTimeout(500)
      assert.deepEqual(await page.evaluate(() => window.__changes[window.__changes.length - 1].useDataSources), [], 'layer picker change reaches the widget'); console.log('layer picker connected')
    }
  } catch (e) { await shot('fail'); throw e } finally { await browser.close() }
}

/** The same widgets and settings, pointed at other layers. */
async function swaps () {
  let { browser, page, OUT } = await open(open.LAYER_2025)
  try {
    await ready(page, 'parcel-report'); const pr = page.locator('.parcel-report'); await search(pr, PIN)
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), pr.getByRole('button', { name: 'Create report' }).click()])
    await d.saveAs(path.join(OUT, 'report-2025-layer.pdf')); console.log('2025 layer, capital field names: report made')
    const pn = page.locator('.public-notification'); await search(pn, PIN); await pn.getByRole('button', { name: 'Find parcels' }).click()
    await pn.getByRole('status').waitFor({ timeout: 60000 }); console.log('2025 layer:', await pn.getByRole('status').innerText())
  } finally { await browser.close() }
  ({ browser, page, OUT } = await open(open.ADDRESS_POINTS))
  try {
    for (const c of ['public-notification', 'parcel-report']) {
      const a = page.locator(`.${c}`).getByText('This widget needs updating'); await a.first().waitFor({ timeout: 90000 })
      console.log('wrong layer,', c + ':', (await a.first().innerText()).slice(0, 220))
    }
  } finally { await browser.close() }
}
main().then(swaps).then(() => console.log('flow passed')).catch(e => { console.log('FAILED', e.message.slice(0, 1200)); process.exitCode = 1 })
