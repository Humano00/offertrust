import { Router } from 'express';
import { config } from '../config.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { buildDemoPdfBundle } from '../services/demoSeed.js';

export function createDemoRoutes() {
  const router = Router();

  router.get(
    '/info',
    asyncHandler(async (_req, res) => {
      if (config.mode !== 'local-demo') {
        res.status(404).json({ error: 'Demo endpoints are disabled in Firebase mode.' });
        return;
      }
      const bundle = await buildDemoPdfBundle();
      res.json({
        isDemo: true,
        notice:
          'DEMO ONLY: Northstar Systems (DEMO) is a pre-seeded synthetic company for testing and evaluation, not a real-world verified employer.',
        demoAccounts: [
          {
            role: 'CANDIDATE',
            email: 'candidate@offertrust.demo',
            label: 'Aarav Mehta — Candidate (DEMO)',
          },
          {
            role: 'HR',
            email: 'hr@northstar-demo.example',
            label: 'Elena Rostova — Authorized HR (DEMO)',
          },
          {
            role: 'COMPANY_ADMIN',
            email: 'admin@northstar-demo.example',
            label: 'Priya Nair — Company Admin (DEMO)',
          },
          {
            role: 'MODERATOR',
            email: 'moderator@offertrust.demo',
            label: 'OfferTrust Moderator (DEMO)',
          },
        ],
        demoOfferReference: 'NS-2026-8841',
        demoCompanyDomain: 'northstar-demo.example',
        demoShareToken: bundle.demoShareToken,
        demoShareRecipientEmail: 'mentor@peer-review.example',
        demoShareOtp: bundle.demoShareOtp,
      });
    })
  );

  router.get(
    '/sample-pdf/:kind',
    asyncHandler(async (req, res) => {
      if (config.mode !== 'local-demo') {
        res.status(404).json({ error: 'Demo endpoints are disabled in Firebase mode.' });
        return;
      }
      const bundle = await buildDemoPdfBundle();
      const kind = String(req.params.kind);
      let pdf: Buffer | null = null;
      let filename = 'offer.pdf';

      if (kind === 'original') {
        pdf = bundle.originalPdf;
        filename = 'Northstar-Offer-NS-2026-8841-ORIGINAL.pdf';
      } else if (kind === 'modified') {
        pdf = bundle.modifiedPdf;
        filename = 'Northstar-Offer-NS-2026-8841-MODIFIED.pdf';
      } else if (kind === 'revoked') {
        pdf = bundle.revokedPdf;
        filename = 'Northstar-Offer-NS-2026-8802-REVOKED.pdf';
      } else if (kind === 'scam') {
        pdf = bundle.scamPdf;
        filename = 'Apex-Global-Unregistered-SCAM-SAMPLE.pdf';
      }

      if (!pdf) {
        res.status(404).json({ error: 'Unknown sample PDF type.' });
        return;
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdf);
    })
  );

  return router;
}
