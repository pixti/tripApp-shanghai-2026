// 화면 그리기
import { h, clear, $, mdLabel, chinaToday, dayDiff, timeAgo, copyText, won, appendKids } from './util.js';
import { renderRich, inline } from './rich.js';
import { TripMap } from './map.js';
import * as A from './providers.js';
import { MAP, setProvider } from './providers.js';
import { openSheet, toast, showChinese, confirmSheet, openLayer } from './sheets.js';
import { tilesForTrip, prefetchTiles, countCachedTiles } from './tiles.js';
import * as E from './editor.js';
import { CAT, MOVE } from './consts.js';
import { distM } from './gcj.js';
import { GUIDE_ASOF, TRAIN_STEPS, STATIONS, SECTIONS, findStation, photoUrl, STATION_PHOTOS } from './guide.js';
import { SITES, findSite, siteMapSvg } from './sites.js';
import { PHOTOS, findPhoto, photoPath } from './photos.js';
import { icon, MOVE_ICON } from './icons.js';
import { checkNow as checkAppUpdate } from './update.js';
import { timeline, fmtKo, fmtKoRange, fmtDur, fmtRange, ARRIVE_TIP } from './stay.js';

const SYNC_TEXT = {
  idle: ['●', '대기', 's-idle'],
  ok: ['●', '온라인', 's-ok'],
  syncing: ['↻', '동기화', 's-sync'],
  pending: ['●', '저장 대기', 's-pending'],
  offline: ['●', '오프라인', 's-off'],
  error: ['●', '연결 오류', 's-err'],
  auth: ['●', '권한 오류', 's-err'],
};

// 날짜 탭 뒤에 붙는 탭 (옆으로 밀기 순서)
const OTHER_TABS = ['book', 'check', 'guide', 'info'];

// 예약·발권 항목 판별 (체크리스트 중 kind: 'book')
const isBook = c => c.kind === 'book';
const bookTodo = c => isBook(c) && !c.done && !c.onsite && c.need !== '현장' && c.need !== '선택';

// 역 안내 아이콘 (공항은 비행기)
const stIcon = st => (/✈/.test((st && st.icon) || '') ? 'plane' : 'train');

