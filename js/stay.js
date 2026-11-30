// 장소별 머무는 시간: 권장 시간(조사값) + 일정표 시간으로 계산한 실제 배정 시간
//  권장 시간 우선순위: 일정 데이터의 stop.stay(분) → 아래 표(중국어 이름으로 찾기) → 종류별 기본값
//  숙소·역·공항은 머무는 곳이 아니라서 권장 시간은 없음 (시각 짐작에는 쓰임)

// 조사값 (분, 2026-12 조사). 출처: 携程「建议游玩」을 기본으로 다른 안내와 맞춰 봄 — 보통 걸음 기준
//  match 는 장소 중국어 이름(zh)에 맞추는 패턴 (photos.js 와 같은 방식, 위에서부터 먼저 맞는 것)
//  tip 은 펼친 카드에 한 줄로 보임
export const STAYS = [
  { match: /^外滩$/, min: 60, max: 120, tip: '해 진 뒤 야경 산책 추천' },
  { match: /东方明珠/, min: 120, max: 180, tip: '주말·저녁엔 엘리베이터 줄이 김' },
  { match: /^人民广场/, min: 30, max: 60, tip: '박물관 관람 시간은 따로' },
  { match: /滨江大道/, min: 30, max: 60, tip: '와이탄 건너편 강변 산책로' }, // 출처 없음 — 짐작
  { match: /南京路步行街/, min: 60, max: 120, tip: '네온 켜지는 저녁이 볼만함' },
  { match: /黄浦江/, min: 45, max: 60, tip: '승선 대기 20~30분은 따로' },
  { match: /^豫园$/, day: true, min: 90, max: 150, tip: '월요일 휴관 · 오후 늦게는 입장 마감 확인' },
  { match: /朵云书院/, min: 60, max: 120, tip: '위챗 사전 예약 · 창가 자리는 음료 주문' },
  { match: /上海中心/, min: 120, max: 180, tip: '118층 전망대 기준 · 52층 서점은 따로 예약' },
  { match: /田子坊/, min: 60, max: 120, tip: '주말 낮(11~17시)은 매우 붐빔' },
  { match: /武康大楼|武康路/, min: 60, max: 90, tip: '건물 사진은 길 건너 교차로에서 · 武康路 산책 포함' },
  { match: /星巴克臻选/, min: 45, max: 90, tip: '평일 오전 11시 전이 한산' },
  { match: /上海博物馆/, min: 120, max: 180, tip: '온라인 예약 · 휴관일과 전시 확인' },
  { match: /四行仓库/, min: 60, max: 90, tip: '월요일 휴관 · 오후 늦게는 입장 마감 확인' },
  { match: /杭州旧址/, min: 30, max: 60, tip: '무료지만 사전 예약 필요' },
  { match: /^大韩民国临时政府旧址/, min: 30, max: 60, tip: '내부 촬영 금지 · 점심시간 확인' },
  { match: /静安大悦城/, min: 90, max: 150, tip: '관람차는 해 질 녘 추천 · 비 오면 운휴' },
  { match: /百联ZX/, min: 60, max: 120, tip: '' },
  { match: /南翔馒头店/, min: 60, max: 90, tip: '1층 포장 줄 20~30분 · 2·3층이 식당' },
  { match: /海底捞/, min: 90, max: 120, tip: '앱·위챗으로 미리 대기 등록' },
  { match: /^西湖/, min: 150, max: 240, tip: '단교(断桥)는 아침 일찍이 덜 붐빔' },
  { match: /灵隐寺|飞来峰/, min: 150, max: 240, tip: '표 2장(비래봉 입장 + 영은사 향화권) · 일찍 도착' },
  { match: /六和塔/, min: 60, max: 120, tip: '서호 남쪽 — 택시로 20~30분' },
  { match: /河坊街/, min: 60, max: 120, tip: '등불 켜지는 저녁이 분위기 좋음' },
  { match: /拙政园/, day: true, min: 120, max: 180, tip: '개장 직후 입장 — 10시 이후 단체객' },
  { match: /留园/, day: true, min: 90, max: 120, tip: '졸정원과 같은 날이면 체력 안배' },
  { match: /平江路/, min: 90, max: 150, tip: '오후~저녁 추천' },
  { match: /山塘/, min: 60, max: 120, tip: '해 진 뒤 등불 야경·유람선' },
  { match: /东方之门/, min: 30, max: 60, tip: '진지후(金鸡湖) 호숫가에서 야경 사진' },
];

