import {
  COUNTRIES,
  BY_ID,
  STATUS,
  CONTINENT,
  UN_TOTAL,
  getState,
  subscribe,
  setStatus,
  setDetail,
  setName,
  replaceState,
  enterViewMode,
  exitViewMode,
  isReadonly,
  statusOf,
  stats,
  sanitize,
} from './store.js';
import { createMap, loadWorld } from './map.js';
import { decodeShare, shareUrl, renderCard } from './share.js';
import { cloudEnabled, initCloud, signIn, signOutUser, retryNow } from './cloud.js';
import { mergeStates } from './store.js';
import { mascot, sparkle, trackEyes, KIND_OF } from './mascots.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const flagSrc = (id) => `flags/${id.toLowerCase()}.svg`;
const flag = (id) => `<img class="flag" src="${flagSrc(id)}" alt="" loading="lazy" decoding="async" />`;

/* ---------- 상태 ---------- */
let brush = 'visited';
let filterStatus = 'all';
let filterContinent = 'all';
let query = '';
let detailId = null;

/* ---------- 토스트 ---------- */
let toastTimer;
function toast(msg, kind) {
  const el = $('#toast');
  el.innerHTML = `${kind ? mascot(kind, 22) : ''}<span>${esc(msg)}</span>`;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ---------- 브러시(칠할 상태) ---------- */
function renderBrush() {
  const items = [...Object.entries(STATUS), ['erase', { label: '지우개', color: '#F0457A' }]];
  $('#brush').innerHTML = items
    .map(
      ([key, s]) => `
      <button role="radio" aria-checked="${brush === key}" data-brush="${key}" class="${brush === key ? 'on' : ''}" style="--c:${s.color}">
        ${mascot(KIND_OF[key], 22)}${s.label}
      </button>`,
    )
    .join('');
}
$('#brush').addEventListener('click', (e) => {
  const b = e.target.closest('[data-brush]');
  if (!b) return;
  brush = b.dataset.brush;
  renderBrush();
});

/* ---------- 지도 ---------- */
const tooltip = $('#tooltip');
let map;
const mapHandlers = {
  onClick(id, xy) {
    if (isReadonly()) {
      openDetail(id);
      return;
    }
    const cur = statusOf(id);
    const c = BY_ID[id];
    if (brush === 'erase') {
      if (cur) {
        setStatus(id, null);
        toast(`${c.ko} 기록을 지웠어요`, 'eraser');
      }
    } else if (cur === brush) {
      setStatus(id, null);
      toast(`${c.ko} · ${STATUS[brush].label} 해제`, 'eraser');
    } else {
      setStatus(id, brush);
      map.burst(xy, STATUS[brush].color);
      toast(`${c.ko} · ${STATUS[brush].label}`, KIND_OF[brush]);
    }
    showTooltip(id);
  },
  onHover(id, ev) {
    if (!id) {
      tooltip.hidden = true;
      return;
    }
    showTooltip(id, ev);
  },
};

let lastPos = [0, 0];
function showTooltip(id, ev) {
  if (ev) lastPos = [ev.clientX, ev.clientY];
  if (!ev && tooltip.hidden) return; // 터치 기기에서는 툴팁 생략
  const c = BY_ID[id];
  const s = statusOf(id);
  tooltip.innerHTML = `${flag(id)}<b>${esc(c.ko)}</b>${s ? `<em style="--c:${STATUS[s].color}">${STATUS[s].label}</em>` : ''}`;
  tooltip.hidden = false;
  const r = tooltip.getBoundingClientRect();
  let x = lastPos[0] + 14;
  let y = lastPos[1] + 14;
  if (x + r.width > innerWidth - 8) x = lastPos[0] - r.width - 14;
  if (y + r.height > innerHeight - 8) y = lastPos[1] - r.height - 14;
  tooltip.style.transform = `translate(${x}px, ${y}px)`;
}

document.querySelector('.zoom-ctrl').addEventListener('click', (e) => {
  const z = e.target.closest('[data-zoom]')?.dataset.zoom;
  if (!map) return;
  if (z === 'in') map.zoomBy(1.6);
  if (z === 'out') map.zoomBy(1 / 1.6);
  if (z === 'reset') map.reset();
});

/* ---------- 통계 ---------- */
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 숫자가 부드럽게 올라가는 효과 */
function tween(el, to, fmt = (v) => String(Math.round(v))) {
  const from = el._v ?? 0;
  el._v = to;
  cancelAnimationFrame(el._raf);
  if (from === to || reduceMotion) {
    el.textContent = fmt(to);
    return;
  }
  const t0 = performance.now();
  const dur = 520;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
}

const RING_LEN = 2 * Math.PI * 26;
let continentBuilt = false;
function renderStats() {
  const st = stats();
  tween($('#nCountries'), st.beenUN);
  tween($('#nPercent'), st.percent, (v) => `${v.toFixed(1)}%`);
  tween($('#nContinents'), st.continents);
  tween($('#nLived'), st.lived);
  tween($('#nWant'), st.want);
  $('#nTerr').textContent = st.territories ? ` · 속령·지역 +${st.territories}` : '';
  $('#ringFg').setAttribute('stroke-dasharray', `${(RING_LEN * Math.min(st.percent, 100)) / 100} ${RING_LEN}`);

  const rows = Object.entries(st.byContinent).filter(([, v]) => v.total > 0);
  if (!continentBuilt) {
    continentBuilt = true;
    $('#continentList').innerHTML = rows
      .map(
        ([key, v]) => `<li data-c="${key}">
        <div class="c-row"><span>${CONTINENT[key]}</span><span class="c-num"><b>0</b> / ${v.total}</span></div>
        <div class="bar"><i></i></div>
      </li>`,
      )
      .join('');
  }
  for (const [key, v] of rows) {
    const li = $(`#continentList [data-c="${key}"]`);
    li.querySelector('b').textContent = v.done;
    li.querySelector('i').style.width = `${(v.done / v.total) * 100}%`;
    li.classList.toggle('done', v.done > 0);
  }
  return st;
}

/** 축하 효과: 요소 주변으로 반짝이가 터짐 */
function celebrate(anchor) {
  if (reduceMotion) return;
  const r = anchor.getBoundingClientRect();
  const colors = ['#1570EF', '#6D3FF0', '#F5A800', '#F0457A'];
  for (let i = 0; i < 14; i++) {
    const el = document.createElement('div');
    el.className = 'confetti';
    el.innerHTML = sparkle(10 + Math.random() * 10, colors[i % 4]);
    el.style.left = `${r.left + r.width / 2}px`;
    el.style.top = `${r.top + r.height / 2}px`;
    document.body.appendChild(el);
    const a = Math.random() * Math.PI * 2;
    const d = 50 + Math.random() * 70;
    el.animate(
      [
        { transform: 'translate(-50%,-50%) scale(0.2) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d - 20}px)) scale(1) rotate(90deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d * 1.2}px), calc(-50% + ${Math.sin(a) * d * 1.2 + 20}px)) scale(0) rotate(160deg)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    ).onfinish = () => el.remove();
  }
}

/* ---------- 나라 목록 ---------- */
function renderFilters() {
  const counts = { all: COUNTRIES.length, none: 0 };
  for (const k of Object.keys(STATUS)) counts[k] = 0;
  for (const c of COUNTRIES) {
    const s = statusOf(c.id);
    if (s) counts[s]++;
    else counts.none++;
  }
  const items = [['all', '전체'], ...Object.entries(STATUS).map(([k, s]) => [k, s.label]), ['none', '아직']];
  $('#statusFilter').innerHTML = items
    .map(([k, label]) => `<button data-f="${k}" class="chip ${filterStatus === k ? 'on' : ''}">${label} <small>${counts[k]}</small></button>`)
    .join('');
}

$('#statusFilter').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  filterStatus = b.dataset.f;
  renderFilters();
  renderList();
});

$('#continentFilter').innerHTML =
  `<option value="all">모든 대륙</option>` +
  Object.entries(CONTINENT)
    .map(([k, v]) => `<option value="${k}">${v}</option>`)
    .join('');
$('#continentFilter').addEventListener('change', (e) => {
  filterContinent = e.target.value;
  renderList();
});

$('#search').addEventListener('input', (e) => {
  query = e.target.value.trim().toLowerCase();
  renderList();
});

function matches(c) {
  const s = statusOf(c.id);
  if (filterStatus === 'none' ? s : filterStatus !== 'all' && s !== filterStatus) return false;
  if (filterContinent !== 'all' && c.c !== filterContinent) return false;
  if (query) {
    const q = query.replace(/\s/g, '');
    if (!c.ko.replace(/\s/g, '').includes(q) && !c.en.toLowerCase().replace(/\s/g, '').includes(q) && c.id.toLowerCase() !== q)
      return false;
  }
  return true;
}

function renderList() {
  const list = COUNTRIES.filter(matches);
  const ro = isReadonly();
  $('#countryList').innerHTML = list.length
    ? list
        .map((c) => {
          const s = statusOf(c.id);
          const e = getState().countries[c.id];
          const btns = Object.entries(STATUS)
            .map(
              ([k, st]) =>
                `<button class="pill ${s === k ? 'on' : ''}" style="--c:${st.color};--s:${st.soft}" data-id="${c.id}" data-s="${k}" ${ro ? 'disabled' : ''} aria-pressed="${s === k}">${st.short}</button>`,
            )
            .join('');
          return `<li class="${s ? 's-' + s : ''}">
          <button class="c-name" data-open="${c.id}">
            ${flag(c.id)}
            <span><b>${esc(c.ko)}</b><small>${esc(c.en)}${c.un ? '' : ' · 지역'}${e?.y ? ` · ${e.y}` : ''}${e?.m ? ' · 📝' : ''}</small></span>
          </button>
          <div class="pills">${btns}</div>
        </li>`;
        })
        .join('')
    : `<li class="empty">${mascot('eraser', 56)}<span>조건에 맞는 나라가 없어요</span></li>`;
}

$('#countryList').addEventListener('click', (e) => {
  const pill = e.target.closest('[data-s]');
  if (pill) {
    const { id, s } = pill.dataset;
    setStatus(id, statusOf(id) === s ? null : s);
    return;
  }
  const open = e.target.closest('[data-open]');
  if (open) openDetail(open.dataset.open);
});

/* ---------- 상세 다이얼로그 ---------- */
const dlg = $('#detail');
const thisYear = new Date().getFullYear();
$('#dYear').innerHTML =
  `<option value="">선택 안 함</option>` +
  Array.from({ length: thisYear - 1949 }, (_, i) => thisYear - i)
    .map((y) => `<option>${y}</option>`)
    .join('');

function openDetail(id) {
  detailId = id;
  renderDetail();
  if (!dlg.open) dlg.showModal();
}

function renderDetail() {
  if (!detailId) return;
  const c = BY_ID[detailId];
  const e = getState().countries[detailId];
  const ro = isReadonly();
  $('#dFlag').src = flagSrc(c.id);
  $('#dName').textContent = c.ko;
  $('#dSub').textContent = `${c.en} · ${CONTINENT[c.c]}${c.un ? '' : ' · 속령/지역'}`;
  $('#dStatus').innerHTML = Object.entries(STATUS)
    .map(
      ([k, s]) =>
        `<button type="button" class="big-pill ${e?.s === k ? 'on' : ''}" style="--c:${s.color};--s:${s.soft}" data-ds="${k}" ${ro ? 'disabled' : ''}>${mascot(KIND_OF[k], 26)}${s.label}</button>`,
    )
    .join('');
  const fields = $('#dFields');
  fields.hidden = !e || ro;
  if (e) {
    $('#dYear').value = e.y || '';
    if (document.activeElement !== $('#dMemo')) $('#dMemo').value = e.m || '';
  }
  $('#dLocate').hidden = !map?.hasShape(c.id);
}

$('#dStatus').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ds]');
  if (!b) return;
  setStatus(detailId, statusOf(detailId) === b.dataset.ds ? null : b.dataset.ds);
});
$('#dYear').addEventListener('change', (e) => setDetail(detailId, { y: e.target.value }));
$('#dMemo').addEventListener('input', (e) => setDetail(detailId, { m: e.target.value }));
$('#dLocate').addEventListener('click', () => {
  const id = detailId;
  dlg.close();
  $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => {
    map.zoomTo(id);
    focusId = id;
    map.update(statusOf, focusId);
    setTimeout(() => {
      focusId = null;
      map.update(statusOf, null);
    }, 2400);
  }, 250);
});
dlg.addEventListener('click', (e) => {
  if (e.target === dlg) dlg.close(); // 바깥 클릭 시 닫기
});
dlg.addEventListener('close', () => (detailId = null));

