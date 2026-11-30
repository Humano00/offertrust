import type { HrStatus, UserProfile, UserRole } from '../../../../shared/types.js';
import { StoreNotFoundError } from '../errors.js';
import type { SqliteContext } from './schema.js';

function mapUser(row: Record<string, unknown>): UserProfile {
  return {
    uid: String(row.uid),
    email: String(row.email),
    emailVerified: Boolean(row.email_verified),
    displayName: String(row.display_name),
    role: row.role as UserRole,
    companyId: row.company_id ? String(row.company_id) : null,
    hrStatus: row.hr_status ? (String(row.hr_status) as HrStatus) : null,
    isDemo: Boolean(row.is_demo),
    createdAt: String(row.created_at),
  };
}

export async function getUserByUid(ctx: SqliteContext, uid: string): Promise<UserProfile | null> {
  const row = ctx.db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as
    | Record<string, unknown>
    | undefined;
  return row ? mapUser(row) : null;
}

export async function getUserByEmail(
  ctx: SqliteContext,
  email: string
): Promise<UserProfile | null> {
  const row = ctx.db
    .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
    .get(email.trim()) as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export async function upsertUser(ctx: SqliteContext, user: UserProfile): Promise<UserProfile> {
  const row = ctx.db
    .prepare(
      `INSERT INTO users (uid, email, email_verified, display_name, role, company_id, hr_status, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         email = excluded.email,
         email_verified = excluded.email_verified,
         display_name = excluded.display_name,
         role = excluded.role,
         company_id = excluded.company_id,
         hr_status = excluded.hr_status
       RETURNING *`
    )
    .get(
      user.uid,
      user.email.toLowerCase(),
      user.emailVerified ? 1 : 0,
      user.displayName,
      user.role,
      user.companyId,
      user.hrStatus,
      user.isDemo ? 1 : 0,
      user.createdAt
    ) as Record<string, unknown>;
  return mapUser(row);
}

export async function migrateUserUid(
  ctx: SqliteContext,
  oldUid: string,
  newUid: string
): Promise<UserProfile> {
  return ctx.runTransaction(() => {
    if (oldUid === newUid) {
      const current = ctx.db.prepare('SELECT * FROM users WHERE uid = ?').get(oldUid) as
        | Record<string, unknown>
        | undefined;
      if (!current) throw new StoreNotFoundError('User not found.');
      return mapUser(current);
    }

    const existingNew = ctx.db.prepare('SELECT * FROM users WHERE uid = ?').get(newUid) as
      | Record<string, unknown>
      | undefined;
    if (existingNew) {
      return mapUser(existingNew);
    }

    const oldRow = ctx.db.prepare('SELECT * FROM users WHERE uid = ?').get(oldUid) as
      | Record<string, unknown>
      | undefined;
    if (!oldRow) throw new StoreNotFoundError('Pre-invited user not found.');

    ctx.db.prepare('UPDATE users SET uid = ? WHERE uid = ?').run(newUid, oldUid);
    ctx.db.prepare('UPDATE hr_members SET uid = ? WHERE uid = ?').run(newUid, oldUid);
    ctx.db.prepare('UPDATE salary_shares SET owner_uid = ? WHERE owner_uid = ?').run(newUid, oldUid);
    ctx.db.prepare('UPDATE fraud_reports SET reporter_uid = ? WHERE reporter_uid = ?').run(newUid, oldUid);
    ctx.db.prepare('UPDATE offers SET issued_by_uid = ? WHERE issued_by_uid = ?').run(newUid, oldUid);
    ctx.db.prepare('UPDATE offer_versions SET issued_by_uid = ? WHERE issued_by_uid = ?').run(newUid, oldUid);

    const updated = ctx.db.prepare('SELECT * FROM users WHERE uid = ?').get(newUid) as Record<
      string,
      unknown
    >;
    return mapUser(updated);
  });
}

export async function updateUserRoleAndCompany(
  ctx: SqliteContext,
  uid: string,
  role: UserRole,
  companyId: string | null,
  hrStatus: HrStatus | null
): Promise<void> {
  ctx.db
    .prepare('UPDATE users SET role = ?, company_id = ?, hr_status = ? WHERE uid = ?')
    .run(role, companyId, hrStatus, uid);
}
