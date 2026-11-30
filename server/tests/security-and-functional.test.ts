import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { inject as request } from './httpInject.js';
import { createApp } from '../src/app.js';
import { SqliteDataStore } from '../src/store/sqliteStore.js';
import { LocalDemoAuthVerifier } from '../src/auth/authProvider.js';
import { generateSampleOfferPdf } from '../src/services/samplePdf.js';
import type { AiAnalyzer } from '../src/services/riskDetection.js';

const TEST_SECRET = 'test-hmac-secret-32-bytes-minimum-123456';

async function createTestContext(opts?: {
  aiAnalyzer?: AiAnalyzer;
  verifyMaxPerWindow?: number;
}) {
  const store = new SqliteDataStore(':memory:');
  const verifier = new LocalDemoAuthVerifier(TEST_SECRET);
  const { app } = await createApp({
    store,
    verifier,
    aiAnalyzer: opts?.aiAnalyzer,
    seedDemo: true,
    rateLimits: {
      verifyMaxPerWindow: opts?.verifyMaxPerWindow ?? 200,
      shareViewMaxPerWindow: 200,
      generalMaxPerWindow: 500,
      windowMs: 60_000,
    },
  });

  async function loginAs(email: string, displayName?: string): Promise<string> {
    const res = await request(app)
      .post('/api/auth/demo-login')
      .send({ email, displayName })
      .expect(200);
    return res.body.token as string;
  }

  return { app, store, verifier, loginAs };
}

async function makeMultiPagePdf(pageCount: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const p = doc.addPage([400, 400]);
    p.drawText(`Page ${i + 1}`, { x: 50, y: 300, size: 12 });
  }
  return Buffer.from(await doc.save());
}

test('1 & 2. Exact SHA-256 verification returns VERIFIED; modified PDF returns NOT_ORIGINAL', async () => {
  const { app } = await createTestContext();

  const origRes = await request(app).get('/api/demo/sample-pdf/original').expect(200);
  const modRes = await request(app).get('/api/demo/sample-pdf/modified').expect(200);

  // Exact PDF -> VERIFIED (even unauthenticated, without leaking private candidate/salary info)
  const verifyOrig = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', origRes.body, 'original.pdf')
    .expect(200);

  assert.equal(verifyOrig.body.verdict, 'VERIFIED');
  assert.equal(verifyOrig.body.isAuthorizedOwner, false);
  assert.equal(verifyOrig.body.privateOfferDetails, undefined);

  // Modified PDF with offer reference -> NOT_ORIGINAL
  const verifyMod = await request(app)
    .post('/api/offers/verify')
    .field('offerReference', 'NS-2026-8841')
    .field('companyDomain', 'northstar-demo.example')
    .attach('pdf', modRes.body, 'modified.pdf')
    .expect(200);

  assert.equal(verifyMod.body.verdict, 'NOT_ORIGINAL');
  assert.equal(verifyMod.body.privateOfferDetails, undefined);

  // Modified PDF without reference -> UNVERIFIED with cold-start guidance
  const verifyUnref = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', modRes.body, 'modified.pdf')
    .expect(200);

  assert.equal(verifyUnref.body.verdict, 'UNVERIFIED');
  assert.ok(verifyUnref.body.coldStartGuidance);
});

test('3 & 4. Candidate ownership and IDOR/BOLA protection', async () => {
  const { app, loginAs } = await createTestContext();
  const ownerToken = await loginAs('candidate@offertrust.demo');
  const strangerToken = await loginAs('other-candidate@example.com', 'Stranger');

  // Owner sees their offer list
  const myOffers = await request(app)
    .get('/api/offers/my')
    .set('Authorization', `Bearer ${ownerToken}`)
    .expect(200);
  assert.equal(myOffers.body.offers.length, 2);
  const offerId = myOffers.body.offers[0].id;

  // Owner can access private details
  const ownerDetail = await request(app)
    .get(`/api/offers/${offerId}`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .expect(200);
  assert.equal(ownerDetail.body.offer.candidateEmailNormalized, 'candidate@offertrust.demo');

  // Stranger is blocked with 403
  await request(app)
    .get(`/api/offers/${offerId}`)
    .set('Authorization', `Bearer ${strangerToken}`)
    .expect(403);

  // Unauthenticated is blocked with 401
  await request(app).get(`/api/offers/${offerId}`).expect(401);

  // Stranger verifying exact PDF does NOT receive privateOfferDetails
  const origRes = await request(app).get('/api/demo/sample-pdf/original').expect(200);
  const strangerVerify = await request(app)
    .post('/api/offers/verify')
    .set('Authorization', `Bearer ${strangerToken}`)
    .attach('pdf', origRes.body, 'orig.pdf')
    .expect(200);
  assert.equal(strangerVerify.body.verdict, 'VERIFIED');
  assert.equal(strangerVerify.body.isAuthorizedOwner, false);
  assert.equal(strangerVerify.body.privateOfferDetails, undefined);

  // Owner verifying exact PDF DOES receive privateOfferDetails
  const ownerVerify = await request(app)
    .post('/api/offers/verify')
    .set('Authorization', `Bearer ${ownerToken}`)
    .attach('pdf', origRes.body, 'orig.pdf')
    .expect(200);
  assert.equal(ownerVerify.body.verdict, 'VERIFIED');
  assert.equal(ownerVerify.body.isAuthorizedOwner, true);
  assert.equal(ownerVerify.body.privateOfferDetails.baseSalary, 145000);
});

test('5 & 11. Company registration, public email rejection, moderator authorization, HR authorization & suspension', async () => {
  const { app, loginAs } = await createTestContext();

  // Public email provider cannot register a company
  const gmailToken = await loginAs('founder@gmail.com', 'Gmail User');
  await request(app)
    .post('/api/companies/register')
    .set('Authorization', `Bearer ${gmailToken}`)
    .send({
      name: 'Fake Corp',
      domain: 'gmail.com',
      registrationEmail: 'founder@gmail.com',
      website: 'https://gmail.com',
    })
    .expect(400);

  // Legitimate corporate domain registers -> status PENDING
  const adminToken = await loginAs('ceo@acme-fintech.example', 'Acme Admin');
  const regRes = await request(app)
    .post('/api/companies/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Acme Fintech Inc',
      domain: 'acme-fintech.example',
      registrationEmail: 'ceo@acme-fintech.example',
      website: 'https://acme-fintech.example',
    })
    .expect(201);
  const companyId = regRes.body.company.id;
  assert.equal(regRes.body.company.status, 'PENDING');

  // Non-moderator cannot approve company
  await request(app)
    .post(`/api/moderator/companies/${companyId}/moderate`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ status: 'APPROVED', reason: 'Self-approval attempt' })
    .expect(403);

  // Unapproved company cannot invite HR
  await request(app)
    .post('/api/companies/hr')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ email: 'hr1@acme-fintech.example', displayName: 'HR One' })
    .expect(403);

  // Moderator approves company
  const modToken = await loginAs('moderator@offertrust.demo');
  const modApprove = await request(app)
    .post(`/api/moderator/companies/${companyId}/moderate`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ status: 'APPROVED', reason: 'Verified corporate registration.' })
    .expect(200);
  assert.equal(modApprove.body.company.status, 'APPROVED');

  // Company Admin invites HR (public email rejected; corporate email accepted)
  await request(app)
    .post('/api/companies/hr')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ email: 'outsider@yahoo.com', displayName: 'Bad HR' })
    .expect(400);

  const hrInvite = await request(app)
    .post('/api/companies/hr')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ email: 'hr1@acme-fintech.example', displayName: 'HR One' })
    .expect(201);
  const hrUid = hrInvite.body.hrMember.uid;

  // Active HR issues an offer
  const hrToken = await loginAs('hr1@acme-fintech.example');
  const pdf = await generateSampleOfferPdf({
    companyName: 'Acme Fintech Inc',
    companyDomain: 'acme-fintech.example',
    offerReference: 'ACME-100',
    candidateName: 'Jane Doe',
    candidateEmail: 'jane@candidate.example',
    roleTitle: 'Staff Engineer',
    baseSalary: 'USD 180,000',
    bonus: 'USD 25,000',
    ctc: 'USD 205,000',
    joiningDate: '2026-12-20',
    issuanceDate: '2026-11-29',
    expiryDate: '2027-02-01',
    hrEmail: 'hr1@acme-fintech.example',
  });

  const issueRes = await request(app)
    .post('/api/offers')
    .set('Authorization', `Bearer ${hrToken}`)
    .field('offerReference', 'ACME-100')
    .field('candidateName', 'Jane Doe')
    .field('candidateEmail', 'jane@candidate.example')
    .field('roleTitle', 'Staff Engineer')
    .field('baseSalary', '180000')
    .field('bonus', '25000')
    .field('ctc', '205000')
    .field('currency', 'USD')
    .field('joiningDate', '2026-12-20')
    .field('issuanceDate', '2026-11-29')
    .field('expiryDate', '2027-02-01')
    .attach('pdf', pdf, 'acme-100.pdf')
    .expect(201);
  assert.equal(issueRes.body.offer.offerReference, 'ACME-100');

  // Suspend HR -> HR can no longer issue offers, and verifying their issued offer returns ISSUER_SUSPENDED
  await request(app)
    .patch(`/api/companies/hr/${hrUid}/status`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ status: 'SUSPENDED' })
    .expect(200);

  await request(app)
    .post('/api/offers')
    .set('Authorization', `Bearer ${hrToken}`)
    .field('offerReference', 'ACME-101')
    .field('candidateName', 'Jane Doe')
    .field('candidateEmail', 'jane@candidate.example')
    .field('roleTitle', 'Staff Engineer')
    .field('baseSalary', '180000')
    .field('bonus', '25000')
    .field('ctc', '205000')
    .field('currency', 'USD')
    .field('joiningDate', '2026-12-20')
    .field('issuanceDate', '2026-11-29')
    .field('expiryDate', '2027-02-01')
    .attach('pdf', pdf, 'acme-101.pdf')
    .expect(403);

  const verifySuspended = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', pdf, 'acme-100.pdf')
    .expect(200);
  assert.equal(verifySuspended.body.verdict, 'ISSUER_SUSPENDED');
});