/* ---------- 이름 ---------- */
const nameInput = $('#nameInput');
const measure = document.createElement('span');
measure.className = 'name-measure';
nameInput.after(measure);
function fitName() {
  measure.textContent = nameInput.value || nameInput.placeholder;
  nameInput.style.width = `${Math.ceil(measure.getBoundingClientRect().width) + 4}px`;
}
document.fonts?.ready.then(fitName);
nameInput.addEventListener('input', () => {
  setName(nameInput.value);
  fitName();
});

/* ---------- 공유 / 이미지 / 메뉴 ---------- */
$('#btnShare').addEventListener('click', async () => {
  const url = shareUrl(getState());
  const st = stats();
  const text = `${getState().name || '나'}의 여행 지도 — ${st.beenUN}개국 (${st.percent.toFixed(1)}%)`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: 'travelog', text, url });
      return;
    } catch {
      /* 취소 시 복사로 대체 */
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('공유 링크를 복사했어요');
  } catch {
    prompt('아래 링크를 복사하세요', url);
  }
});

$('#btnImage').addEventListener('click', async () => {
  const blob = await renderCard();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `travelog-${new Date().toISOString().slice(0, 10)}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('이미지를 저장했어요');
});

const menuPop = $('#menuPop');
$('#btnMenu').addEventListener('click', (e) => {
  e.stopPropagation();
  menuPop.hidden = !menuPop.hidden;
  $('#btnMenu').setAttribute('aria-expanded', String(!menuPop.hidden));
});
document.addEventListener('click', () => {
  menuPop.hidden = true;
  $('#btnMenu').setAttribute('aria-expanded', 'false');
});
menuPop.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'export') {
    const blob = new Blob([JSON.stringify({ app: 'travelog', version: 1, ...getState() }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'travelog-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  if (act === 'import') $('#fileInput').click();
  if (act === 'logout') signOutUser().then(() => toast('로그아웃했어요. 기록은 이 기기에도 남아 있어요'));
  if (act === 'reset' && confirm('모든 여행 기록을 지울까요? 되돌릴 수 없어요.')) {
    replaceState({ name: '', countries: {} });
    toast('기록을 모두 지웠어요');
  }
});
$('#fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = sanitize(JSON.parse(await file.text()));
    const n = Object.keys(data.countries).length;
    if (confirm(`${n}개 나라 기록을 불러올까요? 현재 기록은 덮어써져요.`)) {
      replaceState(data);
      toast('기록을 불러왔어요');
    }
  } catch {
    toast('올바른 travelog 파일이 아니에요');
  }
});

/* ---------- 공유 링크 보기 모드 ---------- */
function applyMode() {
  const ro = isReadonly();
  document.body.classList.toggle('readonly', ro);
  $('#viewBanner').hidden = !ro;
  nameInput.readOnly = ro;
  if (ro) {
    const st = stats();
    $('#viewText').innerHTML = `👀 <b>${esc(getState().name || '친구')}</b>님의 지도를 보고 있어요 (${st.beenUN}개국)`;
    $('#hint').textContent = '공유받은 지도예요. 나라를 누르면 정보를 볼 수 있어요.';
  } else {
    $('#hint').textContent = '지도에서 나라를 누르면 위에서 고른 상태로 칠해져요. 같은 상태로 한 번 더 누르면 지워집니다.';
  }
}
$('#btnBack').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname);
  exitViewMode();
  applyMode();
});
$('#btnAdopt').addEventListener('click', () => {
  if (!confirm('이 지도의 기록으로 내 기록을 덮어쓸까요?')) return;
  const shared = getState();
  history.replaceState(null, '', location.pathname);
  exitViewMode();
  replaceState(shared);
  applyMode();
  toast('내 기록으로 가져왔어요');
});

/* ---------- 렌더 루프 ---------- */
let focusId = null;
let lastBeen = null;
function renderAll(_state, changedId, source) {
  map?.update(statusOf, focusId, changedId);
  const st = renderStats();
  renderFilters();
  renderList();
  renderDetail();
  if (changedId) {
    const row = $(`#countryList [data-open="${changedId}"]`)?.closest('li');
    row?.classList.add('pop');
  }
  // 5개국마다 축하
  if (source === 'local' && lastBeen !== null && st.beenUN > lastBeen && st.beenUN % 5 === 0) {
    celebrate($('#nCountries'));
    toast(`${st.beenUN}개국 달성! 멋져요`, 'pin');
  }
  lastBeen = st.beenUN;
  if (document.activeElement !== nameInput) nameInput.value = getState().name;
  fitName();
}
subscribe(renderAll);

