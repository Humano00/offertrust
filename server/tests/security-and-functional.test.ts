import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { inject as request } from './httpInject.js';
import { createApp } from '../src/app.js';
import { SqliteDataStore } from '../src/store/sqliteStore.js';
import { LocalDemoAuthVerifier } from '../src/auth/authProvider.js';
import { generateSampleOfferPdf } from '../src/security/pdf.js';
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