function shortName(s) {
  return String((s && s.name) || '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
}

// 할 일 중 마운자로 항목 (id 가 c-mj- 로 시작)
const mjItems = data => ((data && data.checklist) || []).filter(c => /^c-mj-/.test(c.id || ''));

export class App {
  constructor(store) {
    this.store = store;
    this.tab = sessionStorage.getItem('tp.tab') || null;
    try { this.trackSel = JSON.parse(sessionStorage.getItem('tp.track') || '{}'); } catch { this.trackSel = {}; }
    this.map = null;
    this.mapSig = '';
    this.cardEls = new Map();
    // 장소 카드 펼침 상태 (id → true/false). 없으면 「다음 목적지」만 펼침
    this.stopOpen = new Map();
  }

  get data() {
    return this.store.data;
  }

  get editing() {
    return this.store.canEdit && !!this.store.prefs.edit;
  }

  // 고덕: 안드로이드에서만 앱 바로 열기(intent), 아이폰·PC는 웹 링크 (앱 있으면 웹에서 앱으로 넘어감)
  linkOpts() {
    const app = this.store.prefs.linkMode !== 'web' && A.IS_ANDROID;
    return { linkMode: app ? 'app' : 'web', desktop: !A.IS_MOBILE };
  }

  // ── 뼈대 ──────────────────────────────────────────────
  mount() {
    const root = $('#app');
    clear(root);
    this.el = {
      header: h('header', { class: 'top' }),
      tabs: h('nav', { class: 'day-tabs', 'aria-label': '날짜' }),
      nav: h('nav', { class: 'bottom-nav', 'aria-label': '메뉴' }),
      dayView: h('section', { class: 'view day-view' }),
      dayHead: h('div', { class: 'card day-head' }),
      tracks: h('div', { class: 'tracks' }),
      mapCard: h('div', { class: 'card map-card' }),
      mapBox: h('div', { class: 'map-box' }),
      mapTools: h('div', { class: 'map-tools' }),
      list: h('div', { class: 'stops' }),
      otherView: h('section', { class: 'view other-view' }),
      nextBar: h('div', { class: 'next-bar' }),
      loading: h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('p', null, '일정 불러오는 중…')),
    };
    const mapEl = h('div', { class: 'map', id: 'map' });
    // 지도 위 버튼(언어·내 위치·모든 핀·크게)은 지도에 겹쳐 띄우고, 아래 줄에는 안내 + 지도 앱으로 보기
    this.el.mapFoot = h('div', { class: 'map-foot' });
    this.el.mapBox.append(mapEl, this.el.mapTools, h('button', { class: 'fs-close', type: 'button', onclick: () => this.toggleFullscreen(false) }, icon('x'), '닫기'));
    this.el.mapCard.append(this.el.mapBox, this.el.mapFoot);
    this.el.dayView.append(this.el.dayHead, this.el.tracks, this.el.mapCard, this.el.list);
    root.append(h('div', { class: 'sticky' }, this.el.header, this.el.tabs),
      this.el.scroller = h('div', { class: 'scroller' }, h('main', { class: 'main' }, this.el.loading, this.el.dayView, this.el.otherView)),
      this.el.nextBar, this.el.nav);
    this.mapEl = mapEl;

    this.store.addEventListener('change', () => this.render());
    this.setupSwipe();
    this.store.addEventListener('status', () => this.renderHeader());
    this.store.addEventListener('rejected', e => {
      toast(`상대방이 먼저 바꾼 부분과 겹쳐서 ${e.detail.length}건은 적용하지 못했습니다`, { ms: 5000 });
    });
    setInterval(() => this.renderHeader(), 60000);
  }

  // 본문을 옆으로 밀면 이전/다음 날짜 (지도·입력칸·가로 스크롤 영역 제외)
  setupSwipe() {
    const main = this.el.dayView.parentElement;
    let sx = 0, sy = 0, ok = false;
    main.addEventListener('touchstart', e => {
      const t = e.touches[0];
      ok = e.touches.length === 1 && !e.target.closest('.map-card, input, textarea, select, .sheet-wrap, .seg, .links, .sub-tabs, .day-tabs, .st-grid, .flow');
      sx = t.clientX; sy = t.clientY;
    }, { passive: true });
    main.addEventListener('touchend', e => {
      if (!ok || !this.data) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
      const dayIds = (this.data.days || []).map(d => d.id);
      const ids = dayIds.includes(this.tab) ? dayIds : OTHER_TABS;
      const i = ids.indexOf(this.tab);
      const j = i + (dx < 0 ? 1 : -1);
      if (i >= 0 && j >= 0 && j < ids.length) this.setTab(ids[j]);
    }, { passive: true });
  }

  // ── 전체 ──────────────────────────────────────────────
  render() {
    this.renderHeader();
    if (!this.data) {
      this.el.loading.hidden = false;
      this.el.dayView.hidden = true;
      this.el.otherView.hidden = true;
      this.el.nextBar.hidden = true;
      this.el.tabs.hidden = true;
      this.el.nav.hidden = true;
      if (this.store.status === 'error' || this.store.status === 'offline' || this.store.status === 'auth') {
        clear(this.el.loading).append(
          h('p', null, this.store.status === 'offline' ? '인터넷 연결이 필요합니다 (처음 한 번)' : '일정을 불러오지 못했습니다'),
          h('p', { class: 'muted' }, String((this.store.error && this.store.error.message) || '')),
          h('button', { class: 'btn primary', type: 'button', onclick: () => this.store.refresh({ force: true }) }, '다시 시도'));
      }
      return;
    }
    this.el.loading.hidden = true;
    this.el.nav.hidden = false;
    const want = (this.data.trip && this.data.trip.map) || 'amap';
    if (MAP.id !== want) {
      setProvider(want);
      if (this.map) this.map.resetTiles();
    }
    const days = this.data.days || [];
    if (!this.tab || (!OTHER_TABS.includes(this.tab) && !days.some(d => d.id === this.tab))) {
      this.tab = this.defaultTab();
    }
    this.renderTabs();
    const day = days.find(d => d.id === this.tab);
    if (day) {
      this.el.dayView.hidden = false;
      this.el.otherView.hidden = true;
      this.renderDay(day);
    } else {
      this.el.dayView.hidden = true;
      this.el.otherView.hidden = false;
      this.el.nextBar.hidden = true;
      if (this.tab === 'info') this.renderInfo();
      else if (this.tab === 'guide') this.renderGuide();
      else if (this.tab === 'book') this.renderBook();
      else this.renderCheck();
    }
    // 알림(토스트)이 아래 카드·메뉴에 가리지 않게
    document.body.classList.toggle('has-next', !this.el.nextBar.hidden);
  }

  defaultTab() {
    const days = this.data.days || [];
    const today = chinaToday();
    const hit = days.find(d => d.date === today);
    if (hit) return hit.id;
    if (days.length && today > days[days.length - 1].date) return days[days.length - 1].id;
    return days[0] ? days[0].id : 'info';
  }

  setTab(id) {
    if (this.tab === id) return;
    this.tab = id;
    this.renderHeader();
    sessionStorage.setItem('tp.tab', id);
    this.render();
    this.el.scroller.scrollTop = 0;
  }

  // ── 머리 ──────────────────────────────────────────────
  renderHeader() {
    const hd = this.el.header;
    clear(hd);
    const trip = (this.data && this.data.trip) || {};
    const days = (this.data && this.data.days) || [];
    let dday = '';
    if (days.length) {
      const today = chinaToday();
      const first = days[0].date;
      const last = days[days.length - 1].date;
      if (today < first) dday = `D-${dayDiff(today, first)}`;
      else if (today > last) dday = '여행 끝';
      else dday = `여행 중 · Day ${dayDiff(first, today) + 1}`;
    }
    const st = SYNC_TEXT[this.store.status] || SYNC_TEXT.idle;
    const pendingN = this.store.pending.length;
    hd.append(
      h('div', { class: 'top-row' },
        h('div', { class: 'title-box' },
          h('h1', { class: 'title' }, trip.title || '여행'),
          h('div', { class: 'title-meta' },
            trip.subtitle ? h('span', { class: 'sub' }, trip.subtitle) : null,
            dday ? h('span', { class: `dday ${dday.startsWith('D-') ? '' : 'on'}` }, dday) : null,
            this.wxText && this.wxText[this.tab] ? h('span', { class: 'hd-wx' }, this.wxText[this.tab].split(' · ')[0].replace('평년 ', '')) : null)),
        h('button', {
          class: `sync ${st[2]}`,
          type: 'button',
          title: this.store.lastSync ? `마지막 동기화 ${timeAgo(this.store.lastSync)}` : '',
          onclick: () => this.onSyncClick(),
        }, h('i', { 'aria-hidden': 'true' }), h('span', { class: 'sync-label' }, st[1], pendingN ? ` ${pendingN}` : '')),
        h('button', { class: 'icon-btn', type: 'button', title: '설정', 'aria-label': '설정', onclick: () => this.openSettings() }, icon('settings'))),
    );
    if (this.editing) hd.append(h('div', { class: 'banner edit-banner' }, icon('pencil'), h('span', null, '편집 모드가 켜져 있습니다. 각 항목에 수정 도구가 표시됩니다.')));
    const s = this.store;
    const alert = this.bookingAlert();
    if (alert) hd.append(alert);
    const when = s.lastSync ? `마지막 업데이트 ${timeAgo(s.lastSync)}` : '앱에 들어있던 일정';
    if (this.data && (s.status === 'offline' || s.status === 'error')) {
      hd.append(h('div', { class: 'banner off-banner' },
        icon('wifiOff'),
        h('span', null, `${s.status === 'offline' ? '오프라인' : '연결 안 됨'} · 저장된 일정 보는 중 (${when})`),
        h('button', { class: 'link-btn', type: 'button', onclick: () => this.onSyncClick() }, '다시 시도')));
    } else if (this.data && s.manual) {
      hd.append(h('div', { class: 'banner off-banner manual' },
        icon('lock'),
        h('span', null, `수동 업데이트 · ${when}`),
        h('button', { class: 'btn sm', type: 'button', onclick: () => this.onSyncClick() }, icon('refresh'), '업데이트 받기')));
    }
  }

  // 내 예약 중 오늘 열리는 것 / 이미 열렸는데 아직 안 한 것 → 위쪽 알림 띠
  bookingAlert() {
    if (!this.data || this.tab === 'check' || this.tab === 'book') return null;
    const today = chinaToday();
    if (sessionStorage.getItem('tp.alertOff') === today) return null;
    const me = this.store.me;
    const mine = c => !me || !c.who || c.who === '둘 다' || c.who === me;
    const items = (this.data.checklist || []).filter(c => mine(c) && !c.done && !c.onsite && c.opens && c.opens <= today && (!c.date || c.date >= today));
    if (!items.length) return null;
    const todayOpen = items.filter(c => c.opens === today);
    const first = (todayOpen[0] || items[0]).title;
    const more = items.length > 1 ? ` 외 ${items.length - 1}건` : '';
    const text = todayOpen.length ? `오늘 예약 오픈: ${first}${more}` : `지금 예약 가능: ${first}${more}`;
    return h('div', { class: `banner alert-banner ${todayOpen.length ? 'hot' : ''}` },
      h('button', { class: 'alert-text', type: 'button', onclick: () => this.setTab(isBook(todayOpen[0] || items[0]) ? 'book' : 'check') },
        icon(todayOpen.length ? 'bell' : 'ticket'), h('span', null, text), icon('right', 'alert-go')),
      h('button', { class: 'alert-x', type: 'button', 'aria-label': '오늘 그만 보기', onclick: () => { sessionStorage.setItem('tp.alertOff', today); this.renderHeader(); } }, icon('x')));
  }

  onSyncClick() {
    const s = this.store;
    if (s.status === 'auth') {
      toast('GitHub 토큰 권한/만료 문제입니다. 설정 → 동기화 상태를 확인하십시오', { ms: 5000 });
      return;
    }
    if (navigator.onLine === false) {
      toast('지금은 오프라인입니다 — 저장된 일정을 그대로 보여줍니다');
      return;
    }
    toast('최신 일정 받는 중…');
    s.refresh({ force: true }).then(() => {
      if (s.pending.length) s.flush();
      if (s.status === 'ok' || s.status === 'pending') toast('최신 일정으로 업데이트했습니다');
      else toast('연결이 안 돼서 저장된 일정을 계속 보여줍니다', { ms: 3500 });
    });
  }

  // ── 탭 ────────────────────────────────────────────────
  renderTabs() {
    // 아래: 큰 메뉴 5개 (일정·예약·할 일·가이드·정보) / 위: 일정일 때만 날짜 줄
    const nav = this.el.nav;
    const row2 = this.el.tabs;
    clear(nav);
    clear(row2);
    const today = chinaToday();
    const days = this.data.days || [];
    const onDay = days.some(d => d.id === this.tab);
    if (onDay) this.lastDay = this.tab;
    const me = this.store.me;
    const todo = (this.data.checklist || []).filter(c => !isBook(c) && !c.done && !c.onsite && (!me || !c.who || c.who === '둘 다' || c.who === me)).length;
    const bookN = (this.data.checklist || []).filter(bookTodo).length;
    const main = (id, ic, label, n, go) => {
      const on = id === 'days' ? onDay : this.tab === id;
      return h('button', { class: `tab main-tab ${on ? 'active' : ''}`, type: 'button', 'aria-current': on ? 'page' : null, onclick: go || (() => this.setTab(id)) },
        h('span', { class: 'mt-icon' }, icon(ic), n ? h('em', { class: 'count' }, String(n)) : null),
        h('span', { class: 'mt-label' }, label));
    };
    nav.append(
      main('days', 'calendar', '일정', 0, () => this.setTab(this.lastDay && days.some(d => d.id === this.lastDay) ? this.lastDay : this.defaultTab())),
      main('book', 'ticket', '예약·발권', bookN),
      main('check', 'checklist', '할 일', todo),
      main('guide', 'compass', '가이드', 0),
      main('info', 'info', '정보', 0));
    row2.hidden = !onDay;
    row2.append(...days.map((d, i) => h('button', {
      class: `tab day-tab ${this.tab === d.id ? 'active' : ''} ${d.date === today ? 'today' : ''}`,
      type: 'button',
      'aria-current': this.tab === d.id ? 'date' : null,
      onclick: () => this.setTab(d.id),
    }, h('b', null, `Day ${i + 1}`, (d.tracks || []).length > 1 ? h('em', { class: 'tag' }, '개별') : null),
    h('small', null, h('span', { class: 'dt-date' }, mdLabel(d.date).split(' ')[0]), ' ', d.title || ''))));
    const act = row2.querySelector('.tab.active');
    if (act) requestAnimationFrame(() => act.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }));
  }

  // ── 하루 일정 ─────────────────────────────────────────
  currentTrack(day) {
    const tracks = day.tracks || [];
    const sel = this.trackSel[day.id];
    if (sel && tracks.some(t => t.id === sel)) return tracks.find(t => t.id === sel);
    if (tracks.length > 1 && this.store.me) {
      const mine = tracks.find(t => t.label === this.store.me);
      if (mine) return mine;
    }
    return tracks[0];
  }

  renderDay(day) {
    const days = this.data.days;
    const idx = days.indexOf(day);
    const track = this.currentTrack(day);
    const stops = (track && track.stops) || [];
    const done = this.store.done;
    const active = stops.filter(s => !s.skip);
    const doneN = active.filter(s => done.has(s.id)).length;
    const next = active.find(s => !done.has(s.id)) || null;
    const isToday = day.date === chinaToday();

    // 머리 카드
    const head = this.el.dayHead;
    clear(head);
    const route = stops.length ? `${shortName(stops[0])} → … → ${shortName(stops[stops.length - 1])} · ${stops.length}곳` : '아직 장소가 없습니다';
    head.append(
      h('div', { class: 'dh-sub' }, `DAY ${idx + 1} · ${mdLabel(day.date)}`, isToday ? h('span', { class: 'today-badge' }, '오늘') : null),
      h('h2', { class: 'dh-title' }, day.title || ''),
      h('div', { class: 'dh-route' }, icon('pin'), h('span', null, route)),
      h('div', { class: 'progress' },
        h('div', { class: 'bar' }, h('i', { style: { width: active.length ? `${Math.round(doneN / active.length * 100)}%` : '0%' } })),
        h('span', null, h('b', null, String(doneN)), `/${active.length} 완료`),
        doneN ? h('button', { class: 'link-btn', type: 'button', onclick: () => this.store.clearDone(stops.map(s => s.id)) }, '초기화') : null),
    );
    // 하루 요약: 날씨 예보 + 고덕 경로 기준 이동 합계
    const summary = h('div', { class: 'day-sum' });
    const mv = this.moveTotals(stops);
    if (mv) summary.append(h('span', { class: 'ds-chip' }, `🚇 이동 ${mv}`));
    const wx = h('span', { class: 'ds-chip wx', hidden: true });
    summary.append(wx);
    head.append(summary);
    this.loadWeather(day, stops, wx);
    if (day.note) head.append(this.noteBox(day.note));
    const mj = mjItems(this.data).filter(c => !c.done && c.date === day.date);
    if (mj.length) {
      head.append(h('button', { class: 'mj-link', type: 'button', onclick: () => { this.infoSub = 'mj'; this.setTab('info'); } },
        h('span', { class: 'mj-ic' }, '💉'),
        h('span', { class: 'mj-txt' }, h('b', null, '마운자로'), ` · ${mj.map(c => c.short || c.title.replace(/^마운자로[:·]?\s*/, '')).join(' · ')}`),
        icon('right')));
    }
    if (this.editing) {
      head.append(h('div', { class: 'edit-row' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => E.editDay(this, day, track) }, icon('pencil'), '제목·메모 수정')));
    }

    // 개별 일정 선택
    const tw = this.el.tracks;
    clear(tw);
    if ((day.tracks || []).length > 1) {
      tw.append(h('div', { class: 'seg' }, ...day.tracks.map(t => h('button', {
        class: `seg-btn ${t === track ? 'on' : ''}`,
        type: 'button',
        onclick: () => {
          this.trackSel[day.id] = t.id;
          sessionStorage.setItem('tp.track', JSON.stringify(this.trackSel));
          this.render();
        },
      }, t.label || t.id))));
    }
    if (track && track.note) tw.append(this.noteBox(track.note, 'card track-note'));
    tw.hidden = !tw.childNodes.length;

    // 지도
    this.renderMap(day, track, stops, next);

    // 장소 목록
    const list = this.el.list;
    clear(list);
    this.cardEls.clear();
    if (!stops.length) {
      list.append(h('div', { class: 'card empty' }, '장소가 없다.', this.editing ? ' 아래 버튼으로 추가할 것.' : ''));
    }
    const tl = timeline(stops);
    if (stops.length) list.append(this.listTools(stops, tl));
    stops.forEach((s, i) => {
      const prev = i > 0 ? stops.slice(0, i).reverse().find(p => A.hasPos(p) && !p.skip) : null;
      const conn = this.moveRow(s, prev);
      if (conn) list.append(conn);
      const card = this.stopCard(day, track, s, i, { next, prev, stops, tl });
      this.cardEls.set(s.id, card);
      list.append(card);
    });
    if (this.editing) {
      list.append(h('button', {
        class: 'btn add-btn',
        type: 'button',
        onclick: () => E.editStop(this, { day, track, stop: null, after: stops.length ? stops[stops.length - 1].id : null }),
      }, icon('plus'), '장소 추가'));
    }
    list.append(h('div', { class: 'list-end' }));

    this.renderNextBar(day, track, next, stops);
  }

  // 고덕 경로(지하철·버스·택시)가 받아져 있는 구간만 합산 → "1시간 40분 · 14위안 · 도보 2.3km"
  moveTotals(stops) {
    let min = 0, fare = 0, walk = 0, n = 0, prev = null;
    for (const s of stops) {
      if (s.skip) continue;
      const r = s.route && prev && s.route.from === prev.id ? s.route : null;
      if (r) { n++; min += r.min || 0; fare += r.fare || 0; walk += r.walkM || 0; }
      if (A.hasPos(s)) prev = s;
    }
    if (!n) return '';
    const t = min >= 60 ? `${Math.floor(min / 60)}시간 ${min % 60}분` : `${min}분`;
    return [t, fare ? `${Math.round(fare)}위안` : '', walk ? `도보 ${(walk / 1000).toFixed(1)}km` : ''].filter(Boolean).join(' · ');
  }

  // 날씨 예보 (open-meteo, 키 불필요) — 16일 이내 날짜만 · 하루 한 번만 받아서 저장
  async loadWeather(day, stops, el) {
    const today = chinaToday();
    const n = dayDiff(today, day.date);
    if (n < 0) return;
    const show = (txt, tip) => { if (!el.isConnected) return; el.textContent = txt; el.title = tip; el.hidden = false; this.wxText = this.wxText || {}; this.wxText[day.id] = txt; if (this.tab === day.id) this.renderHeader(); };
    if (n > 15) { show(`🌡️ 평년 2~10°C · 예보는 ${n - 15}일 뒤부터`, '12월 말 상하이·항저우·쑤저우 평년 기온 — 예보는 16일 전부터'); return; }
    const p = stops.filter(s => !s.skip && A.hasPos(s) && s.cat !== 'hotel' && s.cat !== 'airport')[0] || stops.find(s => A.hasPos(s));
    if (!p) return;
    const key = `tp.wx.${day.date}.${p.lat.toFixed(1)},${p.lng.toFixed(1)}`;
    let w = null;
    try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Date.now() - c.at < 6 * 3600000) w = c; } catch { /* 없음 */ }
    if (!w && navigator.onLine !== false) {
      try {
        const q = new URLSearchParams({ latitude: p.lat.toFixed(3), longitude: p.lng.toFixed(3), daily: 'weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max', timezone: 'Asia/Shanghai', start_date: day.date, end_date: day.date });
        const j = await (await fetch('https://api.open-meteo.com/v1/forecast?' + q)).json();
        const d = j && j.daily;
        if (d && d.time && d.time.length) {
          w = { at: Date.now(), code: d.weathercode[0], hi: d.temperature_2m_max[0], lo: d.temperature_2m_min[0], rain: d.precipitation_probability_max[0] };
          localStorage.setItem(key, JSON.stringify(w));
        }
      } catch { /* 오프라인 등 */ }
    }
    if (!w) return;
    const icon = c => c === 0 ? '☀️' : c <= 2 ? '🌤️' : c === 3 ? '☁️' : c <= 48 ? '🌫️' : c <= 67 ? '🌧️' : c <= 77 ? '🌨️' : c <= 82 ? '🌦️' : c <= 86 ? '🌨️' : '⛈️';
    show(`${icon(w.code)} ${Math.round(w.lo)}~${Math.round(w.hi)}°C${w.rain != null ? ` · 비 ${w.rain}%` : ''}`, '날씨 예보 (open-meteo)');
  }

  richCtx() {
    return {
      onZh: t => this.showZh({ zh: t }, { taxi: false }),
      onCopy: t => this.copyZh(t),
    };
  }

  rich(src) {
    return renderRich(src, this.richCtx());
  }

  // 3줄 넘는 메모는 첫 줄만 보이고 눌러서 펼침
  noteBox(src, extra = '') {
    const lines = String(src).split('\n');
    if (lines.length <= 3) return h('div', { class: `note-box ${extra}` }, this.rich(src));
    return h('details', { class: `note-box ${extra}` },
      h('summary', null, inline(lines[0].replace(/^#{2,3}\s+/, '').replace(/^\s*[-•]\s+/, ''), this.richCtx())),
      h('div', { class: 'note-rest' }, this.rich(lines.slice(1).join('\n'))));
  }

  async copy(text, hint = '') {
    const ok = await copyText(text);
    toast(ok ? `복사했습니다${hint ? ` · ${hint}` : ''}` : '복사하지 못했습니다');
  }

  copyZh(text) {
    return this.copy(text, `${MAP.name} 검색창에 붙여넣기`);
  }

  // 근처 지하철역 찾기 (지도 앱 검색: 이 장소 주변 역)
  nearStationUrl(s) {
    return MAP.nearStation(s, this.linkOpts());
  }

  // 현지어 이름표 (중국어/일본어…)
  get local() {
    const t = (this.data && this.data.trip) || {};
    return { label: t.localLabel || '중국어', taxi: t.taxiPhrase ?? '师傅，请带我去这里。', taxiKo: t.taxiPhraseKo ?? '(기사님, 여기로 가 주세요)', lang: t.localLang || 'zh-CN' };
  }

  // taxi: 장소 카드에서 택시·직원에게 보여줄 때만 「기사님, 여기로 가 주세요」를 붙임 (글자 버튼 ⤢는 글자만 크게)
  showZh(stop, { taxi = true } = {}) {
    const href = A.hasPos(stop) ? MAP.route(stop, { kind: A.routeKind(stop.move && stop.move.mode), ...this.linkOpts() }) : null;
    const loc = this.local;
    showChinese({
      title: taxi ? `${loc.label} 보여주기 (택시·직원)` : `${loc.label} 크게 보기`,
      phrase: taxi ? loc.taxi : '',
      phraseKo: taxi ? loc.taxiKo : '',
      lang: loc.lang,
      routeLabel: `${MAP.name} 길찾기`,
      zh: stop.zh || stop.name,
      addr: stop.addr,
      ko: stop.zh ? stop.name : '',
      onCopy: t => this.copyZh(t),
      onRoute: href ? { href, target: A.isIntent(href) ? '_self' : '_blank' } : null,
    });
  }

  linkAttrs(url) {
    return A.isIntent(url) ? { href: url } : { href: url, target: '_blank', rel: 'noopener' };
  }

  moveRow(s, prev) {
    const mv = s.move;
    if (!mv || (!mv.text && !prev)) return null;
    const m = MOVE[mv.mode] || MOVE.none;
    let routeBtn = null;
    if (prev && A.hasPos(s) && mv.mode !== 'flight') {
      const url = MAP.route(s, { from: prev, kind: A.routeKind(mv.mode), ...this.linkOpts() });
      routeBtn = h('a', { class: 'route-btn', ...this.linkAttrs(url) }, '경로', icon('right'));
    }
    // 기차 구간: 타는 법 안내 (출발역·도착역 가이드 연결)
    const trainBtn = mv.mode === 'train'
      ? h('button', { class: 'route-btn train-btn', type: 'button', onclick: () => this.openTrainGuide(prev, s) }, icon('train'), '타는 법')
      : null;
    const mvIcon = h('span', { class: 'mv-icon', title: m.label }, icon(MOVE_ICON[mv.mode] || 'dot'));
    // 고덕에서 받아온 경로 (이전 장소가 그대로일 때만 표시 — 순서가 바뀌면 옛 정보라 숨김)
    const r = s.route && prev && s.route.from === prev.id ? s.route : null;
    if (!r) {
      return h('div', { class: `move mode-${mv.mode || 'none'}` },
        mvIcon,
        h('span', { class: 'mv-text' }, mv.text || m.label),
        trainBtn, routeBtn);
    }
    const sum = [];
    if (r.min != null) sum.push(r.min >= 60 ? `${Math.floor(r.min / 60)}시간 ${r.min % 60}분` : `${r.min}분`);
    if (r.fare) sum.push(`${r.fare}위안`);
    if (r.walkM) sum.push(`도보 ${r.walkM >= 1000 ? `${(r.walkM / 1000).toFixed(1)}km` : `${r.walkM}m`}`);
    return h('div', { class: `move mode-${mv.mode || 'none'} has-route` },
      mvIcon,
      h('div', { class: 'mv-text' },
        h('div', { class: 'mv-sum' }, sum.join(' · ')),
        r.steps && r.steps.length ? h('div', { class: 'mv-steps' }, r.steps.map(x => h('span', { class: 'mv-step', lang: 'zh-CN' },
          h('b', null, x.line.replace(/^(地铁|轨道交通)/, '')), ` ${x.from} → ${x.to}`))) : null,
        h('div', { class: 'mv-src' }, `${MAP.name} 기준 ${r.at ? r.at.slice(5).replace('-', '/') : ''} · 실시간은 [경로]`)),
      trainBtn, routeBtn);
  }

  stopCard(day, track, s, i, ctx) {
    const cat = CAT[s.cat] || CAT.etc;
    const done = this.store.done.has(s.id);
    const isNext = ctx.next && ctx.next.id === s.id;
    const lo = this.linkOpts();
    const open = this.isStopOpen(s, ctx.next);
    const card = h('article', {
      class: `card stop ${done ? 'is-done' : ''} ${s.skip ? 'is-skip' : ''} ${isNext ? 'is-next' : ''} ${open ? 'open' : ''}`,
      id: `stop-${s.id}`,
    });
    const t = (ctx.tl && ctx.tl[s.id]) || {};

    const badges = [];
    if (isNext) badges.push(h('span', { class: 'badge next' }, '다음'));
    if (s.skip) badges.push(h('span', { class: 'badge skip' }, '건너뜀'));
    if (s.review) badges.push(h('span', { class: 'badge review' }, '검토 필요'));

    // 시간 줄: 「오전 10:30–12:30 · 2시간」. 시간을 안 적은 곳은 앞 장소 + 이동 + 머무는 시간으로 짐작해 「쯤」
    //  숙소·역·공항은 시작 시각만, 「점심」처럼 글로 적은 시간은 앞에 그대로
    const when = [];
    if (t.start != null) {
      // 「점심」처럼 시각 없이 적은 글은 앞에, 「11:00 오픈」의 「오픈」처럼 시각 뒤 글은 뒤에
      const lab = t.label ? h('span', { class: 'when-label' }, t.label) : null;
      if (lab && !t.labelAfter) when.push(lab);
      // 범위: 머무는 곳이거나, 「08:00–08:30」처럼 끝을 직접 적은 경우
      const range = t.end > t.start && (t.rec || t.endFixed);
      const guess = t.startGuess || (range && t.endGuess);
      when.push(h('b', { class: `time ${t.startGuess ? 'guess' : ''}` }, `${range ? fmtKoRange(t.start, t.end) : fmtKo(t.start)}${guess ? '쯤' : ''}`));
      if (lab && t.labelAfter) when.push(lab);
      if (t.rec && t.planned != null) when.push(h('span', null, fmtDur(t.planned)));
      else if (t.rec) when.push(h('span', null, `보통 ${fmtRange(t.rec)}`));
      if (t.tight) when.push(h('span', { class: 'tight', title: `보통 ${fmtRange(t.rec)}` }, '빠듯'));
    } else if (s.time) {
      when.push(h('b', { class: 'time' }, s.time)); // 건너뛴 장소
    }
    const head = h('div', {
      class: 'stop-top',
      role: 'button',
      tabindex: '0',
      'aria-expanded': open ? 'true' : 'false',
      onclick: e => { if (!e.target.closest('button, a')) this.toggleStop(s.id, card); },
      onkeydown: e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); this.toggleStop(s.id, card); } },
    },
      h('button', {
        class: `num cat-${s.cat || 'etc'}`,
        type: 'button',
        title: '지도에서 보기',
        onclick: () => this.focusOnMap(s.id),
      }, String(i + 1)),
      h('div', { class: 'stop-title' },
        when.length ? h('div', { class: 'st-when' }, when) : null,
        h('div', { class: 'name' }, s.name || '(이름 없음)', ...badges),
        s.zh ? h('div', { class: 'zh', lang: 'zh-CN' }, s.zh) : null),
      h('div', { class: 'stop-side' },
        h('button', {
          class: `done-btn ${done ? 'on' : ''}`,
          type: 'button',
          'aria-label': done ? '완료 취소' : '완료 표시',
          onclick: () => this.store.toggleDone(s.id),
        }, icon('check')),
        icon('down', 'chev')));
    card.append(head);
    // 펼쳤을 때만 보이는 본문 (접혀 있어도 DOM 에는 있음)
    const body = h('div', { class: 'sb-in' });
    card.append(h('div', { class: 'stop-body' }, body));

    // 일정 데이터에 직접 넣은 사진(암호화돼 공개되지 않음)이 있으면 그것, 없으면 앱에 든 자유 라이선스 사진
    const shared = s.photoRef && this.data.trip && this.data.trip.photos && this.data.trip.photos[s.photoRef];
    const ph = s.photo ? { data: s.photo, alt: s.name, author: s.photoCredit || '직접 넣은 사진', license: '', src: '', page: s.photoSrc || '' }
      : shared ? { data: shared.data, alt: s.name, author: shared.credit || '직접 넣은 사진', license: '', src: '', page: shared.src || '' }
        : (s.photoRef && PHOTOS.find(x => x.id === s.photoRef)) || findPhoto(s);
    if (ph) body.append(this.photoFigure(ph, 'stop-photo'));

    const meta = [];
    meta.push(h('span', { class: `cat cat-${CAT[s.cat] ? s.cat : 'etc'}` }, h('i', { class: 'cat-dot' }), cat.label));
    if (t.rec && !t.rec.own) meta.push(h('span', { class: `rec ${t.tight ? 'tight' : ''}` }, icon('hourglass'), `보통 ${fmtRange(t.rec)}`));
    body.append(h('div', { class: 'meta' }, meta));
    if (t.tight) body.append(h('p', { class: 'rec-tip tight' }, `일정상 ${fmtDur(t.planned)} — 보통 ${fmtRange(t.rec)} 걸림${t.rec.tip ? `. ${t.rec.tip}` : ''}`));
    else if (t.rec && t.rec.tip) body.append(h('p', { class: 'rec-tip' }, t.rec.tip));
    // 역·공항: 여기서 기차·비행기를 탈 때만 (다음 장소로 기차/비행기로 가거나, 공항이 그날 마지막일 때)
    const after = ctx.stops.slice(i + 1).find(x => !x.skip);
    const board = s.cat === 'station' ? after && after.move && after.move.mode === 'train'
      : s.cat === 'airport' ? !after || (after.move && after.move.mode === 'flight') : false;
    if (board && ARRIVE_TIP[s.cat]) body.append(h('p', { class: 'rec-tip' }, ARRIVE_TIP[s.cat]));
    if (s.desc) body.append(h('p', { class: 'desc' }, inline(s.desc)));
    if (s.station) {
      body.append(h('div', { class: 'station' },
        h('span', { class: 'st-label' }, icon('station'), '가까운 역'),
        h('span', { class: 'st-name', lang: 'zh-CN' }, s.station),
        h('button', { class: 'mini', type: 'button', onclick: () => this.copyZh(s.station) }, '복사'),
        h('a', { class: 'mini', ...this.linkAttrs(MAP.search({ zh: s.station, lat: s.lat, lng: s.lng }, lo)) }, `${MAP.name}에서 보기`)));
    }
    if (s.info && s.info.length) {
      body.append(h('ul', { class: 'info' }, s.info.map(line => h('li', null, inline(line, { onZh: t => this.showZh({ zh: t }, { taxi: false }), onCopy: t => this.copy(t) })))));
    }
    if (s.tmi) {
      body.append(h('details', { class: 'tmi' }, h('summary', null, icon('book'), '둘러보기 · 역사 · TMI'), h('div', { class: 'tmi-body' }, this.rich(s.tmi))));
    }
    if (s.links && s.links.length) {
      body.append(h('div', { class: 'links' }, s.links.map(l => h('a', { class: 'chip', href: l.url, target: '_blank', rel: 'noopener' }, icon('link'), l.label || '링크'))));
    }

    const st = findStation(s);
    if (st) {
      body.append(h('button', { class: 'st-guide', type: 'button', onclick: () => this.openStation(st) },
        h('span', { class: 'sg-icon' }, icon(stIcon(st))),
        h('span', { class: 'sg-text' }, h('b', null, `${st.name} 안내`), h('small', null, '타는 법 · 나가는 법 · 몇 층')),
        icon('right', 'sg-go')));
    }
    const site = findSite(s);
    if (site) {
      body.append(h('button', { class: 'st-guide site-guide', type: 'button', onclick: () => this.openSite(site) },
        h('span', { class: 'sg-icon' }, icon('map')),
        h('span', { class: 'sg-text' }, h('b', null, `${site.name} 내부 동선 지도`), h('small', null, `추천 순서 · 꼭 볼 곳 · ${site.time}`)),
        icon('right', 'sg-go')));
    }

    const actions = h('div', { class: 'actions' });
    if (A.hasPos(s)) {
      const url = MAP.route(s, { kind: A.routeKind(s.move && s.move.mode), ...lo });
      actions.append(h('a', { class: 'btn primary', ...this.linkAttrs(url) }, icon('nav'), `${MAP.name} 길찾기`));
    } else if (s.zh) {
      const url = MAP.search(s, lo);
      actions.append(h('a', { class: 'btn', ...this.linkAttrs(url) }, icon('search'), `${MAP.name} 검색`));
    }
    if (s.zh) actions.append(h('button', { class: 'btn', type: 'button', onclick: () => this.copyZh(s.zh) }, icon('copy'), `${this.local.label} 복사`));
    actions.append(h('button', { class: 'btn icon', type: 'button', 'aria-label': '더보기', title: '더보기', onclick: () => this.openStopMenu(day, track, s, i, ctx) }, icon('more')));
    body.append(actions);

    if (this.editing) {
      const stops = ctx.stops;
      card.append(h('div', { class: 'edit-row' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => E.editStop(this, { day, track, stop: s }) }, icon('pencil'), '수정'),
        h('button', { class: 'btn sm', type: 'button', 'aria-label': '위로', title: '위로', disabled: i === 0, onclick: () => E.moveStop(this, day, track, s, -1) }, icon('up')),
        h('button', { class: 'btn sm', type: 'button', 'aria-label': '아래로', title: '아래로', disabled: i === stops.length - 1, onclick: () => E.moveStop(this, day, track, s, +1) }, icon('down')),
        h('button', { class: 'btn sm', type: 'button', onclick: () => E.editStop(this, { day, track, stop: null, after: s.id }) }, icon('plus'), '아래에 추가'),
        h('button', { class: 'btn sm danger', type: 'button', 'aria-label': '삭제', title: '삭제', onclick: () => E.deleteStop(this, day, track, s) }, icon('trash'))));
    }
    return card;
  }

  isStopOpen(s, next) {
    if (this.stopOpen.has(s.id)) return this.stopOpen.get(s.id);
    return !!(next && next.id === s.id);
  }

  toggleStop(id, card, force) {
    const open = force != null ? force : !card.classList.contains('open');
    this.stopOpen.set(id, open);
    card.classList.toggle('open', open);
    const head = card.querySelector('.stop-top');
    if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.syncOpenAll();
  }

  syncOpenAll() {
    const btn = this.el.list.querySelector('.lt-all');
    if (!btn) return;
    const cards = [...this.el.list.querySelectorAll('.stop')];
    const all = cards.length > 0 && cards.every(c => c.classList.contains('open'));
    btn.dataset.all = all ? '1' : '';
    btn.querySelector('span').textContent = all ? '모두 접기' : '모두 펼치기';
    btn.classList.toggle('flip', all);
  }

  // 장소 목록 위: 하루 시작–끝 · N곳 + [모두 펼치기]
  listTools(stops, tl) {
    const live = stops.filter(s => !s.skip);
    const first = live.length ? tl[live[0].id] : null;
    const last = live.length ? tl[live[live.length - 1].id] : null;
    const parts = [];
    const add = x => { if (parts.length) parts.push(' · '); parts.push(x); };
    if (first) add(h('b', null, `${fmtKo(first.start)}${first.startGuess ? '쯤' : ''} 시작`));
    if (last && last.end > first.start) add(`${fmtKo(last.end)}${last.endGuess || last.startGuess ? '쯤' : ''} 끝`);
    add(`${live.length}곳`);
    const btn = h('button', {
      class: 'lt-all', type: 'button',
      onclick: () => {
        const open = !btn.dataset.all;
        for (const c of this.el.list.querySelectorAll('.stop')) this.toggleStop(c.id.replace(/^stop-/, ''), c, open);
      },
    }, icon('down'), h('span', null, '모두 펼치기'));
    setTimeout(() => this.syncOpenAll(), 0);
    return h('div', { class: 'list-tools' }, h('div', { class: 'lt-sum' }, parts), btn);
  }

  openStopMenu(day, track, s, i, ctx) {
    const lo = this.linkOpts();
    const items = [];
    const item = (ic, label, onclick, attrs = {}) => {
      const isLink = !!attrs.href;
      return h(isLink ? 'a' : 'button', { class: 'menu-item', type: isLink ? null : 'button', ...attrs, onclick: e => { if (onclick) onclick(e); setTimeout(() => sheet.close(), 50); } },
        h('span', { class: 'mi-icon' }, icon(ic)), h('span', { class: 'mi-label' }, label), isLink ? icon('external', 'mi-ext') : null);
    };
    if (A.hasPos(s)) items.push(item('pin', '앱 지도에서 보기', () => this.focusOnMap(s.id)));
    if (ctx.prev && A.hasPos(s)) {
      const url = MAP.route(s, { from: ctx.prev, kind: A.routeKind(s.move && s.move.mode), ...lo });
      items.push(item('nav', `이전 장소(${shortName(ctx.prev)}) → 여기 경로`, null, this.linkAttrs(url)));
    }
    if (A.hasPos(s)) {
      items.push(item('walk', '걸어서 가는 길 (현재 위치에서)', null, this.linkAttrs(MAP.route(s, { kind: 'walk', ...lo }))));
      items.push(item('car', '차로 가는 길 (택시 탈 때 참고)', null, this.linkAttrs(MAP.route(s, { kind: 'car', ...lo }))));
      items.push(item('map', `${MAP.name}에서 위치 보기`, null, this.linkAttrs(MAP.marker(s, lo))));
    }
    if (s.zh) items.push(item('search', `${MAP.name}에서 이름으로 검색`, null, this.linkAttrs(MAP.search(s, lo))));
    if (s.zh) items.push(item('copy', `${this.local.label} 이름 복사`, () => this.copyZh(s.zh)));
    if (s.station) items.push(item('copy', `가까운 역 복사 (${s.station})`, () => this.copyZh(s.station)));
    if (A.hasPos(s)) items.push(item('station', `근처 지하철역 찾기 (${MAP.name})`, null, this.linkAttrs(this.nearStationUrl(s))));
    if (s.zh) items.push(item('type', `${this.local.label} 크게 보여주기 (택시·직원)`, () => this.showZh(s)));
    if (s.addr) items.push(item('copy', `${this.local.label} 주소 복사`, () => this.copy(s.addr)));
    const st = findStation(s);
    if (st) items.push(item(stIcon(st), `${st.name} 안내 (타는 법·나가는 법)`, () => setTimeout(() => this.openStation(st), 120)));
    const site = findSite(s);
    if (site) items.push(item('map', `${site.name} 내부 동선 지도`, () => setTimeout(() => this.openSite(site), 120)));
    items.push(item(this.store.done.has(s.id) ? 'undo' : 'circleCheck', this.store.done.has(s.id) ? '완료 취소' : '완료 표시', () => this.store.toggleDone(s.id)));
    if (this.store.canEdit) {
      items.push(item('pencil', '이 장소 수정', () => E.editStop(this, { day, track, stop: s })));
      items.push(item(s.skip ? 'undo' : 'skip', s.skip ? '다시 일정에 넣기' : '이번엔 건너뛰기 (같이 반영)', () => {
        this.store.commit({ type: 'stop.update', day: day.id, track: track.id, stopId: s.id, patch: { skip: !s.skip } });
      }));
    }
    const sheet = openSheet({ title: `${i + 1}. ${s.name}`, body: h('div', { class: 'menu' }, items) });
  }

  focusOnMap(id) {
    if (!this.map) return;
    this.el.mapCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      if (!this.map.focus(id)) toast('이 장소는 지도 좌표가 없습니다');
    }, 350);
  }

  onMarker(id) {
    const card = this.cardEls.get(id);
    if (!card) return;
    if (!card.classList.contains('open')) this.toggleStop(id, card, true);
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
  }


  // 장소 사진 + 출처 (누르면 크게)
  photoFigure(ph, cls = '') {
    return h('figure', { class: `photo ${cls}` },
      h('img', { src: ph.data || photoPath(ph), alt: ph.alt, loading: 'lazy', decoding: 'async', onclick: () => this.openPhoto(ph) }),
      ph.src
        ? h('figcaption', null, icon('camera'), h('a', { href: ph.src, target: '_blank', rel: 'noopener' }, `${ph.author} · ${ph.license}`), ' · 위키미디어 공용')
        : h('figcaption', null, icon('camera'), ph.page ? h('a', { href: ph.page, target: '_blank', rel: 'noopener' }, `출처: ${ph.author}`) : ph.author));
  }

  openPhoto(ph) {
    openSheet({
      title: ph.alt,
      full: true,
      className: 'photo-sheet',
      body: h('div', { class: 'photo-big' },
        h('img', { src: ph.data || photoPath(ph), alt: ph.alt }),
        ph.src
          ? h('p', { class: 'muted small' }, '사진: ', h('a', { href: ph.src, target: '_blank', rel: 'noopener' }, ph.author), ` · ${ph.license} · 위키미디어 공용 (찍은 때와 지금 모습이 다를 수 있다)`)
          : h('p', { class: 'muted small' }, '사진 ', ph.page ? h('a', { href: ph.page, target: '_blank', rel: 'noopener' }, `출처: ${ph.author}`) : ph.author, ' (개인 여행용으로만 보관)')),
    });
  }

  // 위치 권한 켜는 법 (기기별)
  openLocationHelp() {
    const UA = navigator.userAgent || '';
    const tabs = [
      ['android', '안드로이드', [
        '휴대폰 **위치(GPS)** 가 켜져 있는지 확인 — 화면 위에서 아래로 내려 빠른 설정의 **위치** 켜기',
        '크롬 주소창 왼쪽 **조정 아이콘(또는 자물쇠)** → **권한** → **위치** → **허용**',
        '또는 크롬 **⋮ → 설정 → 사이트 설정 → 위치** → 이 사이트(pixti.github.io)를 **허용**',
        '**홈 화면에 설치한 앱**이면: 앱 아이콘 길게 누르기 → **앱 정보** → **권한** → **위치 → 앱 사용 중에만 허용**',
        '그래도 안 되면: 휴대폰 **설정 → 애플리케이션 → Chrome → 권한 → 위치 → 앱 사용 중에만 허용**',
        '바꾼 뒤 앱으로 돌아와 **◎ 내 위치**를 다시 누르기',
      ]],
      ['iphone', '아이폰', [
        '**설정 → 개인정보 보호 및 보안 → 위치 서비스** 켜기',
        '같은 화면 아래 **Safari 웹 사이트** → **앱을 사용하는 동안** + **정확한 위치** 켜기',
        '사파리에서 주소창 왼쪽 **가가(aA)** → **웹 사이트 설정** → **위치** → **허용**',
        '홈 화면에 추가한 앱은 처음 누를 때 물어본다 → **허용**',
        '바꾼 뒤 앱으로 돌아와 **◎ 내 위치**를 다시 누르기',
      ]],
      ['pc', '컴퓨터', [
        '크롬 **⋮ → 설정 → 개인 정보 보호 및 보안 → 사이트 설정 → 위치** → 이 사이트를 **허용**',
        '윈도우: **설정 → 개인 정보 및 보안 → 위치** → 위치 서비스·앱의 위치 액세스 켜기',
        '맥: **시스템 설정 → 개인정보 보호 및 보안 → 위치 서비스** → Chrome 켜기',
        'PC는 GPS가 없어서 위치가 수백 m 틀릴 수 있습니다',
      ]],
    ];
    let cur = /iPhone|iPad/.test(UA) ? 'iphone' : /Android/.test(UA) ? 'android' : 'pc';
    const body = h('div', { class: 'loc-help' });
    const draw = () => {
      clear(body).append(
        h('p', null, inline('지도에 내 위치를 보려면 이 앱에 **위치 권한**이 필요합니다. 쓰는 기기를 고르십시오.')),
        h('div', { class: 'seg' }, tabs.map(([id, label]) => h('button', { class: `seg-btn ${cur === id ? 'on' : ''}`, type: 'button', onclick: () => { cur = id; draw(); } }, label))),
        this.stepList(tabs.find(t => t[0] === cur)[2]),
        h('p', { class: 'muted small' }, '위치 정보는 내 폰 지도에만 쓰이고 어디에도 저장·전송되지 않습니다.'));
    };
    draw();
    openSheet({ title: '위치 권한 켜는 법', body, full: true });
  }

  // ── 지도 ──────────────────────────────────────────────
  renderMap(day, track, stops, next) {
    if (!this.map) {
      this.map = new TripMap(this.mapEl, { lang: this.store.prefs.lang, onMarker: id => this.onMarker(id) });
      setTimeout(() => this.map.invalidate(), 50);
    }
    this.map.setLang(this.store.prefs.lang);
    const sig = JSON.stringify([day.id, track && track.id, stops.map(s => [s.id, s.lat, s.lng, !!s.skip])]);
    const fit = sig !== this.mapSig;
    this.mapSig = sig;
    this.map.setStops(stops, { nextId: next && next.id, done: this.store.done, fit });
    if (fit) setTimeout(() => { this.map.invalidate(); this.map.fit(); }, 30);

    const tools = this.el.mapTools;
    clear(tools);
    const lang = this.store.prefs.lang === 'en' ? 'en' : 'zh';
    const fab = (ic, label, onclick, on = false) => h('button', { class: `btn map-btn map-${ic} ${on ? 'on' : ''}`, type: 'button', title: label, onclick }, icon(ic), h('span', { class: 'sr-only' }, label));
    tools.append(
      MAP.tiles.langs && h('div', { class: 'seg small map-lang' },
        h('button', { class: `seg-btn ${lang === 'zh' ? 'on' : ''}`, type: 'button', onclick: () => this.store.setPref('lang', 'zh') }, '中'),
        h('button', { class: `seg-btn ${lang === 'en' ? 'on' : ''}`, type: 'button', onclick: () => this.store.setPref('lang', 'en') }, 'EN')),
      h('div', { class: 'map-fab' },
        fab('locate', '내 위치', () => this.toggleLocate(), this.map.locating),
        fab('fit', '모든 핀 보기', () => this.map.fit(true)),
        fab('expand', '크게 보기', () => this.toggleFullscreen(true))),
    );
    clear(this.el.mapFoot).append(
      h('p', { class: 'map-note' }, '번호는 일정 순서 · 점선은 순서만 이은 선 (실제 경로 아님)'),
      h('a', { class: 'btn sm tonal', href: MAP.multi(stops), target: '_blank', rel: 'noopener' }, icon('map'), `${MAP.name}에서 전체 보기`));
  }

  toggleLocate() {
    if (this.map.locating) {
      this.map.stopLocate();
      this.myPos = null;
      this.render();
      return;
    }
    this.map.startLocate(pos => { this.myPos = pos; this.updateNextDist(); }, msg => {
      if (/권한/.test(msg)) this.openLocationHelp();
      else toast(`${msg} — 실내라면 창가로, 휴대폰 위치(GPS)가 켜져 있는지 확인하십시오`, { ms: 4500 });
      this.render();
    });
    this.render();
  }

  toggleFullscreen(on) {
    const card = this.el.mapCard;
    if (on && !card.classList.contains('fs')) {
      card.classList.add('fs');
      document.body.classList.add('no-scroll');
      this.map.setFull(true);
      this.fsLayer = openLayer(h('div'), {
        onClose: () => {
          card.classList.remove('fs');
          document.body.classList.remove('no-scroll');
          if (this.map) this.map.setFull(false);
          this.fsLayer = null;
          setTimeout(() => this.map && this.map.invalidate(), 60);
        },
      });
      setTimeout(() => this.map.invalidate(), 60);
    } else if (!on && this.fsLayer) {
      this.fsLayer.close();
    }
  }

  // ── 아래 고정 바 ──────────────────────────────────────
  // 내 위치를 켰을 때 다음 목적지까지 직선거리
  updateNextDist() {
    const el = this.el.nextBar.querySelector('.nb-dist');
    const n = this.nextStop;
    if (!el) return;
    if (!this.myPos || !n || !A.hasPos(n)) { el.textContent = ''; return; }
    const m = distM(this.myPos, n);
    el.textContent = `· ${m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m / 10) * 10}m`}`;
  }

  renderNextBar(day, track, next) {
    this.nextStop = next;
    const bar = this.el.nextBar;
    clear(bar);
    bar.hidden = false;
    if (!next) {
      bar.append(h('div', { class: 'nb-text nb-end' },
        h('span', { class: 'nb-num done' }, icon('check')),
        h('div', null, h('div', { class: 'nb-label' }, day.title || ''), h('div', { class: 'nb-name' }, '이 날 일정 끝! 🎉'))));
      return;
    }
    const stops = track.stops;
    const n = stops.indexOf(next) + 1;
    const nt = timeline(stops)[next.id];
    const lo = this.linkOpts();
    appendKids(bar, [
      h('button', { class: 'nb-text', type: 'button', onclick: () => this.onMarker(next.id) },
        h('span', { class: 'nb-num' }, String(n)),
        h('div', { class: 'nb-body' },
          h('div', { class: 'nb-label' }, '다음 목적지', nt ? ` · ${fmtKo(nt.start)}${nt.startGuess ? '쯤' : ''}` : (next.time ? ` · ${next.time}` : ''), h('span', { class: 'nb-dist' })),
          h('div', { class: 'nb-name' }, h('span', { class: 'sr-only' }, `${n}. `), next.name),
          next.zh ? h('div', { class: 'nb-zh', lang: 'zh-CN' }, next.zh) : null)),
      next.zh ? h('button', { class: 'btn nb-btn nb-copy', type: 'button', 'aria-label': `${this.local.label} 복사`, title: `${this.local.label} 복사`, onclick: () => this.copyZh(next.zh) }, icon('copy'), h('span', null, '복사')) : null,
      A.hasPos(next)
        ? h('a', { class: 'btn primary nb-btn nb-go', ...this.linkAttrs(MAP.route(next, { kind: A.routeKind(next.move && next.move.mode), ...lo })) }, icon('nav'), h('span', null, '길찾기'))
        : null,
    ]);
  }

  // ── 가이드 탭: 하위 탭으로 나눠서 ─────────────────────
  renderGuide() {
    const v = this.el.otherView;
    clear(v);
    const sec = id => SECTIONS.find(s => s.id === id);
    const SUBS = [
      ['train', '🚄', '기차 타는 법'], ['stations', '🚉', '역별 안내'], ['gardens', '🏯', '정원 지도'], ['metro', '🚇', '지하철'],
      ['bus', '🚌', '버스·택시'], ['money', '💳', '결제·인터넷'], ['food', '🍜', '디엔핑'], ['first', '😳', '처음이면'], ['words', '🀄', '표지판·회화'], ['sos', '🆘', '비상'],
    ];
    const cur = SUBS.some(s => s[0] === this.guideSub) ? this.guideSub : 'train';
    v.append(this.subTabs(SUBS, cur, id => { this.guideSub = id; this.render(); this.el.scroller.scrollTop = 0; }));
    const card = (title, ...kids) => h('div', { class: 'card' }, title ? h('h3', null, title) : null, ...kids);
    const secCard = id => { const s = sec(id); return s ? card(`${s.icon} ${s.title}`, h('div', { class: 'rt' }, this.rich(s.body))) : null; };
    const grid = (list, onPick, label) => h('div', { class: 'st-grid' }, list.map(x => h('button', { class: 'st-card', type: 'button', onclick: () => onPick(x) }, ...label(x))));
    if (cur === 'train') {
      v.append(card('🚄 기차(고속철) 타는 순서', this.stepList(TRAIN_STEPS)),
        card('🚉 역별 이용 안내', h('p', { class: 'muted small' }, '역별 승차 위치와 출구 정보는 해당 역 안내에서 확인하십시오.'),
          grid(STATIONS, st => this.openStation(st), st => [h('b', null, `${st.icon} ${st.name}`), h('span', { lang: 'zh-CN' }, st.zh)])));
    } else if (cur === 'stations') {
      v.append(card('🚉 역별 안내', h('p', { class: 'muted small' }, '역을 선택하면 층별 구조와 승차·출구 순서를 확인할 수 있습니다.'),
        grid(STATIONS, st => this.openStation(st), st => [h('b', null, `${st.icon} ${st.name}`), h('span', { lang: 'zh-CN' }, st.zh), h('small', null, st.sub)])));
    } else if (cur === 'gardens') {
      v.append(card('🏯 정원 내부 동선 지도', h('p', { class: 'muted small' }, '주요 정원의 권장 관람 순서와 주요 지점을 표시한 개략도입니다.'),
        grid(SITES, site => this.openSite(site), site => [h('b', null, `🗺️ ${site.name}`), h('span', { lang: 'zh-CN' }, `${site.zh} · ${site.city}`), h('small', null, site.time)])));
    } else if (cur === 'metro') v.append(secCard('metro'));
    else if (cur === 'bus') v.append(secCard('bus'), secCard('taxi'), secCard('citybus'));
    else if (cur === 'money') v.append(secCard('pay-net'));
    else if (cur === 'food') v.append(secCard('dianping'));
    else if (cur === 'first') v.append(secCard('surprise'), secCard('entry'));
    else if (cur === 'words') v.append(secCard('signs'), secCard('phrases'));
    else if (cur === 'sos') {
      v.append(secCard('sos'), card('📍 위치 정보가 표시되지 않는 경우', h('button', { class: 'btn sm', type: 'button', onclick: () => this.openLocationHelp() }, '위치 권한 설정 안내')));
    }
    v.append(h('p', { class: 'muted small guide-asof' }, `${GUIDE_ASOF} 기준입니다. 역 구조와 이용 규정은 변경될 수 있으므로 현장 표지판과 직원 안내를 우선 확인하십시오. 중국어 문구를 누르면 복사할 수 있으며, 확대 아이콘을 누르면 크게 표시됩니다.`));
    v.append(h('div', { class: 'list-end' }));
  }

  // 하위 탭 줄 (가이드·정보 공용)
  subTabs(subs, cur, onPick) {
    const row = h('div', { class: 'sub-tabs' }, subs.map(([id, , label]) => h('button', {
      class: `sub-tab ${id === cur ? 'on' : ''}`, type: 'button', onclick: () => onPick(id),
    }, label)));
    requestAnimationFrame(() => { const a = row.querySelector('.sub-tab.on'); if (a) a.scrollIntoView({ inline: 'center', block: 'nearest' }); });
    return row;
  }

  trackGuideOpen(card, id) {
    card.addEventListener('toggle', () => {
      if (!this.guideOpen) this.guideOpen = new Set(['train']);
      if (card.open) this.guideOpen.add(id); else this.guideOpen.delete(id);
    });
  }

  // 묶음 제목 (예약·할 일): 아이콘 + 제목 + 설명
  groupTitle(ic, title, hint) {
    return h('h3', { class: `group-title g-${ic}` }, h('span', { class: 'gt-icon' }, icon(ic)), h('span', null, title), hint ? h('small', null, hint) : null);
  }

  stepList(steps) {
    return h('ol', { class: 'steps' }, steps.map(t => h('li', null, inline(t, this.richCtx()))));
  }

  // 역 하나의 안내 (출발 / 도착 / 층 구조)
  openStation(st, { focus = null } = {}) {
    const lo = this.linkOpts();
    const part = (key, title) => st[key] && st[key].length
      ? h('details', { class: 'st-part', open: !focus || focus === key }, h('summary', null, title),
        st.flow && st.flow[key] ? h('div', { class: 'flow' }, st.flow[key].map((f, i) => [i ? h('span', { class: 'flow-arrow' }, '→') : null, h('span', { class: 'flow-step' }, f)])) : null,
        this.stepList(st[key]))
      : null;
    const body = h('div', { class: 'st-sheet' },
      (ph => ph ? this.photoFigure(ph, 'site-photo') : null)(findPhoto({ zh: st.zh, cat: 'station' })),
      h('div', { class: 'st-head' },
        h('div', { class: 'st-zh', lang: 'zh-CN' }, st.zh),
        h('div', { class: 'muted small' }, st.sub)),
      st.floors && st.floors.length ? h('div', { class: 'floors' }, st.floors.map(([f, t]) => h('div', { class: 'floor' }, h('b', null, f), h('span', null, t)))) : null,
      h('div', { class: 'photo-row' }, h('span', { class: 'muted small photo-row-label' }, icon('camera'), '사진으로 미리 보기'), STATION_PHOTOS.map(([q, ko]) => h('a', { class: 'chip', href: photoUrl(`${st.zh} ${q}`), target: '_blank', rel: 'noopener' }, ko))),
      focus === 'arrive' ? [part('arrive', '🚪 도착해서 나가기'), part('depart', '🚶 타러 가기 (출발)')]
        : [part('depart', '🚶 타러 가기 (출발)'), part('arrive', '🚪 도착해서 나가기')],
      st.tips && st.tips.length ? h('div', { class: 'note-box' }, h('ul', { class: 'rt-ul' }, st.tips.map(t => h('li', null, inline(t, this.richCtx()))))) : null,
      h('p', { class: 'muted small' }, `${GUIDE_ASOF} · 현장 표지판이 우선이다. 고덕 지하철 경로의 「站内图文指引」(역 안 사진 길안내)도 같이 볼 것.`));
    openSheet({
      title: `${st.icon} ${st.name} 안내`,
      body,
      full: true,
      actions: [
        h('a', { class: 'btn', ...this.linkAttrs(MAP.search({ zh: st.zh }, lo)) }, icon('map'), `${MAP.name}에서 보기`),
      ],
    });
  }

  // 기차 구간: 공통 순서 + 출발역/도착역 안내 바로가기
  openTrainGuide(from, to) {
    const a = findStation(from);
    const b = findStation(to);
    let sheet = null;
    const go = (st, focus) => { sheet.close(); setTimeout(() => this.openStation(st, { focus }), 120); };
    const links = [
      a ? h('button', { class: 'st-card', type: 'button', onclick: () => go(a, 'depart') }, h('b', null, `출발 ${a.icon} ${a.name}`), h('small', null, '타러 가기 · 몇 층')) : null,
      b ? h('button', { class: 'st-card', type: 'button', onclick: () => go(b, 'arrive') }, h('b', null, `도착 ${b.icon} ${b.name}`), h('small', null, '내려서 나가기')) : null,
    ].filter(Boolean);
    const body = h('div', null,
      links.length ? h('div', { class: 'st-grid' }, links) : null,
      h('h4', { class: 'rt-h' }, '기차 타는 순서'),
      this.stepList(TRAIN_STEPS));
    sheet = openSheet({
      title: `${from ? shortName(from) : ''} → ${shortName(to)}`,
      body,
      full: true,
    });
  }

  // 정원 내부 동선: 개략도(위에 고정) + 번호 순서 목록 — 서로 누르면 연결돼서 표시
  openSite(site) {
    const lo = this.linkOpts();
    const ctx = this.richCtx();
    const items = [];
    const mapBox = h('div', { class: 'site-map' });
    const zoomBtn = h('button', { class: 'btn sm site-zoom', type: 'button' }, '크게');
    const foldBtn = h('button', { class: 'btn sm site-fold', type: 'button' });
    const setFold = on => {
      mapBox.classList.toggle('folded', on);
      foldBtn.textContent = on ? '지도 펼치기' : '지도 접기';
      zoomBtn.hidden = on;
      localStorage.setItem('tp.siteFold', on ? '1' : '');
    };
    foldBtn.addEventListener('click', () => setFold(!mapBox.classList.contains('folded')));
    const pick = (i, fromMap) => {
      svg.querySelectorAll('.sm-spot.on').forEach(x => x.classList.remove('on'));
      const g = svg.querySelector(`.sm-spot[data-i="${i}"]`);
      if (g) g.classList.add('on');
      items.forEach((li, k) => li.classList.toggle('on', k === i));
      if (!fromMap && mapBox.classList.contains('folded')) setFold(false);
      if (fromMap && items[i]) items[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
      // 크게 보기 중이면 지도를 그 지점으로 이동
      const sp = site.spots[i];
      if (!fromMap && sp && mapBox.classList.contains('zoom')) {
        const w = svg.clientWidth;
        const hgt = svg.clientHeight;
        mapBox.scrollTo({ left: sp.x / 400 * w - mapBox.clientWidth / 2, top: sp.y / (site.h || 260) * hgt - mapBox.clientHeight / 2, behavior: 'smooth' });
      }
    };
    const svg = siteMapSvg(site, { onSpot: i => pick(i, true) });
    mapBox.append(svg);
    zoomBtn.addEventListener('click', () => {
      const on = mapBox.classList.toggle('zoom');
      zoomBtn.textContent = on ? '원래 크기' : '크게';
    });
    const list = h('ol', { class: 'site-list' });
    site.spots.forEach((s, i) => {
      const li = h('li', { class: `site-item ${s.must ? 'must' : ''}`, onclick: e => { if (!e.target.closest('.zh-chip')) pick(i, false); } },
        h('span', { class: 'si-num' }, i === 0 ? '🚪' : String(i)),
        h('div', { class: 'si-body' },
          h('div', { class: 'si-name' }, h('b', null, s.ko), ' ', inline(`{zh:${s.zh}}`, ctx), s.must ? h('span', { class: 'si-must' }, '★ 꼭 보기') : null),
          h('div', { class: 'si-desc' }, inline(s.desc, ctx)),
          h('a', { class: 'si-photo', href: photoUrl(i === 0 ? `${site.zh} ${s.ko.includes('남문') ? '南门' : '入口'}` : `${site.zh} ${s.zh}`), target: '_blank', rel: 'noopener', onclick: e => e.stopPropagation() }, '📷 사진 보기')));
      items.push(li);
      list.append(li);
    });
    const sph = findPhoto({ zh: site.zh, cat: 'sight' });
    const scroll = h('div', { class: 'site-scroll' },
      h('div', { class: 'site-top' },
        h('div', null, h('span', { class: 'st-zh', lang: 'zh-CN' }, site.zh), h('span', { class: 'muted small' }, ` ${site.city} · ⏱ ${site.time}`)),
        h('p', { class: 'site-intro' }, inline(site.intro, ctx))),
      sph ? this.photoFigure(sph, 'site-photo') : null,
      list,
      h('div', { class: 'note-box' }, h('ul', { class: 'rt-ul' }, site.tips.map(t => h('li', null, inline(t, ctx))))),
      h('p', { class: 'muted small' }, `${GUIDE_ASOF} · 직접 그린 개략도라 실제 축척·모양과 다르다. 번호나 이름을 누르면 지도와 목록이 서로 표시된다. 공사·통제로 길이 막히면 현장 안내판(导览图)을 따라갈 것.`));
    // 지도는 위에 항상 고정, 아래 목록만 스크롤
    const body = h('div', { class: 'site-sheet' },
      h('div', { class: 'site-stick' }, mapBox,
        h('div', { class: 'site-legend' },
          h('span', null, h('i', { class: 'lg-route' }), '추천 동선'),
          h('span', null, h('i', { class: 'lg-dot' }), '순서'),
          h('span', null, h('i', { class: 'lg-must' }), '꼭 볼 곳'),
          site.wc && site.wc.length ? h('span', null, h('i', { class: 'lg-wc' }, 'WC'), '화장실') : null,
          h('span', { class: 'site-btns' }, foldBtn, zoomBtn))),
      scroll);
    setFold(localStorage.getItem('tp.siteFold') === '1');
    openSheet({
      title: `${site.name} 내부 동선`,
      body,
      full: true,
      className: 'site-sheet-wrap',
      actions: [
        h('a', { class: 'btn', ...this.linkAttrs(MAP.search({ zh: site.zh }, lo)) }, icon('map'), `${MAP.name}에서 보기`),
      ],
    });
  }

  // ── 정보 탭 ───────────────────────────────────────────
  renderInfo() {
    const v = this.el.otherView;
    clear(v);
    // 하위 탭: 정보 섹션 id → 묶음 (모르는 섹션은 「기타」)
    const GROUP = { 'i-pay': 'money', 'i-flight': 'trip', 'i-hotel': 'trip', 'i-carry': 'trip', 'i-transport': 'trip', 'i-entry': 'entry', 'i-customs': 'entry', 'i-mounjaro': 'mj', 'i-weather': 'life', 'i-dianping': 'life', 'i-shop': 'life', 'i-phrase': 'words', 'i-sos': 'sos' };
    const sectionsAll = this.data.info || [];
    const groupOf = sec => GROUP[sec.id] || (/^i-mj-/.test(sec.id) ? 'mj' : 'etc');
    const SUBS = [['money', '💱', '환율·결제'], ['trip', '✈️', '항공·숙소'], ['entry', '🛂', '입국·세관'], ['mj', '💉', '마운자로'], ['life', '🧥', '생활·쇼핑'], ['words', '🗣️', '중국어'], ['sos', '🆘', '긴급']]
      .filter(([id]) => id === 'money' || sectionsAll.some(x => groupOf(x) === id));
    if (sectionsAll.some(x => groupOf(x) === 'etc')) SUBS.push(['etc', '📌', '기타']);
    const cur = SUBS.some(x => x[0] === this.infoSub) ? this.infoSub : 'money';
    v.append(this.subTabs(SUBS, cur, id => { this.infoSub = id; this.render(); this.el.scroller.scrollTop = 0; }));
    const rate = this.store.rate;
    const live = this.store.prefs.rateLive;
    const hint = '금액을 입력하면 원화로 환산합니다.';
    const out = h('div', { class: 'conv-out empty' }, hint);
    const gLink = h('a', { class: 'btn sm', target: '_blank', rel: 'noopener', href: 'https://www.google.com/search?q=1+CNY+to+KRW' }, icon('search'), '구글 환율');
    const nLink = h('a', { class: 'btn sm', target: '_blank', rel: 'noopener', href: 'https://m.search.naver.com/search.naver?query=' + encodeURIComponent('위안 환율') }, icon('search'), '네이버 환율');
    const input = h('input', {
      class: 'conv-in',
      type: 'number',
      inputmode: 'decimal',
      placeholder: '위안',
      oninput: () => {
        const n = parseFloat(input.value);
        const ok = Number.isFinite(n) && n > 0;
        out.textContent = ok ? `${n} 위안 ≈ ${won(n * this.store.rate)} 원` : hint;
        out.classList.toggle('empty', !ok);
        const q = ok ? `${n}+CNY+to+KRW` : '1+CNY+to+KRW';
        gLink.href = `https://www.google.com/search?q=${q}`;
        nLink.href = 'https://m.search.naver.com/search.naver?query=' + encodeURIComponent(ok ? `${n}위안 원화` : '위안 환율');
      },
    });
    // 원 → 위안
    const hintW = '금액을 입력하면 위안화로 환산합니다.';
    const outW = h('div', { class: 'conv-out empty' }, hintW);
    const inputW = h('input', {
      class: 'conv-in',
      type: 'number',
      inputmode: 'numeric',
      placeholder: '원',
      oninput: () => {
        const n = parseFloat(inputW.value);
        const ok = Number.isFinite(n) && n > 0;
        const y = ok ? n / this.store.rate : 0;
        outW.textContent = ok ? `${won(n)} 원 ≈ ${y >= 100 ? Math.round(y).toLocaleString('ko-KR') : y.toFixed(1)} 위안` : hintW;
        outW.classList.toggle('empty', !ok);
      },
    });
    const src = this.store.prefs.rate
      ? '직접 입력한 환율'
      : live ? `오늘 환율 (${new Date(live.at).toLocaleDateString('ko-KR')} 기준)` : '기본값';
    const small = h('small', null, `1위안 = ${rate}원 · ${src}`);
    this.conv = { small, input, inputW };
    if (cur === 'money') v.append(h('div', { class: 'card conv' },
      h('div', { class: 'conv-title' }, '위안 → 원 ', small),
      h('div', { class: 'conv-row' }, input, h('span', null, '¥')),
      out,
      h('div', { class: 'conv-title conv-sub' }, '원 → 위안'),
      h('div', { class: 'conv-row' }, inputW, h('span', null, '₩')),
      outW,
      h('div', { class: 'row conv-links' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => this.fetchRate(true) }, icon('refresh'), '오늘 환율 받기'),
        gLink, nLink)));
    if (cur === 'money') this.fetchRate(false);
    if (cur === 'mj') this.mjTasks(v);

    const sections = sectionsAll;
    sections.forEach((sec, i) => {
      if (groupOf(sec) !== cur) return;
      const card = h('div', { class: 'card info-sec' },
        h('h3', null, `${sec.icon || '📌'} ${sec.title || ''}`),
        h('div', { class: 'rt' }, this.rich(sec.body)));
      if (this.editing) {
        card.append(h('div', { class: 'edit-row' },
          h('button', { class: 'btn sm', type: 'button', onclick: () => E.editInfo(this, sec) }, icon('pencil'), '수정'),
          h('button', { class: 'btn sm', type: 'button', 'aria-label': '위로', title: '위로', disabled: i === 0, onclick: () => this.store.commit({ type: 'info.move', id: sec.id, after: i >= 2 ? sections[i - 2].id : null }) }, icon('up')),
          h('button', { class: 'btn sm', type: 'button', 'aria-label': '아래로', title: '아래로', disabled: i === sections.length - 1, onclick: () => this.store.commit({ type: 'info.move', id: sec.id, after: sections[i + 1].id }) }, icon('down')),
          h('button', { class: 'btn sm danger', type: 'button', 'aria-label': '삭제', title: '삭제', onclick: async () => { if (await confirmSheet(`'${sec.title}' 섹션을 지울까요?`, { ok: '지우기', danger: true })) this.store.commit({ type: 'info.delete', id: sec.id }); } }, icon('trash'))));
      }
      v.append(card);
    });
    if (this.editing) v.append(h('button', { class: 'btn add-btn', type: 'button', onclick: () => E.editInfo(this, null) }, icon('plus'), '정보 섹션 추가'));
    v.append(h('div', { class: 'list-end' }));
  }

  // 무료 환율 서버에서 오늘 위안→원 받기 (하루 한 번 자동, 버튼으로 강제)
  async fetchRate(force) {
    const live = this.store.prefs.rateLive;
    if (!force && live && Date.now() - live.at < 12 * 3600000) return;
    if (navigator.onLine === false) { if (force) toast('오프라인입니다 — 저장된 환율을 씁니다'); return; }
    try {
      const r = await fetch('https://open.er-api.com/v6/latest/CNY', { cache: 'no-store' });
      const j = await r.json();
      const krw = j && j.rates && j.rates.KRW;
      if (!krw) throw new Error('no rate');
      this.store.setPref('rateLive', { rate: Math.round(krw * 10) / 10, at: Date.now() }, { silent: true });
      // 입력 중인 금액은 그대로 두고 환율 표시·계산만 갱신
      if (this.conv && this.conv.small.isConnected) {
        this.conv.small.textContent = `1위안 = ${this.store.rate}원 · ${this.store.prefs.rate ? '직접 입력한 환율' : `오늘 환율 (${new Date().toLocaleDateString('ko-KR')} 기준)`}`;
        this.conv.input.dispatchEvent(new Event('input'));
        this.conv.inputW.dispatchEvent(new Event('input'));
      }
      if (force) toast(`오늘 환율: 1위안 = ${Math.round(krw * 10) / 10}원`);
    } catch {
      if (force) toast('환율을 받지 못했습니다 — 구글/네이버 버튼으로 확인하십시오');
    }
  }


  // ── 예약·발권 탭: 언제 열리고, 어디서, 얼마, 누가 ─────────
  renderBook() {
    const v = this.el.otherView;
    clear(v);
    const today = chinaToday();
    const items = (this.data.checklist || []).filter(isBook);
    const site = c => c.onsite || c.need === '현장';
    const g = { now: [], soon: [], opt: [], site: [], done: [] };
    for (const c of items) {
      if (c.done) g.done.push(c);
      else if (site(c)) g.site.push(c);
      else if (c.need === '선택') g.opt.push(c);
      else if (c.opens && c.opens > today) g.soon.push(c);
      else g.now.push(c);
    }
    const byDate = (a, b) => String(a.date || '').localeCompare(String(b.date || ''));
    g.now.sort(byDate); g.site.sort(byDate); g.opt.sort(byDate); g.done.sort(byDate);
    g.soon.sort((a, b) => a.opens.localeCompare(b.opens) || byDate(a, b));
    const must = items.filter(c => !site(c) && c.need !== '선택');
    const mustDone = must.filter(c => c.done).length;
    const who = [...new Set(items.map(c => c.who).filter(Boolean))].join(' · ');

    // 요약
    const next = g.soon[0];
    v.append(h('div', { class: 'card bk-head' },
      h('h3', null, '예약·발권 한눈에'),
      h('p', { class: 'muted small' }, `담당: ${who || '-'} · 2026년 11월 조사 기준 · 예약할 때 공식 화면에서 시간·요금 한 번 더 확인`),
      h('div', { class: 'progress' },
        h('div', { class: 'bar' }, h('i', { style: { width: must.length ? `${Math.round(mustDone / must.length * 100)}%` : '0%' } })),
        h('span', null, `꼭 할 예약 ${mustDone}/${must.length}`)),
      h('div', { class: 'bk-stats' },
        h('span', { class: 'bk-stat hot' }, h('b', null, String(g.now.length)), '지금 가능'),
        h('span', { class: 'bk-stat' }, h('b', null, String(g.soon.length)), '오픈 예정'),
        h('span', { class: 'bk-stat' }, h('b', null, String(g.site.length)), '현장 구매'),
        h('span', { class: 'bk-stat ok' }, h('b', null, String(g.done.length)), '완료')),
      next ? h('div', { class: 'bk-next' }, icon('hourglass'), '다음 오픈 ', h('b', null, `${mdLabel(next.opens)} · D-${dayDiff(today, next.opens)}`), ` — ${g.soon.filter(c => c.opens === next.opens).map(c => c.title).join(', ')}`) : null));

    const sec = (ic, title, hint, list, opts = {}) => {
      if (!list.length) return;
      v.append(this.groupTitle(ic, title, hint));
      if (opts.byOpen) {
        // 오픈일별로 묶어서 달력처럼
        const days = [...new Set(list.map(c => c.opens))];
        for (const d of days) {
          const n = dayDiff(today, d);
          v.append(h('div', { class: 'card bk-day' },
            h('div', { class: 'bk-day-head' }, h('b', null, `${mdLabel(d)} 오픈`), h('span', { class: `pill ${n <= 3 ? 'hot' : 'soon'}` }, n === 0 ? '오늘!' : `D-${n}`)),
            list.filter(c => c.opens === d).map(c => this.bookRow(c, today))));
        }
      } else {
        v.append(h('div', { class: 'card bk-list' }, list.map(c => this.bookRow(c, today))));
      }
    };
    if (!this.store.canEdit) v.append(h('div', { class: 'card note-box' }, '체크 표시는 편집 권한(토큰)이 있어야 같이 저장된다.'));
    sec('flame', '지금 예약하기', '이미 열렸거나 열리는 날이 정해지지 않은 것', g.now);
    sec('hourglass', '오픈 예정', '이 날짜에 예약·판매가 열린다', g.soon, { byOpen: true });
    sec('store', '현장에서 산다', '미리 예약 없음', g.site);
    sec('sparkle', '필요할 때만', '일정상 안 해도 되는 것', g.opt);
    sec('circleCheck', '완료', '', g.done);
    if (!items.length) v.append(h('div', { class: 'card empty' }, '예약 항목이 없습니다'));
    v.append(h('div', { class: 'list-end' }));
  }

  bookRow(c, today) {
    const NEED = { 필수: 'must', 권장: 'rec', 선택: 'opt', 현장: 'site', 확인: 'check' };
    let open = null;
    if (!c.done && !c.onsite && c.opens) {
      const n = dayDiff(today, c.opens);
      open = n > 0 ? h('span', { class: 'pill soon' }, `${mdLabel(c.opens)} 오픈`) : h('span', { class: 'pill open' }, n === 0 ? '오늘 오픈!' : '예약 가능');
    }
    const box = h('button', {
      class: `check-box ${c.done ? 'on' : ''}`, type: 'button', disabled: !this.store.canEdit,
      'aria-label': c.done ? '완료 취소' : '완료',
      onclick: () => this.store.commit({ type: 'check.update', id: c.id, patch: { done: !c.done, doneBy: this.store.me || '', doneAt: Date.now() } }),
    }, icon('check'));
    const ctx = this.richCtx();
    return h('div', { class: `bk-row ${c.done ? 'is-done' : ''}` },
      box,
      h('div', { class: 'bk-main' },
        h('div', { class: 'bk-title' }, c.title),
        h('div', { class: 'check-meta' },
          c.need ? h('span', { class: `pill need-${NEED[c.need] || 'check'}` }, c.need) : null,
          c.date ? h('span', { class: 'pill' }, icon('calendar'), `${mdLabel(c.date)} 방문`) : null,
          c.for ? h('span', { class: 'pill who' }, icon('user'), c.for) : null,
          open,
          c.done && c.doneBy ? h('span', { class: 'pill muted' }, `${c.doneBy} 완료`) : null),
        c.where ? h('div', { class: 'bk-line' }, h('span', { class: 'bk-k' }, '어디서'), h('span', null, inline(c.where, ctx))) : null,
        c.cost ? h('div', { class: 'bk-line' }, h('span', { class: 'bk-k' }, '비용'), h('span', null, c.cost)) : null,
        c.note ? h('details', { class: 'bk-note' }, h('summary', null, '자세히'), h('div', null, this.rich(c.note))) : null,
        c.link ? h('a', { class: 'chip', href: c.link, target: '_blank', rel: 'noopener' }, icon('link'), '링크 열기') : null),
      this.editing ? h('button', { class: 'btn sm', type: 'button', 'aria-label': '수정', title: '수정', onclick: () => E.editCheck(this, c) }, icon('pencil')) : null);
  }

  // ── 준비 체크리스트 ───────────────────────────────────
  renderCheck() {
    const v = this.el.otherView;
    clear(v);
    const today = chinaToday();
    const people = (this.data.trip && this.data.trip.people) || [];
    if (this.checkWho == null) this.checkWho = this.store.me || '전체';
    const who = this.checkWho;
    v.append(h('div', { class: 'seg check-who' }, ['전체', ...people].map(p => h('button', {
      class: `seg-btn ${who === p ? 'on' : ''}`,
      type: 'button',
      onclick: () => { this.checkWho = p; this.render(); },
    }, p === '전체' ? '전체' : `${p}${p === this.store.me ? ' (나)' : ''}`))));
    // 담당이 나 / 둘 다 / 미정 인 것만
    const mine = c => who === '전체' || !c.who || c.who === '둘 다' || c.who === who;
    const items = (this.data.checklist || []).filter(c => !isBook(c)).filter(mine);
    const groups = { now: [], soon: [], onsite: [], done: [] };
    for (const c of items) {
      if (c.done) groups.done.push(c);
      else if (c.onsite) groups.onsite.push(c);
      else if (c.opens && c.opens > today) groups.soon.push(c);
      else groups.now.push(c);
    }
    const byDate = (a, b) => String(a.opens || a.date || '9').localeCompare(String(b.opens || b.date || '9'));
    groups.now.sort(byDate);
    groups.soon.sort(byDate);
    groups.onsite.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const sec = (ic, title, list, hint) => {
      if (!list.length) return;
      v.append(this.groupTitle(ic, title, hint));
      v.append(h('div', { class: 'card check-list' }, list.map(c => this.checkRow(c, today))));
    };
    if (!this.store.canEdit) v.append(h('div', { class: 'card note-box' }, '체크 표시는 편집 권한(토큰)이 있어야 같이 저장된다.'));
    sec('flame', '지금 할 것', groups.now, '예약이 열렸거나 날짜가 정해지지 않은 것');
    sec('hourglass', '예약 오픈 예정', groups.soon);
    sec('store', '현장 구매·무료', groups.onsite);
    sec('circleCheck', '완료', groups.done);
    if (!items.length) v.append(h('div', { class: 'card empty' }, '항목이 없습니다'));
    if (this.editing) v.append(h('button', { class: 'btn add-btn', type: 'button', onclick: () => E.editCheck(this, null) }, icon('plus'), '항목 추가'));
    v.append(h('div', { class: 'list-end' }));
  }

  // 정보 → 마운자로: 진행 상황 + 단계별 할 일
  mjTasks(v) {
    const items = mjItems(this.data).slice().sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')));
    if (!items.length) return;
    const today = chinaToday();
    const done = items.filter(c => c.done).length;
    const next = items.find(c => !c.done);
    const nd = next && next.date ? dayDiff(today, next.date) : null;
    v.append(h('div', { class: 'card mj-head' },
      h('div', { class: 'mj-head-top' },
        h('b', null, '💉 마운자로 진행 상황'),
        h('span', { class: 'muted' }, `${done}/${items.length} 완료`)),
      h('div', { class: 'progress' }, h('div', { class: 'bar' }, h('i', { style: { width: `${Math.round(done / items.length * 100)}%` } }))),
      next ? h('div', { class: 'mj-next' }, '다음: ', h('b', null, next.title.replace(/^마운자로[:·]?\s*/, '')),
        next.date ? ` · ${mdLabel(next.date)}${nd > 0 ? ` (D-${nd})` : nd === 0 ? ' (오늘)' : ' (지남)'}` : '',
        next.who ? ` · ${next.who}` : '') : h('div', { class: 'mj-next' }, '모두 끝! 🎉')));
    v.append(h('div', { class: 'card check-list' }, items.map(c => this.checkRow(c, today))));
  }

  checkRow(c, today) {
    let status = null;
    if (!c.done && !c.onsite && c.opens) {
      const n = dayDiff(today, c.opens);
      if (n > 0) status = h('span', { class: 'pill soon' }, `D-${n} 오픈 (${mdLabel(c.opens)})`);
      else if (n === 0) status = h('span', { class: 'pill hot' }, '오늘 오픈!');
      else status = h('span', { class: 'pill open' }, `${mdLabel(c.opens)}부터 예약 가능`);
    }
    const box = h('button', {
      class: `check-box ${c.done ? 'on' : ''}`,
      type: 'button',
      disabled: !this.store.canEdit,
      'aria-label': c.done ? '완료 취소' : '완료',
      onclick: () => this.store.commit({ type: 'check.update', id: c.id, patch: { done: !c.done, doneBy: this.store.me || '', doneAt: Date.now() } }),
    }, icon('check'));
    return h('div', { class: `check-row ${c.done ? 'is-done' : ''}` },
      box,
      h('div', { class: 'check-main', onclick: this.editing ? () => E.editCheck(this, c) : null },
        h('div', { class: 'check-title' }, c.title),
        h('div', { class: 'check-meta' },
          c.who ? h('span', { class: 'pill who' }, c.who) : null,
          c.date ? h('span', { class: 'pill' }, icon('calendar'), mdLabel(c.date)) : null,
          c.onsite ? h('span', { class: 'pill' }, '현장') : null,
          status,
          c.done && c.doneBy ? h('span', { class: 'pill muted' }, `${c.doneBy} 완료`) : null),
        c.note ? h('div', { class: 'check-note' }, this.rich(c.note)) : null,
        c.link ? h('a', { class: 'chip', href: c.link, target: '_blank', rel: 'noopener', onclick: e => e.stopPropagation() }, icon('link'), '링크 열기') : null),
      this.editing ? h('button', { class: 'btn sm', type: 'button', 'aria-label': '수정', title: '수정', onclick: () => E.editCheck(this, c) }, icon('pencil')) : null);
  }

  // ── 설정 ──────────────────────────────────────────────
  openSettings() {
    const sheet = openSheet({ title: '설정', body: h('div') });
    const rebuild = () => clear(sheet.body).append(this.settingsBody(sheet, rebuild));
    rebuild();
  }

  settingsBody(sheet, rebuild) {
    const s = this.store;
    const seg = (key, opts) => h('div', { class: 'seg' }, opts.map(([val, label]) => h('button', {
      class: `seg-btn ${s.prefs[key] === val ? 'on' : ''}`,
      type: 'button',
      onclick: () => { s.setPref(key, val); rebuild(); },
    }, label)));
    const people = (this.data && this.data.trip && this.data.trip.people) || ['나', '친구'];
    const rateIn = h('input', { type: 'number', inputmode: 'numeric', value: String(s.rate), class: 'inp short' });
    const tileInfo = h('span', { class: 'muted' }, '');
    const storeLine = h('p', { class: 'muted' }, '확인 중…');
    s.storageInfo().then(i => {
      const mb = i.usage != null ? ` · 사용 ${(i.usage / 1048576).toFixed(1)}MB` : '';
      const keep = i.persisted === true ? '✅ 영구 보관 (브라우저가 지우지 않음)' : '⚠️ 일반 보관 (공간 부족하면 브라우저가 지울 수 있음 → 홈 화면에 추가하면 보통 영구 보관됨)';
      const m = this.data && this.data.meta;
      storeLine.textContent = `${keep}${mb}${m ? ` · 일정 버전 ${m.rev || 0}` : ''}`;
    }).catch(() => { storeLine.textContent = ''; });
    countCachedTiles().then(n => { tileInfo.textContent = `지금 저장된 지도 조각: ${n}장`; }).catch(() => {});
    const syncLine = s.status === 'auth'
      ? 'GitHub 토큰이 만료됐거나 권한이 없습니다. PC에서 토큰을 다시 설정해야 합니다.'
      : `${(SYNC_TEXT[s.status] || SYNC_TEXT.idle)[1]} · 마지막 동기화 ${s.lastSync ? timeAgo(s.lastSync) : '없음'}${s.pending.length ? ` · 저장 대기 ${s.pending.length}건` : ''}`;
    const meta = this.data && this.data.meta;
    const body = h('div', { class: 'settings' },
      h('label', { class: 'set-label' }, '사용자 선택'),
      h('div', { class: 'seg' }, people.map(p => h('button', {
        class: `seg-btn ${s.me === p ? 'on' : ''}`, type: 'button', onclick: () => { s.setMe(p); rebuild(); },
      }, p))),
      h('p', { class: 'muted' }, '수정 이력에 사용자 이름이 기록됩니다. 개인 일정이 있는 날짜에는 해당 사용자의 일정이 우선 표시됩니다.'),

      s.canEdit ? h('label', { class: 'set-label' }, '편집 모드') : null,
      s.canEdit ? h('button', {
        class: `btn edit-mode-btn ${s.prefs.edit ? 'on' : 'tonal'}`,
        type: 'button',
        'aria-pressed': s.prefs.edit ? 'true' : 'false',
        onclick: () => {
          s.setPref('edit', !s.prefs.edit);
          rebuild();
          toast(s.prefs.edit ? '편집 모드를 켰습니다. 각 항목의 수정 도구를 사용할 수 있습니다.' : '편집 모드를 껐습니다.');
        },
      }, icon('pencil'), s.prefs.edit ? '편집 모드 끄기' : '편집 모드 켜기') : null,
      s.canEdit ? h('p', { class: 'muted' }, '편집 모드를 켜면 일정·할 일·정보 항목에 수정 도구가 표시됩니다. 변경 사항은 동기화가 가능할 때 공동 일정에 반영됩니다.') : null,

      MAP.id === 'amap' ? h('label', { class: 'set-label' }, '고덕 길찾기 여는 방식') : null,
      MAP.id === 'amap' ? seg('linkMode', [['app', '고덕 앱 바로 열기'], ['web', '웹페이지로 열기']]) : null,
      MAP.id === 'amap' ? h('p', { class: 'muted' }, '안드로이드에서는 고덕 앱이 실행됩니다. 아이폰과 PC에서는 웹 지도가 열립니다. 앱이 설치된 경우 앱으로 전환될 수 있습니다. 앱이 열리지 않으면 "웹페이지로 열기"를 선택하십시오.') : null,

      h('label', { class: 'set-label' }, '내 위치'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => { sheet.close(); setTimeout(() => this.openLocationHelp(), 120); } }, icon('locate'), '위치 권한 켜는 법'),

      h('label', { class: 'set-label' }, '지도 글자'),
      seg('lang', [['zh', '중문'], ['en', '영문']]),

      h('label', { class: 'set-label' }, '환율 (1위안 = ?원)'),
      h('div', { class: 'row' }, rateIn, h('button', { class: 'btn sm', type: 'button', onclick: () => { const n = parseFloat(rateIn.value); if (n > 0) { s.setPref('rate', n); toast('환율을 저장했습니다'); } } }, '저장')),

      h('label', { class: 'set-label' }, '일정 업데이트 방식'),
      seg('sync', [['auto', '자동 (30초마다)'], ['manual', '직접 업데이트']]),
      h('p', { class: 'muted' }, '직접 업데이트를 선택하면 상단의 업데이트 버튼을 눌러 최신 일정을 받아야 합니다. 수정한 내용은 인터넷에 연결되면 자동으로 업로드됩니다.'),

      h('label', { class: 'set-label' }, '동기화'),
      h('p', null, syncLine),
      meta && meta.updatedAt ? h('p', { class: 'muted' }, `일정 최종 수정: ${new Date(meta.updatedAt).toLocaleString('ko-KR')} (${meta.updatedBy || '?'}) · 버전 ${meta.rev || 0}`) : null,
      s.error && s.status !== 'ok' ? h('p', { class: 'muted small' }, String(s.error.message || s.error)) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => { s.refresh({ force: true }); toast('새로 불러오는 중…'); } }, icon('refresh'), '지금 동기화'),
        s.pending.length ? h('button', {
          class: 'btn sm danger', type: 'button',
          onclick: async () => { if (await confirmSheet(`아직 저장 못 한 수정 ${s.pending.length}건을 버릴까요?`, { ok: '버리기', danger: true })) { s.discardPending(); toast('버렸습니다'); } },
        }, '대기 중 수정 버리기') : null),
      !s.canEdit ? h('p', { class: 'muted' }, '이 앱에는 편집 토큰이 없어서 보기만 가능합니다.') : null,

      h('label', { class: 'set-label' }, '기기에 저장된 일정'),
      storeLine,
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => { if (s.exportBackup()) toast('백업 파일을 내려받았습니다 (다운로드 폴더)'); } }, icon('save'), '일정 백업 파일 받기')),
      h('p', { class: 'muted small' }, '일정은 기기의 브라우저 저장소에 보관되므로 오프라인에서도 확인할 수 있습니다. 백업 파일은 비밀번호 없이 열리므로 공유하지 마십시오.'),

      h('label', { class: 'set-label' }, '오프라인 지도'),
      h('p', { class: 'muted' }, 'Wi-Fi 환경에서 지도를 미리 저장하면 오프라인에서도 장소 주변 지도를 확인할 수 있습니다. 저장 용량은 수십 MB입니다.'),
      h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { sheet.close(); this.prefetchMap(); } }, icon('download'), '지도 미리 저장'), tileInfo),

      h('label', { class: 'set-label' }, '앱 업데이트'),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => { sheet.close(); checkAppUpdate(); } }, icon('refresh'), '업데이트 확인'),
        h('span', { class: 'muted' }, `지금 버전 ${(s.cfg && s.cfg.build) || '-'}`)),
      h('p', { class: 'muted small' }, '앱을 열거나 다시 확인할 때 새 버전을 자동으로 확인합니다. 업데이트가 있으면 화면 아래에 안내가 표시됩니다. 일정을 최신 상태로 유지하려면 별도의 일정 동기화가 필요합니다.'),

      h('label', { class: 'set-label' }, '잠금'),
      h('button', {
        class: 'btn sm danger', type: 'button',
        onclick: async () => {
          if (await confirmSheet('이 기기에서 잠글까요? 다시 열 때 여행 비밀번호가 필요합니다.', { ok: '잠그기', danger: true })) {
            await s.lock();
            location.reload();
          }
        },
      }, icon('lock'), '이 기기 잠그기'),
    );
    return body;
  }

  async prefetchMap() {
    if (!this.data) return;
    if (!('caches' in window)) {
      toast('이 브라우저는 지도 저장을 지원하지 않습니다');
      return;
    }
    const list = tilesForTrip(this.data, this.store.prefs.lang);
    const ok = await confirmSheet(`지도 조각 ${list.length}장 (약 ${Math.round(list.length * 22 / 1024)}MB)을 저장합니다. 와이파이에서 할 것.`, { ok: '저장 시작' });
    if (!ok) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const ctrl = new AbortController();
    const bar = h('i', { style: { width: '0%' } });
    const label = h('p', null, '준비 중…');
    const sheet = openSheet({
      title: '지도 저장 중',
      body: h('div', null, h('div', { class: 'progress' }, h('div', { class: 'bar' }, bar)), label),
      actions: [h('button', { class: 'btn', type: 'button', onclick: () => { ctrl.abort(); sheet.close(); } }, '중단')],
      onClose: () => ctrl.abort(),
    });
    const r = await prefetchTiles(list, (d, total, failed) => {
      bar.style.width = `${Math.round(d / total * 100)}%`;
      label.textContent = `${d} / ${total}${failed ? ` (실패 ${failed})` : ''}`;
    }, ctrl.signal);
    if (!ctrl.signal.aborted) {
      sheet.close();
      toast(r.failed ? `저장 완료 (실패 ${r.failed}장)` : '지도 저장 완료!', { ms: 4000 });
    }
  }

  askName() {
    const people = (this.data && this.data.trip && this.data.trip.people) || ['나', '친구'];
    const sheet = openSheet({
      title: '누구세요?',
      body: h('div', null,
        h('p', null, '수정 기록에 이름이 남습니다. 나중에 설정에서 바꿀 수 있습니다.'),
        h('div', { class: 'seg big' }, people.map(p => h('button', {
          class: 'seg-btn', type: 'button', onclick: () => { this.store.setMe(p); sheet.close(); },
        }, p)))),
    });
  }
}
