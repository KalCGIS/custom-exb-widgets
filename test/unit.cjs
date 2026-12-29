const fs = require('fs'), path = require('path'), assert = require('assert'), ts = require('typescript')
const SRC = path.join(__dirname, '../widgets-src'), cache = {}
const load = f => {
  f = path.resolve(SRC, f)
  if (cache[f]) return cache[f].exports
  const m = cache[f] = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText
  new Function('module', 'exports', 'require', code)(m, m.exports, n => n.startsWith('.') ? load(path.resolve(path.dirname(f), n + '.ts')) : require(n))
  return m.exports
}
const { formatZip } = load('shared/addresses.ts')
const { recipients, samePlace, toMailings, toCsv } = load('public-notification/src/runtime/mailings.ts')
const { LABEL_FORMATS, fit, textWidth, labelPdf } = load('public-notification/src/runtime/label-pdf.ts')
const { reportPdf, legendBox, show, valueLines, yearLabel } = load('parcel-report/src/runtime/report-pdf.ts')
const config = require('../widgets-src/public-notification/config.json'), report = require('../widgets-src/parcel-report/config.json')
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true })

for (const [given, want] of [[49080, '49080'], [1234, '01234'], ['6810', '06810'], ['49080-1234', '49080-1234'], ['490801234', '49080-1234'], ['49080-', '49080'], [null, ''], [0, ''], ['M5V 2T6', 'M5V 2T6']]) {
  assert.equal(formatZip(given), want)
}

// ---- labels ----
const parcel = { pelnumber: '1', onername1: 'DOE JANE', oercareof: null, otaddress: '1 ELM ST', ownercity: 'CHICAGO', onerstate: 'IL', orzipcode: '60601', pcombined: '2 OAK ST', presscity: 'PORTAGE', pessstate: null, pdresszip: 49002 }
const lines = (p, who) => toMailings(recipients(p, config, who), true).map(m => m.lines)
const OWNER = ['DOE JANE', '1 ELM ST', 'CHICAGO, IL 60601'], RESIDENT = ['Current Resident', '2 OAK ST', 'PORTAGE, MI 49002']
assert.deepEqual(lines(parcel, 'owner'), [OWNER])
assert.deepEqual(lines(parcel, 'property'), [['DOE JANE', '2 OAK ST', 'PORTAGE, MI 49002']])
assert.deepEqual(lines(parcel, 'resident'), [RESIDENT])
assert.deepEqual(lines(parcel, 'both'), [OWNER, RESIDENT])
assert.deepEqual(lines({ ...parcel, oercareof: 'C/O BANK' }, 'owner')[0][1], 'C/O BANK')
const home = { ...parcel, otaddress: '5113 EAST DE AVENUE', ownercity: 'PORTAGE', onerstate: 'MI', orzipcode: '49002', pcombined: '5113 E DE AVE' }
assert.equal(lines(home, 'both').length, 1)
assert.equal(lines({ ...home, ownercity: 'PLAINWELL', orzipcode: '49080' }, 'both').length, 2)
assert.equal(samePlace({ address: '', zip: '', city: '' }, { address: '', zip: '', city: '' }), false)
const vacant = toMailings(recipients({ ...parcel, pcombined: 'E DE AVE' }, config, 'both'), true)
assert.deepEqual(vacant.map(m => m.status), ['ok', 'none'])

const same = [parcel, { ...parcel, pelnumber: '2' }, { ...parcel, pelnumber: '3', otaddress: null }, { ...parcel, pelnumber: '4', otaddress: ' ' }, { ...parcel, pelnumber: '5', orzipcode: null }]
const owners = same.flatMap(p => recipients(p, config, 'owner'))
assert.deepEqual(toMailings(owners, true).map(m => [m.parcels.join(), m.status]), [['1,2', 'ok'], ['3', 'none'], ['4', 'none'], ['5', 'incomplete']])
assert.equal(toMailings(owners, false).length, 5)
assert.match(toCsv(toMailings(recipients({ ...parcel, onername1: 'DOE, "J"' }, config, 'owner'), true)), /"DOE, ""J""",,1 ELM ST,CHICAGO,IL,60601,1,OK/)

