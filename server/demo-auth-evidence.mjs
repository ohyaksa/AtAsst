// The host and project are fixed to the isolated Auth Emulator used by candidate-runtime.
export async function readDemoPasswordEvidence(uid) {
 const project = 'demo-atasst-draft-010';
 if (process.env.ATASST_DRAFT_CONFIRM !== project || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' || !/^[A-Za-z0-9_-]{1,120}$/.test(uid)) throw Error('DEMO_EMULATORS_REQUIRED');
 const endpoint = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/' + project + '/accounts:lookup';
 const response = await fetch(endpoint, {
  method: 'POST', redirect: 'error', headers: {authorization: 'Bearer owner', 'content-type': 'application/json'},
  body: JSON.stringify({localId: [uid]})
 });
 if (!response.ok) throw Error('AUTH_EVIDENCE_UNAVAILABLE');
 const {users} = await response.json();
 const user = users?.[0];
 if (users?.length !== 1 || user?.localId !== uid || user.providerUserInfo?.length !== 1 || user.providerUserInfo[0].providerId !== 'password') throw Error('PASSWORD_IDENTITY_REQUIRED');
 const updated = Number(user.passwordUpdatedAt), cutoff = Number(user.validSince);
 if (!Number.isSafeInteger(updated) || updated <= 0 || !Number.isSafeInteger(cutoff) || cutoff <= 0) throw Error('INVALID_AUTH_EVIDENCE');
 return {uid, provider: 'password', disabled: user.disabled === true, passwordUpdatedAtMs: updated, revokedBeforeSeconds: cutoff};
}
