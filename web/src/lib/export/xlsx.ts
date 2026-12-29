import type { Locale } from '../format';
import type { Report } from './report';

// A small .xlsx writer: styled sheets in an uncompressed zip. Enough for the ledger table,
// and it saves shipping a spreadsheet library to every phone.

const enc = new TextEncoder();

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(data: Uint8Array) {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: [name: string, text: string][]): Uint8Array<ArrayBuffer> {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name);
    const data = enc.encode(text);
    // Fields shared by both headers: version, UTF-8 flag, stored, time, date (1980-01-01), crc, sizes, name length.
    const shared = new DataView(new ArrayBuffer(26));
    shared.setUint16(0, 20, true);
    shared.setUint16(2, 0x0800, true);
    shared.setUint16(8, 0x21, true);
    shared.setUint32(10, crc32(data), true);
    shared.setUint32(14, data.length, true);
    shared.setUint32(18, data.length, true);
    shared.setUint16(22, n.length, true);
    const common = new Uint8Array(shared.buffer);
    const at = new DataView(new ArrayBuffer(4));
    at.setUint32(0, offset, true);
    local.push(Uint8Array.of(0x50, 0x4b, 3, 4), common, n, data);
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), common, new Uint8Array(10), new Uint8Array(at.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return concat([...local, ...central, new Uint8Array(end.buffer)]);
}

export function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const esc = (s: string) =>
  s
    // Characters XML 1.0 does not allow would make Excel refuse the file.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** ISO date → Excel's day number. */
export const excelDate = (iso: string) => Date.parse(iso) / 86_400_000 + 25_569;

// Indexes into cellXfs below.
const S = { text: 0, title: 1, muted: 2, head: 3, headRight: 4, date: 5, money: 6, total: 7, totalMoney: 8, wrap: 9, section: 10 };