test('6. Offer revision (superseding old version) and revocation (invalidating active shares)', async () => {
  const { app, loginAs } = await createTestContext();
  const hrToken = await loginAs('hr@northstar-demo.example');
  const candidateToken = await loginAs('candidate@offertrust.demo');

  const pdfV1 = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-REV1',
    candidateName: 'Aarav Mehta',
    candidateEmail: 'candidate@offertrust.demo',
    roleTitle: 'Security Engineer',
    baseSalary: 'USD 150,000',
    bonus: 'USD 15,000',
    ctc: 'USD 165,000',
    joiningDate: '2027-01-10',
    issuanceDate: '2026-11-29',
    expiryDate: '2027-02-28',
    hrEmail: 'hr@northstar-demo.example',
  });

  const pdfV2 = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-REV1',
    candidateName: 'Aarav Mehta',
    candidateEmail: 'candidate@offertrust.demo',
    roleTitle: 'Senior Security Engineer',
    baseSalary: 'USD 170,000',
    bonus: 'USD 20,000',
    ctc: 'USD 190,000',
    joiningDate: '2027-01-10',
    issuanceDate: '2026-11-29',
    expiryDate: '2027-02-28',
    hrEmail: 'hr@northstar-demo.example',
  });

  const issueRes = await request(app)
    .post('/api/offers')
    .set('Authorization', `Bearer ${hrToken}`)
    .field('offerReference', 'NS-2026-REV1')
    .field('candidateName', 'Aarav Mehta')
    .field('candidateEmail', 'candidate@offertrust.demo')
    .field('roleTitle', 'Security Engineer')
    .field('baseSalary', '150000')
    .field('bonus', '15000')
    .field('ctc', '165000')
    .field('currency', 'USD')
    .field('joiningDate', '2027-01-10')
    .field('issuanceDate', '2026-11-29')
    .field('expiryDate', '2027-02-28')
    .attach('pdf', pdfV1, 'v1.pdf')
    .expect(201);
  const offerId = issueRes.body.offer.id;

  // Revise to v2
  const revRes = await request(app)
    .post(`/api/offers/${offerId}/revise`)
    .set('Authorization', `Bearer ${hrToken}`)
    .field('roleTitle', 'Senior Security Engineer')
    .field('baseSalary', '170000')
    .field('bonus', '20000')
    .field('ctc', '190000')
    .field('revisionReason', 'Promoted band before start date')
    .attach('pdf', pdfV2, 'v2.pdf')
    .expect(200);
  assert.equal(revRes.body.offer.currentVersion, 2);
  assert.equal(revRes.body.offer.versions.length, 2);

  // Old v1 PDF must now return REVISED
  const verifyOld = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', pdfV1, 'v1.pdf')
    .expect(200);
  assert.equal(verifyOld.body.verdict, 'REVISED');

  // New v2 PDF must return VERIFIED
  const verifyNew = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', pdfV2, 'v2.pdf')
    .expect(200);
  assert.equal(verifyNew.body.verdict, 'VERIFIED');

  // Candidate creates a share on v2
  const shareRes = await request(app)
    .post('/api/shares')
    .set('Authorization', `Bearer ${candidateToken}`)
    .send({
      offerId,
      recipientEmail: 'mentor@peer.example',
      allowedFields: ['role', 'ctc'],
      expiresInDays: 5,
    })
    .expect(201);
  const shareToken = shareRes.body.shareToken;
  const demoOtp = shareRes.body.demoRecipientOtp;

  // HR revokes the offer -> invalidates active shares AND changes verify verdict to REVOKED
  await request(app)
    .post(`/api/offers/${offerId}/revoke`)
    .set('Authorization', `Bearer ${hrToken}`)
    .send({ reason: 'Candidate declined offer.' })
    .expect(200);

  const verifyAfterRevoke = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', pdfV2, 'v2.pdf')
    .expect(200);
  assert.equal(verifyAfterRevoke.body.verdict, 'REVOKED');

  const viewAfterRevoke = await request(app)
    .post(`/api/shares/view/${shareToken}`)
    .send({ recipientEmail: 'mentor@peer.example', demoOtp })
    .expect(410);
  assert.equal(viewAfterRevoke.body.code, 'SHARE_REVOKED');
});

