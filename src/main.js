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
import { cloudEnabled, initCloud, signIn, signOutUser, retryNow, getProfile, saveProfile, AVATARS } from './cloud.js';
import { mascot, sparkle, trackEyes, KIND_OF } from './mascots.js';

const $ = (sel) => document.querySelector(sel);

// 키보드(Tab)로 이동할 때만 포커스 테두리 표시
addEventListener('keydown', (e) => e.key === 'Tab' && document.documentElement.classList.add('kbd'), true);
addEventListener('pointerdown', () => document.documentElement.classList.remove('kbd'), true);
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
  el.classList.remove('show', 'swiped');
  el.style.removeProperty('--dx');
  el.style.removeProperty('opacity');
  void el.offsetWidth;
  el.classList.add('show');
  hideToastLater();
}
function hideToastLater() {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 2200);
}

/* 알림은 옆으로 밀어서 치우기 (손가락·마우스 모두) */
{
  const el = $('#toast');
  let start = null;
  let dx = 0;
  let trail = []; // 최근 움직임 [시각, x] → 손을 뗄 때 속도 계산
  el.addEventListener('pointerdown', (e) => {
    if (!el.classList.contains('show')) return;
    start = e.clientX;
    dx = 0;
    trail = [[performance.now(), e.clientX]];
    clearTimeout(toastTimer); // 잡고 있는 동안엔 사라지지 않게
    el.classList.add('dragging');
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (start === null) return;
    dx = e.clientX - start;
    trail.push([performance.now(), e.clientX]);
    if (trail.length > 8) trail.shift();
    el.style.setProperty('--dx', `${dx}px`);
    el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 260));
  });
  const start0X = () => trail[trail.length - 1][1];
  const end = () => {
    if (start === null) return;
    start = null;
    el.classList.remove('dragging');
    el.style.removeProperty('opacity');
    // 최근 0.1초 동안의 속도(px/ms): 짧게 휙 튕겨도 치워지게
    const now = performance.now();
    const from = trail.find(([t]) => now - t <= 100) || trail[trail.length - 1];
    const vx = (start0X() - from[1]) / Math.max(16, now - from[0]);
    if (Math.abs(dx) > 70 || (Math.abs(vx) > 0.3 && Math.abs(dx) > 24)) {
      // 민 방향으로 날려 보내기
      el.style.setProperty('--dx', `${Math.sign(dx || vx) * (innerWidth / 2 + 200)}px`);
      el.classList.add('swiped');
      el.classList.remove('show');
    } else {
      el.style.setProperty('--dx', '0px');
      hideToastLater();
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

/* ---------- 브러시(칠할 상태) ---------- */
function renderBrush() {
  const box = $('#brush');
  if (!box.children.length) {
    const items = [...Object.entries(STATUS), ['erase', { label: '지우개', color: '#F0457A' }]];
    box.innerHTML = items
      .map(
        ([key, s]) => `
      <button role="radio" data-brush="${key}" style="--c:${s.color}">
        ${mascot(KIND_OF[key], 22)}${s.label}
      </button>`,
      )
      .join('');
  }
  // 다시 그리지 않고 상태만 바꿔서 색이 부드럽게 넘어가도록
  for (const b of box.children) {
    const on = b.dataset.brush === brush;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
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
      tooltip.classList.remove('show');
      return;
    }
    showTooltip(id, ev);
  },
  // 터치: 꾹 누르면 손가락 위쪽에 이름 팝업 (손가락에 가리지 않게)
  onLongPress(id, [x, y]) {
    tooltip.classList.remove('show');
    lastPos = [x, y];
    showTooltip(id, { clientX: x, clientY: y, touch: true });
    navigator.vibrate?.(8);
    clearTimeout(touchTipTimer);
    touchTipTimer = setTimeout(() => tooltip.classList.remove('show'), 2200);
  },
};
let touchTipTimer = 0;
// 다른 곳을 누르면 터치 팝업 닫기
addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' && tooltip.classList.contains('show')) tooltip.classList.remove('show');
}, true);

