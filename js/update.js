// 앱 업데이트: 서비스워커가 새 버전(sw.js 의 VERSION)을 받으면 알려 주고, 누르면 바로 적용
// 웹(크롬/사파리)과 APK(크롬 위에서 돌아감) 모두 같은 방식
import { toast } from './sheets.js';

let reg = null;
let lastCheck = 0;
const RECHECK_MS = 5 * 60 * 1000; // 앱으로 돌아올 때 최소 간격

function apply(w) {
  // 새 서비스워커로 교체 → controllerchange 에서 새로고침
  w.postMessage('skipWaiting');
  // 혹시 교체 신호가 안 오면 그냥 새로고침
  setTimeout(() => location.reload(), 3000);
}

function offer(w) {
  toast('새 버전이 있습니다', { action: { label: '지금 업데이트', fn: () => apply(w) }, ms: 0 });
}

// 설치가 끝날 때까지 기다림 (installed 면 대기 중인 워커 돌려줌)
function waitInstalled(w) {
  return new Promise(res => {
    if (w.state === 'installed') return res(w);
    const on = () => {
      if (w.state === 'installed') { w.removeEventListener('statechange', on); res(w); }
      else if (w.state === 'redundant') { w.removeEventListener('statechange', on); res(null); }
    };
    w.addEventListener('statechange', on);
  });
}

export function registerSW({ disabled = false } = {}) {
  if (!('serviceWorker' in navigator)) return;
  if (disabled) {
    navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
    return;
  }
  navigator.serviceWorker.register('sw.js').then(r => {
    reg = r;
    lastCheck = Date.now();
    if (r.waiting && navigator.serviceWorker.controller) offer(r.waiting);
    r.addEventListener('updatefound', () => {
      const w = r.installing;
      if (!w) return;
      waitInstalled(w).then(x => { if (x && navigator.serviceWorker.controller) offer(x); });
    });
    // 켜 둔 채로 있을 때: 1시간마다 / 앱으로 돌아오거나 인터넷이 다시 될 때: 5분 넘었으면
    setInterval(() => background(), 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') background(RECHECK_MS); });
    window.addEventListener('online', () => background(RECHECK_MS));
  }).catch(e => console.warn('SW', e));
  // 처음 설치될 때는 새로고침하지 않음 (비밀번호 입력 중에 지워지지 않게) — 업데이트일 때만
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
}

function background(minGap = 0) {
  if (!reg || navigator.onLine === false) return;
  if (Date.now() - lastCheck < minGap) return;
  lastCheck = Date.now();
  reg.update().catch(() => {});
}

// 설정의 [업데이트 확인]: 새 버전 있으면 바로 적용, 없으면 알려 줌
export async function checkNow() {
  if (navigator.onLine === false) { toast('오프라인 상태입니다. 인터넷 연결 후 다시 시도하십시오.'); return; }
  if (!reg) { location.reload(); return; } // 서비스워커 없음: 새로고침이 곧 최신
  toast('새 버전 확인 중…', { ms: 0 });
  try {
    lastCheck = Date.now();
    await reg.update();
  } catch {
    toast('확인에 실패했습니다. 인터넷 연결을 확인하십시오.');
    return;
  }
  const w = reg.waiting || (reg.installing && await waitInstalled(reg.installing));
  if (w) {
    toast('새 버전으로 바꾸는 중…', { ms: 0 });
    apply(w);
  } else {
    toast('최신 버전입니다');
  }
}