test('7, 8 & 9. Salary sharing: recipient auth, hidden field omission, company hiding, expiry & revocation', async () => {
  const { app, store, loginAs } = await createTestContext();
  const candidateToken = await loginAs('candidate@offertrust.demo');
  const myOffers = await request(app)
    .get('/api/offers/my')
    .set('Authorization', `Bearer ${candidateToken}`)
    .expect(200);
  const activeOffer = myOffers.body.offers.find((o: { status: string }) => o.status === 'ACTIVE');

  // Share ONLY role and baseSalary (company, bonus, ctc, joiningDate MUST be omitted!)
  const createShare = await request(app)
    .post('/api/shares')
    .set('Authorization', `Bearer ${candidateToken}`)
    .send({
      offerId: activeOffer.id,
      recipientEmail: 'advisor@trusted.example',
      allowedFields: ['role', 'baseSalary'],
      expiresInDays: 7,
    })
    .expect(201);

  const { shareToken, demoRecipientOtp, share } = createShare.body;

  // Unauthorized recipient rejected
  await request(app)
    .post(`/api/shares/view/${shareToken}`)
    .send({ recipientEmail: 'wrong@trusted.example', demoOtp: demoRecipientOtp })
    .expect(403);

  await request(app)
    .post(`/api/shares/view/${shareToken}`)
    .send({ recipientEmail: 'advisor@trusted.example', demoOtp: '000000' })
    .expect(403);

  // Authorized recipient succeeds with no-store headers and strict allowlisted fields
  const viewRes = await request(app)
    .post(`/api/shares/view/${shareToken}`)
    .send({ recipientEmail: 'advisor@trusted.example', demoOtp: demoRecipientOtp })
    .expect(200);

  assert.match(viewRes.headers['cache-control'], /no-store/);
  assert.equal(viewRes.body.fields.role, 'Senior Backend Engineer');
  assert.equal(viewRes.body.fields.baseSalary, 145000);

  // Hidden fields MUST be genuinely absent from the API response
  assert.equal('company' in viewRes.body.fields, false);
  assert.equal('bonus' in viewRes.body.fields, false);
  assert.equal('ctc' in viewRes.body.fields, false);
  assert.equal('joiningDate' in viewRes.body.fields, false);
  const serialized = JSON.stringify(viewRes.body);
  assert.equal(serialized.includes('Northstar'), false);
  assert.equal(serialized.includes('northstar-demo.example'), false);
  assert.equal(serialized.includes('NS-2026-8841'), false);
  assert.equal(serialized.includes(activeOffer.id), false);

  // Candidate revokes share -> immediately returns 410 SHARE_REVOKED
  await request(app)
    .post(`/api/shares/${share.id}/revoke`)
    .set('Authorization', `Bearer ${candidateToken}`)
    .expect(200);

  const viewRevoked = await request(app)
    .post(`/api/shares/view/${shareToken}`)
    .send({ recipientEmail: 'advisor@trusted.example', demoOtp: demoRecipientOtp })
    .expect(410);
  assert.equal(viewRevoked.body.code, 'SHARE_REVOKED');

  // Test share expiry directly
  const expiredShareRes = await request(app)
    .post('/api/shares')
    .set('Authorization', `Bearer ${candidateToken}`)
    .send({
      offerId: activeOffer.id,
      recipientEmail: 'advisor@trusted.example',
      allowedFields: ['role'],
      expiresInDays: 1,
    })
    .expect(201);
  const expShare = await store.getSalaryShareById(expiredShareRes.body.share.id);
  assert.ok(expShare);
  // Force expiry in store for deterministic test
  await store.createSalaryShare(
    {
      ...expShare,
      id: 'forced_expired_share',
      tokenHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', // sha256('')
      expiresAt: '2020-01-01T00:00:00.000Z',
    },
    {
      id: 'audit_exp_test',
      actorUid: 'system',
      actorEmail: 'system@test',
      actorRole: 'SYSTEM',
      action: 'TEST',
      targetType: 'SHARE',
      targetId: 'forced_expired_share',
      createdAt: new Date().toISOString(),
    }
  );
  // Create a known raw token that hashes properly
  const { sha256String } = await import('../src/security/crypto.js');
  const rawExpToken = 'expired-token-with-sufficient-length-123456';
  await store.createSalaryShare(
    {
      ...expShare,
      id: 'forced_expired_share_2',
      tokenHash: sha256String(rawExpToken),
      expiresAt: '2020-01-01T00:00:00.000Z',
    },
    {
      id: 'audit_exp_test_2',
      actorUid: 'system',
      actorEmail: 'system@test',
      actorRole: 'SYSTEM',
      action: 'TEST',
      targetType: 'SHARE',
      targetId: 'forced_expired_share_2',
      createdAt: new Date().toISOString(),
    }
  );
  const expView = await request(app)
    .post(`/api/shares/view/${rawExpToken}`)
    .send({ recipientEmail: 'advisor@trusted.example', demoOtp: expiredShareRes.body.demoRecipientOtp })
    .expect(410);
  assert.equal(expView.body.code, 'SHARE_EXPIRED');
});

