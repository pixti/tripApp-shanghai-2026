// 장소별 머무는 시간: 권장 시간(조사값) + 일정표 시간으로 계산한 실제 배정 시간
//  권장 시간 우선순위: 일정 데이터의 stop.stay(분) → 아래 표(중국어 이름으로 찾기) → 종류별 기본값
//  숙소·역·공항은 머무는 곳이 아니라서 표시하지 않음

// 조사값 (분, 2026-12 조사). 출처: 携程「建议游玩」을 기본으로 다른 안내와 맞춰 봄 — 보통 걸음 기준
//  match 는 장소 중국어 이름(zh)에 맞추는 패턴 (photos.js 와 같은 방식, 위에서부터 먼저 맞는 것)
//  tip 은 펼친 카드에 한 줄로 보임
export const STAYS = [
  { match: /^外滩$/, min: 60, max: 120, tip: '해 진 뒤 야경 산책 추천' },
  { match: /东方明珠/, min: 120, max: 180, tip: '주말·저녁엔 엘리베이터 줄이 김' },
  { match: /^人民广场/, min: 30, max: 60, tip: '박물관 관람 시간은 따로' },
  { match: /南京路步行街/, min: 60, max: 120, tip: '네온 켜지는 저녁이 볼만함' },
  { match: /黄浦江/, min: 45, max: 60, tip: '승선 대기 20~30분은 따로' },
  { match: /^豫园$/, min: 90, max: 150, tip: '월요일 휴관 · 오후 늦게는 입장 마감 확인' },
  { match: /朵云书院|上海中心/, min: 120, max: 180, tip: '52층 서점(朵云书院)은 위챗 사전 예약' },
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
  { match: /拙政园/, min: 120, max: 180, tip: '개장 직후 입장 — 10시 이후 단체객' },
  { match: /留园/, min: 90, max: 120, tip: '졸정원과 같은 날이면 체력 안배' },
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
  const hit = zh && STAYS.find(x => x.match.test(zh));
  if (hit) return hit;
  return CAT_STAY[stop.cat] || null;
}

// "HH:MM" → 분
export function toMin(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  return m ? +m[1] * 60 + +m[2] : null;
}

export function fmtClock(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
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

// 이동 시간(분): 고덕 경로 → 이동 메모의 "약 70분", "1시간 30분", "15분"
export function moveMin(stop, prev) {
  if (!stop) return null;
  const r = stop.route;
  if (r && r.min != null && (!prev || r.from === prev.id)) return r.min;
  const t = stop.move && stop.move.text;
  if (!t) return null;
  const hm = /(\d+)\s*시간(?:\s*(\d+)\s*분)?/.exec(t);
  if (hm) return +hm[1] * 60 + (hm[2] ? +hm[2] : 0);
  const mm = /(\d+)\s*분/.exec(t);
  return mm ? +mm[1] : null;
}

// 하루 일정의 장소별 시간표: { [id]: { start, end, planned, rec, tight, endGuess } }
//  end: 다음 장소 시작 − 이동 시간. 다음 장소 시간이 없으면 권장 시간(중간값)으로 짐작 (endGuess)
export function timeline(stops) {
  const out = {};
  const live = stops.filter(s => !s.skip);
  live.forEach((s, i) => {
    const start = toMin(s.time);
    const rec = recStay(s);
    const nx = live[i + 1];
    let end = null, endGuess = false;
    if (start != null && nx) {
      const ns = toMin(nx.time);
      const mv = moveMin(nx, s);
      // 이동 시간을 빼면 12:27 처럼 되니 5분 단위로 내림 (일정은 보통 5분 단위로 짬)
      if (ns != null && ns > start) end = Math.max(start, mv ? Math.floor((ns - mv) / 5) * 5 : ns);
    }
    if (end == null && start != null && rec) { end = start + Math.round((rec.min + rec.max) / 2); endGuess = true; }
    const planned = start != null && end != null && !endGuess ? end - start : null;
    const tight = !!(rec && planned != null && planned < rec.min - 10);
    out[s.id] = { start, end, planned, rec, tight, endGuess };
  });
  return out;
}