// 종류별 기본값 (표에 없는 장소)
export const CAT_STAY = {
  food: { min: 60, max: 90, tip: '인기 식당은 대기 시간 따로' },
  cafe: { min: 30, max: 60, tip: '' },
  sight: { min: 60, max: 120, tip: '' },
  shop: { min: 60, max: 120, tip: '' },
  night: { min: 45, max: 90, tip: '' },
  etc: { min: 30, max: 60, tip: '' },
};

// 역·공항: 머무는 시간 대신 「몇 분 전에 도착」 안내
export const ARRIVE_TIP = {
  station: '고속철 탈 때는 출발 45~60분 전 도착 (여권 확인·짐 검사, 출발 5분 전 개표 마감)',
  airport: '국제선 탈 때는 출발 2시간 30분~3시간 전 도착 (체크인은 출발 60분 전 마감)',
};

const NO_STAY = new Set(['hotel', 'station', 'airport', 'transit']);

export function recStay(stop) {
  if (!stop || NO_STAY.has(stop.cat)) return null;
  const n = Number(stop.stay);
  if (n > 0) return { min: n, max: n, tip: '', own: true };
  const zh = String(stop.zh || '').trim();
  // 야경(night) 으로 넣은 곳은 낮 관람 기준 값(day)을 쓰지 않음 — 예: 「예원 야경」은 정원 입장이 아니라 바깥 산책
  const hit = zh && STAYS.find(x => x.match.test(zh) && !(x.day && stop.cat === 'night'));
  if (hit) return hit;
  return CAT_STAY[stop.cat] || null;
}

// "HH:MM" → 분
export function toMin(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  return m ? +m[1] * 60 + +m[2] : null;
}

// 시간 칸 읽기: "11:00 오픈" → 11:00 + 「오픈」, "17:45~19:15" → 17:45–19:15, "15:00쯤" → 짐작 표시
//  앞에 시각이 없으면 (점심, 18–19시 …) min = null, 글은 label 로
export function parseTime(t) {
  const s = String(t || '').trim();
  const m = /^(\d{1,2}):(\d{2})\s*(.*)$/.exec(s);
  if (!m) return { min: null, end: null, label: s, approx: false };
  let rest = m[3];
  let end = null;
  const e = /^[~–-]\s*(\d{1,2}):(\d{2})\s*(.*)$/.exec(rest);
  if (e) { end = +e[1] * 60 + +e[2]; rest = e[3]; }
  const approx = /쯤/.test(rest);
  rest = rest.replace(/^쯤/, '').replace(/^[~–\-\s]+/, '').trim();
  return { min: +m[1] * 60 + +m[2], end, label: rest, approx };
}

export function fmtClock(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// 분 → "오전 9:30" / "오후 12:10" / "오후 1:25"
const half = min => (((Math.round(min) % 1440) + 1440) % 1440 < 720 ? '오전' : '오후');
function clock12(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60) % 12 || 12;
  return `${hh}:${String(m % 60).padStart(2, '0')}`;
}
export function fmtKo(min) {
  return `${half(min)} ${clock12(min)}`;
}
// "오후 12:10–1:25" (오전·오후가 같으면 뒤쪽은 생략) / "오전 11:30–오후 12:40"
export function fmtKoRange(a, b) {
  return half(a) === half(b) ? `${fmtKo(a)}–${clock12(b)}` : `${fmtKo(a)}–${fmtKo(b)}`;
}

// 90 → "1시간 30분", 120 → "2시간", 45 → "45분"
export function fmtDur(min) {
  const m = Math.round(min);
  if (m < 60) return `${m}분`;
  const hh = Math.floor(m / 60), mm = m % 60;
  return mm ? `${hh}시간 ${mm}분` : `${hh}시간`;
}