test('10. Duplicate issuance and concurrent requests prevented atomically', async () => {
  const { app, loginAs } = await createTestContext();
  const hrToken = await loginAs('hr@northstar-demo.example');

  const pdf = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-CONCURRENT',
    candidateName: 'Concurrent Candidate',
    candidateEmail: 'conc@example.com',
    roleTitle: 'Backend Dev',
    baseSalary: 'USD 120,000',
    bonus: 'USD 10,000',
    ctc: 'USD 130,000',
    joiningDate: '2027-01-15',
    issuanceDate: '2026-11-29',
    expiryDate: '2027-02-15',
    hrEmail: 'hr@northstar-demo.example',
  });

  const fire = () =>
    request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${hrToken}`)
      .field('offerReference', 'NS-2026-CONCURRENT')
      .field('candidateName', 'Concurrent Candidate')
      .field('candidateEmail', 'conc@example.com')
      .field('roleTitle', 'Backend Dev')
      .field('baseSalary', '120000')
      .field('bonus', '10000')
      .field('ctc', '130000')
      .field('currency', 'USD')
      .field('joiningDate', '2027-01-15')
      .field('issuanceDate', '2026-11-29')
      .field('expiryDate', '2027-02-15')
      .attach('pdf', pdf, 'conc.pdf');

  const [r1, r2] = await Promise.all([fire(), fire()]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [201, 409]);
});

test('12. Malformed, fake-extension, oversized, and >10 page PDFs are rejected safely', async () => {
  const { app } = await createTestContext();

  // Fake PDF (plain text renamed .pdf)
  const fakePdf = Buffer.from('This is not a real PDF file', 'utf8');
  const fakeRes = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', fakePdf, 'fake.pdf')
    .expect(400);
  assert.equal(fakeRes.body.code, 'INVALID_PDF_SIGNATURE');

  // Corrupted PDF header
  const corruptPdf = Buffer.from('%PDF-1.7\n%%corrupted-garbage-bytes', 'utf8');
  const corruptRes = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', corruptPdf, 'corrupt.pdf')
    .expect(400);
  assert.equal(corruptRes.body.code, 'MALFORMED_PDF');

  // >10 pages PDF
  const bigPagesPdf = await makeMultiPagePdf(11);
  const pageRes = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', bigPagesPdf, '11pages.pdf')
    .expect(400);
  assert.equal(pageRes.body.code, 'PAGE_LIMIT_EXCEEDED');

  // >5 MB payload
  const oversized = Buffer.alloc(5 * 1024 * 1024 + 5000, 0x41);
  const sizeRes = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', oversized, 'huge.pdf')
    .expect(413);
  assert.equal(sizeRes.body.code, 'FILE_TOO_LARGE');
});

test('13. AI service failure never breaks normal verification or deterministic risk checks', async () => {
  const failingAi: AiAnalyzer = {
    async analyze() {
      return {
        available: false,
        providerStatus: 'FAILED',
        disclaimer: 'AI Assistant output is informational only.',
        errorMessage: 'Simulated Gemini upstream timeout',
      };
    },
  };

  const { app } = await createTestContext({ aiAnalyzer: failingAi });
  const origRes = await request(app).get('/api/demo/sample-pdf/original').expect(200);
  const scamRes = await request(app).get('/api/demo/sample-pdf/scam').expect(200);

  // Official VERIFIED verdict still succeeds when AI fails
  const vOk = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', origRes.body, 'orig.pdf')
    .expect(200);
  assert.equal(vOk.body.verdict, 'VERIFIED');
  assert.equal(vOk.body.aiAnalysis.providerStatus, 'FAILED');

  // Deterministic scam signals + blacklist warnings still fire when AI fails
  const vScam = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', scamRes.body, 'scam.pdf')
    .expect(200);
  assert.equal(vScam.body.verdict, 'UNVERIFIED');
  assert.ok(vScam.body.deterministicSignals.length >= 2);
  assert.ok(vScam.body.blacklistMatches.length >= 1);
});

test('14. Rate limiting triggers 429 RATE_LIMITED on excessive verification requests', async () => {
  const { app } = await createTestContext({ verifyMaxPerWindow: 2 });
  const origRes = await request(app).get('/api/demo/sample-pdf/original').expect(200);

  await request(app)
    .post('/api/offers/verify')
    .attach('pdf', origRes.body, 'orig.pdf')
    .expect(200);
  await request(app)
    .post('/api/offers/verify')
    .attach('pdf', origRes.body, 'orig.pdf')
    .expect(200);
  const limited = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', origRes.body, 'orig.pdf')
    .expect(429);
  assert.equal(limited.body.code, 'RATE_LIMITED');
});

test('15. Fraud reporting workflow requires moderation and blacklist warnings never override VERIFIED verdict', async () => {
  const { app, loginAs } = await createTestContext();
  const candToken = await loginAs('candidate@offertrust.demo');
  const modToken = await loginAs('moderator@offertrust.demo');

  // Submit report -> enters PENDING; NOT on public blacklist yet
  const repRes = await request(app)
    .post('/api/fraud/reports')
    .set('Authorization', `Bearer ${candToken}`)
    .send({
      indicatorType: 'DOMAIN',
      rawValue: 'https://Fake-Recruiting-Desk.example/careers',
      companyNameClaimed: 'Fake Desk',
      description: 'Demanded $500 training deposit before issuing laptop.',
      evidenceSummary: 'Offer email screenshot and PDF attachment.',
    })
    .expect(201);
  assert.equal(repRes.body.report.status, 'PENDING');
  assert.equal(repRes.body.report.normalizedValue, 'fake-recruiting-desk.example');

  const blBefore = await request(app).get('/api/fraud/blacklist').expect(200);
  assert.equal(
    blBefore.body.entries.some(
      (e: { normalizedValue: string }) => e.normalizedValue === 'fake-recruiting-desk.example'
    ),
    false
  );

  // Moderator approves report -> appears on public blacklist
  await request(app)
    .post(`/api/moderator/fraud-reports/${repRes.body.report.id}/moderate`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ decision: 'APPROVE', reason: 'Verified advance-fee scam domain.' })
    .expect(200);

  const blAfter = await request(app).get('/api/fraud/blacklist').expect(200);
  assert.equal(
    blAfter.body.entries.some(
      (e: { normalizedValue: string }) => e.normalizedValue === 'fake-recruiting-desk.example'
    ),
    true
  );

  // Even if a verified PDF has a blacklisted sender email passed in, VERIFIED verdict is preserved alongside warning
  const origRes = await request(app).get('/api/demo/sample-pdf/original').expect(200);
  const verifyWithWarning = await request(app)
    .post('/api/offers/verify')
    .field('senderEmail', 'spoof@fake-recruiting-desk.example')
    .attach('pdf', origRes.body, 'orig.pdf')
    .expect(200);
  assert.equal(verifyWithWarning.body.verdict, 'VERIFIED');
  assert.equal(verifyWithWarning.body.blacklistMatches.length, 1);
});

test('16. Candidate privacy export, self-service account deletion revoking active shares, and expired share retention purge', async () => {
  const { app, store, loginAs } = await createTestContext();
  const candToken = await loginAs('candidate@offertrust.demo');
  const modToken = await loginAs('moderator@offertrust.demo');

  // Export data includes profile, offers, shares (without tokenHash), and fraudReports
  const expRes = await request(app)
    .get('/api/auth/export')
    .set('Authorization', `Bearer ${candToken}`)
    .expect(200);
  assert.equal(expRes.body.profile.email, 'candidate@offertrust.demo');
  assert.ok(expRes.body.offers.length >= 1);
  assert.ok(expRes.body.salaryShares.length >= 1);
  assert.equal('tokenHash' in expRes.body.salaryShares[0], false);

  // Create an extra active share before account deletion
  const activeOffer = expRes.body.offers.find((o: { status: string }) => o.status === 'ACTIVE');
  const shareRes = await request(app)
    .post('/api/shares')
    .set('Authorization', `Bearer ${candToken}`)
    .send({
      offerId: activeOffer.id,
      recipientEmail: 'peer@example.com',
      allowedFields: ['role'],
      expiresInDays: 7,
    })
    .expect(201);

  // Delete candidate account -> revokes active shares immediately
  const delRes = await request(app)
    .delete('/api/auth/me')
    .set('Authorization', `Bearer ${candToken}`)
    .expect(200);
  assert.equal(delRes.body.deleted, true);
  assert.ok(delRes.body.revokedShares >= 1);

  const viewAfterDelete = await request(app)
    .post(`/api/shares/view/${shareRes.body.shareToken}`)
    .send({ recipientEmail: 'peer@example.com', demoOtp: shareRes.body.demoRecipientOtp })
    .expect(410);
  assert.equal(viewAfterDelete.body.code, 'SHARE_REVOKED');

  // Insert an already-expired share and run retention purge as moderator
  const { sha256String } = await import('../src/security/crypto.js');
  await store.createSalaryShare(
    {
      id: 'retention_expired_share',
      tokenHash: sha256String('expired-retention-token-1234567890'),
      offerId: activeOffer.id,
      offerVersion: activeOffer.currentVersion,
      ownerUid: 'demo_candidate_1',
      ownerEmail: 'candidate@offertrust.demo',
      recipientEmail: 'peer@example.com',
      allowedFields: ['role'],
      expiresAt: '2021-01-01T00:00:00.000Z',
      revoked: false,
      accessCount: 0,
      createdAt: '2020-12-01T00:00:00.000Z',
    },
    {
      id: 'audit_ret_seed',
      actorUid: 'system',
      actorEmail: 'system@test',
      actorRole: 'SYSTEM',
      action: 'TEST',
      targetType: 'SHARE',
      targetId: 'retention_expired_share',
      createdAt: new Date().toISOString(),
    }
  );

  const purgeRes = await request(app)
    .post('/api/moderator/maintenance/purge-expired-shares')
    .set('Authorization', `Bearer ${modToken}`)
    .expect(200);
  assert.ok(purgeRes.body.purgedCount >= 1);
  assert.equal(await store.getSalaryShareById('retention_expired_share'), null);
});

test('17. Moderator periodic 90-day blacklist review and cold-start invite queue', async () => {
  const { app, loginAs } = await createTestContext();
  const modToken = await loginAs('moderator@offertrust.demo');

  // Cold-start invite request appears in moderator queue
  await request(app)
    .post('/api/companies/invite-request')
    .send({ companyName: 'Beta Cloud', companyDomain: 'betacloud.example' })
    .expect(201);

  const csRes = await request(app)
    .get('/api/moderator/cold-start-requests')
    .set('Authorization', `Bearer ${modToken}`)
    .expect(200);
  assert.ok(csRes.body.requests.some((r: { targetId: string }) => r.targetId === 'betacloud.example'));

  // List all blacklist entries and deactivate one on periodic review
  const allBl = await request(app)
    .get('/api/moderator/blacklist')
    .set('Authorization', `Bearer ${modToken}`)
    .expect(200);
  assert.ok(allBl.body.entries.length >= 1);
  const entryId = allBl.body.entries[0].id;

  const deactRes = await request(app)
    .post(`/api/moderator/blacklist/${entryId}/review`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ active: false, reason: 'Periodic 90-day review: indicator retired.' })
    .expect(200);
  assert.equal(deactRes.body.entry.active, false);

  const publicAfter = await request(app).get('/api/fraud/blacklist').expect(200);
  assert.equal(
    publicAfter.body.entries.some((e: { id: string }) => e.id === entryId),
    false
  );
});

test('18. Offer issuance rejects expiryDate earlier than issuanceDate', async () => {
  const { app, loginAs } = await createTestContext();
  const hrToken = await loginAs('hr@northstar-demo.example');
  const origRes = await request(app).get('/api/demo/sample-pdf/original').expect(200);

  const badRes = await request(app)
    .post('/api/offers')
    .set('Authorization', `Bearer ${hrToken}`)
    .field('offerReference', 'NS-2026-BADDATE')
    .field('candidateName', 'Date Check')
    .field('candidateEmail', 'date@example.com')
    .field('roleTitle', 'Engineer')
    .field('baseSalary', '100000')
    .field('bonus', '10000')
    .field('ctc', '110000')
    .field('currency', 'USD')
    .field('joiningDate', '2027-01-15')
    .field('issuanceDate', '2026-11-29')
    .field('expiryDate', '2026-11-01')
    .attach('pdf', origRes.body, 'offer.pdf')
    .expect(400);
  assert.equal(badRes.body.code, 'INVALID_DATES');
});

test('19. Scoped reference lookup blocks unscoped enumeration and prevents REVOKED metadata leaks', async () => {
  const { app } = await createTestContext();
  const blankPdf = await makeMultiPagePdf(1);

  // Guessing reference WITHOUT companyDomain returns UNVERIFIED (blocks cross-company enumeration)
  const unscopedRes = await request(app)
    .post('/api/offers/verify')
    .field('offerReference', 'NS-2026-8802')
    .attach('pdf', blankPdf, 'blank.pdf')
    .expect(200);
  assert.equal(unscopedRes.body.verdict, 'UNVERIFIED');
  assert.equal(unscopedRes.body.publicRecordSummary, undefined);

  // Scoped lookup for REVOKED offer with wrong PDF must NOT leak companyName, dates, or version
  const scopedRevoked = await request(app)
    .post('/api/offers/verify')
    .field('offerReference', 'NS-2026-8802')
    .field('companyDomain', 'northstar-demo.example')
    .attach('pdf', blankPdf, 'blank.pdf')
    .expect(200);
  assert.equal(scopedRevoked.body.verdict, 'REVOKED');
  assert.equal(scopedRevoked.body.publicRecordSummary?.companyName, undefined);
  assert.equal(scopedRevoked.body.publicRecordSummary?.issuanceDate, undefined);
  assert.equal(scopedRevoked.body.publicRecordSummary?.expiryDate, undefined);
  assert.equal(scopedRevoked.body.publicRecordSummary?.currentVersion, undefined);
});

test('20. Rejected company frees domain for re-registration and Admin cannot demote self via HR invite', async () => {
  const { app, loginAs } = await createTestContext();
  const firstUserToken = await loginAs('squatter@reclaim-corp.example', 'First Applicant');
  const modToken = await loginAs('moderator@offertrust.demo');

  const firstReg = await request(app)
    .post('/api/companies/register')
    .set('Authorization', `Bearer ${firstUserToken}`)
    .send({
      name: 'Reclaim Corp Draft',
      domain: 'reclaim-corp.example',
      registrationEmail: 'squatter@reclaim-corp.example',
      website: 'https://reclaim-corp.example',
    })
    .expect(201);

  // Moderator rejects registration -> releases domain and returns applicant to CANDIDATE
  await request(app)
    .post(`/api/moderator/companies/${firstReg.body.company.id}/moderate`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ status: 'REJECTED', reason: 'Missing corporate documentation.' })
    .expect(200);

  const realAdminToken = await loginAs('admin@reclaim-corp.example', 'Real Admin');
  const secondReg = await request(app)
    .post('/api/companies/register')
    .set('Authorization', `Bearer ${realAdminToken}`)
    .send({
      name: 'Reclaim Corp Inc',
      domain: 'reclaim-corp.example',
      registrationEmail: 'admin@reclaim-corp.example',
      website: 'https://reclaim-corp.example',
    })
    .expect(201);
  assert.equal(secondReg.body.company.status, 'PENDING');

  // Approve new registration
  await request(app)
    .post(`/api/moderator/companies/${secondReg.body.company.id}/moderate`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ status: 'APPROVED', reason: 'Verified legitimate admin.' })
    .expect(200);

  // Company Admin cannot overwrite their own role to HR
  const selfInvite = await request(app)
    .post('/api/companies/hr')
    .set('Authorization', `Bearer ${realAdminToken}`)
    .send({ email: 'admin@reclaim-corp.example', displayName: 'Self' })
    .expect(409);
  assert.equal(selfInvite.body.code, 'ROLE_CONFLICT');
});

test('21. Deleted HR issuer invalidates issued offers as ISSUER_SUSPENDED and frees HR email', async () => {
  const { app, loginAs } = await createTestContext();
  const adminToken = await loginAs('admin@northstar-demo.example');
  const tempHrEmail = 'temp-hr@northstar-demo.example';

  await request(app)
    .post('/api/companies/hr')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ email: tempHrEmail, displayName: 'Temp HR' })
    .expect(201);

  const tempHrToken = await loginAs(tempHrEmail);
  const pdf = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-DELHR',
    candidateName: 'Maya Singh',
    candidateEmail: 'maya@example.com',
    roleTitle: 'QA Lead',
    baseSalary: 'USD 110,000',
    bonus: 'USD 10,000',
    ctc: 'USD 120,000',
    joiningDate: '2027-02-01',
    issuanceDate: '2026-11-29',
    expiryDate: '2027-03-01',
    hrEmail: tempHrEmail,
  });

  await request(app)
    .post('/api/offers')
    .set('Authorization', `Bearer ${tempHrToken}`)
    .field('offerReference', 'NS-2026-DELHR')
    .field('candidateName', 'Maya Singh')
    .field('candidateEmail', 'maya@example.com')
    .field('roleTitle', 'QA Lead')
    .field('baseSalary', '110000')
    .field('bonus', '10000')
    .field('ctc', '120000')
    .field('currency', 'USD')
    .field('joiningDate', '2027-02-01')
    .field('issuanceDate', '2026-11-29')
    .field('expiryDate', '2027-03-01')
    .attach('pdf', pdf, 'delhr.pdf')
    .expect(201);

  // Temp HR deletes their own account -> offer verification must return ISSUER_SUSPENDED
  await request(app)
    .delete('/api/auth/me')
    .set('Authorization', `Bearer ${tempHrToken}`)
    .expect(200);

  const afterDel = await request(app)
    .post('/api/offers/verify')
    .attach('pdf', pdf, 'delhr.pdf')
    .expect(200);
  assert.equal(afterDel.body.verdict, 'ISSUER_SUSPENDED');

  // Admin can cleanly re-invite the same corporate email afterward
  await request(app)
    .post('/api/companies/hr')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ email: tempHrEmail, displayName: 'Temp HR Reinvited' })
    .expect(201);
});

test('22. Overturned fraud report deactivates blacklist entry and subdomain blacklist lookup matches parent domain', async () => {
  const { app, loginAs } = await createTestContext();
  const candToken = await loginAs('candidate@offertrust.demo');
  const modToken = await loginAs('moderator@offertrust.demo');

  const rep = await request(app)
    .post('/api/fraud/reports')
    .set('Authorization', `Bearer ${candToken}`)
    .send({
      indicatorType: 'DOMAIN',
      rawValue: 'bad-agency.example',
      description: 'Fake recruiting portal requesting deposits.',
      evidenceSummary: 'PDF and sender headers preserved.',
    })
    .expect(201);

  await request(app)
    .post(`/api/moderator/fraud-reports/${rep.body.report.id}/moderate`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ decision: 'APPROVE', reason: 'Confirmed advance-fee domain.' })
    .expect(200);

  // Subdomain sender should still trigger blacklist match for bad-agency.example
  const blankPdf = await makeMultiPagePdf(1);
  const subVerify = await request(app)
    .post('/api/offers/verify')
    .field('senderEmail', 'hr@careers.bad-agency.example')
    .attach('pdf', blankPdf, 'sub.pdf')
    .expect(200);
  assert.ok(subVerify.body.blacklistMatches.some((m: { normalizedValue: string }) => m.normalizedValue === 'bad-agency.example'));

  // Re-moderating the overturned report to REJECT deactivates the linked blacklist entry
  await request(app)
    .post(`/api/moderator/fraud-reports/${rep.body.report.id}/moderate`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ decision: 'REJECT', reason: 'Overturned following appeal verification.' })
    .expect(200);

  const publicBl = await request(app).get('/api/fraud/blacklist').expect(200);
  assert.equal(
    publicBl.body.entries.some((e: { normalizedValue: string }) => e.normalizedValue === 'bad-agency.example'),
    false
  );
});

test('23. Candidate personal Gmail does not trigger false-positive HR alert and never hides suspicious senderEmail', async () => {
  const { app } = await createTestContext();
  const legitCandidateGmailPdf = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-GMAIL-CAND',
    candidateName: 'Priya Sharma',
    candidateEmail: 'priya.personal@gmail.com',
    roleTitle: 'Product Manager',
    baseSalary: 'USD 140,000',
    bonus: 'USD 15,000',
    ctc: 'USD 155,000',
    joiningDate: '2027-02-01',
    issuanceDate: '2026-11-29',
    expiryDate: '2027-03-01',
    hrEmail: 'hr@northstar-demo.example',
  });

  // Clean corporate sender -> NO false-positive PUBLIC_EMAIL_HR_CONTACT from candidate's @gmail.com
  const cleanCheck = await request(app)
    .post('/api/offers/verify')
    .field('senderEmail', 'hr@northstar-demo.example')
    .attach('pdf', legitCandidateGmailPdf, 'clean.pdf')
    .expect(200);
  assert.equal(
    cleanCheck.body.deterministicSignals.some((s: { code: string }) => s.code === 'PUBLIC_EMAIL_HR_CONTACT'),
    false
  );

  // Suspicious yahoo senderEmail MUST still be caught even when candidate @gmail.com appears in PDF
  const badSenderCheck = await request(app)
    .post('/api/offers/verify')
    .field('senderEmail', 'recruiter.desk@yahoo.com')
    .attach('pdf', legitCandidateGmailPdf, 'badsender.pdf')
    .expect(200);
  assert.ok(
    badSenderCheck.body.deterministicSignals.some((s: { code: string }) => s.code === 'SUSPICIOUS_SENDER_DOMAIN')
  );
});

test('24 & 25. PII redaction, invalid calendar date / CTC checks, and pre-invited HR UID migration', async () => {
  const { redactPiiForAi } = await import('../src/security/validators.js');
  const redacted = redactPiiForAi(
    'Dear Priya Sharma,\nCandidate Name: Priya Sharma\nEmail: hr.contact@gmail.com\nPhone: +1 555-234-5678\nSSN: 123-45-6789\nPAN: ABCDE1234F',
    'Priya Sharma'
  );
  assert.equal(redacted.includes('Priya Sharma'), false);
  assert.equal(redacted.includes('hr.contact@gmail.com'), false);
  assert.equal(redacted.includes('123-45-6789'), false);
  assert.equal(redacted.includes('ABCDE1234F'), false);

  const { app, store, loginAs } = await createTestContext();
  const hrToken = await loginAs('hr@northstar-demo.example');
  const origRes = await request(app).get('/api/demo/sample-pdf/original').expect(200);

  // Invalid calendar date (Feb 31) rejected
  await request(app)
    .post('/api/offers')
    .set('Authorization', `Bearer ${hrToken}`)
    .field('offerReference', 'NS-2026-BADCAL')
    .field('candidateName', 'Date Check')
    .field('candidateEmail', 'date@example.com')
    .field('roleTitle', 'Engineer')
    .field('baseSalary', '100000')
    .field('bonus', '10000')
    .field('ctc', '110000')
    .field('currency', 'USD')
    .field('joiningDate', '2027-02-31')
    .field('issuanceDate', '2026-11-29')
    .field('expiryDate', '2027-03-01')
    .attach('pdf', origRes.body, 'offer.pdf')
    .expect(400);

  // CTC lower than baseSalary rejected
  await request(app)
    .post('/api/offers')
    .set('Authorization', `Bearer ${hrToken}`)
    .field('offerReference', 'NS-2026-BADCTC')
    .field('candidateName', 'Comp Check')
    .field('candidateEmail', 'comp@example.com')
    .field('roleTitle', 'Engineer')
    .field('baseSalary', '150000')
    .field('bonus', '0')
    .field('ctc', '100000')
    .field('currency', 'USD')
    .field('joiningDate', '2027-01-15')
    .field('issuanceDate', '2026-11-29')
    .field('expiryDate', '2027-03-01')
    .attach('pdf', origRes.body, 'offer.pdf')
    .expect(400);

  // Pre-invited HR UID sync on Firebase sign-in preserves HR authorization
  const adminToken = await loginAs('admin@northstar-demo.example');
  const inviteRes = await request(app)
    .post('/api/companies/hr')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ email: 'firebase-hr@northstar-demo.example', displayName: 'Firebase HR' })
    .expect(201);
  const oldUid = inviteRes.body.hrMember.uid;
  const migrated = await store.migrateUserUid(oldUid, 'firebase_real_uid_999');
  assert.equal(migrated.uid, 'firebase_real_uid_999');
  assert.equal(migrated.role, 'HR');
  const hrRec = await store.getHrMember('demo_company_northstar', 'firebase_real_uid_999');
  assert.ok(hrRec);
  assert.equal(hrRec.status, 'ACTIVE');
});

test('26. Response compression (br/gzip), hashed static cache headers, and private API no-store', async () => {
  const zlib = await import('node:zlib');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { app, loginAs } = await createTestContext();

  // Small JSON payload (< 1024 B threshold) stays uncompressed
  const smallRes = await request(app)
    .get('/api/health')
    .set('Accept-Encoding', 'br, gzip')
    .expect(200);
  assert.equal(smallRes.headers['content-encoding'], undefined);

  // Large JSON response (> 1024 B) compresses with brotli or gzip and sets Vary: Accept-Encoding
  const modToken = await loginAs('moderator@offertrust.demo');
  const largeBr = await request(app)
    .get('/api/moderator/audit-logs?limit=50')
    .set('Authorization', `Bearer ${modToken}`)
    .set('Accept-Encoding', 'br, gzip')
    .expect(200);
  assert.equal(largeBr.headers['content-encoding'], 'br');
  assert.ok((largeBr.headers['vary'] || '').toLowerCase().includes('accept-encoding'));
  assert.ok((largeBr.headers['cache-control'] || '').includes('no-store'));
  const brParsed = JSON.parse(zlib.brotliDecompressSync(largeBr.rawBody).toString('utf8'));
  assert.ok(Array.isArray(brParsed.auditLogs));
  assert.ok(largeBr.rawBody.length < Buffer.byteLength(JSON.stringify(brParsed)));

  const largeGzip = await request(app)
    .get('/api/moderator/audit-logs?limit=50')
    .set('Authorization', `Bearer ${modToken}`)
    .set('Accept-Encoding', 'gzip')
    .expect(200);
  assert.equal(largeGzip.headers['content-encoding'], 'gzip');
  const gzipParsed = JSON.parse(zlib.gunzipSync(largeGzip.rawBody).toString('utf8'));
  assert.equal(gzipParsed.auditLogs.length, brParsed.auditLogs.length);

  // Private API routes enforce no-store caching headers
  const candToken = await loginAs('candidate@demo-candidate.example');
  const meRes = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${candToken}`)
    .expect(200);
  assert.ok((meRes.headers['cache-control'] || '').includes('no-store'));

  const myOffersRes = await request(app)
    .get('/api/offers/my')
    .set('Authorization', `Bearer ${candToken}`)
    .expect(200);
  assert.ok((myOffersRes.headers['cache-control'] || '').includes('no-store'));

  const myReportsRes = await request(app)
    .get('/api/fraud/reports/my')
    .set('Authorization', `Bearer ${candToken}`)
    .expect(200);
  assert.ok((myReportsRes.headers['cache-control'] || '').includes('no-store'));

  const modCompaniesRes = await request(app)
    .get('/api/moderator/companies')
    .set('Authorization', `Bearer ${modToken}`)
    .expect(200);
  assert.ok((modCompaniesRes.headers['cache-control'] || '').includes('no-store'));

  // Built client static assets: long immutable cache on hashed assets, no-cache on index.html
  const clientDistDir = path.resolve(process.cwd(), 'client/dist');
  const assetsDir = path.join(clientDistDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    const jsAsset = fs
      .readdirSync(assetsDir)
      .find((f) => /^index-[A-Za-z0-9_-]{6,}\.js$/.test(f));
    if (jsAsset) {
      const assetRes = await request(app).get(`/assets/${jsAsset}`).expect(200);
      assert.equal(assetRes.headers['cache-control'], 'public, max-age=31536000, immutable');
    }
    const htmlRes = await request(app).get('/').expect(200);
    assert.equal(htmlRes.headers['cache-control'], 'no-cache, must-revalidate');
    if (fs.existsSync(path.join(clientDistDir, 'favicon.svg'))) {
      const favRes = await request(app).get('/favicon.svg').expect(200);
      assert.equal(favRes.headers['cache-control'], 'public, max-age=3600');
    }
  }
});

