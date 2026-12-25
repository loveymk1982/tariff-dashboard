# 글로벌 법인 관세 대시보드 (tariff-dashboard)

> ⛔ **AI·작업자는 시작 전에 [AGENTS.md](AGENTS.md)의 "1순위" 절을 반드시 읽으십시오.**

한국(`NNK`), 멕시코(`NNM`), 인도(`NNI`), 폴란드/EU(`NNP`), 중국(`NNC`) 5개 생산법인과 미국(`US`) 수입 거점 간 관세 정보를 한눈에 조회하고, 클릭 시 FTA·과세표준·원산지 결정기준·세부 HS코드별 관세 정보를 상세 팝업으로 확인하는 **모바일 가로 최적화 대시보드**입니다.

`macro-dashboard`와 동일한 **Zero-Build 정적 HTML + GitHub Actions 자동갱신** 구조로 운영합니다.

## 주요 기능
1. **글로벌 관세 지도 (`🗺️ 관세 지도`)**
   - 고정 비율 SVG(`1280×655`)로 아이폰·갤럭시 가로 화면 및 PC 어디서나 비율이 깨지지 않음
   - 세로 모드로 열어도 원터치 **`↻ 가로 전체화면 보기`** 버튼 제공
   - 각 수입국(미국·폴란드·중국·멕시코·인도·한국) 및 수출국 관세 칩 클릭 시 **상세 팝업 모달** 오픈
2. **상세 관세 팝업 (2단 가로 최적화)**
   - 실효 적용관세, 기본세율(MFN), 추가관세(미국 Sec.232/301, 한미·EU 합의 상한), 과세표준(`CIF` / `FOB`), 인도 IGST 환급 제외 산식, EU CBAM 안내
   - **FTA 체결현황 및 원산지 결정기준** (`BD50`, `CTH or MC50`, `NC75` 등), 기타세율(`APTA`, `PROSEC/IMMEX`)
   - **세부 HS코드별 관세 탭** (`8708.94` 대표 품목 + `8302.30 Mounting Bracket` 등 확장 가능)
3. **법인간 매트릭스 (`📊 매트릭스`)**: 6×5 교차표 한눈에 보기 (셀 클릭 시 상세 팝업)
4. **관세 시뮬레이터 (`🧮 시뮬레이터`)**: 실시간 ECB 환율 연동 예상 관세액 및 대안 시나리오(USMCA 미충족, APTA 적용, 인도 IGST 포함 등) 비교
5. **통상·API 브리핑 (`📰 통상·API`)**: 최신 자동차 부품 관세·FTA 뉴스 자동 수집 + 공식 관세 API 대조

## 파일 구성
| 파일 | 역할 | 수정 시점 |
|---|---|---|
| `index.html` | 가로형 반응형 대시보드 UI (지도·팝업·매트릭스·시뮬레이터) | 화면 개선 시 |
| `config.json` | **사내 실제 관세 기준** (세번·적용관세·FTA·원산지기준·세부 HS코드) | 관세·품목 변경 시 수동 수정 |
| `data.json` | `collect.py`가 API·뉴스·환율과 `config.json`을 병합한 결과 | 자동 갱신 |
| `scripts/collect.py` | Python 3.12 표준 라이브러리 전용 수집 스크립트 | API 출처 변경 시 |
| `.github/workflows/update.yml` | 주 2회(월·목 KST 07:30) 자동 실행 + 수동 `Run workflow` | 거의 없음 |

## 연동 API 및 GitHub Secrets 설정
- **키 없이 자동 연동**:
  - **Frankfurter (ECB) 환율 API**: USD/KRW/MXN/CNY/INR/EUR 최신 환율
  - **미국 USITC HTS REST API**: `8708.94` 등 미국 공식 MFN·FTA 세율 대조
  - **언론사 직통 RSS** (연합뉴스·한국경제·조선비즈 등): 자동차 부품·관세·CBAM·FTA 최신 뉴스
- **선택형 Secrets** (`Settings → Secrets and variables → Actions`에 추가 시 자동 활성화):
  - `GEMINI_API_KEY`: `macro-dashboard`와 동일한 키 재사용 가능 (통상 뉴스 AI 3줄 브리핑 요약)
  - `WTO_API_KEY`: WTO Timeseries API 6개국 MFN 참고 조회
  - `UNIPASS_API_KEY`: 관세청 UNI-PASS 수입 과세환율 연동

## GitHub Pages 배포 방법 (`macro-dashboard`와 동일)
1. GitHub에 새 Public 저장소 생성 (예: `loveymk1982/tariff-dashboard`)
2. 이 폴더의 모든 파일 업로드(또는 `git push`)
3. 저장소 `Settings → Pages` → Source를 **Deploy from a branch** (`main` / `/ (root)`)로 설정
4. `Settings → Actions → General` → Workflow permissions를 **Read and write permissions**로 설정
5. `Actions` 탭 → `update-tariff-data` → **Run workflow** 1회 실행 후 `https://loveymk1982.github.io/tariff-dashboard/` 접속 확인

## 관세·품목 데이터 수정 방법
- `config.json`에서 해당 수입국(`importers.MX`, `importers.US` 등) 또는 세부 품목(`products`)을 GitHub 웹 편집기로 수정 후 Commit 하면 **1~2분 내 대시보드에 즉시 반영**됩니다 (`index.html`이 `config.json` 변경값을 최우선으로 병합합니다).
