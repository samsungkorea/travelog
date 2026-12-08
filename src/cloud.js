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
  auth.languageCode = 'ko'; // 비밀번호 재설정 메일 등을 한국어로

  fb.getRedirectResult(auth).catch((e) => ui.toast(authErrorMessage(e)));

  // 이 기기에서 수정하면 클라우드로 올리기
  subscribe((state, id, source) => {
    if (source === 'local' && user && ready && !isReadonly()) schedulePush();
  });

  fb.onAuthStateChanged(auth, (u) => {
    stopSync();
    user = u;
    if (!u) {
      setStatus('signed-out');
      return;
    }
    startSync();
  });

  // 오프라인에서 돌아오면 다시 시도
  addEventListener('online', () => {
    if (user && !ready) startSync();
  });
}

let retryTimer = null;
let retryCount = 0;
let syncing = false;

/** 첫 동기화 + 실시간 구독. 실패하면 점점 간격을 늘려 자동 재시도 */
async function startSync() {
  if (!user || syncing) return;
  syncing = true;
  clearTimeout(retryTimer);
  setStatus('syncing');
  const uid = user.uid;
  try {
    await firstSync();
    if (!user || user.uid !== uid) return;
    startSnapshot();
    retryCount = 0;
    setStatus('synced');
  } catch (e) {
    console.error('[travelog] 동기화 실패', e.step, e.code, e);
    setStatus('error', firestoreErrorMessage(e));
    scheduleRetry();
  } finally {
    syncing = false;
  }
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  const delay = Math.min(60000, 5000 * 2 ** retryCount++);
  retryTimer = setTimeout(() => {
    if (user && !ready) startSync();
  }, delay);
}

/** 상태 표시를 눌렀을 때 바로 다시 시도 */
export function retryNow() {
  if (!user) return;
  retryCount = 0;
  if (!ready) startSync();
  else schedulePush();
}

function userDoc() {
  return fb.doc(db, 'users', user.uid);
}

/** 로그인 직후: 이 기기 기록과 계정 기록을 맞추기 */
async function firstSync() {
  const snap = await tagStep('read', fb.getDoc(userDoc()));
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
    (e) => {
      e.step = 'read';
      console.error('[travelog] 실시간 구독 실패', e.code, e);
      stopSync();
      setStatus('error', firestoreErrorMessage(e));
      scheduleRetry();
    },
  );
}

async function tagStep(step, promise) {
  try {
    return await promise;
  } catch (e) {
    e.step = step;
    throw e;
  }
}

function stopSync() {
  unsubSnapshot?.();
  unsubSnapshot = null;
  clearTimeout(pushTimer);
  pushTimer = null;
  ready = false;
  clearTimeout(retryTimer);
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
  await tagStep('write', fb.setDoc(userDoc(), { name: clean.name, countries: clean.countries, updatedAt: fb.serverTimestamp() }));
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
  if (e?.code === 'permission-denied') {
    return e.step === 'write'
      ? '쓰기가 거부됐어요 (보안 규칙 내용 확인) · 눌러서 다시 시도'
      : '읽기가 거부됐어요 (보안 규칙 게시 여부 확인) · 눌러서 다시 시도';
  }
  if (e?.code === 'not-found') return 'Firestore 데이터베이스를 찾지 못했어요 · 눌러서 다시 시도';
  if (e?.code === 'unavailable') return '오프라인이에요. 연결되면 다시 동기화해요';
  return `동기화에 실패했어요 (${e?.code || '알 수 없음'}) · 눌러서 다시 시도`;
}
