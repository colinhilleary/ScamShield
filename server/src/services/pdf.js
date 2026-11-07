import { Worker } from 'node:worker_threads';

import { DatasetError } from './dataset.js';
import { MAX_PDF_UPLOAD_BYTES } from '../../../shared/datasetLimits.js';

/** Extract locally in bounded workers so PDF parsing does not block HTTP requests. */
export function createPdfExtractor({ timeoutMs = 30_000, maxConcurrent = 2 } = {}) {
  let active = 0;
  return async (buffer) => {
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new DatasetError(400, 'Choose a PDF file.');
    if (buffer.length > MAX_PDF_UPLOAD_BYTES) throw new DatasetError(413, 'PDF files must be 10 MB or smaller.');
    if (!buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new DatasetError(415, 'This file is not a PDF.');
    if (active >= maxConcurrent) throw new DatasetError(503, 'Other PDFs are processing. Please try again shortly.');
    active++;
    let worker;
    let timeout;
    try {
      const result = await new Promise((resolve, reject) => {
        worker = new Worker(new URL('../workers/pdf.js', import.meta.url), {
          workerData: buffer, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 256 },
        });
        timeout = setTimeout(() => reject(new DatasetError(504, 'PDF processing timed out. Try a smaller file.')), timeoutMs);
        worker.once('message', resolve);
        worker.once('error', () => reject(new DatasetError(422, 'The PDF could not be processed. Try exporting it again.')));
        worker.once('exit', () => reject(new DatasetError(422, 'PDF processing stopped before completion.')));
      });
      if (result.error) throw new DatasetError(result.status, result.error);
      return result;
    } finally {
      clearTimeout(timeout);
      try { if (worker) await worker.terminate(); } finally { active--; }
    }
  };
}
