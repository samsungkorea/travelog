// 국가 메타데이터(src/data/countries.json)를 생성하는 스크립트
// 실행: node scripts/build-data.mjs
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const iso = require('i18n-iso-countries');
iso.registerLocale(require('i18n-iso-countries/langs/en.json'));

const ko = new Intl.DisplayNames(['ko'], { type: 'region' });
const en = new Intl.DisplayNames(['en'], { type: 'region' });

const KO_OVERRIDE = {
  CD: '콩고민주공화국', CG: '콩고공화국', ZA: '남아프리카공화국', CF: '중앙아프리카공화국',
  SJ: '스발바르 얀마옌', AQ: '남극', UM: '미국령 군소 제도', HM: '허드 맥도널드 제도',
  BQ: '카리브 네덜란드', MF: '생마르탱', VA: '바티칸', PS: '팔레스타인', XK: '코소보',
};

// 대륙 분류 (아시아/유럽/아프리카/북아메리카/남아메리카/오세아니아/남극)
const CONTINENTS = {
  asia: 'AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE IO',
  europe: 'AX AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG VA HU IS IE IM IT JE XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB',
  africa: 'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW TF',
  northAmerica: 'AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VI UM',
  southAmerica: 'AR BO BV BR CL CO EC FK GF GY PY PE GS SR UY VE',
  oceania: 'AS AU CX CC CK FJ PF GU HM KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV VU WF',
  antarctica: 'AQ',
};

// UN 회원국 193 + 옵서버(바티칸, 팔레스타인) = 195
const UN = `AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ KP DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PA PG PY PE PH PL PT QA KR MD RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TJ TH TL TG TO TT TN TR TM TV UG UA AE GB TZ US UY UZ VU VE VN YE ZM ZW VA PS`.split(/\s+/);

const continentOf = {};
for (const [c, list] of Object.entries(CONTINENTS)) for (const a of list.split(' ')) continentOf[a] = c;

const codes = Object.keys(iso.getAlpha2Codes());
const out = [];
for (const a2 of codes) {
  if (!continentOf[a2]) throw new Error('대륙 미지정: ' + a2);
  out.push({
    id: a2,
    num: a2 === 'XK' ? 'XK' : iso.alpha2ToNumeric(a2),
    ko: KO_OVERRIDE[a2] || ko.of(a2),
    en: en.of(a2),
    c: continentOf[a2],
    un: UN.includes(a2),
  });
}
if (out.filter((x) => x.un).length !== 195) throw new Error('UN 목록 개수 오류: ' + out.filter((x) => x.un).length);
out.sort((x, y) => x.ko.localeCompare(y.ko, 'ko'));
mkdirSync(new URL('../src/data/', import.meta.url), { recursive: true });
writeFileSync(
  new URL('../src/data/countries.js', import.meta.url),
  '// node scripts/build-data.mjs 로 생성됨\nexport default ' + JSON.stringify(out) + ';\n',
);
console.log('국가', out.length, '개 / UN 기준', out.filter((x) => x.un).length);

// 지도 데이터와 국기 SVG를 public/ 으로 복사 (필요할 때만 내려받도록)
import { copyFileSync, existsSync } from 'node:fs';
const pub = new URL('../', import.meta.url);
mkdirSync(new URL('flags/', pub), { recursive: true });
copyFileSync(require.resolve('world-atlas/countries-50m.json'), new URL('world-50m.json', pub));
const flagDir = require.resolve('flag-icons/package.json').replace('package.json', 'flags/4x3/');
let n = 0;
for (const c of out) {
  const src = flagDir + c.id.toLowerCase() + '.svg';
  if (existsSync(src)) {
    copyFileSync(src, new URL(`flags/${c.id.toLowerCase()}.svg`, pub));
    n++;
  } else console.warn('국기 없음', c.id);
}
console.log('국기', n, '개 복사');
