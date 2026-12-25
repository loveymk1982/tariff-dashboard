/* 지도 탭 다국어(KO·EN·中文). 키는 화면의 한국어 문구이며, 번역이 없으면 한국어가 그대로 보입니다.
   통상·API 화면과 관리자 화면은 번역하지 않습니다. 약어 용어집: RVC=역내산율, MFN=기본세율 */
(function(){
const DICT = {
  // 상단 메뉴
  "글로벌 법인 관세 대시보드": ["Tariff Dashboard", "全球法人关税看板"],
  "관세 지도": ["Map", "关税地图"], "매트릭스": ["Matrix", "矩阵"], "시뮬레이터": ["Simulator", "模拟器"],
  "통상·API": ["Trade·API", "贸易·API"], "✕ 세로": ["✕ Portrait", "✕ 竖屏"],
  "가로 화면에 최적화된 임원 보고용 대시보드입니다": ["Executive dashboard, best viewed in landscape", "高管汇报看板，建议横屏查看"],
  "매트릭스, 시뮬레이터는 세로 화면 최적화": ["Matrix and Simulator work best in portrait", "矩阵与模拟器建议竖屏使用"],
  "↻ 가로 전체화면": ["↻ Landscape", "↻ 横屏全屏"],
  // 지도 상단 줄
  "✓ 역내산율(원산지 기준) 충족 전제": ["✓ Assumes origin (RVC) met", "✓ 以满足原产地(RVC)为前提"],
  "HS 8708.94 (스티어링 컬럼) · 인도·CBAM '26.12.22 / 그 외 '26.07 기준 · 거점/관세율 클릭 시 상세 팝업":
    ["HS 8708.94 (steering column) · India/CBAM as of '26.12.22, others '26.07 · Click a site or rate for details",
     "HS 8708.94（转向管柱）· 印度/CBAM 截至'26.12.22，其他'26.07 · 点击据点或税率查看详情"],
  "0% 특혜": ["0% Pref.", "0% 优惠"], "조건부": ["Conditional", "有条件"],
  // 국가
  "한국": ["Korea", "韩国"], "미국": ["USA", "美国"], "멕시코": ["Mexico", "墨西哥"], "폴란드": ["Poland", "波兰"], "인도": ["India", "印度"], "중국": ["China", "中国"],
  // 지도 상자
  "미국 수입  ·  U.S": ["US Imports  ·  U.S", "美国进口  ·  U.S"], "FOB 과세 · Sec.232/301": ["FOB · Sec.232/301", "FOB计税 · Sec.232/301"],
  "미국 관세 세부 구성": ["US Duty Breakdown", "美国关税构成"], "행 클릭 상세": ["Click a row", "点击行查看"],
  "MFN 포함 총액상한 (한미)": ["All-in cap incl. MFN (KR)", "含MFN总额上限(韩美)"],
  "충족 0% / 미충족 2.5+232": ["Met 0% / Not 2.5+232", "达标0% / 未达标2.5+232"],
  "총 15% 정액 (미-EU)": ["Flat 15% total (US-EU)", "合计固定15%(美欧)"],
  "폴란드 · EU 수입  ·  NNP": ["Poland · EU Imports  ·  NNP", "波兰·欧盟进口  ·  NNP"], "CIF · 인도-EU FTA 시 0%": ["CIF · 0% under IN-EU FTA", "CIF · 印欧FTA下0%"],
  "상세 ›": ["More ›", "详情 ›"],
  "중국 수입  ·  NNC": ["China Imports  ·  NNC", "中国进口  ·  NNC"], "CIF · MFN 6% (FTA 제외)": ["CIF · MFN 6% (excl. FTA)", "CIF · MFN 6%(不含FTA)"],
  "멕시코 수입  ·  NNM": ["Mexico Imports  ·  NNM", "墨西哥进口  ·  NNM"],
  "인도 수입  ·  NNI": ["India Imports  ·  NNI", "印度进口  ·  NNI"], "CIF · 실효 16.5% · '26.12.22": ["CIF · Effective 16.5% · '26.12.22", "CIF · 实际16.5% · '26.12.22"],
  "BCD(기본) 15% + SWS(사회보장) 1.5% = 실효 16.5%": ["BCD (basic) 15% + SWS 1.5% = 16.5% effective", "基本关税15% + 社会福利附加1.5% = 实际16.5%"],
  "IGST(18%, 2025.09 개편) 20.97% 별도 (총 37.47%, 환급대상)": ["Plus IGST 20.97% (18%, rev. 2025.09); total 37.47%, creditable", "另计IGST 20.97%(18%,2025.09改革)，合计37.47%，可抵扣"],
  "인도 세번 8708 94 00 · CEPA/APTA 제외(확인 필요)": ["India tariff line 8708 94 00 · Excl. CEPA/APTA (to verify)", "印度税号 8708 94 00 · 未含CEPA/APTA(待确认)"],
  "타결·미발효": ["Agreed, pending", "已达成未生效"], "서명·미발효": ["Signed, pending", "已签署未生效"],
  "미-인도 잠정 BTA 타결(2026.12.15 실질타결 발표 · 미발효, 최종 양허표 확인 필요)":
    ["US-India interim BTA agreed (announced 2026.12.15; not in force; final schedule to be verified)", "美印临时BTA已达成（2026.12.15宣布实质达成；尚未生效，最终减让表待确认）"],
  "EU-인도 FTA 서명(2026.12.16 · 미발효, 발효 후 부품 단계 철폐 예정)":
    ["EU-India FTA signed (2026.12.16; not in force; parts tariffs to be phased out after entry into force)", "欧印FTA已签署（2026.12.16；尚未生效，生效后零部件关税将分阶段取消）"],
  "한국 수입  ·  NNK": ["Korea Imports  ·  NNK", "韩国进口  ·  NNK"], "CIF · 기본 8% · FTA 0% · 중 APTA 4%": ["CIF · Basic 8% · FTA 0% · CN APTA 4%", "CIF · 基本8% · FTA 0% · 中APTA 4%"],
  "클릭하여 원산지 상세": ["Click for origin info", "点击查看原产地"],
  "관세 시뮬레이션": ["Duty Simulation", "关税模拟"], "역내산 충족·미충족 비교": ["Origin met vs. not met", "原产地达标/未达标对比"],
  "실시간 환율 계산기 열기 ›": ["Open live FX calculator ›", "打开实时汇率计算器 ›"],
  // 확대 버튼·하단 안내
  "접속통계용 IP·시각·기기 수집, IP는 1년 뒤 삭제 (Cloudflare 저장)":
    ["Visit stats: IP, time, device collected; IPs deleted after 1 year (Cloudflare)", "访问统计收集IP·时间·设备，IP一年后删除（Cloudflare存储）"],
  "축소": ["Zoom out", "缩小"], "확대": ["Zoom in", "放大"], "초기화": ["Reset", "重置"],
};
const LANGS = ["ko", "en", "zh"], LABEL = {ko: "KO", en: "EN", zh: "中"};
let lang = "ko";
try{ const s = localStorage.getItem("lang"); if(LANGS.includes(s)) lang = s; }catch(_){}

window.T = s => { if(lang === "ko") return s; const e = DICT[String(s).trim()]; return e ? e[lang === "en" ? 0 : 1] : s; };

// HTML 글자: 원래 한국어를 기억해 두고 언어에 따라 바꿔 씁니다.
function swap(root){
  if(!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for(let n; (n = w.nextNode());){
    const ko = n.__ko ?? n.nodeValue, key = ko.trim();
    if(!DICT[key]) continue;
    n.__ko = ko; n.nodeValue = ko.replace(key, window.T(key));
  }
}
window.applyLang = () => {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
  ["header", ".portrait-banner", ".map-subbar", "#privacy-note"].forEach(s => swap(document.querySelector(s)));
  [["zm-out", "축소"], ["zm-in", "확대"], ["zm-reset", "초기화"]].forEach(([id, ko]) => { const b = document.getElementById(id); if(b) b.title = window.T(ko); });
  const btn = document.getElementById("lang-btn"); if(btn) btn.textContent = LABEL[lang];
  fitNotice();
};
function fitNotice(){
  const svg = document.querySelector("#privacy-note svg"); if(!svg) return;
  const w = Math.ceil(svg.querySelector("text").getComputedTextLength()) + 2;
  if(w > 2){ svg.setAttribute("viewBox", `0 0 ${w} 14`); svg.style.maxWidth = w + "px"; }
}

// 지도 글자: 정해진 폭을 넘을 때만 글자 크기를 줄입니다(가로로 찌그러뜨리지 않음).
function shrink(el, max){
  const len = el.getComputedTextLength();
  if(len > max && max > 0) el.setAttribute("font-size", (parseFloat(el.getAttribute("font-size")) * max / len).toFixed(2));
}
window.fitMapText = () => {
  const svg = document.getElementById("tariff-map");
  if(lang === "ko" || !svg || !svg.getClientRects().length) return;
  svg.querySelectorAll(".c-title").forEach(t => {
    const meta = t.nextElementSibling, room = +t.dataset.w - 24;
    if(meta.textContent.trim()){ shrink(meta, room * 0.55); shrink(t, room - meta.getComputedTextLength() - 8); }
    else shrink(t, room);
  });
  svg.querySelectorAll("[data-fit]").forEach(t => shrink(t, +t.dataset.fit));
};

window.initLang = onChange => {
  document.getElementById("lang-btn").addEventListener("click", () => {
    lang = LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length];
    try{ localStorage.setItem("lang", lang); }catch(_){}
    window.applyLang(); onChange();
  });
  window.applyLang();
};
})();
