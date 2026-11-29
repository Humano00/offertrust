import { config } from '../config.js';
import {
  computeCompanyHmac,
  computeOfferHmac,
  generateId,
  sha256Buffer,
  sha256String,
} from '../security/crypto.js';
import { generateSampleOfferPdf } from '../security/pdf.js';
import type { DataStore } from '../store/types.js';

export interface DemoPdfBundle {
  originalPdf: Buffer;
  modifiedPdf: Buffer;
  revokedPdf: Buffer;
  scamPdf: Buffer;
  demoShareToken: string;
  demoShareOtp: string;
}

let cachedBundle: DemoPdfBundle | null = null;

export async function buildDemoPdfBundle(): Promise<DemoPdfBundle> {
  if (cachedBundle) return cachedBundle;

  const originalPdf = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-8841',
    candidateName: 'Aarav Mehta',
    candidateEmail: 'candidate@offertrust.demo',
    roleTitle: 'Senior Backend Engineer',
    baseSalary: 'USD 145,000',
    bonus: 'USD 20,000',
    ctc: 'USD 165,000',
    joiningDate: '2026-12-15',
    issuanceDate: '2026-11-20',
    expiryDate: '2027-01-31',
    hrEmail: 'hr@northstar-demo.example',
  });

  // Modified version with altered compensation and extra note -> produces DIFFERENT SHA-256!
  const modifiedPdf = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-8841',
    candidateName: 'Aarav Mehta',
    candidateEmail: 'candidate@offertrust.demo',
    roleTitle: 'Senior Backend Engineer',
    baseSalary: 'USD 195,000',
    bonus: 'USD 40,000',
    ctc: 'USD 235,000',
    joiningDate: '2026-12-15',
    issuanceDate: '2026-11-20',
    expiryDate: '2027-01-31',
    hrEmail: 'hr@northstar-demo.example',
    extraNote: 'Modified compensation figure (for NOT_ORIGINAL demo verification).',
  });

  const revokedPdf = await generateSampleOfferPdf({
    companyName: 'Northstar Systems (DEMO)',
    companyDomain: 'northstar-demo.example',
    offerReference: 'NS-2026-8802',
    candidateName: 'Aarav Mehta',
    candidateEmail: 'candidate@offertrust.demo',
    roleTitle: 'Platform Engineer',
    baseSalary: 'USD 130,000',
    bonus: 'USD 15,000',
    ctc: 'USD 145,000',
    joiningDate: '2026-12-01',
    issuanceDate: '2026-11-01',
    expiryDate: '2027-01-15',
    hrEmail: 'hr@northstar-demo.example',
  });

  const scamPdf = await generateSampleOfferPdf({
    companyName: 'Apex Global Staffing (Unregistered)',
    companyDomain: 'apex-recruit-alerts.example',
    offerReference: 'UNREG-9901',
    candidateName: 'Aarav Mehta',
    candidateEmail: 'candidate@offertrust.demo',
    roleTitle: 'Cloud Architect',
    baseSalary: 'USD 210,000',
    bonus: 'USD 30,000',
    ctc: 'USD 240,000',
    joiningDate: '2026-12-10',
    issuanceDate: '2026-11-28',
    expiryDate: '2026-12-02',
    hrEmail: 'hr.fasttrack.desk@gmail.com',
    extraNote:
      'IMPORTANT: Pay refundable security deposit and registration fee of $250 via wire transfer within 24 hours or offer will be cancelled immediately. Contact talent@scam-recruiter.example.',
  });

  cachedBundle = {
    originalPdf,
    modifiedPdf,
    revokedPdf,
    scamPdf,
    demoShareToken: 'demo-share-northstar-ns20268841-sample-token',
    demoShareOtp: '482910',
  };
  return cachedBundle;
}