let lastPos = [0, 0];
function showTooltip(id, ev) {
  if (ev) lastPos = [ev.clientX, ev.clientY];
  if (!ev && !tooltip.classList.contains('show')) return; // 터치 기기에서는 툴팁 생략
  const c = BY_ID[id];
  const s = statusOf(id);
  tooltip.innerHTML = `${flag(id)}<b>${esc(c.ko)}</b>${s ? `<em style="--c:${STATUS[s].color}">${STATUS[s].label}</em>` : ''}`;
  tooltip.classList.add('show');
  const r = tooltip.getBoundingClientRect();
  let x = lastPos[0] + 14;
  let y = lastPos[1] + 14;
  if (ev?.touch) {
    x = Math.min(Math.max(8, lastPos[0] - r.width / 2), innerWidth - r.width - 8);
    y = Math.max(8, lastPos[1] - r.height - 36);
  }
  if (x + r.width > innerWidth - 8) x = lastPos[0] - r.width - 14;
  if (y + r.height > innerHeight - 8) y = lastPos[1] - r.height - 14;
  tooltip.style.transform = `translate(${x}px, ${y}px)`;
}

document.querySelector('.zoom-ctrl').addEventListener('click', (e) => {
  const z = e.target.closest('[data-zoom]')?.dataset.zoom;
  if (!map) return;
  if (z === 'in') map.zoomBy(1.6);
  if (z === 'out') map.zoomBy(1 / 1.6);
  if (z === 'full') toggleFull();
});

/* ---------- 지도 전체화면 ---------- */
const mapCard = $('#mapCard');
const isFull = () => mapCard.classList.contains('full');
// 전체화면일 때만 아이패드·아이폰 홈바 영역까지 그리기 허용 (평소 화면은 그대로)
const viewportMeta = document.querySelector('meta[name=viewport]');
const setCover = (on) => viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1.0' + (on ? ', viewport-fit=cover' : ''));
function setFull(on) {
  if (on === isFull()) return;
  const btn = $('[data-zoom=full]');
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', on ? '전체화면 닫기' : '지도 전체화면');
  if (on) {
    mapCard.classList.remove('leaving');
    setCover(true);
    mapCard.classList.add('full');
    document.documentElement.classList.add('map-full');
    // 브라우저 전체화면은 마우스 기기에서만. 터치 기기(특히 아이패드 사파리)는 아래로 쓸면
    // 전체화면이 풀려 지도 이동과 충돌하므로 화면 안에서만 꽉 채움
    const el = document.documentElement;
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
    // 세로로 긴 화면에선 지도가 작게 보이니 높이에 맞춰 살짝 당겨 줌
    setTimeout(() => {
      const r = $('#map').getBoundingClientRect();
      const fit = Math.min(2.4, (r.height * 0.82) / ((r.width * 500) / 960));
      if (map && fit > 1.15) map.zoomBy(fit);
    }, 120);
  } else {
    // 뒤 화면은 바로 드러내고 지도 카드만 서서히 사라지게
    document.documentElement.classList.remove('map-full');
    const done = () => {
      mapCard.classList.remove('full', 'leaving');
      setCover(false);
      map?.reset();
    };
    if (reduceMotion) done();
    else {
      mapCard.classList.add('leaving');
      setTimeout(done, 220);
    }
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
  }
}
const toggleFull = () => setFull(!isFull());
// 브라우저의 전체화면이 (Esc 등으로) 꺼지면 지도도 원래대로
const onFsChange = () => !(document.fullscreenElement || document.webkitFullscreenElement) && setFull(false);
document.addEventListener('fullscreenchange', onFsChange);
document.addEventListener('webkitfullscreenchange', onFsChange);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isFull() && !document.querySelector('dialog[open]')) setFull(false);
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
  const box = $('#statusFilter');
  if (!box.children.length) {
    const items = [['all', '전체'], ...Object.entries(STATUS).map(([k, s]) => [k, s.label]), ['none', '아직']];
    box.innerHTML = items.map(([k, label]) => `<button data-f="${k}" class="chip">${label} <small></small></button>`).join('');
  }
  for (const b of box.children) {
    b.classList.toggle('on', b.dataset.f === filterStatus);
    const small = b.querySelector('small');
    const n = String(counts[b.dataset.f]);
    if (small.textContent !== n) small.textContent = n;
  }
}

$('#statusFilter').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  filterStatus = b.dataset.f;
  renderFilters();
  renderList(true);
});

$('#continentFilter').innerHTML =
  `<option value="all">모든 대륙</option>` +
  Object.entries(CONTINENT)
    .map(([k, v]) => `<option value="${k}">${v}</option>`)
    .join('');
$('#continentFilter').addEventListener('change', (e) => {
  filterContinent = e.target.value;
  renderList(true);
});

