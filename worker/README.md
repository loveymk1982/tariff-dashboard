# 접속 통계 서버 (Cloudflare Workers + D1)

대시보드는 GitHub Pages에 그대로 두고, 접속 기록과 관리자 로그인만 이 서버가 맡습니다.

## 설정
1. D1 데이터베이스 만들기 (이름 `tariff-stats`). 표는 첫 요청 때 자동으로 만들어집니다.
2. Worker 만들기 (이름 `tariff-stats`, Hello World) → Edit code → `worker.js` 전체 붙여넣기 → Deploy.
3. Worker의 Bindings에서 D1 추가: 변수 이름 `DB`.
4. Settings → Variables and Secrets: Type `Secret`, 이름 `ADMIN_PASSWORD`, 12자 이상. 저장소·채팅에 적지 않습니다.
5. `https://tariff-stats.<계정>.workers.dev` 주소를 `index.html`의 `window.ADMIN_API`에 넣습니다.

`ADMIN_API`가 비어 있으면 화면에 잠금 버튼과 수집 안내가 나타나지 않고, 아무것도 전송되지 않습니다.

## 동작 기준
- 방문: 같은 IP의 10분 안 재접속은 1회. 한국시간, 주는 월~일.
- 유입 경로: 안내 링크 끝에 `?from=kakao` 또는 `?from=mail`을 붙입니다. 그 밖의 값과 꼬리표 없는 방문은 "직접·알 수 없음". 방문이 시작될 때의 값만 저장합니다.
- 머문 시간: 방문의 첫 기록부터 마지막 메뉴 클릭(또는 새로고침)까지. 마지막 화면을 읽은 시간은 포함되지 않습니다.
- IP 기록 1년 보관. 일별 합계와 월별 요약(방문 수·방문자 IP 수)은 IP 없이 계속 보관.
- 사내 보관: 매월 첫 주에 CSV(지난달 횟수·월별 요약 포함)를 내려받고, 1년이 지난 파일은 삭제.
- `worker.js`를 고치면 Cloudflare에 다시 붙여넣고 Deploy해야 반영됩니다. D1과 비밀값은 그대로입니다.
- 비밀번호 5회 실패 시 15분 잠금(IP별), 로그인 12시간 유지(탭·브라우저를 닫으면 다시 로그인).
- '제외'는 방문 통계에서 빠집니다. 메뉴별 이용 비율에는 제외 전에 쌓인 수치가 남습니다.
- 수치는 참고용입니다. 전송 주소를 아는 사람이 조작할 수 있고, IP로 개인을 식별할 수 없습니다.