test('27. GeminiBackendAnalyzer enforces timeout fallback and bounded LRU cache for OK responses', async () => {
  const { GeminiBackendAnalyzer } = await import('../src/services/riskDetection.js');
  let callCount = 0;

  const analyzer = new GeminiBackendAnalyzer('test-key', 'gemini-test', {
    timeoutMs: 250,
    cacheMaxEntries: 2,
    cacheTtlMs: 5000,
    generateContentFn: async ({ contents }) => {
      callCount += 1;
      return JSON.stringify({
        extractedSummary: { claimedCompany: `Co-${callCount}-${contents.length}` },
        suspiciousSignalsExplanation: ['Checked'],
        discrepancyNotes: [],
        recommendedNextSteps: ['Verify'],
      });
    },
  });

  const makeInput = (tag: string) => ({
    redactedText: `Offer text ${tag}`,
    verdict: 'UNVERIFIED' as const,
    deterministicSignals: [],
    blacklistMatches: [],
  });

  const r1 = await analyzer.analyze(makeInput('alpha'));
  const r2 = await analyzer.analyze(makeInput('alpha'));
  assert.equal(r1.providerStatus, 'OK');
  assert.equal(r2.providerStatus, 'OK');
  assert.equal(callCount, 1);
  assert.deepEqual(r2, r1);

  // Add beta -> size=2 (alpha, beta), access alpha -> MRU order (beta, alpha), add gamma -> evicts beta
  await analyzer.analyze(makeInput('beta'));
  assert.equal(callCount, 2);
  await analyzer.analyze(makeInput('alpha'));
  assert.equal(callCount, 2);
  await analyzer.analyze(makeInput('gamma'));
  assert.equal(callCount, 3);
  await analyzer.analyze(makeInput('alpha'));
  assert.equal(callCount, 3); // alpha still cached
  await analyzer.analyze(makeInput('beta'));
  assert.equal(callCount, 4); // beta was LRU-evicted

  // Timeout and errors return FAILED fallback and are never cached
  let slowCalls = 0;
  const timeoutAnalyzer = new GeminiBackendAnalyzer('test-key', 'gemini-test', {
    timeoutMs: 25,
    cacheMaxEntries: 5,
    cacheTtlMs: 5000,
    generateContentFn: async () => {
      slowCalls += 1;
      if (slowCalls === 1) {
        await new Promise((r) => setTimeout(r, 120));
      }
      return JSON.stringify({
        suspiciousSignalsExplanation: ['Recovered'],
        discrepancyNotes: [],
        recommendedNextSteps: [],
      });
    },
  });

  const timedOut = await timeoutAnalyzer.analyze(makeInput('slow'));
  assert.equal(timedOut.providerStatus, 'FAILED');
  assert.equal(
    timedOut.errorMessage,
    'AI analysis is unavailable right now. Deterministic risk checks remain active.'
  );
  assert.equal(slowCalls, 1);

  const recovered = await timeoutAnalyzer.analyze(makeInput('slow'));
  assert.equal(recovered.providerStatus, 'OK');
  assert.equal(slowCalls, 2);
});

