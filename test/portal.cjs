// Loads the built widgets inside the portal's real Experience Builder runtime.
// The test app exists only in this browser: the item request is answered locally and nothing is written to the portal.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright-core')
const ID = 'ee14e311846f4f2a8b7dca8e03cd288e', LIVE = process.env.WIDGET_HOST, HOST = LIVE || 'https://example.github.io/exb-parcel-widgets/'
const PORTAL = 'https://gis.kalcounty.com/portal', OUT = path.join(__dirname, 'out'), DOCS = path.join(__dirname, '../docs')
const WIDTH = 1700, HEIGHT = 1000
const ITEMS = { 'public-notification': 'f'.repeat(32), 'parcel-report': 'e'.repeat(32) }
const PARCELS = 'dataSource_1-19aa755f757-layer-45', ADDRESS_POINTS = 'dataSource_1-187e77deb8c-layer-31'
const box = (l, w) => ({ left: l + 'px', top: '0px', width: w + 'px', height: HEIGHT + 'px', right: (WIDTH - l - w) + 'px', bottom: '0px' })
const item = (id, l, w) => ({ type: 'WIDGET', widgetId: id, bbox: box(l, w), setting: { autoProps: {}, hCenter: false } })
const use = id => id.startsWith('dataSource_1-')
  ? { dataSourceId: id, mainDataSourceId: id, rootDataSourceId: 'dataSource_1' }
  : { dataSourceId: id, mainDataSourceId: id }
const config = name => JSON.parse(fs.readFileSync(path.join(DOCS, `widgets/${name}/config.json`)))
const custom = (id, name, layer) => ({
  id, itemId: ITEMS[name], version: '1.0.0', label: name, useMapWidgetIds: ['widget_1'], useDataSources: [use(layer)], config: config(name)
})
const app = (base, layer) => ({
  ...base, widgetsManifest: undefined, views: {}, sections: {}, messageConfigs: {}, dialogs: {},
  pages: { page_1: { id: 'page_1', label: 'Page', mode: 'FIT_WINDOW', type: 'NORMAL', layout: { LARGE: 'layout_1' }, isVisible: true, isDefault: true, header: false, footer: false } },
  pageStructure: [{ page_1: [] }],
  layouts: { layout_1: { id: 'layout_1', type: 'FIXED', order: ['0', '1', '2'], content: { 0: item('widget_1', 0, 960), 1: item('widget_2', 970, 360), 2: item('widget_3', 1335, 360) } } },
  dataSources: {
    dataSource_1: { id: 'dataSource_1', type: 'WEB_MAP', sourceLabel: 'Map', itemId: '5921f11257e548a69fbc7a560dce43af', portalUrl: 'https://kalcounty.maps.arcgis.com' },
    // Last year's layer, whose field names are in capitals.
    dataSource_2: { id: 'dataSource_2', type: 'FEATURE_LAYER', sourceLabel: 'Parcels 2025', url: 'https://services3.arcgis.com/RGltUbqpl4h9E3Qh/arcgis/rest/services/Parcels_2025/FeatureServer/11', layerId: '11' }
  },
  widgets: {
    widget_1: { id: 'widget_1', uri: 'widgets/arcgis/arcgis-map/', version: '1.18.0', label: 'Map', config: { initialMapDataSourceID: 'dataSource_1', toolConfig: { canZoom: true }, layoutIndex: 0 }, useDataSources: [{ dataSourceId: 'dataSource_1', mainDataSourceId: 'dataSource_1' }] },
    widget_2: custom('widget_2', 'public-notification', layer),
    widget_3: custom('widget_3', 'parcel-report', layer)
  }
})
module.exports = async function open (layer = PARCELS, preview = false) {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: !preview, args: preview ? ['--start-maximized'] : ['--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: preview ? null : { width: WIDTH, height: HEIGHT }, acceptDownloads: true })
  page.on('console', m => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)) })
  page.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 600)))
  // Set WIDGET_HOST to the published address to test the hosted files instead of the local ones.
  if (!LIVE) await page.route(u => u.href.startsWith(HOST), r => {
    const f = path.join(DOCS, new URL(r.request().url()).pathname.replace('/exb-parcel-widgets/', ''))
    const type = { '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)]
    if (!fs.existsSync(f)) { console.log('[404]', f); return r.fulfill({ status: 404 }) }
    r.fulfill({ body: fs.readFileSync(f), contentType: type, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.route(u => u.pathname.endsWith(`/content/items/${ID}/data`), async r => {
    const json = app(await (await r.fetch()).json(), layer)
    if (preview) { // fill whatever window size the viewer has
      const c = json.layouts.layout_1.content, pct = (l, w) => ({ left: l + '%', top: '0%', width: w + '%', height: '100%', right: (100 - l - w) + '%', bottom: '0%' })
      c[0].bbox = pct(0, 56); c[1].bbox = pct(56, 22); c[2].bbox = pct(78, 22)
    }
    r.fulfill({ json })
  })
  // Stands in for the items a portal administrator creates when registering the widgets.
  for (const [name, id] of Object.entries(ITEMS)) {
    await page.route(u => u.pathname.endsWith(`/content/items/${id}`), r => r.fulfill({
      json: { id, type: 'Experience Builder Widget', title: name, url: `${HOST}widgets/${name}/manifest.json`, access: 'public' }
    }))
  }
  await page.goto(`${PORTAL}/apps/experiencebuilder/experience/?id=${ID}`)
  return { browser, page, OUT }
}
Object.assign(module.exports, { HOST, PARCELS, ADDRESS_POINTS, LAYER_2025: 'dataSource_2' })
