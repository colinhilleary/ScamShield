import { parentPort, workerData } from 'node:worker_threads';
import { PDFParse } from 'pdf-parse';

import { MAX_DOCUMENT_CHARACTERS, MAX_PDF_PAGES } from '../../../shared/datasetLimits.js';

const parser = new PDFParse({ data: new Uint8Array(workerData), isEvalSupported: false,
  useSystemFonts: true, verbosity: 0 });
let result;
try {
  const info = await parser.getInfo();
  if (info.total > MAX_PDF_PAGES) {
    result = { status: 413, error: `PDFs must have ${MAX_PDF_PAGES} pages or fewer.` };
  } else {
    const parts = [];
    let length = 0;
    for (let first = 1; first <= info.total; first += 10) {
      const partial = Array.from({ length: Math.min(10, info.total - first + 1) }, (_, i) => first + i);
      const page = await parser.getText({ partial, pageJoiner: '' });
      const text = page.text.replaceAll('\0', '').trim();
      length += text.length + (parts.length ? 2 : 0);
      if (length > MAX_DOCUMENT_CHARACTERS) {
        result = { status: 413, error: 'This PDF contains too much text. Split it into smaller files.' };
        break;
      }
      parts.push(text);
    }
    if (!result) {
      const content = parts.join('\n\n').trim();
      result = content ? { content, pages: info.total }
        : { status: 422, error: 'No readable text was found. Scanned PDFs need OCR before import.' };
    }
  }
} catch (error) {
  result = { status: 422, error: error.name === 'PasswordException'
    ? 'Upload an unlocked PDF without a password.' : 'The PDF could not be read. Try exporting it again.' };
} finally {
  await parser.destroy();
}
parentPort.postMessage(result);