$('#search').addEventListener('input', (e) => {
  query = e.target.value.trim().toLowerCase();
  renderList(true);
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

function rowMeta(c) {
  const e = getState().countries[c.id];
  return `${c.en}${c.un ? '' : ' · 지역'}${e?.y ? ` · ${e.y}` : ''}${e?.m ? ' · 📝' : ''}`;
}

function makeRow(c) {
  const li = document.createElement('li');
  li.dataset.row = c.id;
  const btns = Object.entries(STATUS)
    .map(([k, st]) => `<button class="pill" style="--c:${st.color};--s:${st.soft}" data-id="${c.id}" data-s="${k}">${st.short}</button>`)
    .join('');
  li.innerHTML = `<button class="c-name" data-open="${c.id}">
      ${flag(c.id)}
      <span><b>${esc(c.ko)}</b><small></small></span>
    </button>
    <div class="pills">${btns}</div>`;
  return li;
}

/** 줄을 새로 만들지 않고 상태만 고쳐서 색이 부드럽게 바뀌도록 */
function patchRow(li, c) {
  const s = statusOf(c.id);
  const ro = isReadonly();
  li.className = s ? 's-' + s : '';
  for (const p of li.querySelectorAll('.pill')) {
    const on = p.dataset.s === s;
    p.classList.toggle('on', on);
    p.setAttribute('aria-pressed', String(on));
    p.disabled = ro;
  }
  const small = li.querySelector('small');
  const meta = rowMeta(c);
  if (small.textContent !== meta) small.textContent = meta;
}

const listEl = $('#countryList');
/**
 * @param {boolean} [refilter] 검색·필터를 바꿔 목록이 통째로 바뀌는 경우
 */
function renderList(refilter = false) {
  const list = COUNTRIES.filter(matches);
  const rows = new Map([...listEl.querySelectorAll('li[data-row]:not(.leaving)')].map((li) => [li.dataset.row, li]));
  const keep = new Set(list.map((c) => c.id));
  const removed = [...rows.keys()].filter((id) => !keep.has(id));
  const gentle = !refilter && !reduceMotion && removed.length <= 6; // 몇 줄만 빠질 때는 접히며 사라지기

  listEl.querySelector('.empty')?.remove();
  for (const id of removed) {
    const li = rows.get(id);
    if (gentle) {
      li.classList.add('leaving');
      li.style.height = `${li.offsetHeight}px`;
      li.animate(
        [
          { height: `${li.offsetHeight}px`, opacity: 1 },
          { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px' },
        ],
        { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      ).onfinish = () => li.remove();
    } else li.remove();
  }

  let prev = null;
  let entering = 0;
  for (const c of list) {
    let li = rows.get(c.id);
    const fresh = !li;
    if (fresh) li = makeRow(c);
    patchRow(li, c);
    const want = prev ? prev.nextElementSibling : listEl.firstElementChild;
    if (want !== li) prev ? prev.after(li) : listEl.prepend(li);
    if (fresh && !reduceMotion && entering < 14) {
      li.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], {
        duration: 360,
        delay: refilter ? entering * 18 : 0,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        fill: 'backwards',
      });
      entering++;
    }
    prev = li;
  }
  if (!list.length) {
    listEl.insertAdjacentHTML('beforeend', `<li class="empty">${mascot('eraser', 56)}<span>조건에 맞는 나라가 없어요</span></li>`);
  }
  if (refilter && !reduceMotion) listEl.scrollTo({ top: 0, behavior: 'smooth' });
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

/* ---------- 다이얼로그 (열고 닫을 때 모두 애니메이션) ---------- */
function openDialog(d) {
  d.classList.remove('closing');
  if (!d.open) d.showModal();
}

function closeDialog(d, value = '') {
  if (!d.open || d.classList.contains('closing')) return;
  if (reduceMotion) {
    d.close(value);
    return;
  }
  d.classList.add('closing');
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    d.classList.remove('closing');
    d.close(value);
  };
  d.addEventListener('animationend', (e) => e.target === d && finish());
  setTimeout(finish, 450); // animationend가 오지 않는 경우 대비
}

/** Esc·바깥 클릭·닫기 버튼을 모두 애니메이션 닫기로 */
function wireDialog(d, { outside = true, cancelValue = '' } = {}) {
  d.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDialog(d, cancelValue);
  });
  if (outside) {
    d.addEventListener('pointerdown', (e) => {
      d._downOutside = e.target === d;
    });
    d.addEventListener('click', (e) => {
      if (e.target === d && d._downOutside) closeDialog(d, cancelValue);
    });
  }
  d.addEventListener('submit', (e) => {
    if (e.target.method !== 'dialog') return;
    e.preventDefault();
    closeDialog(d, e.submitter?.value || '');
  });
  for (const b of d.querySelectorAll('[data-close]')) b.addEventListener('click', () => closeDialog(d, cancelValue));
}

