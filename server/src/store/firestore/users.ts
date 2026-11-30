import type { HrMember, HrStatus, OfferRecord, UserProfile, UserRole } from '../../../../shared/types.js';
import { StoreNotFoundError } from '../errors.js';
import { cleanDoc, type FirestoreContext } from './helpers.js';

export async function getUserByUid(
  ctx: FirestoreContext,
  uid: string
): Promise<UserProfile | null> {
  const snap = await ctx.db.collection('users').doc(uid).get();
  return snap.exists ? (snap.data() as UserProfile) : null;
}

export async function getUserByEmail(
  ctx: FirestoreContext,
  email: string
): Promise<UserProfile | null> {
  const snap = await ctx.db
    .collection('users')
    .where('email', '==', email.trim().toLowerCase())
    .limit(1)
    .get();
  return snap.empty ? null : (snap.docs[0].data() as UserProfile);
}

export async function upsertUser(ctx: FirestoreContext, user: UserProfile): Promise<UserProfile> {
  const normalized = { ...user, email: user.email.toLowerCase() };
  await ctx.db.collection('users').doc(user.uid).set(cleanDoc(normalized), { merge: true });
  return normalized;
}

export async function migrateUserUid(
  ctx: FirestoreContext,
  oldUid: string,
  newUid: string
): Promise<UserProfile> {
  if (oldUid === newUid) {
    const existing = await getUserByUid(ctx, oldUid);
    if (!existing) throw new StoreNotFoundError('User not found.');
    return existing;
  }

  return ctx.db.runTransaction(async (tx) => {
    const newUserRef = ctx.db.collection('users').doc(newUid);
    const newUserSnap = await tx.get(newUserRef);
    if (newUserSnap.exists) {
      return newUserSnap.data() as UserProfile;
    }

    const oldUserRef = ctx.db.collection('users').doc(oldUid);
    const oldUserSnap = await tx.get(oldUserRef);
    if (!oldUserSnap.exists) {
      throw new StoreNotFoundError('Pre-invited user not found.');
    }

    const oldUser = oldUserSnap.data() as UserProfile;
    const migrated: UserProfile = { ...oldUser, uid: newUid };

    const oldHrRef = oldUser.companyId
      ? ctx.db.collection('companies').doc(oldUser.companyId).collection('hrMembers').doc(oldUid)
      : null;
    const [oldHrSnap, sharesSnap, reportsSnap, offersSnap] = await Promise.all([
      oldHrRef ? tx.get(oldHrRef) : Promise.resolve(null),
      tx.get(ctx.db.collection('salaryShares').where('ownerUid', '==', oldUid)),
      tx.get(ctx.db.collection('fraudReports').where('reporterUid', '==', oldUid)),
      tx.get(ctx.db.collection('offers').where('issuedByUid', '==', oldUid)),
    ]);

    tx.set(newUserRef, cleanDoc(migrated));
    tx.delete(oldUserRef);

    if (oldHrRef && oldHrSnap && oldHrSnap.exists && oldUser.companyId) {
      const newHrRef = ctx.db
        .collection('companies')
        .doc(oldUser.companyId)
        .collection('hrMembers')
        .doc(newUid);
      tx.set(newHrRef, cleanDoc({ ...(oldHrSnap.data() as HrMember), uid: newUid }));
      tx.delete(oldHrRef);
    }

    for (const sDoc of sharesSnap.docs) {
      tx.update(sDoc.ref, { ownerUid: newUid });
    }
    for (const rDoc of reportsSnap.docs) {
      tx.update(rDoc.ref, { reporterUid: newUid });
    }
    for (const oDoc of offersSnap.docs) {
      const offer = oDoc.data() as OfferRecord;
      tx.update(oDoc.ref, {
        issuedByUid: newUid,
        versions: offer.versions.map((v) =>
          v.issuedByUid === oldUid ? { ...v, issuedByUid: newUid } : v
        ),
      });
    }

    return migrated;
  });
}

export async function updateUserRoleAndCompany(
  ctx: FirestoreContext,
  uid: string,
  role: UserRole,
  companyId: string | null,
  hrStatus: HrStatus | null
): Promise<void> {
  await ctx.db.collection('users').doc(uid).update({ role, companyId, hrStatus });
}
