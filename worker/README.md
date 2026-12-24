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
- 방문: 같은 IP의 30분 안 재접속은 1회. 한국시간, 주는 월~일.
- IP 기록 90일 보관, 일별 합계는 계속 보관.
- 비밀번호 5회 실패 시 15분 잠금(IP별), 로그인 1시간 유지.
- '제외'는 방문 통계에서 빠집니다. 메뉴별 이용 비율에는 제외 전에 쌓인 수치가 남습니다.
- 수치는 참고용입니다. 전송 주소를 아는 사람이 조작할 수 있고, IP로 개인을 식별할 수 없습니다.