test('28. Single-pass PDF validation and SHA-256 parse cache preserve integrity checks', async () => {
  const { inspectAndHashPdf, PdfValidationError } = await import('../src/security/pdf.js');
  const uniqueDoc = await PDFDocument.create();
  uniqueDoc
    .addPage([420, 420])
    .drawText(`Unique Single Pass Offer ${Date.now()}`, { x: 40, y: 360, size: 12 });
  const pdfBuf = Buffer.from(await uniqueDoc.save());

  const full1 = await inspectAndHashPdf(pdfBuf);
  const full2 = await inspectAndHashPdf(pdfBuf);
  assert.equal(full1.sha256, full2.sha256);
  assert.equal(full1.pageCount, 1);
  assert.ok(full1.extractedText.includes('Unique Single Pass Offer'));
  assert.equal(full2.extractedText, full1.extractedText);

  // Separate cache slot when skipTextExtraction is enabled
  const light = await inspectAndHashPdf(pdfBuf, { skipTextExtraction: true });
  assert.equal(light.sha256, full1.sha256);
  assert.equal(light.pageCount, 1);
  assert.equal(light.extractedText, '');

  // Malformed PDF body after %PDF- header must still reject
  await assert.rejects(
    () => inspectAndHashPdf(Buffer.from('%PDF-1.7\n%%corrupt-single-pass')),
    (err: unknown) => err instanceof PdfValidationError && err.code === 'MALFORMED_PDF'
  );
});

