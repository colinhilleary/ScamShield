import { Router, json, raw } from 'express';

import { requireRole } from '../auth.js';
import { DatasetError } from '../errors.js';
import { ROLES } from '../roles.js';
import { MAX_PDF_UPLOAD_BYTES } from '../../../shared/datasetLimits.js';

export function datasetRoutes({ dataset }) {
  const router = Router();
  router.use(requireRole(ROLES.DEVELOPER));
  router.use(json({ limit: '32kb' }));
  router.param('id', (req, _res, next, id) => {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return next(new DatasetError(400, 'Invalid document ID.'));
    req.documentId = Number(id);
    next();
  });
  router.get('/', async (_req, res) => res.json({ documents: await dataset.list(), backend: dataset.backend }));
  router.get('/:id', async (req, res) => res.json({ document: await dataset.get(req.documentId) }));
  router.post('/', async (req, res) => res.status(201).json({ document: await dataset.create(req.body) }));
  router.patch('/:id', async (req, res) => res.json({ document: await dataset.update(req.documentId, req.body) }));
  router.post('/:id/file', raw({ type: 'application/pdf', limit: MAX_PDF_UPLOAD_BYTES }), async (req, res) => {
    let filename;
    try { filename = decodeURIComponent(req.get('X-File-Name') || ''); } catch { throw new DatasetError(400, 'Invalid filename.'); }
    const revision = Number(req.query.revision);
    res.json({ document: await dataset.uploadPdf(req.documentId, { revision, filename, bytes: req.body }) });
  });
  router.get('/:id/file', async (req, res) => {
    const { bytes, filename } = await dataset.downloadPdf(req.documentId);
    res.set({ 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(filename)}` });
    res.send(bytes);
  });
  // eslint-disable-next-line no-unused-vars
  router.use((error, _req, res, next) => {
    if (!(error instanceof DatasetError)) return next(error);
    res.status(error.status).json({ error: error.message });
  });
  return router;
}
