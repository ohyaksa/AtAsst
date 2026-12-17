// Run against the account read inside the same Firestore transaction as the protected action.
export function requireCurrentSession(account, authTime) {
 if ((account?.role === 'ADMIN' && account.must_change_password !== false) || (account?.must_change_password ?? false) !== false) throw Error('PASSWORD_CHANGE_REQUIRED');
 const cutoff = account?.auth_not_before;
 if (cutoff == null && account?.role !== 'ADMIN') return;
 if (!Number.isSafeInteger(cutoff) || cutoff <= 0 || !Number.isSafeInteger(authTime) || authTime <= cutoff) {
  throw Error('FRESH_AUTH_REQUIRED');
 }
}