// 권장 시간 범위: {min:60,max:90} → "1~1.5시간", {min:30,max:45} → "30~45분"
export function fmtRange(r) {
  if (!r) return '';
  const h = x => (x / 60).toFixed(1).replace(/\.0$/, '');
  if (r.min === r.max) return fmtDur(r.min);
  if (r.max < 60) return `${r.min}~${r.max}분`;
  if (r.min < 60) return `${r.min}분~${h(r.max)}시간`;
  return `${h(r.min)}~${h(r.max)}시간`;
}

// 이동 시간(분): 고덕 경로 → 이동 메모의 "약 70분", "1시간 30분", "15분" → (도보) "0.8km", "594m"
export function moveMin(stop, prev) {
  if (!stop) return null;
  const r = stop.route;
  if (r && r.min != null && (!prev || r.from === prev.id)) return r.min;
  const t = stop.move && stop.move.text;
  if (!t) return null;
  const hm = /(\d+)\s*시간(?:\s*(\d+)\s*분)?/.exec(t);
  if (hm) return +hm[1] * 60 + (hm[2] ? +hm[2] : 0);
  const mm = /(\d+)\s*분/.exec(t);
  if (mm) return +mm[1];
  if (stop.move.mode === 'walk') {
    const km = /([\d.]+)\s*km/i.exec(t);
    if (km) return Math.max(1, Math.round(parseFloat(km[1]) * 15)); // 걸음 1km ≈ 15분
    const m = /(\d+)\s*m\b/.exec(t);
    if (m) return Math.max(1, Math.round(+m[1] / 67));
  }
  return null;
}

// 이동 시간을 모를 때 수단별 짐작 (분)
const MOVE_GUESS = { walk: 10, subway: 30, bus: 30, taxi: 20, train: 60, flight: 120 };

// 시간을 「점심」처럼 글로 적은 경우: 그 시각보다 일찍 도착하면 그때까지 기다린다고 봄
const SOFT = [
  [/늦은\s*점심/, 13 * 60 + 30], [/아침|조식/, 8 * 60], [/브런치/, 10 * 60 + 30], [/오전/, 10 * 60], [/점심|런치/, 12 * 60],
  [/오후/, 14 * 60], [/저녁|디너|석식/, 18 * 60], [/야경|밤/, 19 * 60], [/야식/, 21 * 60 + 30],
];
function softAnchor(label) {
  if (!label) return null;
  // "18–19시", "18시", "18:00~19:00" → 그 시각부터
  const n = /^(\d{1,2})(?::(\d{2}))?\s*(?:시|[–~-])/.exec(label);
  if (n && +n[1] < 24) return +n[1] * 60 + (n[2] ? +n[2] : 0);
  const hit = SOFT.find(([re]) => re.test(label));
  return hit ? hit[1] : null;
}

const DAY_START = 9 * 60 + 30; // 첫 장소 시간이 없으면 오전 9:30 출발로 봄
const up5 = x => Math.ceil(x / 5) * 5;
const down5 = x => Math.floor(x / 5) * 5;

// 짐작할 때 머무는 시간 (분): 권장 시간 중간값, 숙소·역·공항은 상황별
function guessStay(s, i, live, rec) {
  if (rec) return Math.round((rec.min + rec.max) / 2 / 5) * 5;
  const last = i === live.length - 1;
  const nx = live[i + 1];
  if (s.cat === 'hotel') return i === 0 || last ? 0 : 30; // 중간에 들르면 체크인·짐 맡기기
  if (s.cat === 'airport') return i === 0 ? 60 : 0; // 도착: 입국심사·짐 찾기
  if (s.cat === 'station') {
    if (nx && nx.move && nx.move.mode === 'train') return 45; // 여기서 고속철 탐: 출발 45분 전 도착
    return last ? 0 : 15; // 내려서 나가기
  }
  if (s.cat === 'transit') return 0;
  return 30;
}

