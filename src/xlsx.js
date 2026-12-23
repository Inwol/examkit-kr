// Small, strict XLSX subset for human-maintained import sheets.
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x])
const ensure = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  trimValues: false,
  parseTagValue: false,
  removeNSPrefix: true,
  processEntities: false,
})
const decode = (s) =>
  String(s ?? '').replace(
    /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi,
    (_, m) =>
      ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[m] ??
      String.fromCodePoint(parseInt(m.slice(m[1] === 'x' ? 2 : 1), m[1] === 'x' ? 16 : 10)),
  )
const xml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function text(x) {
  if (typeof x === 'object' && x !== null) return decode(x['#text'])
  return decode(x)
}
const rich = (x) =>
  x?.r
    ? list(x.r)
        .map((run) => text(run.t))
        .join('')
    : text(x?.t)
export function column(n) {
  return n >= 26
    ? column(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26))
    : String.fromCharCode(65 + n)
}
export function readSheet(bytes) {
  ensure(
    bytes instanceof Uint8Array && bytes.length <= 4 * 1024 * 1024 && bytes[0] === 80 && bytes[1] === 75,
    '4 MiB 이하의 XLSX 파일을 선택하세요.',
  )
  const names = new Set()
  let total = 0
  const files = unzipSync(bytes, {
    filter: (f) => {
      const k = f.name
      ensure(
        !names.has(k) && !k.includes('..') && !k.includes('\\') && names.size < 300,
        '압축 파일 구조가 올바르지 않습니다.',
      )
      names.add(k)
      ensure(
        !/vbaProject|externalLinks|embeddings|activeX|\.bin$/i.test(k),
        '외부 연결, 매크로 또는 첨부 개체는 허용되지 않습니다.',
      )
      total += f.originalSize
      ensure(total <= 16 * 1024 * 1024, '압축 해제 크기는 최대 16 MiB입니다.')
      return /^xl\/(workbook\.xml|_rels\/workbook.xml.rels|worksheets\/sheet\d+\.xml|sharedStrings\.xml)$/.test(
        k,
      )
    },
  })
  function read(k) {
    ensure(files[k], '필수 XLSX 구성요소가 없습니다.')
    const s = strFromU8(files[k])
    ensure(!/<!DOCTYPE|<!ENTITY/i.test(s) && XMLValidator.validate(s) === true, '잘못된 XML입니다.')
    return parser.parse(s)
  }
  const sheets = list(read('xl/workbook.xml').workbook?.sheets?.sheet)
  ensure(
    sheets.length === 1 && (!sheets[0]['@state'] || sheets[0]['@state'] === 'visible'),
    '시트가 한 개이고 보이는 파일을 사용하세요.',
  )
  const rel = list(read('xl/_rels/workbook.xml.rels').Relationships?.Relationship).find(
    (r) => r['@Id'] === sheets[0]['@id'],
  )
  const path = String(rel?.['@Target'] || '').replace(/^\/?xl\//, '')
  ensure(
    /^worksheets\/sheet\d+\.xml$/.test(path) && !rel?.['@TargetMode']?.match(/external/i),
    '시트 경로를 확인하세요.',
  )
  const sheet = read('xl/' + path).worksheet
  ensure(
    sheet && sheet.hyperlinks === undefined && sheet.mergeCells === undefined,
    '링크와 병합 셀을 제거하세요.',
  )
  const shared = files['xl/sharedStrings.xml'] ? list(read('xl/sharedStrings.xml').sst?.si).map(rich) : []
  const result = []
  let cells = 0,
    last = 0
  for (const row of list(sheet.sheetData?.row)) {
    const number = Number(row['@r'] || last + 1)
    ensure(
      Number.isInteger(number) && number > last && number <= 5001,
      '시트는 헤더 포함 5,001행까지 지원합니다.',
    )
    last = number
    const values = []
    for (const c of list(row.c)) {
      const ref = c['@r'] || column(values.length) + number
      const parts = /^([A-Z]{1,2})([0-9]+)$/.exec(ref)
      ensure(parts && +parts[2] === number, '잘못된 셀 주소입니다.')
      const index = [...parts[1]].reduce((n, a) => 26 * n + a.charCodeAt(0) - 64, 0) - 1
      ensure(
        index < 64 && values[index] === undefined && ++cells <= 100000,
        '열 또는 셀 개수 한도를 확인하세요.',
      )
      ensure(c.f === undefined && c['@t'] !== 'e', ref + ' 셀의 수식 또는 오류를 일반 값으로 바꾸세요.')
      const v = c['@t'] === 'inlineStr' ? rich(c.is) : c['@t'] === 's' ? shared[Number(c.v)] : text(c.v)
      ensure(typeof v === 'string' && v.length <= 4000, ref + ' 셀을 확인하세요.')
      values[index] = v
    }
    if (values.some((s) => s.trim())) result.push({ row: number, values: Array.from(values, (v) => v ?? '') })
  }
  ensure(result.length > 0 && result[0].row === 1, '첫 행에 열 제목이 필요합니다.')
  return result
}
export function workbook(rows) {
  const ns = 'http://schemas.openxmlformats.org/',
    x = ns + 'spreadsheetml/2006/main',
    r = ns + 'officeDocument/2006/relationships'
  const rel = (name, path) =>
    '<Relationships xmlns="' +
    ns +
    'package/2006/relationships"><Relationship Id="rId1" Type="' +
    r +
    '/' +
    name +
    '" Target="' +
    path +
    '"/></Relationships>'
  const data = rows
    .map(
      (row, i) =>
        '<row r="' +
        (i + 1) +
        '">' +
        row
          .map(
            (v, j) =>
              '<c r="' +
              column(j) +
              (i + 1) +
              '" t="inlineStr"><is><t xml:space="preserve">' +
              xml(v ?? '') +
              '</t></is></c>',
          )
          .join('') +
        '</row>',
    )
    .join('')
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="' +
        ns +
        'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(rel('officeDocument', 'xl/workbook.xml')),
    'xl/workbook.xml': strToU8(
      '<workbook xmlns="' +
        x +
        '" xmlns:r="' +
        r +
        '"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(rel('worksheet', 'worksheets/sheet1.xml')),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet xmlns="' + x + '"><sheetData>' + data + '</sheetData></worksheet>',
    ),
  })
}