/* ---------- 상세 다이얼로그 ---------- */
const dlg = $('#detail');
wireDialog(dlg);
const thisYear = new Date().getFullYear();
$('#dYear').innerHTML =
  `<option value="">선택 안 함</option>` +
  Array.from({ length: thisYear - 1949 }, (_, i) => thisYear - i)
    .map((y) => `<option>${y}</option>`)
    .join('');

function openDetail(id) {
  detailId = id;
  renderDetail(true);
  openDialog(dlg);
}

function renderDetail(fresh = false) {
  if (!detailId) return;
  const c = BY_ID[detailId];
  const e = getState().countries[detailId];
  const ro = isReadonly();
  $('#dFlag').src = flagSrc(c.id);
  $('#dName').textContent = c.ko;
  $('#dSub').textContent = `${c.en} · ${CONTINENT[c.c]}${c.un ? '' : ' · 속령/지역'}`;
  const box = $('#dStatus');
  if (!box.children.length) {
    box.innerHTML = Object.entries(STATUS)
      .map(
        ([k, s]) =>
          `<button type="button" class="big-pill" style="--c:${s.color};--s:${s.soft}" data-ds="${k}">${mascot(KIND_OF[k], 26)}${s.label}</button>`,
      )
      .join('');
  }
  for (const b of box.children) {
    b.classList.toggle('on', e?.s === b.dataset.ds);
    b.disabled = ro;
  }
  const wrap = $('#dFieldsWrap');
  if (fresh) wrap.classList.add('instant'); // 새로 열 때는 접힘 애니메이션 없이
  wrap.classList.toggle('shut', !e || ro);
  wrap.inert = !e || ro;
  if (fresh) requestAnimationFrame(() => wrap.classList.remove('instant'));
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
  closeDialog(dlg);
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
dlg.addEventListener('close', () => (detailId = null));

/* ---------- 통계 카드 상세 ---------- */
const statDlg = $('#statDlg');
wireDialog(statDlg);

function countryChip(c) {
  const e = getState().countries[c.id];
  return `<button type="button" class="sd-chip" data-open="${c.id}">${flag(c.id)}<span>${esc(c.ko)}</span>${e?.y ? `<small>${e.y}</small>` : ''}</button>`;
}

/** 대륙별로 묶은 나라 목록 */
function byContinentHTML(ids) {
  const groups = {};
  for (const id of ids) (groups[BY_ID[id].c] ||= []).push(BY_ID[id]);
  return Object.keys(CONTINENT)
    .filter((k) => groups[k])
    .map(
      (k) => `<section class="sd-group"><h4>${CONTINENT[k]} <small>${groups[k].length}</small></h4>
        <div class="sd-chips">${groups[k].sort((a, b) => a.ko.localeCompare(b.ko, 'ko')).map(countryChip).join('')}</div></section>`,
    )
    .join('');
}

function idsWith(...statuses) {
  return Object.entries(getState().countries)
    .filter(([, e]) => statuses.includes(e.s))
    .map(([id]) => id);
}

const STAT_VIEW = {
  been: () => {
    const st = stats();
    const ids = idsWith('visited', 'lived');
    return {
      kind: 'pin',
      title: `${st.beenUN}개국`,
      sub: `세계의 ${st.percent.toFixed(1)}%${st.territories ? ` · 속령·지역 ${st.territories}곳` : ''}`,
      body: ids.length ? byContinentHTML(ids) : '',
      empty: '아직 다녀온 나라가 없어요',
    };
  },
  continents: () => {
    const st = stats();
    const ids = idsWith('visited', 'lived');
    const rows = Object.entries(st.byContinent)
      .filter(([, v]) => v.total > 0)
      .map(([k, v]) => {
        const here = ids.filter((id) => BY_ID[id].c === k).map((id) => BY_ID[id]);
        return `<section class="sd-group">
          <h4>${CONTINENT[k]} <small>${v.done} / ${v.total}</small></h4>
          <div class="bar"><i style="width:${(v.done / v.total) * 100}%"></i></div>
          ${here.length ? `<div class="sd-chips">${here.sort((a, b) => a.ko.localeCompare(b.ko, 'ko')).map(countryChip).join('')}</div>` : ''}
        </section>`;
      })
      .join('');
    return { kind: 'balloon', title: `${st.continents}개 대륙`, sub: '7개 대륙 중', body: rows };
  },
  lived: () => {
    const ids = idsWith('lived');
    return { kind: 'home', title: `살아본 나라 ${ids.length}`, sub: '', body: byContinentHTML(ids), empty: '아직 살아본 나라가 없어요' };
  },
  want: () => {
    const ids = idsWith('want');
    return { kind: 'balloon', title: `가고 싶은 나라 ${ids.length}`, sub: '', body: byContinentHTML(ids), empty: '가고 싶은 나라를 담아 보세요' };
  },
};

function openStat(key) {
  const v = STAT_VIEW[key]();
  $('#sdMascot').innerHTML = mascot(v.kind, 44, 'track');
  $('#sdTitle').textContent = v.title;
  $('#sdSub').textContent = v.sub;
  $('#sdSub').hidden = !v.sub;
  $('#sdBody').innerHTML = v.body || `<div class="sd-empty">${mascot('eraser', 48)}<span>${v.empty}</span></div>`;
  $('#sdBody').scrollTop = 0;
  openDialog(statDlg);
}

$('#stats').addEventListener('click', (e) => {
  const card = e.target.closest('[data-stat]');
  if (card) openStat(card.dataset.stat);
});
$('#stats').addEventListener('keydown', (e) => {
  const card = e.target.closest('[data-stat]');
  if (card && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openStat(card.dataset.stat);
  }
});
$('#sdBody').addEventListener('click', (e) => {
  const id = e.target.closest('[data-open]')?.dataset.open;
  if (!id) return;
  closeDialog(statDlg);
  setTimeout(() => openDetail(id), reduceMotion ? 0 : 230);
});

/* ---------- 이름 ---------- */
const nameInput = $('#nameInput');
const measure = document.createElement('span');
measure.className = 'name-measure';
nameInput.after(measure);
function fitName() {
  const text = nameInput.value || nameInput.placeholder;
  if (measure.textContent !== text) measure.textContent = text;
  // 글자 폭 + 좌우 여백(2px씩). 커서는 오른쪽 여백 안에 들어감 → '삼성의'처럼 붙어 보이게
  nameInput.style.width = `${Math.ceil(measure.getBoundingClientRect().width) + 4}px`;
  nameInput.scrollLeft = 0;
}
// 새 글자의 웹폰트 조각이 늦게 도착해 글자 폭이 바뀌어도 다시 맞추기
new ResizeObserver(fitName).observe(measure);
document.fonts?.addEventListener?.('loadingdone', fitName);
document.fonts?.ready.then(fitName);
let nickTimer = null;
nameInput.addEventListener('input', () => {
  setName(nameInput.value);
  fitName();
  // 로그인 중이면 프로필 닉네임도 같이 바꿈
  const p = getProfile();
  const nick = nameInput.value.trim();
  clearTimeout(nickTimer);
  if (p && nick && nick !== p.nick) nickTimer = setTimeout(saveNick, 700);
});
function saveNick() {
  nickTimer = null;
  const p = getProfile();
  const nick = nameInput.value.trim();
  if (p && nick && nick !== p.nick) saveProfile({ ...p, nick }).catch(() => {});
}
nameInput.addEventListener('blur', () => {
  if (nickTimer) {
    clearTimeout(nickTimer);
    saveNick();
  } else syncNameWithNick();
});

/* ---------- 공유 / 이미지 / 메뉴 ---------- */
async function shareLink() {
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
    toast('공유 링크를 복사했어요', 'pin');
  } catch {
    prompt('아래 링크를 복사하세요', url);
  }
}