const long = ['KALAMAZOO COUNTY HISTORICAL PRESERVATION & COMMUNITY LAND TRUST (TRUSTEE)', 'C/O PROPERTY MANAGEMENT DEPARTMENT', '12345 W SOUTH WESTNEDGE AVE APT 1234', 'KALAMAZOO, MI 49008-1234']
for (const f of LABEL_FORMATS) {
  assert.ok(f.left + f.across * f.width + (f.across - 1) * f.gapX <= 8.5, f.id); assert.ok(f.top + f.down * f.height <= 11, f.id)
  const w = f.width * 72 - 14.4, h = f.height * 72 - 7.2, r = fit(long, w, h, f.fontSize)
  assert.ok(r.lines.every(l => textWidth(l, r.size) <= w + 0.01) && r.lines.length * r.size * 1.15 <= h + 0.01, f.id)
  assert.equal(r.lines.join(' '), long.join(' '))
}
const f60 = LABEL_FORMATS[0], text = b => Buffer.from(b).toString('latin1')
const where = pdf => /1 0 0 1 ([\d.]+) ([\d.]+) Tm \(DOE/.exec(pdf).slice(1).map(Number)
const at1 = where(text(labelPdf([OWNER], f60))), at5 = where(text(labelPdf([OWNER], f60, 5)))
assert.ok(Math.abs(at5[0] - at1[0] - 2.75 * 72) < 0.1 && Math.abs(at1[1] - at5[1] - 72) < 0.1, 'label 5 is one across, one down')
assert.match(text(labelPdf([OWNER, OWNER], f60, 30)), /\/Count 2 /)

// ---- report ----
assert.equal(show(117500, 'money'), '$117,500'); assert.equal(show(0, 'money'), '$0'); assert.equal(show(null, 'money'), 'N/A')
assert.equal(show(2.92328, 'acres'), '2.92'); assert.equal(show(100, 'percent'), '100%'); assert.equal(show('0123', 'text'), '0123')
assert.equal(yearLabel('{year} SEV / {prior}', 2026), '2026 SEV / 2025')
assert.deepEqual(valueLines(parcel, { format: 'owner-address' }, report), OWNER.slice(1))
assert.deepEqual(valueLines(parcel, { format: 'property-address' }, report), RESIDENT.slice(1))
assert.deepEqual(valueLines({}, { format: 'property-address' }, report), ['N/A'])

// 60 parcels, one without a value: the summary must run onto a second page and still add up.
const many = Array.from({ length: 60 }, (_, i) => ({ ...parcel, pelnumber: `03-19-301-${String(i).padStart(3, '0')}`, onername1: i % 7 ? 'DOE JANE' : long[0], acres: 1.5, sar1_mbor: i ? 1000 : null, tax: 500, legaldesc: 'LOT 1 '.repeat(i === 3 ? 900 : 5) }))
const jpg = { data: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', feetPerInch: 200 }
const pdf = reportPdf(many, report.fields, report, jpg, null, true)
const out = Buffer.from(pdf.output('arraybuffer')); fs.writeFileSync(path.join(__dirname, 'out/unit-report.pdf'), out)
const raw = out.toString('latin1')
assert.ok(raw.includes('($59,000)') && raw.includes('($30,000)') && raw.includes('(90)'), 'totals')
assert.ok(raw.includes('1 parcel has at least one value marked N/A'))
assert.equal((raw.match(/\(Parcel Number\)/g) ?? []).length > 61, true, 'summary header repeats')
assert.ok(!Buffer.from(reportPdf(many.slice(0, 1), report.fields, report, jpg, null, true).output('arraybuffer')).toString('latin1').includes('(Total)'), 'no summary for one parcel')

// ---- legend ----
const png = { data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', width: 20, height: 20 }
const legend = [
  { title: 'Your selection', entries: [{ label: '', swatch: png }] },
  { title: 'Street Centerlines', entries: ['Highway', 'Primary Road', 'Local Road'].map(label => ({ label, swatch: png })) },
  { title: 'Parcels 2026', entries: [{ label: '', swatch: png }] },
  { title: '2025 Imagery', entries: [] }
]
const withLegend = Buffer.from(reportPdf(many.slice(0, 1), report.fields, report, jpg, null, false, legend).output('arraybuffer')).toString('latin1')
fs.writeFileSync(path.join(__dirname, 'out/unit-legend.pdf'), withLegend, 'latin1')
for (const t of ['(Legend)', '(Street Centerlines)', '(Local Road)', '(2025 Imagery)', '(Your selection)']) assert.ok(withLegend.includes(t), t)
assert.ok(!withLegend.includes('more not shown'))
// Far too many categories for the space: some are left out, and the report says how many.
const huge = [{ title: 'Soils', entries: Array.from({ length: 300 }, (_, i) => ({ label: `Soil type ${i} with a fairly long description`, swatch: png })) }]
const doc = new (require('jspdf').jsPDF)({ unit: 'in', format: 'letter' })
const h = legendBox(doc, huge, 6, 3)
assert.ok(h <= 3.001, 'legend fits the space: ' + h)
assert.match(Buffer.from(doc.output('arraybuffer')).toString('latin1'), /\(\d+ more not shown\)/)

// ---- parcel labels on the report map ----
const { labelText } = load('parcel-report/src/config.ts')
const lp = { pelnumber: ' 03-19-301-050 ', pcombined: '5113 E DE AVE' }
assert.equal(labelText(lp, report), '03-19-301-050')
assert.equal(labelText(lp, { ...report, labelContent: undefined }), '03-19-301-050')
assert.equal(labelText(lp, { ...report, labelContent: 'address' }), '5113 E DE AVE')
assert.equal(labelText(lp, { ...report, labelContent: 'both' }), '03-19-301-050\n5113 E DE AVE')
assert.equal(labelText({ pelnumber: '1', pcombined: null }, { ...report, labelContent: 'both' }), '1')

// ---- property report (map-less app) ----
const property = require('../widgets-src/property-report/config.json')
assert.ok(!property.fields.some(f => /^(l_side|r_side)$/i.test(f.name)), 'formatting fields are not printed')
assert.ok(property.fields.every(f => !f.extra), 'everything prints by default')
// Date-only values (midnight UTC) keep their day in any time zone.
assert.equal(show(Date.UTC(2026, 4, 4), 'date'), '5/4/2026')
const roll = { ...parcel, pelnumber: '01-00-900-24', prtyclasstext: '003 - Reference Personal', govunit: 'ALAMO TWP', acres: 0, schdistext: '03020 OTSEGO PUBLIC SCHOOLS',
  sar1_mbor: 92400, mbor2023: 74900, tax: 55882, tax2023: 54413, p_percent: 100, edit_date: Date.UTC(2026, 4, 4), legaldesc: 'PERSONAL PROPERTY', l_side: 'LEFT', r_side: 'RIGHT' }
const noMap = Buffer.from(reportPdf([roll], property.fields, property, null, null).output('arraybuffer')).toString('latin1')
fs.writeFileSync(path.join(__dirname, 'out/unit-property-nomap.pdf'), noMap, 'latin1')
for (const t of ['(Property Report)', '(2026 SEV)', '(2025 SEV)', '(2026 Taxable)', '(2025 Taxable)', '(2026 PRE)', '($92,400)', '($54,413)', '(100%)', '(5/4/2026)', '(PERSONAL PROPERTY)', '(Mailing Address)']) {
  assert.ok(noMap.includes(t), 'no-map report has ' + t)
}
assert.ok(!noMap.includes('/Subtype /Image'), 'no map picture') ; assert.ok(!noMap.includes('(LEFT)') && !noMap.includes('(RIGHT)'))
const withMap = Buffer.from(reportPdf([roll], property.fields, property, jpg, null, false, legend).output('arraybuffer')).toString('latin1')
fs.writeFileSync(path.join(__dirname, 'out/unit-property-map.pdf'), withMap, 'latin1')
assert.ok(withMap.includes('/Subtype /Image') && withMap.includes('(Legend)'), 'map report has the picture and legend')

// ---- area around the parcel ----
const { paddingFor, DEFAULT_PADDING } = load('property-report/src/config.ts')
const { shapeAcres } = load('property-report/src/runtime/area.ts')
assert.equal(paddingFor(0.25), 100); assert.equal(paddingFor(2), 100); assert.equal(paddingFor(40), 25); assert.equal(paddingFor(500), 25)
assert.ok(Math.abs(paddingFor(Math.sqrt(2 * 40)) - 62.5) < 1e-9, 'halfway (by doublings) between the sizes')
assert.ok(paddingFor(5) > paddingFor(10) && paddingFor(10) > paddingFor(20), 'less area around bigger parcels')
assert.equal(paddingFor(3, { ...DEFAULT_PADDING, smallAcres: 5 }), 100)
// A 208.71 ft square is one acre: in State Plane feet, and the same square in Web Mercator at Kalamazoo's latitude.
const sq = s => [[0, 0], [0, s], [s, s], [s, 0], [0, 0]]
assert.ok(Math.abs(shapeAcres([{ rings: [sq(208.71)], spatialReference: { metersPerUnit: 0.3048 }, extent: { center: { y: 0 } } }]) - 1) < 0.001)
const lat = 42.25 * Math.PI / 180, y = 6378137 * Math.log(Math.tan(Math.PI / 4 + lat / 2)), side = 63.6149 / Math.cos(lat)
assert.ok(Math.abs(shapeAcres([{ rings: [sq(side)], spatialReference: { isWebMercator: true }, extent: { center: { y } } }]) - 1) < 0.001)

// ---- search area legend label and logo trimming ----
const { distanceText } = load('shared/units.ts')
assert.equal(distanceText(200, 'feet'), '200 Feet'); assert.equal(distanceText(1.5, 'miles'), '1.5 Miles')
assert.equal(distanceText(50, 'meters'), '50 Meters'); assert.equal(distanceText(1, 'miles'), '1 Mile')
assert.equal(distanceText(1, 'feet'), '1 Foot'); assert.equal(distanceText(1320, 'feet'), '1,320 Feet'); assert.equal(distanceText(0.25, 'kilometers'), '0.25 Kilometers')
const { inkBox } = load('shared/ink.ts')
const img = (w, h, ink) => { const data = new Uint8ClampedArray(w * h * 4).fill(255); for (const [x, y] of ink) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3); return { data, width: w, height: h } }
assert.deepEqual(inkBox(img(10, 6, [[2, 1], [7, 4]])), { x: 2, y: 1, w: 6, h: 4 })
assert.deepEqual(inkBox(img(4, 3, [])), { x: 0, y: 0, w: 4, h: 3 })

// ---- advanced parcel statistics ----
const { classOf, ownerType, summarize, parcelStats, DEFAULT_STATS_FIELDS } = load('parcel-report/src/runtime/stats.ts')
assert.deepEqual([classOf(401).group, classOf(402).vacant, classOf('202').label, classOf(null).group, classOf(6).group], ['RES', true, 'Commercial', 'OTHER', 'OTHER'])
assert.equal(classOf(407).vacant, false, 'condominiums count as improved')
for (const [name, want] of [['SMITH JOHN & MARY', 'Individual'], ['PCC PLAZA, LLC', 'Business'], ['DOE JANE TRUST', 'Trust'], ['CITY OF PORTAGE', 'Government'], ['PORTAGE PUBLIC SCHOOLS', 'Government'],
  ['FIRST BAPTIST CHURCH', 'Nonprofit or religious'], ['SOUTHWEST MI LAND CONSERVANCY', 'Nonprofit or religious'], ['CHARTER TOWNSHIP OF OSHTEMO', 'Government'], ['BEX FARMS, INC', 'Business']]) assert.equal(ownerType(name), want, name)
const sm = summarize([1, 2, 3, 4, 100])
assert.deepEqual([sm.n, sm.median, sm.mean, sm.min, sm.max], [5, 3, 22, 1, 100]); assert.ok(Math.abs(sm.sd - 43.6) < 0.1)
assert.equal(summarize([NaN]), null)
const P = (o) => ({ pelnumber: 'x', onername1: 'DOE JANE', otaddress: '1 ELM ST', ownercity: 'PORTAGE', onerstate: 'MI', orzipcode: '49002', pcombined: '1 ELM ST', presscity: 'PORTAGE', pdresszip: 49002, prtyclass: 401, p_percent: 100, sar1_mbor: 100000, prv_mbor: 90000, tax: 60000, prv_tax: 58000, acres: 0.3, govunit: 'PORTAGE CITY', schdistext: 'PORTAGE', ...o })
const sample = [P({}), P({ onername1: 'RENTALS LLC', otaddress: '9 OAK', onerstate: 'OH', p_percent: 0 }), P({ prtyclass: 402, p_percent: 0, sar1_mbor: 20000, prv_mbor: 0, tax: 8000, prv_tax: 0, acres: 2 }),
  P({ prtyclass: 201, onername1: 'CITY OF PORTAGE', sar1_mbor: 0, prv_mbor: 0, tax: 0, prv_tax: 0, p_percent: 0, acres: 5 }), P({ prtyclass: null, onername1: 'GAP PARCEL - OWNER UNKNOWN', sar1_mbor: null, tax: null, p_percent: null, acres: 0 })]
const st = parcelStats(sample, DEFAULT_STATS_FIELDS, report.addressFields, 'MI', 2026)
assert.equal(st.n, 5); assert.equal(st.exempt.n, 1); assert.equal(st.exempt.byOwner.Government, 1); assert.equal(st.unclassified, 1)
assert.deepEqual(st.groups.map(g => [g.group, g.improved, g.vacant]), [['RES', 2, 1], ['COMM', 1, 0]])
assert.deepEqual(st.pre, [{ level: 0, n: 3 }, { level: 100, n: 1 }]); assert.equal(st.preMissing, 1)
assert.deepEqual([st.housing.n, st.housing.sameAddress, st.housing.outOfState, st.housing.owners.Business, st.housing.fullPre], [2, 1, 1, 1, 1])
const resImproved = st.valueTables.find(t => t.group === 'RES' && t.kind === 'Improved')
assert.equal(resImproved.rows.find(r => r.label === 'SEV change (%)').s.median, 100 / 9 * 1, 'SEV +11.1%')
assert.equal(st.valueTables.find(t => t.group === 'COMM').rows.find(r => r.label === 'SEV 2026').s, null, 'exempt parcels left out of values')
assert.equal(st.valueTables.find(t => t.group === 'RES' && t.kind === 'Vacant').rows.find(r => r.label === 'SEV change (%)').s, null, 'no % change from 0')
assert.equal(st.taxableChangeN, 2); assert.deepEqual(st.topOwners.map(o => o.name), ['DOE JANE'])
const statsDoc = reportPdf(sample, report.fields, report, null, null, false, null, '', st).output()
for (const t of ['(Parcel Statistics)', '(Parcels by property class)', '(Tax-exempt parcels)', '(Principal residence exemption \\(PRE\\))', '(Summary statistics by class)', '(About these statistics)']) assert.ok(statsDoc.includes(t), 'stats pages have ' + t)
assert.ok(!reportPdf(sample, report.fields, report, null, null).output().includes('(Parcel Statistics)'), 'no stats pages unless asked')
console.log('unit tests passed')
