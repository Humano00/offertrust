import type {
  CompanyStatus,
  OfferRecord,
  UserProfile,
  VerificationResultResponse,
  VerificationVerdict,
} from '../../../shared/types.js';
import { inspectAndHashPdf } from '../security/pdf.js';
import { normalizeDomain } from '../security/validators.js';
import type { DataStore } from '../store/types.js';
import { checkOfferIssuerStanding } from './issuerStanding.js';
import { runRiskAndAiPipeline, type AiAnalyzer } from './riskDetection.js';

export interface VerifyUploadedOfferParams {
  store: DataStore;
  aiAnalyzer: AiAnalyzer;
  pdfBuffer: Buffer;
  offerReference?: string;
  companyDomain?: string;
  senderEmail?: string;
  includeAi: boolean;
  viewer?: UserProfile;
}

/**
 * Verifies an uploaded candidate offer PDF against authenticated issuer records
 * by exact SHA-256 hash, falling back to scoped reference + domain matching
 * only to surface NOT_ORIGINAL or REVOKED without granting VERIFIED.
 */
export async function verifyUploadedOffer(
  params: VerifyUploadedOfferParams
): Promise<VerificationResultResponse> {
  const offerReference = params.offerReference?.trim() || '';
  const companyDomain = params.companyDomain ? normalizeDomain(params.companyDomain) : '';
  const senderEmail = params.senderEmail?.trim() || '';

  const pdfMeta = await inspectAndHashPdf(params.pdfBuffer);

  let verdict: VerificationVerdict = 'UNVERIFIED';
  let explanation =
    'No matching authenticated issuer record was found for this PDF SHA-256 hash.';
  let coldStartGuidance: string | undefined;
  let matchedOffer: OfferRecord | null = null;
  let companyStatus: CompanyStatus = 'PENDING';

  // 1. Exact SHA-256 lookup across all versions
  const versionMatch = await params.store.findOfferVersionBySha256(pdfMeta.sha256);

  if (versionMatch) {
    matchedOffer =
      (await params.store.markOfferExpiredIfNeeded(versionMatch.offer.id, versionMatch.offer)) ||
      versionMatch.offer;
    const standing = await checkOfferIssuerStanding(params.store, matchedOffer, params.viewer);
    companyStatus = standing.companyStatus;

    if (standing.reason === 'INTEGRITY_ERROR') {
      verdict = 'ISSUER_SUSPENDED';
      explanation =
        'Offer or issuer record failed server-side integrity verification. Contact OfferTrust support.';
    } else if (!standing.ok) {
      verdict = 'ISSUER_SUSPENDED';
      explanation =
        standing.companyStatus !== 'APPROVED'
          ? `The issuing company's verification status is currently ${standing.companyStatus}.`
          : 'The HR account that issued this offer is currently suspended or deactivated.';
    } else if (matchedOffer.status === 'REVOKED') {
      verdict = 'REVOKED';
      explanation =
        'This offer PDF matches a registered record, but the issuer has REVOKED this offer.';
    } else if (versionMatch.version.version < matchedOffer.currentVersion) {
      verdict = 'REVISED';
      explanation = `This PDF matches version v${versionMatch.version.version}, which has been superseded by v${matchedOffer.currentVersion}. Request the latest PDF from your HR contact.`;
    } else if (matchedOffer.status === 'EXPIRED') {
      verdict = 'EXPIRED';
      explanation = `This offer expired on ${matchedOffer.expiryDate}.`;
    } else {
      verdict = 'VERIFIED';
      explanation =
        'Exact SHA-256 cryptographic hash matches an active offer record issued by an approved employer.';
    }
  } else if (offerReference && companyDomain) {
    // 2. Scoped Reference + Company Domain lookup ONLY to inform NOT_ORIGINAL — never grants VERIFIED
    //    and never leaks company/date metadata unless exact hash matched or authenticated owner.
    const refOffer = await params.store.getOfferByReference(offerReference, companyDomain);
    if (refOffer) {
      const [expChecked, company] = await Promise.all([
        params.store.markOfferExpiredIfNeeded(refOffer.id, refOffer),
        params.store.getCompanyById(refOffer.companyId),
      ]);
      matchedOffer = expChecked || refOffer;
      companyStatus = company?.status ?? 'SUSPENDED';

      if (matchedOffer.status === 'REVOKED') {
        verdict = 'REVOKED';
        explanation =
          'The referenced offer record has been REVOKED by the issuer, and the uploaded PDF hash does not match.';
      } else {
        verdict = 'NOT_ORIGINAL';
        explanation =
          'An offer record exists for the supplied reference and domain, but the uploaded PDF SHA-256 hash does NOT match the issuer’s record. Note: Re-saving, printing to PDF, or adding annotations alters the file hash and does not automatically prove fraud — ask HR to verify or resend the original file.';
      }
    }
  }

  if (verdict === 'UNVERIFIED') {
    coldStartGuidance =
      offerReference && !companyDomain
        ? 'UNVERIFIED: When checking by offer reference, also provide the employer’s corporate domain. Note that UNVERIFIED does not automatically mean fraudulent — many employers are not yet registered.'
        : 'UNVERIFIED does not automatically mean this offer is fraudulent. Most employers are not yet registered on OfferTrust. You can review deterministic risk checks below or invite the employer to register.';
  }

  const isAuthorizedOwner = Boolean(
    matchedOffer &&
      params.viewer &&
      params.viewer.email.toLowerCase() === matchedOffer.candidateEmailNormalized
  );

  const canExposeRecordSummary = Boolean(versionMatch) || isAuthorizedOwner;

  const riskResult = await runRiskAndAiPipeline({
    store: params.store,
    aiAnalyzer: params.aiAnalyzer,
    extractedText: pdfMeta.extractedText,
    senderEmail: senderEmail || undefined,
    verdict,
    ownerOffer: isAuthorizedOwner && matchedOffer ? matchedOffer : undefined,
    includeAi: params.includeAi,
  });

  // Never leak candidate PII, salary, or unauthenticated issuer metadata!
  return {
    verdict,
    explanation,
    coldStartGuidance,
    uploadedPdfSha256: pdfMeta.sha256,
    pageCount: pdfMeta.pageCount,
    fileSizeBytes: pdfMeta.sizeBytes,
    isAuthorizedOwner,
    publicRecordSummary:
      matchedOffer && verdict !== 'UNVERIFIED'
        ? {
            companyName: canExposeRecordSummary ? matchedOffer.companyName : undefined,
            status: matchedOffer.status,
            companyStatus,
            issuanceDate: canExposeRecordSummary ? matchedOffer.issuanceDate : undefined,
            expiryDate: canExposeRecordSummary ? matchedOffer.expiryDate : undefined,
            currentVersion: canExposeRecordSummary ? matchedOffer.currentVersion : undefined,
            isDemo: matchedOffer.isDemo,
          }
        : undefined,
    privateOfferDetails: isAuthorizedOwner && matchedOffer ? matchedOffer : undefined,
    deterministicSignals: riskResult.deterministicSignals,
    blacklistMatches: riskResult.blacklistMatches,
    aiAnalysis: riskResult.aiAnalysis,
  };
}
