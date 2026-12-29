// The report legend in the portal's real Experience Builder runtime: category layers turned on, then the legend turned off.
const fs = require('fs'), path = require('path'), assert = require('assert'), open = require('./portal.cjs')
const PIN = '03-19-301-050', TURN_ON = ['Generalized Zoning', 'Wetlands', 'FEMA Flood Zones 2024']

async function main () {
  const { browser, page, OUT } = await open()
  const pr = page.locator('.parcel-report')
  const made = async name => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), pr.getByRole('button', { name: 'Create report' }).click()])
    const f = path.join(OUT, name); await d.saveAs(f); return fs.readFileSync(f, 'latin1')
  }
  try {
    await page.waitForFunction(() => [...document.querySelectorAll('.parcel-report button')].some(b => b.textContent === 'Pick parcel' && !b.disabled), null, { timeout: 90000 })
    const titles = await page.evaluate(async on => {
      const { MapViewManager } = await (window.System || window.SystemJS).import('jimu-arcgis')
      const m = MapViewManager.getInstance(), jmv = Object.values(m.getAllJimuMapViews ? m.getAllJimuMapViews() : m.jimuMapViewGroups)[0]
      const view = jmv.view || jmv.getAllJimuMapViews?.()[0]?.view
      view.map.allLayers.forEach(l => { if (on.includes(l.title)) l.visible = true })
      return view.map.allLayers.filter(l => l.visible).map(l => l.title).toArray()
    }, TURN_ON)
    console.log('visible layers:', titles.join(' | '))
    await pr.locator('input[type=search]').fill(PIN)
    await pr.locator('.suggestions button').first().click({ timeout: 30000 })
    await pr.locator('.subjects li').first().waitFor()
    await pr.getByRole('spinbutton', { name: 'Distance' }).fill('1000'); await page.keyboard.press('Tab')

    const on = await made('legend-categories.pdf')
    const shown = TURN_ON.filter(t => on.includes(`(${t})`))
    console.log('category layers in the legend:', shown.join(', ') || 'none')
    assert.ok(on.includes('(Legend)'))
    await page.waitForTimeout(1500)

    const left = await page.evaluate(() => [...document.querySelectorAll('.parcel-report')].length &&
      (window.System || window.SystemJS).import('jimu-arcgis').then(({ MapViewManager }) => {
        const m = MapViewManager.getInstance(), jmv = Object.values(m.getAllJimuMapViews ? m.getAllJimuMapViews() : m.jimuMapViewGroups)[0]
        return (jmv.view || jmv.getAllJimuMapViews?.()[0]?.view).map.allLayers.filter(l => l.title === 'Report parcel labels').length
      }))
    assert.equal(left, 0, 'the label layer is removed after the picture')
    console.log('label layer removed afterwards')

    // The advanced statistics pages, from the same parcels.
    await pr.getByText('Include advanced parcel statistics pages').click()
    const stats = await made('stats-app.pdf')
    for (const t of ['(Parcel Statistics)', '(Parcels by property class)', '(Summary statistics by class)']) assert.ok(stats.includes(t), 'statistics pages have ' + t)
    console.log('statistics pages: made,', (stats.match(/\/Type \/Page\b(?!s)/g) ?? []).length, 'pages in all')
    await pr.getByText('Include advanced parcel statistics pages').click()

    await pr.getByText('Include a legend').click()
    await pr.getByText('Label report parcels').click()
    const off = await made('legend-off.pdf')
    assert.ok(!off.includes('(Legend)'), 'no legend when turned off')
    console.log('legend and labels off: report made')
  } finally { await browser.close() }
}
main().then(() => console.log('legend test passed')).catch(e => { console.log('FAILED', e.message.slice(0, 1200)); process.exitCode = 1 })