function bootFromHash() {
  const shared = decodeShare(location.hash);
  if (shared) enterViewMode(shared);
  else if (isReadonly()) exitViewMode();
  applyMode();
  renderAll();
}
window.addEventListener('hashchange', bootFromHash);

$('#brandMark').innerHTML = mascot('pin', 30);
for (const el of document.querySelectorAll('[data-mascot]')) el.innerHTML = mascot(el.dataset.mascot, 56, 'track');
$('#heroDeco').innerHTML = `
  <span class="deco d1">${mascot('pin', 92, 'track')}</span>
  <span class="deco d2">${mascot('balloon', 76, 'track')}</span>
  <span class="deco d3">${mascot('home', 70, 'track')}</span>
  <span class="deco s1">${sparkle(26, '#8FC0FF')}</span>
  <span class="deco s2">${sparkle(18, '#FFD25E')}</span>
  <span class="deco s3">${sparkle(20, '#F58BB0')}</span>
  <span class="deco s4">${sparkle(14, '#A88CFF')}</span>`;
trackEyes();

renderBrush();
bootFromHash();

loadWorld()
  .then(() => {
    $('#map').innerHTML = '';
    map = createMap($('#map'), mapHandlers);
    map.update(statusOf, focusId);
  })
  .catch(() => {
    $('#map .map-loading').textContent = '지도를 불러오지 못했어요. 새로고침해 주세요.';
  });

