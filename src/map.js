import { geoNaturalEarth1, geoPath, geoCentroid, geoGraticule10, zoom, zoomIdentity, zoomTransform, select, pointer, feature } from '../vendor/d3.js';
import { BY_NUM, BY_ID } from './store.js';

// world-atlas에서 ISO 코드가 비어 있는 지역 매핑
const NAME_FIX = {
  Somaliland: 'SO',
  'N. Cyprus': 'CY',
  Kosovo: 'XK',
  'Indian Ocean Ter.': 'AU',
  'Siachen Glacier': 'IN',
};

// 지도 데이터에 형태가 없는 작은 나라·지역은 점으로 표시
const EXTRA_POINTS = {
  TV: [179.19, -8.52],
  GI: [-5.35, 36.14],
  RE: [55.53, -21.12],
  GP: [-61.55, 16.25],
  MQ: [-61.02, 14.64],
  YT: [45.17, -12.83],
  CX: [105.69, -10.45],
  CC: [96.87, -12.16],
  TK: [-171.86, -9.2],
  BQ: [-68.26, 12.18],
};

export const WIDTH = 960;
export const HEIGHT = 500;

let featuresCache;
let world;

/** 지도 데이터(TopoJSON)를 내려받아 준비 */
export async function loadWorld() {
  if (world) return;
  const res = await fetch(new URL('world-50m.json', document.baseURI));
  if (!res.ok) throw new Error('지도 데이터를 불러오지 못했어요');
  world = await res.json();
}

export function getFeatures() {
  if (featuresCache) return featuresCache;
  const fc = feature(world, world.objects.countries);
  featuresCache = fc.features
    .map((f) => {
      const cid = f.id ? BY_NUM[f.id]?.id : NAME_FIX[f.properties.name];
      return cid ? { ...f, cid } : null;
    })
    .filter((f) => f && f.cid !== 'AQ');
  return featuresCache;
}

export function makeProjection(width = WIDTH, height = HEIGHT) {
  return geoNaturalEarth1().fitExtent(
    [
      [4, 4],
      [width - 4, height - 4],
    ],
    { type: 'Sphere' },
  );
}

/**
 * @param {HTMLElement} container
 * @param {{ onClick:(id:string)=>void, onHover:(id:string|null, ev:MouseEvent)=>void, onLongPress?:(id:string, xy:number[])=>void }} handlers
 */
/**
 * 화면에서 구분되지 않을 만큼 가까운 점은 건너뛰는 스트림.
 * 전체 지도를 볼 때 국경선 점 15만 개를 다 그릴 필요가 없음.
 */
function decimate(tol) {
  const t2 = tol * tol;
  return (out) => {
    let lx, ly, px, py, n, pending;
    return {
      point(x, y) {
        if (n === 0 || (x - lx) * (x - lx) + (y - ly) * (y - ly) >= t2) {
          out.point(x, y);
          lx = x;
          ly = y;
          pending = false;
        } else pending = true;
        px = x;
        py = y;
        n++;
      },
      lineStart() {
        n = 0;
        pending = false;
        out.lineStart();
      },
      lineEnd() {
        if (pending) out.point(px, py); // 선의 끝점은 항상 유지
        out.lineEnd();
      },
      polygonStart: () => out.polygonStart(),
      polygonEnd: () => out.polygonEnd(),
      sphere: () => out.sphere(),
    };
  };
}

// 확대 배율에 따른 단순화 정도 (viewBox 단위). 많이 확대하면 원본 그대로
const LOD = [
  { minK: 1, tol: 0.45 },
  { minK: 2.2, tol: 0.18 },
  { minK: 5, tol: 0.07 },
  { minK: 10, tol: 0 },
];
const lodFor = (k) => LOD.reduce((a, l) => (k >= l.minK ? l : a), LOD[0]);

const OVER = 1; // 화면 바깥으로 한 화면씩 더 그려 두기 (옆으로 옮길 때 빈 곳이 안 보이게)

