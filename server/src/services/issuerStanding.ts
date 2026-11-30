import type {
  Company,
  CompanyStatus,
  HrMember,
  OfferRecord,
  UserProfile,
} from '../../../shared/types.js';
import { config } from '../config.js';
import { verifyCompanyHmac, verifyOfferHmac } from '../security/crypto.js';
import type { DataStore } from '../store/types.js';

export type IssuerStandingFailureReason =
  | 'NO_COMPANY'
  | 'INTEGRITY_ERROR'
  | 'COMPANY_NOT_APPROVED'
  | 'ISSUER_SUSPENDED';

export interface IssuerStandingResult {
  ok: boolean;
  reason?: IssuerStandingFailureReason;
  company: Company | null;
  companyStatus: CompanyStatus | 'SUSPENDED';
  companyIntegrityOk: boolean;
  offerIntegrityOk: boolean;
  hrSuspended: boolean;
}

export function isHmacVerificationEnabled(): boolean {
  return Boolean(process.env.APP_HMAC_SECRET) || config.nodeEnv === 'production';
}

/**
 * Single authoritative evaluation of issuer & record integrity standing:
 * - Company exists and (when HMAC enforcement is enabled) has a valid COMPANY_V1 integrity tag
 * - Company is APPROVED by a moderator
 * - Issuing HR member is ACTIVE or issuing Company Admin matches company.adminUid
 * - Optional Offer record (when HMAC enforcement is enabled) has a valid OFFER_V1 integrity tag
 */
export function evaluateIssuerStanding(params: {
  company: Company | null;
  actorUser: UserProfile | null;
  hrMember: HrMember | null;
  actorUid: string;
  offer?: OfferRecord | null;
}): IssuerStandingResult {
  const { company, actorUser, hrMember, actorUid, offer } = params;
  const hmacEnabled = isHmacVerificationEnabled();

  if (!company) {
    return {
      ok: false,
      reason: 'NO_COMPANY',
      company: null,
      companyStatus: 'SUSPENDED',
      companyIntegrityOk: !hmacEnabled,
      offerIntegrityOk: offer ? !hmacEnabled : true,
      hrSuspended: true,
    };
  }

  const companyIntegrityOk = !hmacEnabled || verifyCompanyHmac(config.hmacSecret, company);
  const offerIntegrityOk = offer
    ? !hmacEnabled || verifyOfferHmac(config.hmacSecret, offer)
    : true;

  const isCompanyAdminIssuer = Boolean(
    company.adminUid === actorUid &&
      actorUser &&
      actorUser.role === 'COMPANY_ADMIN' &&
      actorUser.companyId === company.id
  );
  const isHrIssuerActive = Boolean(
    hrMember &&
      hrMember.status === 'ACTIVE' &&
      actorUser &&
      actorUser.role === 'HR' &&
      actorUser.hrStatus === 'ACTIVE' &&
      actorUser.companyId === company.id
  );
  const hrSuspended = !isCompanyAdminIssuer && !isHrIssuerActive;

  if (!companyIntegrityOk || !offerIntegrityOk) {
    return {
      ok: false,
      reason: 'INTEGRITY_ERROR',
      company,
      companyStatus: company.status,
      companyIntegrityOk,
      offerIntegrityOk,
      hrSuspended,
    };
  }

  if (company.status !== 'APPROVED') {
    return {
      ok: false,
      reason: 'COMPANY_NOT_APPROVED',
      company,
      companyStatus: company.status,
      companyIntegrityOk,
      offerIntegrityOk,
      hrSuspended,
    };
  }

  if (hrSuspended) {
    return {
      ok: false,
      reason: 'ISSUER_SUSPENDED',
      company,
      companyStatus: company.status,
      companyIntegrityOk,
      offerIntegrityOk,
      hrSuspended,
    };
  }

  return {
    ok: true,
    company,
    companyStatus: company.status,
    companyIntegrityOk,
    offerIntegrityOk,
    hrSuspended: false,
  };
}

export async function checkActorIssuerStanding(
  store: DataStore,
  actorUser: UserProfile
): Promise<IssuerStandingResult> {
  if (!actorUser.companyId) {
    return evaluateIssuerStanding({
      company: null,
      actorUser,
      hrMember: null,
      actorUid: actorUser.uid,
    });
  }

  const [company, hrMember] = await Promise.all([
    store.getCompanyById(actorUser.companyId),
    actorUser.role === 'HR'
      ? store.getHrMember(actorUser.companyId, actorUser.uid)
      : Promise.resolve(null),
  ]);

  return evaluateIssuerStanding({
    company,
    actorUser,
    hrMember,
    actorUid: actorUser.uid,
  });
}

export async function checkOfferIssuerStanding(
  store: DataStore,
  offer: OfferRecord,
  cachedActorUser?: UserProfile
): Promise<IssuerStandingResult> {
  const [company, hrMember, actorUser] = await Promise.all([
    store.getCompanyById(offer.companyId),
    store.getHrMember(offer.companyId, offer.issuedByUid),
    cachedActorUser && cachedActorUser.uid === offer.issuedByUid
      ? Promise.resolve(cachedActorUser)
      : store.getUserByUid(offer.issuedByUid),
  ]);

  return evaluateIssuerStanding({
    company,
    actorUser,
    hrMember,
    actorUid: offer.issuedByUid,
    offer,
  });
}