/* ---------- 로그인 / 동기화 ---------- */
const SYNC_LABEL = { syncing: '저장 중…', synced: '동기화됨', error: '동기화 오류 · 다시 시도' };
function renderAccount(status, user, detail) {
  const loggedIn = Boolean(user);
  $('#btnLogin').hidden = status === 'off' || loggedIn;
  const badge = $('#syncBadge');
  badge.hidden = !loggedIn || !SYNC_LABEL[status];
  badge.className = `sync ${status}`;
  badge.textContent = SYNC_LABEL[status] || '';
  badge.title = detail || '';
  const acc = $('#account');
  acc.hidden = !loggedIn;
  if (loggedIn) {
    const avatar = user.photoURL
      ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer" />`
      : `<span class="avatar-fallback">${esc((user.displayName || user.email || '?')[0])}</span>`;
    acc.innerHTML = `<div class="account-info">${avatar}<span><b>${esc(user.displayName || '내 계정')}</b><small>${esc(user.email || '')}</small></span></div>
      <button data-act="logout">로그아웃</button>`;
  }
  $('#btnMenu').classList.toggle('has-avatar', loggedIn && !!user.photoURL);
  $('#btnMenu').innerHTML = loggedIn && user.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer" />` : '⋯';
  $('#footerSave').textContent = loggedIn ? 'Google 계정에 동기화돼요' : cloudEnabled ? '로그인하면 여러 기기에서 같은 기록을 볼 수 있어요' : '기록은 이 브라우저에만 저장돼요';
  if (status === 'error' && detail) toast(detail);
}

function countSummary(s) {
  const n = Object.values(s.countries);
  const been = n.filter((e) => e.s !== 'want').length;
  const want = n.length - been;
  return `${been}개국 방문${want ? ` · 위시 ${want}` : ''}`;
}

function resolveConflict(local, remote) {
  const dlg = $('#conflict');
  $('#cfLocal').textContent = countSummary(local);
  $('#cfRemote').textContent = countSummary(remote);
  $('#cfMerge').textContent = `(${countSummary(mergeStates(local, remote))})`;
  return new Promise((resolve) => {
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue || 'merge'), { once: true });
    dlg.showModal();
  });
}

$('#btnLogin').addEventListener('click', () => signIn());
$('#syncBadge').addEventListener('click', () => retryNow());
initCloud({ onStatus: renderAccount, resolveConflict, toast }).catch((e) => {
  console.error(e);
  toast('로그인 기능을 불러오지 못했어요');
});