test('29. DB optimizations: pagination, scoped fraud company query, batched blacklist, knownOffer expiry, SQLite indexes', async () => {
  const { app, store, loginAs } = await createTestContext();

  // Verify SQLite secondary indexes exist
  const indexRows = (
    store as unknown as { db: { prepare: (s: string) => { all: () => { name: string }[] } } }
  ).db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`)
    .all();
  const indexNames = new Set(indexRows.map((r) => r.name));
  for (const expected of [
    'idx_offers_company_created',
    'idx_offers_candidate_email_created',
    'idx_fraud_reports_company_created',
    'idx_blacklist_active_approved',
    'idx_audit_logs_company_action_created',
  ]) {
    assert.ok(indexNames.has(expected), `Missing index ${expected}`);
  }

  // Pagination on issued offers via HTTP & store
  const hrToken = await loginAs('hr@northstar-demo.example');
  const modToken = await loginAs('moderator@offertrust.demo');

  for (let i = 1; i <= 3; i++) {
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]).drawText(`Paginated Offer ${i}`, { x: 40, y: 300, size: 12 });
    const bytes = Buffer.from(await doc.save());
    await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${hrToken}`)
      .field('offerReference', `NS-PAGE-2026-${i}`)
      .field('candidateName', `Candidate ${i}`)
      .field('candidateEmail', `page${i}@example.com`)
      .field('roleTitle', 'Backend Engineer')
      .field('baseSalary', '120000')
      .field('bonus', '10000')
      .field('ctc', '130000')
      .field('currency', 'USD')
      .field('joiningDate', '2027-02-01')
      .field('issuanceDate', '2026-11-29')
      .field('expiryDate', '2027-04-01')
      .attach('pdf', bytes, `page${i}.pdf`)
      .expect(201);
  }

  const page1 = await request(app)
    .get('/api/offers/issued?limit=2&offset=0')
    .set('Authorization', `Bearer ${hrToken}`)
    .expect(200);
  const page2 = await request(app)
    .get('/api/offers/issued?limit=2&offset=2')
    .set('Authorization', `Bearer ${hrToken}`)
    .expect(200);
  assert.equal(page1.body.offers.length, 2);
  assert.ok(page2.body.offers.length >= 2);
  assert.notEqual(page1.body.offers[0].id, page2.body.offers[0].id);

  // Scoped company fraud report query + pagination
  const candToken = await loginAs('candidate@demo-candidate.example');
  await request(app)
    .post('/api/fraud/reports')
    .set('Authorization', `Bearer ${candToken}`)
    .send({
      indicatorType: 'EMAIL',
      rawValue: 'fake-desk@northstar-demo.example',
      companyNameClaimed: 'Northstar',
      description: 'Suspicious impersonator contacting candidates via unverified channel.',
      evidenceSummary: 'Received fee request demanding $250 processing charge.',
    })
    .expect(201);

  const adminToken = await loginAs('admin@northstar-demo.example');
  const scopedReports = await request(app)
    .get('/api/fraud/company-reports?limit=1&offset=0')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
  assert.equal(scopedReports.body.reports.length, 1);

  // Batched blacklist matching deduplicates repeated indicators
  const reportList = await request(app)
    .get('/api/moderator/fraud-reports?limit=10')
    .set('Authorization', `Bearer ${modToken}`)
    .expect(200);
  const pendingRep = reportList.body.reports.find(
    (r: { normalizedValue: string; status: string }) =>
      r.normalizedValue === 'fake-desk@northstar-demo.example' && r.status === 'PENDING'
  );
  assert.ok(pendingRep);
  await request(app)
    .post(`/api/moderator/fraud-reports/${pendingRep.id}/moderate`)
    .set('Authorization', `Bearer ${modToken}`)
    .send({ decision: 'APPROVE', reason: 'Confirmed fraudulent fee solicitation.' })
    .expect(200);

  const matches = await store.findBlacklistMatches([
    { type: 'EMAIL', normalizedValue: 'fake-desk@northstar-demo.example' },
    { type: 'EMAIL', normalizedValue: 'fake-desk@northstar-demo.example' },
    { type: 'DOMAIN', normalizedValue: 'nonexistent-scam.example' },
  ]);
  assert.equal(matches.length, 1);

  // markOfferExpiredIfNeeded with knownOffer skips redundant DB lookup when unexpired
  const sampleOffer = page1.body.offers[0];
  let getByIdCalls = 0;
  const origGetById = store.getOfferById.bind(store);
  store.getOfferById = async (id: string) => {
    getByIdCalls += 1;
    return origGetById(id);
  };
  try {
    const unchanged = await store.markOfferExpiredIfNeeded(sampleOffer.id, sampleOffer);
    assert.equal(unchanged?.status, 'ACTIVE');
    assert.equal(getByIdCalls, 0);

    const pastKnown = { ...sampleOffer, expiryDate: '2020-01-01', status: 'ACTIVE' as const };
    const expired = await store.markOfferExpiredIfNeeded(sampleOffer.id, pastKnown);
    assert.equal(expired?.status, 'EXPIRED');
    assert.equal(getByIdCalls, 0);
  } finally {
    store.getOfferById = origGetById;
  }

  const persistedExpired = await store.getOfferById(sampleOffer.id);
  assert.equal(persistedExpired?.status, 'EXPIRED');
});

