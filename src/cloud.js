// Firebase 로그인 + Firestore 동기화
// 문서 구조: users/{uid} = { name, countries: { KR: { s, y?, m? }, ... }, updatedAt }
import { firebaseConfig } from './firebase-config.js';
import { subscribe, getOwnState, applyRemote, replaceState, isReadonly, isEmpty, mergeStates, sameState, sanitize } from './store.js';

export const cloudEnabled = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let fb; // vendor/firebase.js 모듈 (필요할 때만 로드)
let auth;
let db;
let user = null;
let unsubSnapshot = null;
let pushTimer = null;
let ready = false; // 첫 동기화(병합)가 끝났는지
let ui = {};

/** 상태: 'off' | 'signed-out' | 'syncing' | 'synced' | 'error' */
let status = cloudEnabled ? 'signed-out' : 'off';
function setStatus(s, detail) {
  status = s;
  ui.onStatus?.(s, user, detail);
}
export const getUser = () => user;
export const getStatus = () => status;

/**
 * @param {{
 *   onStatus:(status:string, user:object|null, detail?:string)=>void,
 *   resolveConflict:(local:object, remote:object)=>Promise<'merge'|'remote'|'local'>,
 *   toast:(msg:string)=>void,
 * }} handlers
 */
export async function initCloud(handlers) {
  ui = handlers;
  if (!cloudEnabled) {
    setStatus('off');
    return;
  }
  fb = await import('../vendor/firebase.js');
  const app = fb.initializeApp(firebaseConfig);
  auth = fb.getAuth(app);
  db = fb.getFirestore(app);

  fb.getRedirectResult(auth).catch((e) => ui.toast(authErrorMessage(e)));

  // 이 기기에서 수정하면 클라우드로 올리기
  subscribe((state, id, source) => {
    if (source === 'local' && user && ready && !isReadonly()) schedulePush();
  });

  fb.onAuthStateChanged(auth, async (u) => {
    stopSync();
    user = u;
    if (!u) {
      setStatus('signed-out');
      return;
    }
    setStatus('syncing');
    try {
      await firstSync();
      startSnapshot();
      setStatus('synced');
    } catch (e) {
      console.error(e);
      setStatus('error', firestoreErrorMessage(e));
    }
  });
}

function userDoc() {
  return fb.doc(db, 'users', user.uid);
}

/** 로그인 직후: 이 기기 기록과 계정 기록을 맞추기 */
async function firstSync() {
  const snap = await fb.getDoc(userDoc());
  const local = getOwnState();
  if (!snap.exists()) {
    await push(local);
  } else {
    const remote = sanitize(snap.data());
    if (sameState(local, remote)) {
      // 같으면 할 일 없음
    } else if (isEmpty(local)) {
      applyRemote(remote);
    } else if (isEmpty(remote)) {
      await push(local);
    } else {
      const choice = await ui.resolveConflict(local, remote);
      if (choice === 'remote') applyRemote(remote);
      else {
        const next = choice === 'merge' ? mergeStates(local, remote) : local;
        if (isReadonly()) applyRemote(next);
        else replaceState(next); // 화면 갱신 (ready 전이라 자동 업로드는 안 됨)
        await push(next);
      }
    }
  }
  ready = true;
}

function startSnapshot() {
  unsubSnapshot = fb.onSnapshot(
    userDoc(),
    (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites || pushTimer) return;
      const remote = sanitize(snap.data());
      if (!sameState(getOwnState(), remote)) applyRemote(remote);
    },
    (e) => setStatus('error', firestoreErrorMessage(e)),
  );
}

function stopSync() {
  unsubSnapshot?.();
  unsubSnapshot = null;
  clearTimeout(pushTimer);
  pushTimer = null;
  ready = false;
}

function schedulePush() {
  clearTimeout(pushTimer);
  setStatus('syncing');
  pushTimer = setTimeout(async () => {
    pushTimer = null;
    try {
      await push(getOwnState());
      setStatus('synced');
    } catch (e) {
      console.error(e);
      setStatus('error', firestoreErrorMessage(e));
    }
  }, 800);
}

async function push(state) {
  const clean = sanitize(state);
  await fb.setDoc(userDoc(), { name: clean.name, countries: clean.countries, updatedAt: fb.serverTimestamp() });
}

export async function signIn() {
  if (!auth) return;
  const provider = new fb.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await fb.signInWithPopup(auth, provider);
  } catch (e) {
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
      await fb.signInWithRedirect(auth, provider);
    } else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
      ui.toast(authErrorMessage(e));
    }
  }
}

export async function signOutUser() {
  // 대기 중인 변경은 먼저 올리기
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
    await push(getOwnState()).catch(() => {});
  }
  await fb.signOut(auth);
}

function authErrorMessage(e) {
  if (e?.code === 'auth/unauthorized-domain')
    return '이 도메인이 Firebase 인증에 등록되지 않았어요 (승인된 도메인 확인)';
  if (e?.code === 'auth/operation-not-allowed') return 'Firebase에서 Google 로그인이 꺼져 있어요';
  if (e?.code === 'auth/network-request-failed') return '네트워크 연결을 확인해 주세요';
  return '로그인에 실패했어요';
}

function firestoreErrorMessage(e) {
  if (e?.code === 'permission-denied') return '저장이 거부됐어요 (Firestore 데이터베이스 생성·보안 규칙 게시 확인)';
  if (e?.code === 'unavailable') return '오프라인이에요. 연결되면 다시 동기화해요';
  return '동기화에 실패했어요';
}