async function saveImage() {
  const blob = await renderCard();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `travelog-${new Date().toISOString().slice(0, 10)}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('이미지를 저장했어요', 'pin');
}

const menuPop = $('#menuPop');
const btnAccount = $('#btnAccount');
function setMenu(open) {
  menuPop.classList.toggle('open', open);
  menuPop.inert = !open;
  btnAccount.setAttribute('aria-expanded', String(open));
}
setMenu(false);
btnAccount.addEventListener('click', (e) => {
  e.stopPropagation();
  setMenu(!menuPop.classList.contains('open'));
});
document.addEventListener('click', (e) => {
  if (!menuPop.contains(e.target)) setMenu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menuPop.classList.contains('open')) {
    setMenu(false);
    btnAccount.focus();
  }
});
menuPop.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'retry') {
    retryNow();
    return; // 메뉴는 열어 둔 채 상태 변화를 보여 줌
  }
  setMenu(false);
  if (act === 'share') shareLink();
  if (act === 'image') saveImage();
  if (act === 'login') signIn();
  if (act === 'profile') openProfile();
  if (act === 'export') {
    const blob = new Blob([JSON.stringify({ app: 'travelog', version: 1, ...getState() }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'travelog-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  if (act === 'import') $('#fileInput').click();
  if (act === 'logout') signOutUser().then(() => toast('로그아웃했어요'));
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
    $('#viewText').innerHTML = `<b>${esc(getState().name || '친구')}</b>님의 지도 · ${st.beenUN}개국`;
  }
}
$('#btnBack').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname);
  exitViewMode();
  applyMode();
});

/* ---------- 렌더 루프 ---------- */
let focusId = null;
let lastBeen = null;
function renderAll(_state, changedId, source) {
  map?.update(statusOf, focusId, changedId);
  const st = renderStats();
  renderFilters();
  renderList(source === 'mode');
  renderDetail();
  if (changedId) {
    const row = listEl.querySelector(`li[data-row="${changedId}"]`);
    if (row) {
      row.classList.remove('pop');
      void row.offsetWidth;
      row.classList.add('pop');
      clearTimeout(row._pop);
      row._pop = setTimeout(() => row.classList.remove('pop'), 600);
    }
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
const SYNC_LABEL = { syncing: '저장 중', synced: '동기화됨', error: '동기화 오류 · 다시 시도' };
// 계정마다 고정된 캐릭터 (구글 프로필 사진 대신)
function avatarKind(user) {
  if (!user) return 'pin';
  if (getProfile()) return getProfile().avatar;
  const kinds = ['pin', 'home', 'balloon'];
  let h = 0;
  for (const ch of user.uid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return kinds[h % kinds.length];
}
/** 아바타 안쪽 (사진 또는 캐릭터) */
function avatarInner(kind, size, photo, cls = '') {
  return kind === 'photo' && photo ? `<img src="${photo}" alt="" />` : mascot(kind === 'photo' ? 'pin' : kind, size, cls);
}

function displayName(user) {
  return getProfile()?.nick || user.displayName || (user.email ? user.email.split('@')[0] : '여행자');
}

const GOOGLE_ICON = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

let lastAvatar = '';
let accountArgs = ['signed-out', null];
function renderAccount(status, user, detail) {
  accountArgs = [status, user];
  if (status === 'synced') queueMicrotask(syncNameWithNick);
  const loggedIn = Boolean(user);
  const kind = avatarKind(user);
  const av = $('#accAvatar');
  const photo = getProfile()?.photo;
  const sig = kind + loggedIn + (kind === 'photo' ? photo : '');
  if (lastAvatar !== sig) {
    lastAvatar = sig;
    av.innerHTML = avatarInner(kind, 30, photo, 'track');
    av.className = `av av-${kind}${loggedIn ? ' in' : ''}`;
    if (!reduceMotion) av.animate([{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
  }
  $('#accName').textContent = loggedIn ? displayName(user) : cloudEnabled ? '로그인' : '메뉴';
  btnAccount.setAttribute('aria-label', loggedIn ? `${displayName(user)} 계정 메뉴` : '메뉴');
  btnAccount.classList.toggle('error', status === 'error');

  const acc = $('#account');
  if (loggedIn) {
    const label = SYNC_LABEL[status] || '';
    acc.innerHTML = `<div class="account-info">
        <span class="av av-${kind} in">${avatarInner(kind, 34, photo)}</span>
        <span class="account-text"><b>${esc(displayName(user))}</b>
          <button type="button" class="sync-state ${status}" ${status === 'error' ? 'data-act="retry"' : 'disabled'} title="${esc(detail || '')}">${label}</button></span>
        <button type="button" class="edit-btn" data-act="profile">편집</button>
      </div>`;
  } else if (cloudEnabled) {
    acc.innerHTML = `<button type="button" class="btn ghost wide google" data-act="login">${GOOGLE_ICON}Google로 로그인</button>`;
  } else acc.innerHTML = '';
  acc.hidden = !acc.innerHTML;
  $('#logoutGroup').hidden = !loggedIn;
  if (status === 'error' && detail) toast(detail);
}

/* ---------- 프로필 (닉네임·캐릭터) ---------- */
const profileDlg = $('#profile');
wireDialog(profileDlg);
let pickAvatar = 'pin';
let pickPhoto = '';
const CAMERA = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.2-1.6A1.5 1.5 0 0 1 10.1 4h3.8a1.5 1.5 0 0 1 1.2.6L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.3"/></svg>`;
$('#avatarPick').innerHTML =
  AVATARS.map(
    (k) => `<button type="button" role="radio" class="av av-${k}" data-av="${k}" aria-label="캐릭터">${mascot(k, 44, 'track')}</button>`,
  ).join('') + `<button type="button" role="radio" class="av av-photo" data-av="photo" aria-label="사진 올리기">${CAMERA}</button>`;
const photoInput = document.createElement('input');
photoInput.type = 'file';
photoInput.accept = 'image/*';
photoInput.hidden = true;
document.body.append(photoInput);

function renderPhotoSlot() {
  const slot = $('#avatarPick [data-av=photo]');
  slot.innerHTML = pickPhoto ? `<img src="${pickPhoto}" alt="" /><span class="photo-change">${CAMERA}</span>` : CAMERA;
  slot.classList.toggle('has-photo', !!pickPhoto);
}

/** 사진을 가운데 기준 정사각형으로 잘라 작게(160px) 줄임 */
async function shrinkPhoto(file) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const SIZE = 160;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.85);
}

