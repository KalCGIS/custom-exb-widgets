// Preview of the advanced parcel statistics pages with real parcels, without Experience Builder.
// node test/stats-preview.cjs [longitude latitude feet]  ->  test/out/stats-preview.pdf (holds real owner names: don't upload)
const fs = require('fs'), path = require('path'), ts = require('typescript')
const SRC = path.join(__dirname, '../widgets-src'), cache = {}
const load = f => {
  f = path.resolve(SRC, f)
  if (cache[f]) return cache[f].exports
  const m = cache[f] = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText
  new Function('module', 'exports', 'require', code)(m, m.exports, n => n.startsWith('.') ? load(path.resolve(path.dirname(f), n + '.ts')) : require(n))
  return m.exports
}
const { reportPdf } = load('parcel-report/src/runtime/report-pdf.ts')
const { parcelStats, DEFAULT_STATS_FIELDS } = load('parcel-report/src/runtime/stats.ts')
const config = require('../widgets-src/parcel-report/config.json')
const LAYER = 'https://gis.kalcounty.com/server/rest/services/Hosted/Parcels_2026/FeatureServer/0/query'

async function main () {
  const [x, y, feet] = process.argv.slice(2).map(Number)
  const q = new URLSearchParams({ where: '1=1', geometry: `${x || -85.5899},${y || 42.2003}`, geometryType: 'esriGeometryPoint', inSR: '4326', distance: String(feet || 2500), units: 'esriSRUnit_Foot', outFields: '*', returnGeometry: 'false', orderByFields: 'pelnumber', f: 'json' })
  const res = await (await fetch(`${LAYER}?${q}`)).json()
  if (res.error) throw new Error(res.error.message)
  const parcels = res.features.map(f => f.attributes)
  const stats = parcelStats(parcels, DEFAULT_STATS_FIELDS, config.addressFields, config.siteDefaultState, config.taxYear)
  const doc = reportPdf(parcels, config.fields.filter(f => f.extra === false), config, null, null, false, null, '', stats)
  const out = path.join(__dirname, 'out', 'stats-preview.pdf')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, Buffer.from(doc.output('arraybuffer')))
  console.log(`${parcels.length} parcels, ${doc.getNumberOfPages()} pages -> ${out}`)
  console.log('groups', stats.groups.map(g => `${g.label} ${g.improved}/${g.vacant}`).join(', '), '| exempt', stats.exempt.n, '| PRE levels', stats.pre.length, '| homes', stats.housing.n, stats.housing.owners)
}
main().catch(e => { console.log('FAILED', e.stack); process.exitCode = 1 })

