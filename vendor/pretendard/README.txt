Pretendard Variable 1.3.9 (OFL-1.1, https://github.com/orioncactus/pretendard)
앱 용량을 줄이려고 글자를 골라 담은 파일:
  KS X 1001 한글 2350자 + 라틴 + 문장부호·화살표·기호 (한자 없음 — 중국어는 시스템 중국어 글꼴)
  표준 2350자에 없는 한글은 시스템 글꼴로 보임.
만든 방법: fonttools 로 subset (unicodes = 위 범위, flavor = woff2, layout features 전부 유지)
글꼴 파일을 바꾸면 sw.js 의 FONTS 이름 숫자를 올릴 것.