photoInput.addEventListener('change', async () => {
  const file = photoInput.files[0];
  photoInput.value = '';
  if (!file) return;
  try {
    pickPhoto = await shrinkPhoto(file);
    renderPhotoSlot();
    setPick('photo');
  } catch {
    toast('이 사진은 쓸 수 없어요');
  }
});
function setPick(k) {
  pickAvatar = k;
  for (const b of $('#avatarPick').children) {
    const on = b.dataset.av === k;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
}
$('#avatarPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-av]');
  if (!b) return;
  // 사진 칸: 사진이 없거나 이미 고른 상태에서 다시 누르면 새 사진 고르기
  if (b.dataset.av === 'photo' && (!pickPhoto || pickAvatar === 'photo')) photoInput.click();
  else setPick(b.dataset.av);
});

function openProfile() {
  const [, user] = accountArgs;
  if (!user) return;
  const p = getProfile();
  pickPhoto = p?.photo || '';
  renderPhotoSlot();
  setPick(p?.avatar || avatarKind(user));
  $('#pNick').value = p?.nick || user.displayName || '';
  openDialog(profileDlg);
  setTimeout(() => $('#pNick').focus(), 60);
}

$('#profileForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const nick = $('#pNick').value.trim();
  if (!nick) {
    $('#pNick').focus();
    $('#pNick').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 300 });
    return;
  }
  closeDialog(profileDlg);
  saveProfile({ nick, avatar: pickAvatar, photo: pickPhoto })
    .then(() => toast('프로필을 저장했어요', pickAvatar === 'photo' ? null : pickAvatar))
    .catch((err) => {
      console.warn(err);
      toast(err?.code === 'permission-denied' ? '프로필이 이 기기에만 저장됐어요 (보안 규칙 업데이트 필요)' : '프로필을 서버에 저장하지 못했어요');
    });
});

// 로그인 중엔 지도 제목 이름 = 프로필 닉네임 (한 이름으로)
function syncNameWithNick() {
  const nick = getProfile()?.nick;
  if (!nick || accountArgs[0] !== 'synced' || isReadonly() || document.activeElement === nameInput) return;
  if (getState().name !== nick) setName(nick);
}

function onProfile(_p, isNew) {
  renderAccount(...accountArgs);
  syncNameWithNick();
  if (!isNew || profileDlg.open) return;
  openProfile();
}

initCloud({ onStatus: renderAccount, onProfile, toast }).catch((e) => {
  console.error(e);
  toast('로그인 기능을 불러오지 못했어요');
});
