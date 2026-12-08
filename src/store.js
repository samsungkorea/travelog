import COUNTRIES from './data/countries.json';

export { COUNTRIES };
export const BY_ID = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));
export const BY_NUM = Object.fromEntries(COUNTRIES.map((c) => [c.num, c]));
export const UN_TOTAL = COUNTRIES.filter((c) => c.un).length; // 195

export const STATUS = {
  visited: { label: '다녀옴', short: '방문', color: '#ff5a3c' },
  lived: { label: '살아봄', short: '거주', color: '#5b4bdb' },
  want: { label: '가고 싶음', short: '위시', color: '#f2b632' },
};

export const CONTINENT = {
  asia: '아시아',
  europe: '유럽',
  africa: '아프리카',
  northAmerica: '북아메리카',
  southAmerica: '남아메리카',
  oceania: '오세아니아',
  antarctica: '남극',
};

const KEY = 'travelog:v1';

function emptyState() {
  return { name: '', countries: {} };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    const s = JSON.parse(raw);
    return sanitize(s);
  } catch {
    return emptyState();
  }
}

export function sanitize(s) {
  const out = emptyState();
  if (s && typeof s.name === 'string') out.name = s.name.slice(0, 30);
  if (s && s.countries && typeof s.countries === 'object') {
    for (const [id, v] of Object.entries(s.countries)) {
      if (!BY_ID[id] || !v || !STATUS[v.s]) continue;
      const e = { s: v.s };
      if (v.y && /^\d{4}$/.test(String(v.y))) e.y = String(v.y);
      if (v.m && typeof v.m === 'string') e.m = v.m.slice(0, 500);
      out.countries[id] = e;
    }
  }
  return out;
}

let state = load();
const listeners = new Set();
let readonly = false;

export function getState() {
  return state;
}
export function isReadonly() {
  return readonly;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(changedId) {
  if (!readonly) localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn(state, changedId));
}

export function setStatus(id, s) {
  if (readonly) return;
  const cur = state.countries[id];
  if (!s) delete state.countries[id];
  else state.countries[id] = { ...(cur || {}), s };
  emit(id);
}

export function setDetail(id, patch) {
  if (readonly || !state.countries[id]) return;
  const e = { ...state.countries[id], ...patch };
  if (!e.y) delete e.y;
  if (!e.m) delete e.m;
  state.countries[id] = e;
  emit(id);
}

export function setName(name) {
  if (readonly) return;
  state.name = name.slice(0, 30);
  emit();
}

export function replaceState(next) {
  state = sanitize(next);
  emit();
}

/** 공유 링크로 들어온 경우: 저장하지 않는 읽기 전용 모드 */
export function enterViewMode(shared) {
  readonly = true;
  state = sanitize(shared);
  emit();
}

export function exitViewMode() {
  readonly = false;
  state = load();
  emit();
}

export function statusOf(id) {
  return state.countries[id]?.s || null;
}

export function stats() {
  const entries = Object.entries(state.countries);
  const been = entries.filter(([, v]) => v.s === 'visited' || v.s === 'lived').map(([id]) => BY_ID[id]);
  const beenUN = been.filter((c) => c.un);
  const want = entries.filter(([, v]) => v.s === 'want').length;
  const lived = entries.filter(([, v]) => v.s === 'lived').length;
  const byContinent = {};
  for (const key of Object.keys(CONTINENT)) {
    const total = COUNTRIES.filter((c) => c.c === key && c.un).length;
    const done = beenUN.filter((c) => c.c === key).length;
    byContinent[key] = { total, done };
  }
  const continents = new Set(been.map((c) => c.c)).size; // 남극·속령 포함 7대륙 기준
  return {
    beenUN: beenUN.length,
    beenAll: been.length,
    territories: been.length - beenUN.length,
    want,
    lived,
    percent: (beenUN.length / UN_TOTAL) * 100,
    continents,
    byContinent,
  };
}
