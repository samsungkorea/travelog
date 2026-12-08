import { geoPath } from '../vendor/d3.js';
import { getFeatures, makeProjection, loadWorld } from './map.js';
import { STATUS, CONTINENT, UN_TOTAL, stats, statusOf, getState } from './store.js';

const KEYS = { visited: 'v', lived: 'l', want: 'w' };

/** 공유용 해시 만들기 (연도·메모는 공유하지 않음) */
export function encodeShare(state) {
  const groups = { v: [], l: [], w: [] };
  for (const [id, e] of Object.entries(state.countries)) groups[KEYS[e.s]].push(id);
  const p = new URLSearchParams();
  for (const [k, list] of Object.entries(groups)) if (list.length) p.set(k, list.sort().join('.'));
  if (state.name) p.set('n', state.name);
  return p.toString();
}

export function decodeShare(hash) {
  const h = hash.replace(/^#/, '');
  if (!h) return null;
  const p = new URLSearchParams(h);
  if (!p.has('v') && !p.has('l') && !p.has('w')) return null;
  const countries = {};
  for (const [s, k] of Object.entries(KEYS)) {
    for (const id of (p.get(k) || '').split('.').filter(Boolean)) countries[id.toUpperCase()] = { s };
  }
  return { name: p.get('n') || '', countries };
}

export function shareUrl(state) {
  return `${location.origin}${location.pathname}#${encodeShare(state)}`;
}

/** 1200×630 공유 카드 이미지 */
export async function renderCard() {
  await Promise.all([document.fonts.ready, loadWorld()]);
  const W = 1200;
  const H = 630;
  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const font = getComputedStyle(document.body).fontFamily;

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#c9dfff');
  bg.addColorStop(0.55, '#eaf3ff');
  bg.addColorStop(1, '#ffffff');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 지도
  const mapW = 1120;
  const mapH = 583;
  const ox = 40;
  const oy = 170;
  const projection = makeProjection(mapW, mapH);
  const path = geoPath(projection, ctx);
  ctx.save();
  ctx.translate(ox, oy - 40);
  ctx.beginPath();
  path({ type: 'Sphere' });
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fill();
  for (const f of getFeatures()) {
    const s = statusOf(f.cid);
    ctx.beginPath();
    path(f);
    ctx.fillStyle = s ? STATUS[s].color : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = s ? '#ffffff' : '#b9d0f0';
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  ctx.restore();

  // 아래쪽 페이드
  const grad = ctx.createLinearGradient(0, H - 120, 0, H);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, H - 120, W, 120);

  const st = stats();
  const name = getState().name;
  ctx.fillStyle = '#0f1217';
  ctx.font = `700 40px ${font}`;
  ctx.textBaseline = 'top';
  ctx.fillText(name ? `${name}의 여행 지도` : '나의 여행 지도', 48, 40);
  ctx.font = `500 22px ${font}`;
  ctx.fillStyle = '#4a5568';
  ctx.fillText(
    `${st.beenUN}개국 / ${UN_TOTAL}개국 · 세계의 ${st.percent.toFixed(1)}% · ${st.continents}개 대륙`,
    48,
    94,
  );

  // 범례
  let lx = 48;
  ctx.font = `600 18px ${font}`;
  for (const [key, s] of Object.entries(STATUS)) {
    const n = Object.values(getState().countries).filter((e) => e.s === key).length;
    if (!n) continue;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(lx + 8, H - 42, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f1217';
    const label = `${s.label} ${n}`;
    ctx.fillText(label, lx + 24, H - 52);
    lx += 24 + ctx.measureText(label).width + 28;
  }
  ctx.font = `700 20px ${font}`;
  ctx.fillStyle = '#1570ef';
  ctx.textAlign = 'right';
  ctx.fillText('travelog', W - 48, H - 52);
  ctx.textAlign = 'left';

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export { CONTINENT };