function styles(locale: Locale) {
  // 0x07 = Thai Buddhist calendar, so Excel shows พ.ศ. while the cell stays a real date.
  const date = { th: '[$-107041E]d mmm yyyy;@', en: 'd mmm yyyy;@', ja: 'yyyy"年"m"月"d"日";@' }[locale];
  const xf = (font: number, fill: number, border: number, fmt = 0, align = '') =>
    `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`;
  const font = (more: string, size = 11) => `<font>${more.includes('<b/>') ? '<b/>' : ''}<sz val="${size}"/>${more.replace('<b/>', '')}<name val="${locale === 'ja' ? 'Yu Gothic' : 'Tahoma'}"/><family val="2"/></font>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="${esc(date)}"/><numFmt numFmtId="165" formatCode="#,##0.00;[Red]\\-#,##0.00"/></numFmts><fonts count="5">${font('')}${font('<b/><color rgb="FFBE185D"/>', 15)}${font('<color rgb="FF765C69"/>')}${font('<b/>')}${font('<b/><color rgb="FFBE185D"/>', 12)}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFCD5E4"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDF0F5"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFF2DDE6"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">${[
    xf(0, 0, 0),
    xf(1, 0, 0),
    xf(2, 0, 0),
    xf(3, 2, 1),
    xf(3, 2, 1, 0, 'horizontal="right"'),
    xf(0, 0, 1, 164, 'horizontal="left" vertical="top"'),
    xf(0, 0, 1, 165, 'vertical="top"'),
    xf(3, 3, 1),
    xf(3, 3, 1, 165),
    xf(0, 0, 1, 0, 'vertical="top" wrapText="1"'),
    xf(4, 0, 0, 0, 'vertical="center"'),
  ].join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

export function reportToXlsx(r: Report): Uint8Array<ArrayBuffer> {
  const { labels: l } = r;
  const firstAmount = r.withNames ? 2 : 1;
  const col = (i: number) => String.fromCharCode(65 + i);
  const text = (c: number, row: number, v: string, s: number) => `<c r="${col(c)}${row}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  const num = (c: number, row: number, v: number, s: number, formula = '') => `<c r="${col(c)}${row}" s="${s}">${formula && `<f>${formula}</f>`}<v>${v}</v></c>`;
  const blank = (c: number, row: number, s: number) => `<c r="${col(c)}${row}" s="${s}"/>`;

  const HEAD = 4;
  const rows: string[] = [
    `<row r="1" ht="24" customHeight="1">${text(0, 1, l.title, S.title)}</row>`,
    `<row r="2">${text(0, 2, `${r.period} · ${l.count}`, S.muted)}</row>`,
    `<row r="${HEAD}">${text(0, HEAD, l.date, S.head)}${r.withNames ? text(1, HEAD, l.name, S.head) : ''}${r.amounts
      .map((a, i) => text(firstAmount + i, HEAD, `${l[a]} (${l.baht})`, S.headRight))
      .join('')}</row>`,
  ];
  const gap = r.withNames ? (n: number) => blank(1, n, S.total) : () => '';
  const [ca, cb] = [col(firstAmount), col(firstAmount + 1)];
  // One block for everything, or a block with its own totals for each month that has entries.
  const blocks = r.months?.filter((m) => m.rows.length) ?? [{ label: null, rows: r.rows, income: r.income, expense: r.expense }];
  /** Row of each block's totals, for the summary sheet to point at. */
  const totalRow = new Map<string | null, number>();
  let n = HEAD;
  for (const block of blocks) {
    if (block.label !== null) {
      n++;
      rows.push(`<row r="${n}" ht="20" customHeight="1">${text(0, n, block.label, S.section)}</row>`);
    }
    const first = n + 1;
    for (const x of block.rows) {
      n++;
      rows.push(
        `<row r="${n}">${num(0, n, excelDate(x.date), S.date)}${x.name === null ? '' : text(1, n, x.name, S.wrap)}${r.amounts
          .map((a, k) => {
            const v = x[a];
            return v === null ? blank(firstAmount + k, n, S.money) : num(firstAmount + k, n, v / 100, S.money);
          })
          .join('')}</row>`,
      );
    }
    const last = n;
    n++;
    totalRow.set(block.label, n);
    rows.push(
      `<row r="${n}">${text(0, n, l.total, S.total)}${gap(n)}${r.amounts
        .map((a, k) => num(firstAmount + k, n, block[a] / 100, S.totalMoney, block.rows.length ? `SUM(${col(firstAmount + k)}${first}:${col(firstAmount + k)}${last})` : ''))
        .join('')}</row>`,
    );
    if (r.amounts.length === 2) {
      n++;
      rows.push(
        `<row r="${n}">${text(0, n, l.balance, S.total)}${gap(n)}${blank(firstAmount, n, S.total)}${num(firstAmount + 1, n, (block.income - block.expense) / 100, S.totalMoney, `${ca}${n - 1}-${cb}${n - 1}`)}</row>`,
      );
    }
    if (block.label !== null) n++; // a blank row before the next month
  }

  const sheetXml = (body: string[], widths: number[], filter = '') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${HEAD}" topLeftCell="A${HEAD + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('')}</cols><sheetData>${body.join('')}</sheetData>${filter && `<autoFilter ref="${filter}"/>`}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" fitToHeight="0"/></worksheet>`;

  const sheetName = (s: string) => s.replace(/[\\/?*[\]:']/g, ' ').slice(0, 31);
  const widths = [18, ...(r.withNames ? [44] : []), ...r.amounts.map(() => 20)];
  // Sorting or filtering would tear month blocks apart, so only the single table gets a filter.
  const filter = !r.months && r.rows.length ? `A${HEAD}:${col(widths.length - 1)}${HEAD + r.rows.length}` : '';
  const sheets: [string, string][] = r.summaryOnly ? [] : [[sheetName(l.title), sheetXml(rows, widths, filter)]];

  if (r.months || r.summaryOnly) {
    const spans = r.months ?? [{ label: r.period, income: r.income, expense: r.expense }];
    const both = r.amounts.length === 2;
    const body = [
      rows[0],
      `<row r="2">${text(0, 2, r.months ? `${l.monthly} · ${r.period}` : `${r.period} · ${l.count}`, S.muted)}</row>`,
      `<row r="${HEAD}">${text(0, HEAD, r.months ? l.month : l.period, S.head)}${r.amounts.map((a, k) => text(1 + k, HEAD, `${l[a]} (${l.baht})`, S.headRight)).join('')}${both ? text(3, HEAD, `${l.balance} (${l.baht})`, S.headRight) : ''}</row>`,
      ...spans.map((m, i) => {
        const at = HEAD + 1 + i;
        // Points at the list's own totals when the list is in the file.
        const from = r.summaryOnly ? undefined : totalRow.get(m.label);
        const ref = (k: number) => (from ? `'${esc(sheets[0][0])}'!${col(firstAmount + k)}${from}` : '');
        return `<row r="${at}">${text(0, at, m.label, S.wrap)}${r.amounts.map((a, k) => num(1 + k, at, m[a] / 100, S.money, ref(k))).join('')}${both ? num(3, at, (m.income - m.expense) / 100, S.totalMoney, `B${at}-C${at}`) : ''}</row>`;
      }),
    ];
    sheets.push([sheetName(r.months ? l.monthly : l.title), sheetXml(body, [32, ...r.amounts.map(() => 20), ...(both ? [20] : [])])]);
  }

  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    [
      '[Content_Types].xml',
      `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/></Types>`,
    ],
    ['_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    [
      'xl/workbook.xml',
      `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${sheets.map(([name], i) => `<sheet name="${esc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', styles(r.locale)],
    ...sheets.map(([, xml], i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, xml]),
  ]);
}
