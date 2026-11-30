import type { OfferRecord, OfferVersion } from '../../../../shared/types.js';
import { config } from '../../config.js';
import { computeOfferHmac } from '../../security/crypto.js';
import { StoreConflictError, StoreNotFoundError, resolveListPagination } from '../errors.js';
import type {
  CreateOfferInput,
  ListPaginationOptions,
  ReviseOfferInput,
  RevokeOfferInput,
} from '../types.js';
import type { SqliteContext } from './schema.js';

function mapOffer(row: Record<string, unknown>, versions: OfferVersion[]): OfferRecord {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    companyName: String(row.company_name),
    companyDomain: String(row.company_domain),
    offerReference: String(row.offer_reference),
    candidateName: String(row.candidate_name),
    candidateEmail: String(row.candidate_email),
    candidateEmailNormalized: String(row.candidate_email_normalized),
    roleTitle: String(row.role_title),
    baseSalary: Number(row.base_salary),
    bonus: Number(row.bonus),
    ctc: Number(row.ctc),
    currency: String(row.currency),
    joiningDate: String(row.joining_date),
    issuanceDate: String(row.issuance_date),
    expiryDate: String(row.expiry_date),
    status: row.status as OfferRecord['status'],
    currentVersion: Number(row.current_version),
    currentPdfSha256: String(row.current_pdf_sha256),
    issuedByUid: String(row.issued_by_uid),
    issuedByEmail: String(row.issued_by_email),
    revocationReason: row.revocation_reason ? String(row.revocation_reason) : undefined,
    revokedAt: row.revoked_at ? String(row.revoked_at) : undefined,
    versions,
    isDemo: Boolean(row.is_demo),
    integrityHmac: row.integrity_hmac ? String(row.integrity_hmac) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapOfferVersion(r: Record<string, unknown>): OfferVersion {
  return {
    version: Number(r.version),
    pdfSha256: String(r.pdf_sha256),
    roleTitle: String(r.role_title),
    baseSalary: Number(r.base_salary),
    bonus: Number(r.bonus),
    ctc: Number(r.ctc),
    currency: String(r.currency),
    joiningDate: String(r.joining_date),
    issuanceDate: String(r.issuance_date),
    expiryDate: String(r.expiry_date),
    issuedByUid: String(r.issued_by_uid),
    issuedByEmail: String(r.issued_by_email),
    revisionReason: r.revision_reason ? String(r.revision_reason) : undefined,
    createdAt: String(r.created_at),
  };
}

function loadOfferVersions(ctx: SqliteContext, offerId: string): OfferVersion[] {
  const rows = ctx.db
    .prepare('SELECT * FROM offer_versions WHERE offer_id = ? ORDER BY version ASC')
    .all(offerId) as Record<string, unknown>[];
  return rows.map((r) => mapOfferVersion(r));
}

function loadVersionsForOfferIds(
  ctx: SqliteContext,
  offerIds: string[]
): Map<string, OfferVersion[]> {
  const map = new Map<string, OfferVersion[]>();
  if (offerIds.length === 0) return map;
  const placeholders = offerIds.map(() => '?').join(', ');
  const rows = ctx.db
    .prepare(
      `SELECT * FROM offer_versions WHERE offer_id IN (${placeholders}) ORDER BY offer_id ASC, version ASC`
    )
    .all(...offerIds) as Record<string, unknown>[];
  for (const r of rows) {
    const oid = String(r.offer_id);
    const list = map.get(oid);
    const mapped = mapOfferVersion(r);
    if (list) list.push(mapped);
    else map.set(oid, [mapped]);
  }
  return map;
}

export async function createOfferAtomic(
  ctx: SqliteContext,
  input: CreateOfferInput
): Promise<OfferRecord> {
  const { offer, auditLog } = input;
  return ctx.runTransaction(() => {
    const dupRef = ctx.db
      .prepare('SELECT id FROM offers WHERE company_id = ? AND UPPER(offer_reference) = UPPER(?)')
      .get(offer.companyId, offer.offerReference);
    if (dupRef) {
      throw new StoreConflictError(
        `Offer reference "${offer.offerReference}" already exists for this company.`,
        'DUPLICATE_OFFER_REFERENCE'
      );
    }

    const dupHash = ctx.db
      .prepare('SELECT offer_id FROM offer_versions WHERE pdf_sha256 = ?')
      .get(offer.currentPdfSha256);
    if (dupHash) {
      throw new StoreConflictError(
        'An offer with this exact PDF SHA-256 hash has already been registered.',
        'DUPLICATE_PDF_HASH'
      );
    }

    ctx.db
      .prepare(
        `INSERT INTO offers (
          id, company_id, company_name, company_domain, offer_reference,
          candidate_name, candidate_email, candidate_email_normalized,
          role_title, base_salary, bonus, ctc, currency,
          joining_date, issuance_date, expiry_date, status,
          current_version, current_pdf_sha256, issued_by_uid, issued_by_email,
          is_demo, integrity_hmac, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        offer.id,
        offer.companyId,
        offer.companyName,
        offer.companyDomain,
        offer.offerReference,
        offer.candidateName,
        offer.candidateEmail,
        offer.candidateEmailNormalized,
        offer.roleTitle,
        offer.baseSalary,
        offer.bonus,
        offer.ctc,
        offer.currency,
        offer.joiningDate,
        offer.issuanceDate,
        offer.expiryDate,
        offer.status,
        offer.currentVersion,
        offer.currentPdfSha256,
        offer.issuedByUid,
        offer.issuedByEmail,
        offer.isDemo ? 1 : 0,
        offer.integrityHmac ?? null,
        offer.createdAt,
        offer.updatedAt
      );

    const v = offer.versions[0];
    ctx.db
      .prepare(
        `INSERT INTO offer_versions (
          offer_id, version, pdf_sha256, role_title, base_salary, bonus, ctc, currency,
          joining_date, issuance_date, expiry_date, issued_by_uid, issued_by_email, revision_reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        offer.id,
        v.version,
        v.pdfSha256,
        v.roleTitle,
        v.baseSalary,
        v.bonus,
        v.ctc,
        v.currency,
        v.joiningDate,
        v.issuanceDate,
        v.expiryDate,
        v.issuedByUid,
        v.issuedByEmail,
        v.revisionReason ?? null,
        v.createdAt
      );

    ctx.insertAuditSync(auditLog);
    return offer;
  });
}

export async function reviseOfferAtomic(
  ctx: SqliteContext,
  input: ReviseOfferInput
): Promise<OfferRecord> {
  return ctx.runTransaction(() => {
    const existingRow = ctx.db
      .prepare('SELECT * FROM offers WHERE id = ? AND company_id = ?')
      .get(input.offerId, input.companyId) as Record<string, unknown> | undefined;
    if (!existingRow) throw new StoreNotFoundError('Offer not found for this company.');
    if (existingRow.status === 'REVOKED') {
      throw new StoreConflictError('Cannot revise a revoked offer.', 'OFFER_REVOKED');
    }

    const dupHash = ctx.db
      .prepare('SELECT offer_id FROM offer_versions WHERE pdf_sha256 = ?')
      .get(input.newVersion.pdfSha256);
    if (dupHash) {
      throw new StoreConflictError(
        'This exact PDF SHA-256 hash is already registered to an offer version.',
        'DUPLICATE_PDF_HASH'
      );
    }

    const now = new Date().toISOString();
    const v = input.newVersion;

    const updated = ctx.db
      .prepare(
        `UPDATE offers SET
          role_title = ?, base_salary = ?, bonus = ?, ctc = ?, currency = ?,
          joining_date = ?, issuance_date = ?, expiry_date = ?,
          status = 'ACTIVE', current_version = ?, current_pdf_sha256 = ?,
          issued_by_uid = ?, issued_by_email = ?, integrity_hmac = ?, updated_at = ?
         WHERE id = ?
         RETURNING *`
      )
      .get(
        v.roleTitle,
        v.baseSalary,
        v.bonus,
        v.ctc,
        v.currency,
        v.joiningDate,
        v.issuanceDate,
        v.expiryDate,
        v.version,
        v.pdfSha256,
        v.issuedByUid,
        v.issuedByEmail,
        input.updatedOfferFields.integrityHmac ?? null,
        now,
        input.offerId
      ) as Record<string, unknown>;

    ctx.db
      .prepare(
        `INSERT INTO offer_versions (
          offer_id, version, pdf_sha256, role_title, base_salary, bonus, ctc, currency,
          joining_date, issuance_date, expiry_date, issued_by_uid, issued_by_email, revision_reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.offerId,
        v.version,
        v.pdfSha256,
        v.roleTitle,
        v.baseSalary,
        v.bonus,
        v.ctc,
        v.currency,
        v.joiningDate,
        v.issuanceDate,
        v.expiryDate,
        v.issuedByUid,
        v.issuedByEmail,
        v.revisionReason ?? null,
        v.createdAt
      );

    ctx.insertAuditSync(input.auditLog);
    return mapOffer(updated, loadOfferVersions(ctx, input.offerId));
  });
}

export async function revokeOfferAtomic(
  ctx: SqliteContext,
  input: RevokeOfferInput
): Promise<OfferRecord> {
  return ctx.runTransaction(() => {
    const existingRow = ctx.db
      .prepare('SELECT * FROM offers WHERE id = ? AND company_id = ?')
      .get(input.offerId, input.companyId) as Record<string, unknown> | undefined;
    if (!existingRow) throw new StoreNotFoundError('Offer not found for this company.');
    if (existingRow.status === 'REVOKED') {
      throw new StoreConflictError('Offer is already revoked.', 'ALREADY_REVOKED');
    }

    const updatedHmac = computeOfferHmac(config.hmacSecret, {
      id: input.offerId,
      companyId: String(existingRow.company_id),
      offerReference: String(existingRow.offer_reference),
      candidateEmailNormalized: String(existingRow.candidate_email_normalized),
      currentVersion: Number(existingRow.current_version),
      currentPdfSha256: String(existingRow.current_pdf_sha256),
      status: 'REVOKED',
      issuanceDate: String(existingRow.issuance_date),
      expiryDate: String(existingRow.expiry_date),
    });

    const updated = ctx.db
      .prepare(
        `UPDATE offers SET status = 'REVOKED', revocation_reason = ?, revoked_at = ?, integrity_hmac = ?, updated_at = ? WHERE id = ? RETURNING *`
      )
      .get(input.reason, input.revokedAt, updatedHmac, input.revokedAt, input.offerId) as Record<
      string,
      unknown
    >;

    // Revocation immediately invalidates all active salary shares for this offer
    ctx.db
      .prepare(
        `UPDATE salary_shares SET revoked = 1, revoked_at = ? WHERE offer_id = ? AND revoked = 0`
      )
      .run(input.revokedAt, input.offerId);

    ctx.insertAuditSync(input.auditLog);
    return mapOffer(updated, loadOfferVersions(ctx, input.offerId));
  });
}

export async function getOfferById(
  ctx: SqliteContext,
  offerId: string
): Promise<OfferRecord | null> {
  const row = ctx.db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return mapOffer(row, loadOfferVersions(ctx, offerId));
}

export async function findOfferVersionBySha256(
  ctx: SqliteContext,
  sha256: string
): Promise<{ offer: OfferRecord; version: OfferVersion } | null> {
  const row = ctx.db
    .prepare(
      `SELECT o.*, ov.version AS matched_version
       FROM offer_versions ov
       JOIN offers o ON o.id = ov.offer_id
       WHERE ov.pdf_sha256 = ?`
    )
    .get(sha256) as Record<string, unknown> | undefined;
  if (!row) return null;
  const versions = loadOfferVersions(ctx, String(row.id));
  const matchedVersionNum = Number(row.matched_version);
  const offer = mapOffer(row, versions);
  const version = offer.versions.find((v) => v.version === matchedVersionNum);
  if (!version) return null;
  return { offer, version };
}

export async function getOfferByReference(
  ctx: SqliteContext,
  offerReference: string,
  companyDomain?: string
): Promise<OfferRecord | null> {
  const row = companyDomain
    ? (ctx.db
        .prepare(
          'SELECT * FROM offers WHERE UPPER(offer_reference) = UPPER(?) AND LOWER(company_domain) = LOWER(?)'
        )
        .get(offerReference.trim(), companyDomain.trim()) as Record<string, unknown> | undefined)
    : (ctx.db
        .prepare('SELECT * FROM offers WHERE UPPER(offer_reference) = UPPER(?) LIMIT 1')
        .get(offerReference.trim()) as Record<string, unknown> | undefined);
  if (!row) return null;
  return mapOffer(row, loadOfferVersions(ctx, String(row.id)));
}

export async function listOffersByCompany(
  ctx: SqliteContext,
  companyId: string,
  pagination?: ListPaginationOptions
): Promise<OfferRecord[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare('SELECT * FROM offers WHERE company_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(companyId, limit, offset) as Record<string, unknown>[];
  if (rows.length === 0) return [];
  const versionsByOffer = loadVersionsForOfferIds(
    ctx,
    rows.map((r) => String(r.id))
  );
  return rows.map((r) => mapOffer(r, versionsByOffer.get(String(r.id)) ?? []));
}

export async function listOffersByCandidateEmail(
  ctx: SqliteContext,
  emailNormalized: string,
  pagination?: ListPaginationOptions
): Promise<OfferRecord[]> {
  const { limit, offset } = resolveListPagination(pagination);
  const rows = ctx.db
    .prepare(
      'SELECT * FROM offers WHERE candidate_email_normalized = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
    )
    .all(emailNormalized.toLowerCase(), limit, offset) as Record<string, unknown>[];
  if (rows.length === 0) return [];
  const versionsByOffer = loadVersionsForOfferIds(
    ctx,
    rows.map((r) => String(r.id))
  );
  return rows.map((r) => mapOffer(r, versionsByOffer.get(String(r.id)) ?? []));
}

export async function markOfferExpiredIfNeeded(
  ctx: SqliteContext,
  offerId: string,
  knownOffer?: OfferRecord
): Promise<OfferRecord | null> {
  const offer = knownOffer ?? (await getOfferById(ctx, offerId));
  if (!offer) return null;
  const today = new Date().toISOString().slice(0, 10);
  if (offer.status === 'ACTIVE' && offer.expiryDate < today) {
    const updatedAt = new Date().toISOString();
    const updatedHmac = computeOfferHmac(config.hmacSecret, {
      id: offer.id,
      companyId: offer.companyId,
      offerReference: offer.offerReference,
      candidateEmailNormalized: offer.candidateEmailNormalized,
      currentVersion: offer.currentVersion,
      currentPdfSha256: offer.currentPdfSha256,
      status: 'EXPIRED',
      issuanceDate: offer.issuanceDate,
      expiryDate: offer.expiryDate,
    });
    ctx.db
      .prepare(`UPDATE offers SET status = 'EXPIRED', integrity_hmac = ?, updated_at = ? WHERE id = ?`)
      .run(updatedHmac, updatedAt, offerId);
    return { ...offer, status: 'EXPIRED', integrityHmac: updatedHmac, updatedAt };
  }
  return offer;
}