export function createMap(container, { onClick, onHover, onLongPress }) {
  const projection = makeProjection();
  const path = geoPath(projection);
  const features = getFeatures();
  const lodPaths = new Map(); // tol → { arr: 나라별 path 문자열, i: 만든 개수 }
  /** deadline까지만 만들고, 다 만들었으면 배열을 돌려줌 */
  function pathsFor(tol, deadline = Infinity) {
    let e = lodPaths.get(tol);
    if (!e) {
      e = { arr: [], i: 0, gen: tol ? geoPath({ stream: (s) => projection.stream(decimate(tol)(s)) }) : path };
      lodPaths.set(tol, e);
    }
    while (e.i < features.length && performance.now() < deadline) e.arr[e.i] = e.gen(features[e.i++]);
    return e.i === features.length ? e.arr : null;
  }
  // 확대용 세밀한 선은 브라우저가 쉴 때 조금씩 미리 만들어 둠 (확대 순간 멈춤 방지)
  const idleCb = window.requestIdleCallback || ((cb) => setTimeout(() => cb({ timeRemaining: () => 8 }), 60));
  function warm(dl) {
    for (const l of LOD) {
      if (!pathsFor(l.tol, performance.now() + Math.max(4, Math.min(12, dl.timeRemaining())))) {
        idleCb(warm);
        return;
      }
    }
  }
  setTimeout(() => idleCb(warm), 600);

  const svg = select(container)
    .append('svg')
    .attr('class', 'world')
    .attr('role', 'img')
    .attr('aria-label', '세계 지도: 나라를 눌러 기록하세요');

  const g = svg.append('g');
  g.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
  g.append('path').attr('class', 'graticule').attr('d', path(geoGraticule10()));

  const countries = g
    .append('g')
    .selectAll('path')
    .data(features)
    .join('path')
    .attr('class', 'country')
    .attr('data-id', (d) => d.cid);
  let lod = null;
  function applyLod(k) {
    const next = lodFor(k);
    if (next === lod) return;
    lod = next;
    const ds = pathsFor(lod.tol);
    countries.attr('d', (d, i) => ds[i]);
  }
  applyLod(1);
  const fx = g.append('g').attr('class', 'fx');

  // 화면상 너무 작은 나라는 클릭하기 쉽도록 점을 함께 표시
  const tiny = features
    .filter((f) => path.area(f) < 6 && BY_ID[f.cid])
    .map((f) => ({ cid: f.cid, xy: projection(geoCentroid(f)) }));
  for (const [cid, lonlat] of Object.entries(EXTRA_POINTS)) tiny.push({ cid, xy: projection(lonlat) });

  const dots = g
    .append('g')
    .selectAll('circle')
    .data(tiny)
    .join('circle')
    .attr('class', 'dot')
    .attr('data-id', (d) => d.cid)
    .attr('cx', (d) => d.xy[0])
    .attr('cy', (d) => d.xy[1])
    .attr('r', 2.6);

  const all = g.selectAll('.country, .dot');
  // 터치 기기: 나라를 꾹 누르면(0.45초) 이름 팝업. 그 뒤 손을 떼도 칠해지지 않게 클릭 무시
  let pressTimer = 0;
  let pressStart = null;
  let suppressClickUntil = 0;
  const cancelPress = () => {
    clearTimeout(pressTimer);
    pressTimer = 0;
    pressStart = null;
  };
  all
    .on('click', (ev, d) => {
      if (performance.now() < suppressClickUntil) return;
      onClick(d.cid, pointer(ev, g.node()));
    })
    // 마우스 올리면 이름 팝업 (터치 탭이 흉내 내는 마우스 이벤트는 무시)
    // 드래그(버튼 누른 채 이동) 중엔 숨겨서 지도 이동을 가볍게
    .on('pointermove', (ev, d) => ev.pointerType === 'mouse' && onHover(ev.buttons ? null : d.cid, ev))
    .on('pointerleave', (ev) => ev.pointerType === 'mouse' && onHover(null))
    .on('pointerdown.press', (ev, d) => {
      if (ev.pointerType === 'mouse') return;
      cancelPress();
      pressStart = [ev.clientX, ev.clientY];
      pressTimer = setTimeout(() => {
        pressTimer = 0;
        suppressClickUntil = performance.now() + 700;
        onLongPress?.(d.cid, pressStart);
      }, 450);
    });
  // 움직이거나(이동·핀치) 손을 떼면 꾹 누르기 취소
  container.addEventListener('pointermove', (ev) => {
    if (pressStart && Math.hypot(ev.clientX - pressStart[0], ev.clientY - pressStart[1]) > 8) cancelPress();
  });
  for (const t of ['pointerup', 'pointercancel']) container.addEventListener(t, () => pressTimer && cancelPress());
  // 안드로이드 길게 누르기 메뉴 막기
  container.addEventListener('contextmenu', (ev) => ev.preventDefault());

  const MIN_K = 1;
  const MAX_K = 16;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const host = container; // 확대·이동은 지도 바깥 div 기준(px)으로 계산
  const svgNode = svg.node();
  let k = 1;
  let targetK = 1; // 휠 확대 목표 배율
  let anchor = [0, 0];
  let raf = 0;
  let lastT = 0;

  /*
   * 성능: 확대·이동 중에는 이미 그려진 지도 이미지를 GPU로 늘리고 옮기기만 하고(미리보기),
   * 움직임이 멈추거나 많이 바뀌었을 때만 실제 지도를 다시 그린다(확정).
   * 매 프레임 수천 개의 국경선을 다시 그리지 않아 노트북에서도 부드럽다.
   */
  let committed = zoomIdentity; // g에 실제로 적용된 변환 (px 단위)
  let current = zoomIdentity;
  let idle = 0;

  /*
   * 지도 칸의 비율이 어떻든 지도 전체가 잘리지 않고 들어오게(contain):
   * 가로·세로 중 빠듯한 쪽에 맞추고(f = px/단위), 남는 쪽은 바다 여백으로 두고 지도를 가운데에.
   * originX/Y = 지도 칸 왼쪽 위가 가리키는 viewBox 좌표
   */
  let f = 1;
  let originX = 0;
  let originY = 0;
  function layout() {
    const w = host.clientWidth || WIDTH;
    const h = host.clientHeight || HEIGHT;
    f = Math.min(w / WIDTH, h / HEIGHT) * 0.97; // 가장자리에 살짝 숨 쉴 여백
    const wu = w / f;
    const hu = h / f;
    originX = -(wu - WIDTH) / 2;
    originY = -(hu - HEIGHT) / 2;
    svg.attr('viewBox', `${originX - wu * OVER} ${originY - hu * OVER} ${wu * (1 + 2 * OVER)} ${hu * (1 + 2 * OVER)}`);
  }
  layout();
  /** viewBox 좌표 → 확대 전 px 좌표 */
  const toPx = ([x, y]) => [(x - originX) * f, (y - originY) * f];

  function commit() {
    clearTimeout(idle);
    idle = 0;
    committed = current;
    const k = committed.k;
    g.attr('transform', `translate(${committed.x / f + originX * (1 - k)},${committed.y / f + originY * (1 - k)}) scale(${k})`);
    g.style('--k', committed.k);
    applyLod(committed.k);
    dots.attr('r', 2.6 / Math.sqrt(committed.k));
    svgNode.style.transform = '';
  }

  function preview() {
    const r = current.k / committed.k;
    const tx = current.x - r * committed.x;
    const ty = current.y - r * committed.y;
    const w = host.clientWidth;
    const h = host.clientHeight;
    // 미리 그려 둔 영역(보이는 칸 + 사방 OVER칸)이 움직인 뒤에도 화면을 다 덮는지 확인
    const coverX = r * w * OVER;
    const coverY = r * h * OVER;
    if (r > 2.2 || tx > coverX || -tx > coverX + (r - 1) * w || ty > coverY || -ty > coverY + (r - 1) * h) {
      commit();
      return;
    }
    svgNode.style.transform = `translate(${tx}px, ${ty}px) scale(${r})`;
    clearTimeout(idle);
    idle = setTimeout(commit, 140);
  }

  // d3 기본 제한을 현재 크기 기준으로 (지도 밖으로 끌려 나가지 않게)
  function constrain(t, extent) {
    const [[x0, y0], [x1, y1]] = extent;
    const dx0 = t.invertX(x0) - x0;
    const dx1 = t.invertX(x1) - x1;
    const dy0 = t.invertY(y0) - y0;
    const dy1 = t.invertY(y1) - y1;
    return t.translate(
      dx1 > dx0 ? (dx0 + dx1) / 2 : Math.min(0, dx0) || Math.max(0, dx1),
      dy1 > dy0 ? (dy0 + dy1) / 2 : Math.min(0, dy0) || Math.max(0, dy1),
    );
  }

  const zoomer = zoom()
    .scaleExtent([MIN_K, MAX_K])
    .extent(() => [
      [0, 0],
      [host.clientWidth, host.clientHeight],
    ])
    .constrain(constrain)
    .clickDistance(5)
    // 휠은 아래에서 직접 부드럽게 처리 (드래그·핀치는 d3 기본 동작)
    .filter((ev) => ev.type !== 'wheel' && !ev.ctrlKey && !ev.button)
    .on('zoom', (ev) => {
      current = ev.transform;
      k = current.k;
      if (!raf) targetK = k; // 버튼·핀치·이동으로 바뀌면 목표도 맞춰 둠
      preview();
    });
  const hostSel = select(host);
  hostSel.call(zoomer).on('dblclick.zoom', null);

  // 크기가 바뀌면(창 크기·전체화면) 화면 가운데에 보이던 곳이 그대로 가운데에 오도록
  let lastSize = [host.clientWidth, host.clientHeight];
  new ResizeObserver(() => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h || (w === lastSize[0] && h === lastSize[1])) return;
    const t = zoomTransform(host);
    // 이전 크기 기준으로 가운데의 viewBox 좌표
    const ux = (lastSize[0] / 2 - t.x) / t.k / f + originX;
    const uy = (lastSize[1] / 2 - t.y) / t.k / f + originY;
    lastSize = [w, h];
    layout();
    const [px, py] = toPx([ux, uy]);
    stopWheel();
    hostSel.interrupt();
    hostSel.call(zoomer.transform, zoomIdentity.translate(w / 2 - t.k * px, h / 2 - t.k * py).scale(t.k));
    commit();
  }).observe(host);

  // 휠/트랙패드 확대: 목표 배율을 정해 두고 매 프레임 따라가며 보간
  hostSel.on(
    'wheel.smooth',
    (ev) => {
      ev.preventDefault();
      const unit = ev.deltaMode === 1 ? 0.05 : ev.deltaMode ? 1 : 0.002;
      const delta = -ev.deltaY * unit * (ev.ctrlKey ? 6 : 1);
      targetK = Math.max(MIN_K, Math.min(MAX_K, targetK * Math.pow(2, delta)));
      anchor = pointer(ev, host);
      hostSel.interrupt();
      if (reduceMotion) {
        hostSel.call(zoomer.scaleTo, targetK, anchor);
        return;
      }
      if (!raf) {
        lastT = performance.now();
        raf = requestAnimationFrame(step);
      }
    },
    { passive: false },
  );

  function step(now) {
    const dt = Math.min(64, now - lastT);
    lastT = now;
    const cur = zoomTransform(host).k;
    // 프레임 속도와 무관하게 같은 느낌이 나도록 시간 기반 감쇠
    const alpha = 1 - Math.pow(1 - 0.2, dt / 16.7);
    // 배율은 로그 공간에서 보간해야 확대·축소 속도가 균일함
    const next = Math.exp(Math.log(cur) + (Math.log(targetK) - Math.log(cur)) * alpha);
    const done = Math.abs(Math.log(targetK) - Math.log(next)) < 0.002;
    hostSel.call(zoomer.scaleTo, done ? targetK : next, anchor);
    raf = done ? 0 : requestAnimationFrame(step);
  }

  function stopWheel() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function update(statusOf, focusId, justId) {
    all.attr('class', function (d) {
      const base = this.tagName === 'circle' ? 'dot' : 'country';
      const s = statusOf(d.cid);
      return `${base}${s ? ' s-' + s : ''}${d.cid === focusId ? ' focus' : ''}${s && d.cid === justId ? ' just' : ''}`;
    });
  }

  /** 칠했을 때 퍼지는 물결 + 반짝이 */
  function burst(xy, color) {
    if (!xy || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const NS = 'http://www.w3.org/2000/svg';
    const node = fx.node();
    const u = 1 / Math.sqrt(k); // 확대해도 화면상 크기가 비슷하도록
    const spawn = (el, frames, opts) => {
      node.appendChild(el);
      el.animate(frames, { easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards', ...opts }).onfinish = () => el.remove();
    };
    for (const [delay, r] of [
      [0, 26],
      [90, 16],
    ]) {
      const ring = document.createElementNS(NS, 'circle');
      ring.setAttribute('cx', xy[0]);
      ring.setAttribute('cy', xy[1]);
      ring.setAttribute('r', r * u);
      ring.setAttribute('class', 'fx-ring');
      ring.style.stroke = delay ? color : '#fff';
      spawn(ring, [{ transform: 'scale(0.1)', opacity: 0.9 }, { transform: 'scale(1)', opacity: 0 }], { duration: 620, delay });
    }
    const n = 6;
    const rot = Math.random() * 360;
    for (let i = 0; i < n; i++) {
      const a = ((rot + (360 / n) * i) * Math.PI) / 180;
      const dist = (16 + Math.random() * 12) * u;
      const size = (3 + Math.random() * 3) * u;
      const star = document.createElementNS(NS, 'path');
      const [x, y] = xy;
      star.setAttribute(
        'd',
        `M${x} ${y - size}Q${x} ${y} ${x + size} ${y}Q${x} ${y} ${x} ${y + size}Q${x} ${y} ${x - size} ${y}Q${x} ${y} ${x} ${y - size}Z`,
      );
      star.setAttribute('class', 'fx-star');
      star.style.fill = i % 2 ? color : '#fff';
      star.style.stroke = color;
      spawn(
        star,
        [
          { transform: 'translate(0,0) scale(0.2)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * dist}px, ${Math.sin(a) * dist}px) scale(1.2)`, opacity: 1, offset: 0.6 },
          { transform: `translate(${Math.cos(a) * dist * 1.25}px, ${Math.sin(a) * dist * 1.25}px) scale(0)`, opacity: 0 },
        ],
        { duration: 700 },
      );
    }
  }

  function zoomBy(factor) {
    stopWheel();
    hostSel.transition().duration(reduceMotion ? 0 : 520).call(zoomer.scaleBy, factor);
  }

  function reset() {
    stopWheel();
    hostSel.transition().duration(reduceMotion ? 0 : 800).call(zoomer.transform, zoomIdentity);
  }

  function zoomTo(id) {
    const fs = features.filter((f) => f.cid === id);
    let box;
    if (fs.length) {
      // 가장 큰 덩어리(본토) 기준으로 이동
      // 프랑스(+기아나)처럼 멀리 떨어진 영토가 한 도형에 묶인 경우도 본토만
      const parts = fs.flatMap((f) =>
        f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.map((c) => ({ type: 'Polygon', coordinates: c })) : [f.geometry],
      );
      const main = parts.reduce((a, b) => (path.area(a) > path.area(b) ? a : b));
      box = path.bounds(main);
    } else {
      const t = tiny.find((d) => d.cid === id);
      if (!t) return false;
      box = [
        [t.xy[0] - 20, t.xy[1] - 20],
        [t.xy[0] + 20, t.xy[1] + 20],
      ];
    }
    const [[x0, y0], [x1, y1]] = box;
    const w = host.clientWidth;
    const h = host.clientHeight;
    const scale = Math.max(1, Math.min(10, 0.75 / Math.max(((x1 - x0) * f) / w, ((y1 - y0) * f) / h)));
    const [cx, cy] = toPx([(x0 + x1) / 2, (y0 + y1) / 2]);
    const t = zoomIdentity.translate(w / 2, h / 2).scale(scale).translate(-cx, -cy);
    stopWheel();
    // d3 기본 보간(interpolateZoom)으로 멀리 갈수록 살짝 빠졌다가 들어가는 비행 효과
    hostSel.transition().duration(reduceMotion ? 0 : 1000).call(zoomer.transform, t);
    return true;
  }

  return { update, zoomBy, reset, zoomTo, burst, hasShape: (id) => features.some((f) => f.cid === id) || id in EXTRA_POINTS };
}