export async function seedDemoDataIfEmpty(store: DataStore): Promise<DemoPdfBundle> {
  const bundle = await buildDemoPdfBundle();
  const existing = await store.getCompanyByDomain('northstar-demo.example');
  if (existing) {
    return bundle;
  }

  const now = new Date().toISOString();
  const moderatorUid = 'demo_moderator_1';
  const adminUid = 'demo_company_admin_1';
  const hrUid = 'demo_hr_1';
  const candidateUid = 'demo_candidate_1';
  const companyId = 'demo_company_northstar';

  await store.upsertUser({
    uid: moderatorUid,
    email: 'moderator@offertrust.demo',
    emailVerified: true,
    displayName: 'OfferTrust Moderator (DEMO)',
    role: 'MODERATOR',
    companyId: null,
    hrStatus: null,
    isDemo: true,
    createdAt: now,
  });

  await store.upsertUser({
    uid: candidateUid,
    email: 'candidate@offertrust.demo',
    emailVerified: true,
    displayName: 'Aarav Mehta (DEMO)',
    role: 'CANDIDATE',
    companyId: null,
    hrStatus: null,
    isDemo: true,
    createdAt: now,
  });

  const companyBase = {
    id: companyId,
    name: 'Northstar Systems (DEMO)',
    domain: 'northstar-demo.example',
    registrationEmail: 'admin@northstar-demo.example',
    website: 'https://northstar-demo.example',
    status: 'PENDING' as const,
    adminUid,
    adminEmail: 'admin@northstar-demo.example',
    isDemo: true,
    createdAt: now,
    updatedAt: now,
  };

  await store.createCompanyRegistration(
    {
      ...companyBase,
      integrityHmac: computeCompanyHmac(config.hmacSecret, {
        id: companyBase.id,
        domain: companyBase.domain,
        status: companyBase.status,
        adminUid: companyBase.adminUid,
      }),
    },
    {
      uid: adminUid,
      email: 'admin@northstar-demo.example',
      emailVerified: true,
      displayName: 'Priya Nair — Company Admin (DEMO)',
      role: 'COMPANY_ADMIN',
      companyId,
      hrStatus: null,
      isDemo: true,
      createdAt: now,
    },
    {
      id: generateId('audit'),
      actorUid: adminUid,
      actorEmail: 'admin@northstar-demo.example',
      actorRole: 'COMPANY_ADMIN',
      action: 'COMPANY_REGISTERED',
      targetType: 'COMPANY',
      targetId: companyId,
      companyId,
      metadata: { isDemo: true },
      createdAt: now,
    }
  );

  await store.moderateCompany(
    companyId,
    'APPROVED',
    moderatorUid,
    'DEMO ONLY: Pre-approved demo company for testing OfferTrust verification.',
    {
      id: generateId('audit'),
      actorUid: moderatorUid,
      actorEmail: 'moderator@offertrust.demo',
      actorRole: 'MODERATOR',
      action: 'COMPANY_APPROVED',
      targetType: 'COMPANY',
      targetId: companyId,
      companyId,
      metadata: { isDemo: true },
      createdAt: now,
    }
  );

  await store.inviteOrAuthorizeHr(
    {
      uid: hrUid,
      companyId,
      email: 'hr@northstar-demo.example',
      displayName: 'Elena Rostova — HR Lead (DEMO)',
      status: 'ACTIVE',
      invitedBy: adminUid,
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: hrUid,
      email: 'hr@northstar-demo.example',
      emailVerified: true,
      displayName: 'Elena Rostova — HR Lead (DEMO)',
      role: 'HR',
      companyId,
      hrStatus: 'ACTIVE',
      isDemo: true,
      createdAt: now,
    },
    {
      id: generateId('audit'),
      actorUid: adminUid,
      actorEmail: 'admin@northstar-demo.example',
      actorRole: 'COMPANY_ADMIN',
      action: 'HR_AUTHORIZED',
      targetType: 'HR',
      targetId: hrUid,
      companyId,
      metadata: { hrEmail: 'hr@northstar-demo.example', isDemo: true },
      createdAt: now,
    }
  );

  const origSha256 = sha256Buffer(bundle.originalPdf);
  const revSha256 = sha256Buffer(bundle.revokedPdf);

  const offer1Id = 'demo_offer_verified_1';
  await store.createOfferAtomic({
    offer: {
      id: offer1Id,
      companyId,
      companyName: 'Northstar Systems (DEMO)',
      companyDomain: 'northstar-demo.example',
      offerReference: 'NS-2026-8841',
      candidateName: 'Aarav Mehta',
      candidateEmail: 'candidate@offertrust.demo',
      candidateEmailNormalized: 'candidate@offertrust.demo',
      roleTitle: 'Senior Backend Engineer',
      baseSalary: 145000,
      bonus: 20000,
      ctc: 165000,
      currency: 'USD',
      joiningDate: '2026-12-15',
      issuanceDate: '2026-11-20',
      expiryDate: '2027-01-31',
      status: 'ACTIVE',
      currentVersion: 1,
      currentPdfSha256: origSha256,
      issuedByUid: hrUid,
      issuedByEmail: 'hr@northstar-demo.example',
      versions: [
        {
          version: 1,
          pdfSha256: origSha256,
          roleTitle: 'Senior Backend Engineer',
          baseSalary: 145000,
          bonus: 20000,
          ctc: 165000,
          currency: 'USD',
          joiningDate: '2026-12-15',
          issuanceDate: '2026-11-20',
          expiryDate: '2027-01-31',
          issuedByUid: hrUid,
          issuedByEmail: 'hr@northstar-demo.example',
          createdAt: now,
        },
      ],
      isDemo: true,
      integrityHmac: computeOfferHmac(config.hmacSecret, {
        id: offer1Id,
        companyId,
        offerReference: 'NS-2026-8841',
        candidateEmailNormalized: 'candidate@offertrust.demo',
        currentVersion: 1,
        currentPdfSha256: origSha256,
        status: 'ACTIVE',
        issuanceDate: '2026-11-20',
        expiryDate: '2027-01-31',
      }),
      createdAt: now,
      updatedAt: now,
    },
    auditLog: {
      id: generateId('audit'),
      actorUid: hrUid,
      actorEmail: 'hr@northstar-demo.example',
      actorRole: 'HR',
      action: 'OFFER_ISSUED',
      targetType: 'OFFER',
      targetId: offer1Id,
      companyId,
      metadata: { offerReference: 'NS-2026-8841', isDemo: true },
      createdAt: now,
    },
  });

  const offer2Id = 'demo_offer_revoked_2';
  await store.createOfferAtomic({
    offer: {
      id: offer2Id,
      companyId,
      companyName: 'Northstar Systems (DEMO)',
      companyDomain: 'northstar-demo.example',
      offerReference: 'NS-2026-8802',
      candidateName: 'Aarav Mehta',
      candidateEmail: 'candidate@offertrust.demo',
      candidateEmailNormalized: 'candidate@offertrust.demo',
      roleTitle: 'Platform Engineer',
      baseSalary: 130000,
      bonus: 15000,
      ctc: 145000,
      currency: 'USD',
      joiningDate: '2026-12-01',
      issuanceDate: '2026-11-01',
      expiryDate: '2027-01-15',
      status: 'ACTIVE',
      currentVersion: 1,
      currentPdfSha256: revSha256,
      issuedByUid: hrUid,
      issuedByEmail: 'hr@northstar-demo.example',
      versions: [
        {
          version: 1,
          pdfSha256: revSha256,
          roleTitle: 'Platform Engineer',
          baseSalary: 130000,
          bonus: 15000,
          ctc: 145000,
          currency: 'USD',
          joiningDate: '2026-12-01',
          issuanceDate: '2026-11-01',
          expiryDate: '2027-01-15',
          issuedByUid: hrUid,
          issuedByEmail: 'hr@northstar-demo.example',
          createdAt: now,
        },
      ],
      isDemo: true,
      integrityHmac: computeOfferHmac(config.hmacSecret, {
        id: offer2Id,
        companyId,
        offerReference: 'NS-2026-8802',
        candidateEmailNormalized: 'candidate@offertrust.demo',
        currentVersion: 1,
        currentPdfSha256: revSha256,
        status: 'ACTIVE',
        issuanceDate: '2026-11-01',
        expiryDate: '2027-01-15',
      }),
      createdAt: now,
      updatedAt: now,
    },
    auditLog: {
      id: generateId('audit'),
      actorUid: hrUid,
      actorEmail: 'hr@northstar-demo.example',
      actorRole: 'HR',
      action: 'OFFER_ISSUED',
      targetType: 'OFFER',
      targetId: offer2Id,
      companyId,
      metadata: { offerReference: 'NS-2026-8802', isDemo: true },
      createdAt: now,
    },
  });

  await store.revokeOfferAtomic({
    offerId: offer2Id,
    companyId,
    reason: 'Superseded by updated Senior Backend Engineer role.',
    revokedAt: now,
    auditLog: {
      id: generateId('audit'),
      actorUid: hrUid,
      actorEmail: 'hr@northstar-demo.example',
      actorRole: 'HR',
      action: 'OFFER_REVOKED',
      targetType: 'OFFER',
      targetId: offer2Id,
      companyId,
      metadata: { offerReference: 'NS-2026-8802', isDemo: true },
      createdAt: now,
    },
  });

  // Seed one approved blacklist indicator for demo warnings
  const demoFraudId = 'demo_fraud_report_1';
  await store.createFraudReport(
    {
      id: demoFraudId,
      reporterUid: candidateUid,
      reporterEmail: 'candidate@offertrust.demo',
      indicatorType: 'EMAIL',
      rawValue: 'talent@scam-recruiter.example',
      normalizedValue: 'talent@scam-recruiter.example',
      companyNameClaimed: 'Apex Global Staffing',
      involvesVerifiedCompany: false,
      description: 'Requested $250 refundable security deposit before onboarding.',
      evidenceSummary: 'Offer PDF and email header requesting wire transfer.',
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateId('audit'),
      actorUid: candidateUid,
      actorEmail: 'candidate@offertrust.demo',
      actorRole: 'CANDIDATE',
      action: 'FRAUD_REPORT_SUBMITTED',
      targetType: 'FRAUD_REPORT',
      targetId: demoFraudId,
      createdAt: now,
    }
  );

  const reviewAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  await store.moderateFraudReport({
    reportId: demoFraudId,
    status: 'APPROVED',
    moderatorUid,
    reason: 'DEMO ONLY: Confirmed advance-fee recruitment indicator.',
    blacklistEntry: {
      id: 'demo_blacklist_1',
      indicatorType: 'EMAIL',
      normalizedValue: 'talent@scam-recruiter.example',
      reason: 'Advance-fee deposit demand confirmed during moderator review (DEMO).',
      sourceReportId: demoFraudId,
      involvesVerifiedCompany: false,
      approvedByUid: moderatorUid,
      approvedAt: now,
      nextReviewAt: reviewAt,
      active: true,
    },
    auditLog: {
      id: generateId('audit'),
      actorUid: moderatorUid,
      actorEmail: 'moderator@offertrust.demo',
      actorRole: 'MODERATOR',
      action: 'FRAUD_REPORT_APPROVED',
      targetType: 'FRAUD_REPORT',
      targetId: demoFraudId,
      createdAt: now,
    },
  });

  // Seed one sample share (with only company, role, and baseSalary selected — bonus & ctc hidden)
  const shareExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await store.createSalaryShare(
    {
      id: 'demo_share_1',
      tokenHash: sha256String(bundle.demoShareToken),
      offerId: offer1Id,
      offerVersion: 1,
      ownerUid: candidateUid,
      ownerEmail: 'candidate@offertrust.demo',
      recipientEmail: 'mentor@peer-review.example',
      allowedFields: ['company', 'role', 'baseSalary'],
      expiresAt: shareExpires,
      revoked: false,
      accessCount: 0,
      recipientVerifiedDemoOtp: bundle.demoShareOtp,
      createdAt: now,
    },
    {
      id: generateId('audit'),
      actorUid: candidateUid,
      actorEmail: 'candidate@offertrust.demo',
      actorRole: 'CANDIDATE',
      action: 'SALARY_SHARE_CREATED',
      targetType: 'SHARE',
      targetId: 'demo_share_1',
      createdAt: now,
    }
  );

  return bundle;
}
