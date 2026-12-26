import { layoutReport } from './draw';
import { pagesToPdf, type JpegPage } from './pdf';
import type { Report } from './report';
import { reportToXlsx } from './xlsx';

export type ExportFormat = 'image' | 'xlsx' | 'pdf';

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas export failed'))), type, quality));

/** Builds the file(s) in the browser; nothing is uploaded. A very long list becomes several images. */
export async function makeFiles(r: Report, format: ExportFormat): Promise<{ name: string; blob: Blob }[]> {
  if (format === 'xlsx') {
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return [{ name: `${r.fileName}.xlsx`, blob: new Blob([reportToXlsx(r)], { type }) }];
  }
  await document.fonts.ready;
  const canvas = document.createElement('canvas'); // reused, so memory stays at one page
  const { pageCount, draw } = layoutReport(r, format === 'pdf' ? 'a4' : 'image');
  if (format === 'image') {
    const out: { name: string; blob: Blob }[] = [];
    for (let i = 0; i < pageCount; i++) {
      out.push({ name: `${r.fileName}${pageCount > 1 ? `-${i + 1}` : ''}.png`, blob: await toBlob(draw(i, 2, canvas), 'image/png') });
    }
    return out;
  }
  const pages: JpegPage[] = [];
  for (let i = 0; i < pageCount; i++) {
    draw(i, 2, canvas);
    const blob = await toBlob(canvas, 'image/jpeg', 0.92);
    pages.push({ data: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height });
  }
  return [{ name: `${r.fileName}.pdf`, blob: new Blob([pagesToPdf(pages, `${r.labels.title} · ${r.period}`)], { type: 'application/pdf' }) }];
}

export async function download(files: { name: string; blob: Blob }[]) {
  for (const [i, f] of files.entries()) {
    // Browsers drop downloads that start at the same instant.
    if (i) await new Promise((r) => setTimeout(r, 400));
    const url = URL.createObjectURL(f.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