// 하루 일정의 장소별 시간표
//  { [id]: { start, end, planned, rec, tight, startGuess, endGuess, label } }
//  - 시간(HH:MM)을 적은 곳은 그대로, 안 적은 곳은 앞 장소 끝 + 이동 시간으로 짐작 (startGuess)
//  - 끝: 다음 장소 시간이 정해져 있으면 그 시간 − 이동 시간, 아니면 머무는 시간으로 짐작 (endGuess)
//  - 「점심」 같은 글은 그 시각까지 기다림. 그 앞이 모두 짐작이면 앞 장소들을 늦춰서 맞춤
export function timeline(stops) {
  const out = {};
  const live = stops.filter(s => !s.skip);
  const rows = live.map(s => {
    const p = parseTime(s.time);
    let rec = recStay(s);
    // 「아침」「간식」 식사는 가볍게 (일반 식사 1~1.5시간 대신 30~45분)
    if (s.cat === 'food' && !(rec && rec.own) && /아침|조식|간식/.test(`${p.label} ${s.name || ''}`)) rec = { min: 30, max: 45, tip: (rec && rec.tip) || '' };
    return { s, fixed: p.min, fixedEnd: p.end, label: p.label, labelAfter: p.min != null, approx: p.approx, rec };
  });
  const mv = rows.map((r, i) => (i ? moveMin(r.s, rows[i - 1].s) ?? MOVE_GUESS[(r.s.move && r.s.move.mode) || ''] ?? 20 : 0));

  // 1) 앞에서부터 시작 시간
  let cursor = null;
  let lastHard = -1; // 마지막으로 시간이 정해진(직접 적은) 장소
  let anchored = false; // 그 앞에 「점심」 같은 글 시간이 있었는지
  rows.forEach((r, i) => {
    if (r.fixed != null) {
      r.start = r.fixed;
      r.startGuess = false;
      // 첫 정해진 시간 앞이 모두 짐작이면 (예: 숙소 출발 시간 없음) 거기서 거꾸로 계산
      if (lastHard < 0 && !anchored) {
        let t = r.start;
        for (let k = i - 1; k >= 0; k--) {
          rows[k].end = down5(t - mv[k + 1]);
          rows[k].start = rows[k].end - guessStay(rows[k].s, k, live, rows[k].rec);
          t = rows[k].start;
        }
      }
      lastHard = i;
    } else {
      const anchor = softAnchor(r.label) ?? (r.s.cat === 'night' ? 17 * 60 + 30 : null);
      if (anchor != null) anchored = true;
      let start = cursor == null ? (anchor ?? DAY_START) : up5(cursor + mv[i]);
      if (anchor != null && start < anchor) {
        const wait = anchor - start;
        // 그 앞이 모두 짐작이면 (예: 숙소 출발 시간 없음) 앞 장소들을 늦춰서 기다림 없애기
        if (lastHard < 0) for (let k = 0; k < i; k++) { rows[k].start += wait; rows[k].end += wait; }
        start = anchor;
      }
      r.start = start;
      r.startGuess = true;
    }
    r.end = r.fixedEnd != null && r.fixedEnd > r.start ? r.fixedEnd : r.start + guessStay(r.s, i, live, r.rec);
    cursor = r.end;
  });

  // 2) 끝 시간: 다음 장소 시간이 정해져 있으면 거기에 맞춤
  rows.forEach((r, i) => {
    const nx = rows[i + 1];
    r.endGuess = true;
    if (r.fixedEnd != null && r.fixedEnd > r.start) {
      r.endGuess = false; // "17:45~19:15" 처럼 끝을 적은 경우
    } else if (nx && nx.fixed != null && nx.fixed > r.start) {
      r.end = Math.max(r.start, mv[i + 1] ? down5(nx.fixed - mv[i + 1]) : nx.fixed);
      r.endGuess = false;
    }
    const planned = !r.startGuess && !r.endGuess && !r.approx ? r.end - r.start : null;
    out[r.s.id] = {
      start: r.start, end: r.end, planned, rec: r.rec,
      // 「17:40~18:10」처럼 끝까지 직접 정한 곳은 일부러 짧게 잡은 것이라 표시하지 않음
      tight: !!(r.rec && planned != null && r.fixedEnd == null && planned < r.rec.min - 10),
      startGuess: r.startGuess || r.approx, endGuess: r.endGuess, label: r.label, labelAfter: r.labelAfter, endFixed: r.fixedEnd != null,
    };
  });
  return out;
}
