import {existsSync} from 'fs';
import {join} from 'path';
import PDFDocument from 'pdfkit';
import {IReportCity, IReportDocument} from './report-document';

/**
 * The PDF renderer (#199, FR-030).
 *
 * It lays out the document model and decides nothing about content: every string it prints was
 * produced by `report-document.ts` from the CSV's labels and the shared `@booking/reporting`
 * helpers. That split is what lets the content be tested without parsing a PDF, and it is why
 * this file has no vocabulary of its own beyond the page furniture ("Strona N z M").
 *
 * PDFKit is the choice recorded in `research.md`: pure JavaScript with no native dependency, so
 * it runs in the `node:24-slim` runtime image, and it can embed a TrueType font. The embedded
 * font is not optional — PDFKit's built-in fonts are WinAnsi-encoded, which has no `ą`, `ę`,
 * `ł`, `ń`, `ó`, `ś`, `ź` or `ż`, so a Polish report rendered with them would print `Zako?czona`.
 */

/**
 * The bundled font. `Inter` is the UI's own typeface (SIL Open Font License, licence text
 * alongside it) subsetted to Latin, Latin-1 and Latin Extended-A — the ranges a Polish report
 * prints — and instanced at weight 400, because PDFKit cannot embed a variable font.
 */
const FONT = 'ReportBody';

/**
 * The paths the font can be at, in the order they are tried: the webpack bundle copies
 * `apps/server/src/assets` to `dist/apps/server/assets`, so a running server resolves the first
 * candidate from its own directory, while `ts-jest` runs the source tree and needs the third or
 * fourth. A wrong guess is a `500` at report time, so the error names every path tried.
 */
const FONT_CANDIDATES = [
  join(__dirname, 'assets/fonts/Inter-Regular.ttf'),
  join(__dirname, '../../../assets/fonts/Inter-Regular.ttf'),
  join(process.cwd(), 'dist/apps/server/assets/fonts/Inter-Regular.ttf'),
  join(process.cwd(), 'apps/server/src/assets/fonts/Inter-Regular.ttf'),
];

const fontPath = (candidates: readonly string[] = FONT_CANDIDATES): string => {
  const found = candidates.find((candidate) => existsSync(candidate));
  if (found === undefined) {
    throw new Error(`The report font is missing; looked in: ${candidates.join(', ')}`);
  }
  return found;
};

/** The report palette. The PDF cannot read the CSS tokens, so the values are repeated here. */
const COLORS = {
  heading: '#032d42',
  body: '#1b1b1b',
  muted: '#5c5c5c',
};

const PAGE_MARGIN = 48;
/** Space kept free at the foot of every page for the page-number line. */
const FOOTER_RESERVE = 56;

/** Starts a page when `needed` points would run into the footer. */
const ensureSpace = (doc: PDFKit.PDFDocument, needed: number): void => {
  if (doc.y + needed > doc.page.height - FOOTER_RESERVE) {
    doc.addPage();
  }
};

const drawHeader = (doc: PDFKit.PDFDocument, document: IReportDocument): void => {
  doc.fontSize(20).fillColor(COLORS.heading).text(document.title);
  doc.fontSize(10).fillColor(COLORS.muted).text(`Okres: ${document.period}`);
  doc.moveDown(0.8);
};

const drawClient = (doc: PDFKit.PDFDocument, document: IReportDocument): void => {
  doc.fontSize(9).fillColor(COLORS.body);
  for (const row of document.client) {
    doc.text(`${row.label}: ${row.value}`);
  }
  doc.moveDown(0.8);
};

const drawCity = (doc: PDFKit.PDFDocument, city: IReportCity): void => {
  ensureSpace(doc, 80);
  doc.moveDown(0.4);
  doc.fontSize(13).fillColor(COLORS.heading).text(city.label);
  doc.fontSize(9).fillColor(COLORS.muted).text(city.total);
  doc.moveDown(0.3);

  for (const entry of city.entries) {
    ensureSpace(doc, 60);
    doc.fontSize(9).fillColor(COLORS.body);
    for (const line of entry.lines) {
      doc.text(line);
    }
    for (const slot of entry.slots) {
      doc.fillColor(COLORS.muted).text(`• ${slot.line}`, {indent: 8});
    }
    doc.moveDown(0.5);
  }
};

/**
 * The page-number line, drawn after the content because the total is only known then. The bottom
 * margin is zeroed while it is written: PDFKit adds a page when text would cross the bottom
 * margin, and the footer deliberately sits inside it.
 */
const drawFooters = (doc: PDFKit.PDFDocument): void => {
  const range = doc.bufferedPageRange();
  const bottom = doc.page.height - PAGE_MARGIN;

  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const margin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(`Strona ${index + 1} z ${range.count}`, PAGE_MARGIN, bottom, {
        width: doc.page.width - PAGE_MARGIN * 2,
        align: 'right',
        lineBreak: false,
      });
    doc.page.margins.bottom = margin;
  }
};

/**
 * The rendered report, as bytes.
 *
 * `Uint8Array<ArrayBuffer>` rather than `Buffer` on purpose: it is what `StreamableFile` accepts
 * and what a `Buffer` is at runtime, and these `@types/node` typings make the two nominally
 * incompatible (`Buffer.slice()` is declared to return `Buffer`, so the structural check on the
 * `buffer` property fails). Copying the chunks once into an exactly-sized array keeps the type
 * honest instead of casting it away.
 */
const renderReportPdf = (
  document: IReportDocument,
  fontCandidates: readonly string[] = FONT_CANDIDATES
): Promise<Uint8Array<ArrayBuffer>> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: PAGE_MARGIN,
      bufferPages: true,
      info: {Title: document.title, Creator: 'Book Space', Producer: 'Book Space'},
    });
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(new Uint8Array(chunk)));
    doc.on('end', () => {
      const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      resolve(bytes);
    });
    doc.on('error', reject);

    try {
      doc.registerFont(FONT, fontPath(fontCandidates));
    } catch (error) {
      // Registering is the only step that can fail for a reason other than the document, and a
      // rejected promise here is what turns a missing asset into a `500` instead of a hang.
      reject(error);
      return;
    }
    doc.font(FONT).fillColor(COLORS.body);

    drawHeader(doc, document);
    drawClient(doc, document);
    if (document.cities.length === 0) {
      doc.fontSize(10).fillColor(COLORS.muted).text('Brak rezerwacji w wybranym okresie.');
    }
    for (const city of document.cities) {
      drawCity(doc, city);
    }
    drawFooters(doc);
    doc.end();
  });

export {renderReportPdf, fontPath};
