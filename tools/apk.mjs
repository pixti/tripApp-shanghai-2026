#!/usr/bin/env node
// 안드로이드 APK 만들기 (TWA: 배포된 사이트를 크롬 엔진으로 띄우는 앱)
//   node tools/apk.mjs            → dist/shanghai-trip.apk
//
// - 화면·기능은 배포된 사이트 그대로라서, 앱을 고칠 때는 deploy.bat 만 하면 됨 (APK 다시 만들 필요 없음)
// - APK를 다시 만드는 건 앱 이름·아이콘·색을 바꿀 때뿐 (android/twa-manifest.json, android/app/build.gradle)
// - 필요한 것: JDK 17 + Android SDK  (기본 위치 %LOCALAPPDATA%\tripapp-android\{jdk17,sdk}, 환경변수 TRIP_ANDROID 로 바꿀 수 있음)
// - 서명 키: private/android.keystore (처음 실행 때 자동 생성, Git 제외)
//   ⚠ 이 키를 잃어버리면 같은 앱으로 업데이트 설치가 안 됨 (지우고 새로 깔아야 함). private/ 폴더를 따로 백업할 것
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, P, readJSON, writeJSON } from './lib.mjs';

const ANDROID = path.join(ROOT, 'android');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'shanghai-trip.apk');
const KEYSTORE = path.join(P.private, 'android.keystore');
const KEYINFO = path.join(P.private, 'android-key.json');
const BASE = process.env.TRIP_ANDROID || path.join(process.env.LOCALAPPDATA || '', 'tripapp-android');
const JDK = path.join(BASE, 'jdk17');
const SDK = path.join(BASE, 'sdk');
const WIN = process.platform === 'win32';

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  // .bat 은 cmd.exe 로 실행 (인자는 경로·키 비밀번호뿐이라 공백·특수문자 없음)
  if (WIN && /\.(bat|cmd)$/i.test(cmd)) [cmd, args] = ['cmd.exe', ['/d', '/c', cmd, ...args]];
  const r = spawnSync(cmd, args, { stdio: opts.quiet ? 'pipe' : 'inherit', encoding: 'utf8', ...opts });
  if (r.status !== 0) fail(`${path.basename(cmd)} 실패${r.stderr ? `\n${r.stderr}` : ''}`);
  return r.stdout || '';
}

const exe = (dir, name) => path.join(dir, WIN ? `${name}.exe` : name);
const java = exe(path.join(JDK, 'bin'), 'java');
const keytool = exe(path.join(JDK, 'bin'), 'keytool');
if (!fs.existsSync(java)) fail(`JDK 17이 없습니다: ${JDK}\n  https://adoptium.net 에서 JDK 17 zip을 받아 이 폴더에 풀어 주세요`);
const btRoot = path.join(SDK, 'build-tools');
const bt = fs.existsSync(btRoot) && fs.readdirSync(btRoot).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
if (!bt) fail(`Android SDK build-tools가 없습니다: ${SDK}\n  sdkmanager "platforms;android-36" "build-tools;36.0.0"`);
const BT = path.join(btRoot, bt);
const env = { ...process.env, JAVA_HOME: JDK, ANDROID_HOME: SDK, ANDROID_SDK_ROOT: SDK, PATH: `${path.join(JDK, 'bin')}${path.delimiter}${process.env.PATH}` };

// 1) 서명 키 (없으면 만듦)
let key = readJSON(KEYINFO, null);
if (!fs.existsSync(KEYSTORE)) {
  key = { alias: 'trip', pass: crypto.randomBytes(18).toString('base64url') };
  fs.mkdirSync(P.private, { recursive: true });
  run(keytool, ['-genkeypair', '-keystore', KEYSTORE, '-alias', key.alias, '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
    '-storepass', key.pass, '-keypass', key.pass, '-dname', 'CN=tripApp-shanghai-2026'], { env, quiet: true });
  writeJSON(KEYINFO, key);
  console.log(`✔ 서명 키 생성: ${path.relative(ROOT, KEYSTORE)}  (⚠ private/ 폴더를 백업해 두세요)`);
}
if (!key) fail(`${KEYINFO} 가 없습니다 (키 비밀번호)`);

// 2) 빌드
fs.writeFileSync(path.join(ANDROID, 'local.properties'), `sdk.dir=${SDK.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`);
console.log('… gradle 빌드 (처음엔 몇 분 걸림)');
run(path.join(ANDROID, WIN ? 'gradlew.bat' : 'gradlew'), ['assembleRelease', '--no-daemon', '-q'], { cwd: ANDROID, env });
const unsigned = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk');
if (!fs.existsSync(unsigned)) fail(`빌드 결과가 없습니다: ${unsigned}`);

// 3) 정렬 + 서명
fs.mkdirSync(DIST, { recursive: true });
const aligned = path.join(DIST, 'aligned.apk');
run(exe(BT, 'zipalign'), ['-f', '-p', '4', unsigned, aligned], { env, quiet: true });
run(path.join(BT, WIN ? 'apksigner.bat' : 'apksigner'), ['sign', '--ks', KEYSTORE, '--ks-key-alias', key.alias,
  '--ks-pass', `pass:${key.pass}`, '--key-pass', `pass:${key.pass}`, '--out', OUT, aligned], { env, quiet: true });
fs.rmSync(aligned, { force: true });
fs.rmSync(`${OUT}.idsig`, { force: true });

// 4) 주소창 없애기용 Digital Asset Links (https://pixti.github.io/.well-known/assetlinks.json 에 올릴 내용)
const certs = run(keytool, ['-list', '-v', '-keystore', KEYSTORE, '-alias', key.alias, '-storepass', key.pass], { env, quiet: true });
const sha = (certs.match(/SHA256:\s*([0-9A-F:]+)/) || [])[1];
if (!sha) fail('서명 키 지문(SHA-256)을 읽지 못했습니다');
const twa = readJSON(path.join(ANDROID, 'twa-manifest.json'));
const links = [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: twa.packageId, sha256_cert_fingerprints: [sha] } }];
writeJSON(path.join(DIST, 'assetlinks.json'), links);

const mb = (fs.statSync(OUT).size / 1048576).toFixed(1);
console.log(`\n✔ ${path.relative(ROOT, OUT)} (${mb}MB, ${twa.packageId} v${twa.appVersionName})`);
console.log(`  서명 지문 SHA-256: ${sha}`);
console.log(`  주소창 없애기: dist/assetlinks.json 을 https://${twa.host}/.well-known/assetlinks.json 으로 올리기`);
