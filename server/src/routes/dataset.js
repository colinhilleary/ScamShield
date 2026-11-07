import { json, raw, Router } from 'express';

import { requireRole } from '../auth.js';
import { ROLES } from '../roles.js';
import { createDocument, DatasetError, getDocument, listDocuments, updateDocument } from '../services/dataset.js';
import { MAX_DOCUMENT_JSON_BYTES, MAX_PDF_UPLOAD_BYTES } from '../../../shared/datasetLimits.js';

export function datasetRoutes({ db, extractPdf }) {
  const router = Router();
  router.use(requireRole(ROLES.DEVELOPER));
  router.use(json({ limit: MAX_DOCUMENT_JSON_BYTES }));
  router.post('/extract-pdf', raw({ type: 'application/pdf', limit: MAX_PDF_UPLOAD_BYTES }), async (req, res) => {
    res.json(await extractPdf(req.body));
  });
  router.param('id', (req, _res, next, id) => {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      return next(new DatasetError(400, 'Invalid document ID.'));
    }
    req.documentId = Number(id);
    next();
  });
  router.get('/', (_req, res) => res.json({ documents: listDocuments(db) }));
  router.get('/:id', (req, res) => res.json({ document: getDocument(db, req.documentId) }));
  router.post('/', (req, res) => res.status(201).json({ document: createDocument(db, req.body) }));
  router.patch('/:id', (req, res) => res.json({ document: updateDocument(db, req.documentId, req.body) }));
  // eslint-disable-next-line no-unused-vars
  router.use((error, _req, res, next) => {
    if (!(error instanceof DatasetError)) return next(error);
    res.status(error.status).json({ error: error.message });
  });
  return router;
}