test('30. Unknown /api/* 404 JSON, frame-ancestors CSP, async error handler, and integrity checks in standing & shares', async () => {
  const { verifyCompanyHmac, verifyOfferHmac } = await import('../src/security/crypto.js');
  const { config } = await import('../src/config.js');
  const { app, store, loginAs } = await createTestContext();

  // Default CSP frame-ancestors includes Google AI Studio origins and omits X-Frame-Options
  const healthRes = await request(app).get('/api/health').expect(200);
  const csp = healthRes.headers['content-security-policy'] || '';
  assert.ok(csp.includes('https://aistudio.google.com'));
  assert.ok(csp.includes('https://*.ai.studio'));
  assert.equal(healthRes.headers['x-frame-options'], undefined);

  // Unknown /api/* routes return JSON 404
  const unknownGet = await request(app).get('/api/does-not-exist').expect(404);
  assert.equal(unknownGet.body.code, 'NOT_FOUND');
  const unknownPost = await request(app).post('/api/does-not-exist/sub').send({}).expect(404);
  assert.equal(unknownPost.body.code, 'NOT_FOUND');

  // AsyncHandler forwards rejected promises from GET /api/auth/me to central 500 JSON handler
  const candToken = await loginAs('candidate@offertrust.demo');
  const dbHandle = (
    store as unknown as { db: { prepare: (sql: string) => { run: (...args: unknown[]) => void } } }
  ).db;
  // Trigger unhandled error via wrapped getOfferById on GET /api/offers/:offerId
  const origGetOfferById = store.getOfferById.bind(store);
  store.getOfferById = async () => {
    throw new Error('Simulated async DB failure');
  };
  try {
    const errRes = await request(app)
      .get('/api/offers/demo_offer_verified_1')
      .set('Authorization', `Bearer ${candToken}`)
      .expect(500);
    assert.equal(errRes.body.code, 'INTERNAL_ERROR');
  } finally {
    store.getOfferById = origGetOfferById;
  }

  // verifyCompanyHmac & verifyOfferHmac helpers + standing enforcement across verify, shares, and requireActiveIssuer
  const company = await store.getCompanyById('demo_company_northstar');
  const offer = await store.getOfferById('demo_offer_verified_1');
  assert.ok(company && offer);
  assert.equal(verifyCompanyHmac(config.hmacSecret, company), true);
  assert.equal(verifyCompanyHmac(config.hmacSecret, { ...company, status: 'SUSPENDED' }), false);
  assert.equal(verifyOfferHmac(config.hmacSecret, offer), true);
  assert.equal(verifyOfferHmac(config.hmacSecret, { ...offer, currentPdfSha256: '0'.repeat(64) }), false);

  const prevHmacEnv = process.env.APP_HMAC_SECRET;
  process.env.APP_HMAC_SECRET = 'enabled-for-integrity-standing-test-secret';
  try {
    // Create valid share while HMAC is intact
    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${candToken}`)
      .send({
        offerId: offer.id,
        recipientEmail: 'mentor@trusted.example',
        allowedFields: ['role'],
        expiresInDays: 5,
      })
      .expect(201);

    // Tamper offer integrity_hmac directly in SQLite -> share viewing, creation & verification fail cleanly
    const origOfferHmac = offer.integrityHmac!;
    dbHandle.prepare('UPDATE offers SET integrity_hmac = ? WHERE id = ?').run('bad_hmac', offer.id);

    const viewTamperedOffer = await request(app)
      .post(`/api/shares/view/${shareRes.body.shareToken}`)
      .send({ recipientEmail: 'mentor@trusted.example', demoOtp: shareRes.body.demoRecipientOtp })
      .expect(410);
    assert.equal(viewTamperedOffer.body.code, 'INTEGRITY_ERROR');

    const createTamperedOffer = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${candToken}`)
      .send({
        offerId: offer.id,
        recipientEmail: 'mentor2@trusted.example',
        allowedFields: ['role'],
        expiresInDays: 5,
      })
      .expect(409);
    assert.equal(createTamperedOffer.body.code, 'INTEGRITY_ERROR');

    const origPdf = await request(app).get('/api/demo/sample-pdf/original').expect(200);
    const verifyTamperedOffer = await request(app)
      .post('/api/offers/verify')
      .attach('pdf', origPdf.body, 'orig.pdf')
      .expect(200);
    assert.equal(verifyTamperedOffer.body.verdict, 'ISSUER_SUSPENDED');

    // Restore offer HMAC, tamper company HMAC -> requireActiveIssuer and share viewing reject with INTEGRITY_ERROR
    dbHandle.prepare('UPDATE offers SET integrity_hmac = ? WHERE id = ?').run(origOfferHmac, offer.id);
    dbHandle
      .prepare('UPDATE companies SET integrity_hmac = ? WHERE id = ?')
      .run('bad_company_hmac', company.id);

    const viewTamperedCo = await request(app)
      .post(`/api/shares/view/${shareRes.body.shareToken}`)
      .send({ recipientEmail: 'mentor@trusted.example', demoOtp: shareRes.body.demoRecipientOtp })
      .expect(410);
    assert.equal(viewTamperedCo.body.code, 'INTEGRITY_ERROR');

    const hrToken = await loginAs('hr@northstar-demo.example');
    const revokeTamperedCo = await request(app)
      .post(`/api/offers/${offer.id}/revoke`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ reason: 'Testing tampered company standing guard' })
      .expect(403);
    assert.equal(revokeTamperedCo.body.code, 'INTEGRITY_ERROR');
  } finally {
    if (prevHmacEnv === undefined) delete process.env.APP_HMAC_SECRET;
    else process.env.APP_HMAC_SECRET = prevHmacEnv;
  }
});

test('31. DOMAIN fraud reports for public email providers and subdomains are rejected with PUBLIC_PROVIDER_DOMAIN', async () => {
  const { app, loginAs } = await createTestContext();
  const candToken = await loginAs('candidate@offertrust.demo');

  for (const domainInput of ['gmail.com', 'mail.gmail.com', 'https://sub.yahoo.co.in/jobs']) {
    const res = await request(app)
      .post('/api/fraud/reports')
      .set('Authorization', `Bearer ${candToken}`)
      .send({
        indicatorType: 'DOMAIN',
        rawValue: domainInput,
        description: 'Attempting to report a public email provider domain instead of individual address.',
        evidenceSummary: 'Sample screenshot showing recruiter used free webmail.',
      })
      .expect(400);
    assert.equal(res.body.code, 'PUBLIC_PROVIDER_DOMAIN');
  }

  // Individual scammer EMAIL on a public provider remains reportable
  const okEmailReport = await request(app)
    .post('/api/fraud/reports')
    .set('Authorization', `Bearer ${candToken}`)
    .send({
      indicatorType: 'EMAIL',
      rawValue: 'fake-hr-desk@gmail.com',
      description: 'Individual gmail account asking candidates for $300 training fee.',
      evidenceSummary: 'Offer attachment + email header demanding deposit.',
    })
    .expect(201);
  assert.equal(okEmailReport.body.report.normalizedValue, 'fake-hr-desk@gmail.com');
});
