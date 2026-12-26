/* 관리자 페이지 · 접속 기록. 서버 주소(ADMIN_API)가 비어 있으면 아무 것도 보이거나 전송되지 않습니다. */
(function(){
  // Cloudflare Worker 주소 (예: https://tariff-stats.계정.workers.dev). 연결할 때 채웁니다.
  const API = (window.ADMIN_API || "").replace(/\/$/, "");
  const btn = document.getElementById("admin-btn");
  const view = document.getElementById("view-admin");
  if(!API || !btn || !view) return;

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const $ = id => document.getElementById(id);
  const DAY = 86400e3, KST = 9 * 3600e3;
  const PAGE_NAMES = {map: "관세 지도", matrix: "매트릭스", sim: "시뮬레이터", cbam: "CBAM", info: "통상·API"};

  /* ----- 접속 기록 전송: 메뉴 이름과 링크 꼬리표(?from=)만 보냅니다 (입력값은 보내지 않음) ----- */
  const from = (new URLSearchParams(location.search).get("from") || "").slice(0, 10);   // 허용 값 확인은 서버에서
  const hit = page => { try{ fetch(API + "/hit", {method: "POST", body: JSON.stringify({page, from}), keepalive: true}).catch(() => {}); }catch(_){} };
  hit("map");
  document.querySelectorAll(".tab-btn").forEach(b => b.addEventListener("click", () => hit(b.getAttribute("data-tab"))));
  btn.hidden = false;
  const notice = $("privacy-note");
  if(notice){
    notice.hidden = false;
    // 안내 글자의 실제 폭에 그림 크기를 맞춰, 찌그러짐 없이 한 줄로 줄어들게 함
    const fit = () => { const svg = notice.querySelector("svg"), w = Math.ceil(svg.querySelector("text").getComputedTextLength()) + 2;
      if(w > 2){ svg.setAttribute("viewBox", `0 0 ${w} 14`); svg.style.maxWidth = w + "px"; } };
    fit();
    if(document.fonts) document.fonts.ready.then(fit);
  }

  /* ----- 서버 호출 ----- */
  let token = sessionStorage.getItem("adm-token") || "";
  async function call(path, body){
    const r = await fetch(API + path, {
      method: body ? "POST" : "GET",
      headers: token ? {Authorization: "Bearer " + token} : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if(!r.ok) throw Object.assign(new Error(data.error || "서버에 연결할 수 없습니다."), {status: r.status});
    return data;
  }

  view.innerHTML = `
    <form id="adm-login" class="card adm-login">
      <h2>관리자 로그인</h2>
      <p>접속 통계는 관리자만 볼 수 있습니다.</p>
      <input id="adm-pw" type="password" placeholder="비밀번호" autocomplete="current-password" aria-label="비밀번호">
      <button type="submit">로그인</button>
      <div id="adm-msg" role="alert"></div>
      <small>5회 틀리면 15분 잠금 · 12시간 뒤 자동 로그아웃</small>
    </form>
    <div id="adm-main" hidden>
      <div class="adm-title"><span>관리자 · 접속 현황</span><small id="adm-asof"></small></div>
      <div class="adm-kpis" id="adm-kpis"></div>
      <div class="card">
        <div class="card-hd"><h2>접속 추이</h2>
          <div class="adm-seg" id="adm-seg"><button type="button" data-u="d" class="on">일</button><button type="button" data-u="w">주</button><button type="button" data-u="m">월</button></div>
        </div>
        <div id="adm-chart"></div>
        <details><summary>표로 보기</summary><div class="table-scroll" id="adm-tbl"></div></details>
      </div>
      <div class="card">
        <div class="card-hd"><h2>이용 분석 (최근 30일)</h2></div>
        <div class="adm-ana" id="adm-ana"></div>
      </div>
      <div class="card">
        <div class="card-hd"><h2>접속 IP</h2><div class="adm-tools"><input id="adm-q" placeholder="IP·이름표 검색" aria-label="IP 검색"><button type="button" id="adm-csv">CSV 내려받기</button></div></div>
        <p class="adm-help">'제외'에 체크한 IP는 통계에서 빠집니다. 본인 접속을 빼려면 '지금 이 기기' 줄에 체크하세요.</p>
        <div class="adm-filters">
          <select id="adm-f-country" aria-label="국가"></select>
          <select id="adm-f-isp" aria-label="통신사"></select>
          <select id="adm-f-dev" aria-label="기기"></select>
          <select id="adm-f-when" aria-label="접속 시점"><option value="">접속 시점 전체</option><option value="today">오늘 접속</option><option value="week">이번 주 접속</option><option value="month">이번 달 접속</option></select>
          <span class="adm-msort"><select id="adm-sort" aria-label="정렬 기준"></select><button type="button" id="adm-dir" aria-label="정렬 방향"></button></span>
          <button type="button" id="adm-reset">초기화</button>
          <small id="adm-count" aria-live="polite"></small>
        </div>
        <div class="table-scroll" id="adm-ips"></div>
      </div>
      <div class="adm-two">
        <div class="card"><div class="card-hd"><h2>메뉴별 이용 (이번 달)</h2></div><div id="adm-menu"></div></div>
        <div class="card"><div class="card-hd"><h2>관리자 로그인 기록</h2></div><div class="table-scroll" id="adm-logins"></div></div>
      </div>
      <div class="card adm-set"><b>기준</b><span id="adm-keep"></span><span>10분 안 재접속 = 1회</span><span>한국시간 · 주는 월~일</span><button type="button" id="adm-out">로그아웃</button></div>
    </div>`;

  let S = null, unit = "d", allLogins = false;
  let sortKey = "", sortDir = 1;   // 빈 값이면 기본 순서(제외 아래로 → 이번 달 → 최근 접속)
  // [키, 제목, 처음 누를 때 방향(1 오름, -1 내림), 열 너비%]
  const COLS = [["ip", "IP", 1, 19], ["label", "이름표", 1, 9], ["today", "오늘", -1, 5], ["week", "이번 주", -1, 6], ["month", "이번 달", -1, 6],
    ["first", "최초 접속", -1, 7], ["last", "최근 접속", -1, 10], ["loc", "국가·도시", 1, 11], ["isp", "통신사", 1, 17], ["dev", "기기", 1, 5], ["excluded", "제외", -1, 5]];
  const COUNTRY = {KR: "한국", CN: "중국", IN: "인도", MX: "멕시코", PL: "폴란드", US: "미국"};
  const countryName = c => c ? (COUNTRY[c] || c) : "알 수 없음";
  let range = null;   // 기간 조회에서 고른 [시작일, 종료일]. 없으면 최근 90일
  const kst = ts => new Date(ts + KST).toISOString();
  const dayOf = ts => kst(ts).slice(0, 10);
  const dayMs = d => Date.parse(d + "T00:00:00Z");
  const addDays = (d, n) => new Date(dayMs(d) + n * DAY).toISOString().slice(0, 10);
  const monday = d => addDays(d, -((new Date(dayMs(d)).getUTCDay() + 6) % 7));
  const md = d => d.slice(5);
  const when = ts => kst(ts).slice(5, 16).replace("T", " ");

  /* 기간 합계: 보관 기간 안은 IP별 기록으로, 그보다 오래된 날은 일별 합계로 셉니다. */
  function sum(from, to){
    const cut = addDays(dayOf(S.now - S.keepDays * DAY), 1);
    let n = 0; const ips = new Set();
    S.visits.forEach(([ts, i]) => { const d = dayOf(ts); if(d >= from && d <= to && d >= cut && !S.ips[i].excluded){ n++; ips.add(i); } });
    for(const [d, c] of Object.entries(S.daily)) if(d >= from && d <= to && d < cut) n += c;
    return {n, u: ips.size, old: from < cut};
  }

  function buckets(u){
    const today = dayOf(S.now);
    if(u === "d") return Array.from({length: 30}, (_, i) => { const d = addDays(today, i - 29); return {l: md(d), ...sum(d, d)}; });
    if(u === "w") return Array.from({length: 12}, (_, i) => { const d = addDays(monday(today), (i - 11) * 7); return {l: md(d) + "~", ...sum(d, addDays(d, 6))}; });
    const [y, m] = today.split("-").map(Number);
    return Array.from({length: 12}, (_, i) => {
      const a = new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 10);
      const b = new Date(Date.UTC(y, m - 11 + i, 0)).toISOString().slice(0, 10);
      return {l: Number(a.slice(5, 7)) + "월", ...sum(a, b)};
    });
  }

  function drawKpis(){
    const t = dayOf(S.now), w = monday(t), m = t.slice(0, 8) + "01";
    const pmEnd = addDays(m, -1), pm = pmEnd.slice(0, 8) + "01";
    const pmSame = addDays(pm, Number(t.slice(8)) - 1);
    const kpi = (l, cur, prev) => `<div class="adm-kpi"><span>${l}</span><b>${cur.n}<i>회</i></b><small>방문자(IP) ${cur.u} · ${prev}</small></div>`;
    $("adm-kpis").innerHTML =
      kpi(`오늘 (${md(t).replace("-", "/")})`, sum(t, t), `어제 ${sum(addDays(t, -1), addDays(t, -1)).n}회`) +
      kpi(`이번 주 (${md(w).replace("-", "/")}~)`, sum(w, t), `지난주 같은 기간 ${sum(addDays(w, -7), addDays(t, -7)).n}회`) +
      kpi(`이번 달 (${Number(t.slice(5, 7))}월)`, sum(m, t), `지난달 같은 기간 ${sum(pm, pmSame < pmEnd ? pmSame : pmEnd).n}회`) +
      `<div class="adm-kpi adm-range"><span>기간 조회</span>
        <label>시작<input type="date" id="adm-from" max="${t}"></label>
        <label>종료<input type="date" id="adm-to" max="${t}"></label>
        <div id="adm-range-out" aria-live="polite"></div></div>`;
    const [a, b] = range || [addDays(t, -89), t];
    $("adm-from").value = a; $("adm-to").value = b;
    drawRange();
  }

  // 방문 횟수는 전체 기간, IP 수는 IP 기록이 남아 있는 기간만 셉니다. 같은 IP는 기간 안에서 1번
  function drawRange(){
    const a = $("adm-from").value, b = $("adm-to").value, out = $("adm-range-out");
    if(!a || !b || a > b){ out.innerHTML = `<small>${a && b ? "시작일이 종료일보다 늦습니다." : "시작일과 종료일을 고르세요."}</small>`; return; }
    range = [a, b];
    const r = sum(a, b), days = Math.round((dayMs(b) - dayMs(a)) / DAY) + 1;
    const cut = addDays(dayOf(S.now - S.keepDays * DAY), 1);
    const ip = !r.old ? `방문자(IP) ${r.u} · ` : b >= cut ? `방문자(IP) ${r.u} (${cut} 이후분) · ` : "IP 수는 보관 기간이 지남 · ";
    out.innerHTML = `<b>${r.n}<i>회</i></b><small>${ip}${days}일, 하루 평균 ${Math.round(r.n / days * 10) / 10}회</small>`;
  }

  function drawChart(){
    const box = $("adm-chart"), d = buckets(unit);
    const W = Math.max(300, box.clientWidth), H = 190, L = 30, B = 20, T = 16;
    const max = Math.ceil(Math.max(...d.map(x => x.n), 1) / 4) * 4;
    const step = (W - L) / d.length, bw = Math.min(46, Math.max(3, step - 2));
    const y = n => T + (H - T - B) * (1 - n / max), every = Math.ceil(d.length / Math.floor((W - L) / 52));
    let g = [0, .5, 1].map(f => `<line class="grid" x1="${L}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${L - 5}" y="${y(max * f) + 4}" text-anchor="end">${max * f}</text>`).join("");
    d.forEach((x, i) => {
      const cx = L + i * step + step / 2, x0 = cx - bw / 2, h = H - B - y(x.n), r = Math.min(4, h, bw / 2);
      if(x.n) g += `<path class="bar" d="M${x0},${H - B}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z"/>`;
      if(i === d.length - 1) g += `<text x="${cx}" y="${y(x.n) - 4}" text-anchor="middle">${x.n}</text>`;
      if((d.length - 1 - i) % every === 0) g += `<text x="${Math.min(cx, W - 18)}" y="${H - 5}" text-anchor="middle">${x.l}</text>`;
      g += `<rect data-i="${i}" x="${L + i * step}" y="0" width="${step}" height="${H - B}" fill="transparent"/>`;
    });
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="접속 횟수 추이">${g}</svg><div id="adm-tip"></div>`;
    const tip = $("adm-tip");
    box.querySelectorAll("rect").forEach(r => {
      const show = () => { const x = d[r.dataset.i]; tip.style.display = "block"; tip.textContent = `${x.l} · 방문 ${x.n}회` + (x.old ? "" : ` · IP ${x.u}개`); tip.style.left = Math.max(0, Math.min(W - 160, L + r.dataset.i * step)) + "px"; };
      r.addEventListener("pointerenter", show); r.addEventListener("click", show);
      r.addEventListener("pointerleave", () => tip.style.display = "none");
    });
    $("adm-tbl").innerHTML = `<table class="adm-t"><thead><tr><th>기간</th><th class="n">방문</th><th class="n">IP</th></tr></thead><tbody>${(unit === "m" && S.monthly?.length ? S.monthly.map(x => ({l: esc(x.month), n: x.visits, u: x.uniq})) : [...d].reverse()).map(x => `<tr><td>${x.l}</td><td class="n">${x.n}</td><td class="n">${x.old ? "-" : x.u}</td></tr>`).join("")}</tbody></table>`;
  }

  function ipRows(){
    const t = dayOf(S.now), w = monday(t), m = t.slice(0, 8) + "01";
    const pmEnd = addDays(m, -1), pm = pmEnd.slice(0, 8) + "01";
    const q = $("adm-q").value.trim().toLowerCase();
    return S.ips.map((r, i) => {
      const days = S.visits.filter(v => v[1] === i).map(v => dayOf(v[0]));
      const c = from => days.filter(d => d >= from).length;
      return {...r, today: c(t), week: c(w), month: c(m), prev: days.filter(d => d >= pm && d <= pmEnd).length, loc: [r.country, r.city].filter(Boolean).join(" · ")};
    }).filter(r => (!q || (r.ip + " " + r.label).toLowerCase().includes(q))
        && (!$("adm-f-country").value || countryName(r.country) === $("adm-f-country").value)
        && (!$("adm-f-isp").value || (r.isp || "") === $("adm-f-isp").value)
        && (!$("adm-f-dev").value || r.dev === $("adm-f-dev").value)
        && (!$("adm-f-when").value || r[$("adm-f-when").value] > 0))
      .sort(compare);
  }
  function compare(a, b){
    if(!sortKey) return a.excluded - b.excluded || b.month - a.month || b.last - a.last;
    const x = a[sortKey], y = b[sortKey];
    if(typeof x === "number") return (x - y) * sortDir || b.last - a.last;
    if(!x !== !y) return x ? -1 : 1;   // 빈 값은 방향과 관계없이 아래
    return String(x || "").localeCompare(String(y || ""), "ko", {numeric: true}) * sortDir || b.last - a.last;
  }
  function fillFilters(){
    const fill = (id, all, values) => { const el = $(id), v = el.value;
      el.innerHTML = `<option value="">${all}</option>` + [...new Set(values)].filter(Boolean).sort((a, b) => a.localeCompare(b, "ko")).map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join("");
      el.value = v; if(el.selectedIndex < 0) el.value = ""; };
    fill("adm-f-country", "국가 전체", S.ips.map(r => countryName(r.country)));
    fill("adm-f-isp", "통신사 전체", S.ips.map(r => r.isp));
    fill("adm-f-dev", "기기 전체", S.ips.map(r => r.dev));
  }
  // 10행까지만 보이고, 더 있으면 제목 줄을 고정한 채 안에서 스크롤
  function capIps(){
    const box = $("adm-ips"), rows = box.querySelectorAll("tbody tr");
    box.style.maxHeight = "";
    if(rows.length <= 10 || !box.offsetParent) return;
    box.style.maxHeight = matchMedia("(max-width:1180px)").matches ? "70vh" : (rows[10].offsetTop + 1) + "px";
  }

  function drawIps(){
    const cell = (h, v, c = "") => `<td data-h="${h}" class="${c}">${v}</td>`;
    const long = v => `<div class="adm-x" title="${esc(v)}">${esc(v)}</div>`;   // 긴 값은 그 칸만 좌우로 밀기
    const rows = ipRows(), box = $("adm-ips"), top = box.scrollTop;
    const arrow = k => sortKey === k ? (sortDir > 0 ? " ▲" : " ▼") : "";
    const num = k => ["today", "week", "month"].includes(k) ? "n" : "";
    box.innerHTML = rows.length ? `<table class="adm-t adm-ip"><colgroup>${COLS.map(c => `<col style="width:${c[3]}%">`).join("")}</colgroup><thead><tr>${COLS.map(([k, t]) =>
        `<th class="${num(k)}" aria-sort="${sortKey === k ? (sortDir > 0 ? "ascending" : "descending") : "none"}"><button type="button" data-sort="${k}">${t}${k === "label" ? " ✎" : ""}${arrow(k)}</button></th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr class="${r.excluded ? "off" : ""}">` +
      cell("IP", `<div class="adm-ipc">${long(r.ip).replace('class="adm-x"', 'class="adm-x adm-b"')}${r.ip === S.me ? '<span class="adm-tag">지금 이 기기</span>' : ""}</div>`) +
      cell("", `<button type="button" class="adm-name ${r.label ? "" : "none"}" data-label="${esc(r.ip)}">${r.label ? esc(r.label) : "+ 이름표"}</button>`) +
      cell("오늘", r.today, "n") + cell("이번 주", r.week, "n") + cell("이번 달", r.month, "n") +
      cell("최초", md(dayOf(r.first))) + cell("최근", when(r.last)) + cell("위치", long(r.loc)) + cell("통신사", long(r.isp)) + cell("기기", esc(r.dev)) +
      cell("제외", `<input type="checkbox" data-ex="${esc(r.ip)}" ${r.excluded ? "checked" : ""} aria-label="통계에서 제외">`) + `</tr>`).join("")}</tbody></table>` : `<p class="adm-help">표시할 기록이 없습니다.</p>`;
    $("adm-count").textContent = `${rows.length}건 표시 / 전체 ${S.ips.length}건`;
    $("adm-sort").innerHTML = `<option value="">기본 순서</option>` + COLS.map(([k, t]) => `<option value="${k}">${t}</option>`).join("");
    $("adm-sort").value = sortKey;
    $("adm-dir").textContent = sortDir > 0 ? "▲" : "▼";
    $("adm-dir").disabled = !sortKey;
    capIps();
    box.scrollTop = top;
  }

  const SRC_NAMES = {kakao: "카카오톡", mail: "메일", cn: "중국 법인", pl: "폴란드 법인", mx: "멕시코 법인", in: "인도 법인"};
  const span = ms => { const s = Math.round(ms / 1000); return s < 60 ? `${s}<i>초</i>` : `${Math.floor(s / 60)}<i>분</i> ${s % 60}<i>초</i>`; };

  /* 최근 30일 이용 분석 (제외 IP는 뺌) */
  function drawAnalysis(){
    const from = addDays(dayOf(S.now), -29);
    const v = S.visits.filter(([ts, i]) => !S.ips[i].excluded && dayOf(ts) >= from);
    if(!v.length){ $("adm-ana").innerHTML = `<p class="adm-help">아직 기록이 없습니다.</p>`; return; }
    const per = new Map(); v.forEach(([, i]) => per.set(i, (per.get(i) || 0) + 1));
    const again = [...per.values()].filter(n => n > 1).length;
    const share = key => { const m = new Map(); v.forEach(([, i]) => { const k = key(S.ips[i]); m.set(k, (m.get(k) || 0) + 1); });
      return [...m].sort((a, b) => b[1] - a[1]); };
    const bars = list => { const max = Math.max(...list.map(x => x[1])); return list.map(([k, n]) =>
      `<div class="adm-bar"><span>${esc(k)}</span><div><i style="width:${n / max * 100}%"></i></div><b>${Math.round(n / v.length * 100)}%</b></div>`).join(""); };
    // 조회수·머문 시간·유입 경로는 새 서버 코드에서만 옵니다.
    const extended = v[0].length > 2;
    const pending = `<p class="adm-help">Cloudflare의 서버 코드를 바꾸면 표시됩니다.</p>`;
    let read = pending, source = pending;
    if(extended){
      const views = v.reduce((a, x) => a + x[2], 0), stay = v.filter(x => x[2] > 1).map(x => x[3]).sort((a, b) => a - b);
      const mid = stay.length ? (stay[(stay.length - 1) >> 1] + stay[stay.length >> 1]) / 2 : 0;
      read = `<div class="adm-big">${stay.length ? span(mid) : "-"}</div><p class="adm-help">머문 시간 중앙값 (2회 이상 조회한 방문 ${stay.length}건)<br>방문당 평균 조회 ${Math.round(views / v.length * 10) / 10}회 · 1회만 조회 ${Math.round((v.length - stay.length) / v.length * 100)}%<br>마지막 클릭까지의 시간이며, 새로고침도 조회로 셉니다.</p>`;
      const m = new Map(); v.forEach(x => { const k = SRC_NAMES[x[4]] || "직접·알 수 없음"; m.set(k, (m.get(k) || 0) + 1); });
      source = bars([...m].sort((a, b) => b[1] - a[1])) + `<p class="adm-help">링크 끝 ?from= 값(kakao, mail, cn, pl, mx, in)으로 구분합니다. 꼬리표가 없어도 카카오톡 안에서 열면 '카카오톡'입니다. 적용 전 방문은 다시 분류하지 않습니다.</p>`;
    }
    const countries = share(r => countryName(r.country));
    if(countries.length > 6) countries.splice(5, countries.length - 5, ["그 외", countries.slice(5).reduce((a, x) => a + x[1], 0)]);
    const days = ["월", "화", "수", "목", "금", "토", "일"];
    const heat = days.map(() => Array(8).fill(0));
    v.forEach(([ts]) => { const d = new Date(ts + KST); heat[(d.getUTCDay() + 6) % 7][Math.floor(d.getUTCHours() / 3)]++; });
    const hmax = Math.max(...heat.flat());
    $("adm-ana").innerHTML =
      `<div><h3>재방문</h3><div class="adm-big">${Math.round(again / per.size * 100)}<i>%</i></div><p class="adm-help">방문자(IP) ${per.size} 중 2회 이상 ${again}<br>1인당 평균 ${Math.round(v.length / per.size * 10) / 10}회<br>휴대폰은 IP가 바뀌면 다른 사람으로 셉니다.</p></div>` +
      `<div><h3>읽는 정도</h3>${read}</div>` +
      `<div><h3>유입 경로</h3>${source}</div>` +
      `<div><h3>국가별 방문</h3>${bars(countries)}</div>` +
      `<div><h3>기기별 방문</h3>${bars(share(r => r.dev || "알 수 없음"))}</div>` +
      `<div><h3>요일·시간대 (KST)</h3><table class="adm-heat"><thead><tr><th></th>${[0, 3, 6, 9, 12, 15, 18, 21].map(h => `<th>${h}시</th>`).join("")}</tr></thead><tbody>${heat.map((row, d) =>
        `<tr><th>${days[d]}</th>${row.map((n, i) => `<td style="--a:${n ? Math.round(15 + n / hmax * 85) : 0}%" title="${days[d]} ${i * 3}~${i * 3 + 3}시 ${n}회">${n || ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  // 최근 2건만 보이고 나머지는 접어 둠. 접힌 기록에 실패가 있으면 버튼에 건수를 표시
  function drawLogins(){
    const rows = allLogins ? S.logins : S.logins.slice(0, 2), rest = S.logins.length - 2;
    const bad = S.logins.slice(2).filter(l => !l.ok).length;
    $("adm-logins").innerHTML = `<table class="adm-t"><thead><tr><th>일시 (KST)</th><th>IP</th><th>결과</th></tr></thead><tbody>${rows.map(l => `<tr><td>${when(l.ts)}</td><td>${esc(l.ip)}</td><td class="${l.ok ? "ok" : "bad"}">${l.ok ? "✓ 성공" : "✕ 실패"}</td></tr>`).join("")}</tbody></table>` +
      (rest > 0 ? `<button type="button" class="adm-more" aria-expanded="${allLogins}">${allLogins ? "접기 ▲" : `이전 기록 ${rest}건 열기${bad ? ` (실패 ${bad}건)` : ""} ▼`}</button>` : "");
  }

  function drawRest(){
    const total = Object.values(S.menu).reduce((a, b) => a + b, 0), max = Math.max(1, ...Object.values(S.menu));
    $("adm-menu").innerHTML = total ? Object.entries(PAGE_NAMES).map(([k, n]) => `<div class="adm-bar"><span>${n}</span><div><i style="width:${(S.menu[k] || 0) / max * 100}%"></i></div><b>${Math.round((S.menu[k] || 0) / total * 100)}%</b></div>`).join("") : `<p class="adm-help">아직 기록이 없습니다.</p>`;
    drawLogins();
    $("adm-keep").textContent = `IP 기록 ${S.keepDays === 365 ? "1년" : S.keepDays + "일"} 보관, 일별 합계·월별 요약은 계속 보관`;
    $("adm-asof").textContent = `기준 ${when(S.now).replace("-", "/")} (KST)`;
  }

  function showLogin(msg){
    token = ""; S = null; allLogins = false; range = null; sessionStorage.removeItem("adm-token");
    $("adm-login").hidden = false; $("adm-main").hidden = true;
    $("adm-msg").textContent = msg || "";
  }
  async function load(){
    try{
      S = await call("/stats");
      $("adm-login").hidden = true; $("adm-main").hidden = false;
      drawKpis(); drawChart(); drawAnalysis(); fillFilters(); drawIps(); drawRest();
    }catch(e){ showLogin(e.message); }
  }
  async function edit(change){
    try{ await call("/ip", change); await load(); }
    catch(e){ if(e.status === 401) showLogin(e.message); else alert(e.message); }
  }

  btn.addEventListener("click", () => { switchTab("admin"); if(token) load(); else showLogin(); });
  $("adm-login").addEventListener("submit", async e => {
    e.preventDefault();
    $("adm-msg").textContent = "확인 중…";
    try{
      token = "";
      token = (await call("/login", {password: $("adm-pw").value})).token;
      sessionStorage.setItem("adm-token", token);
      $("adm-pw").value = ""; $("adm-msg").textContent = "";
      await load();
    }catch(err){ $("adm-msg").textContent = err.message === "Failed to fetch" ? "서버에 연결할 수 없습니다." : err.message; }
  });
  $("adm-out").addEventListener("click", async () => { try{ await call("/logout", {}); }catch(_){} showLogin(); });
  $("adm-seg").addEventListener("click", e => { const u = e.target.dataset.u; if(!u) return; unit = u; [...e.currentTarget.children].forEach(b => b.classList.toggle("on", b === e.target)); drawChart(); });
  $("adm-q").addEventListener("input", drawIps);
  ["adm-f-country", "adm-f-isp", "adm-f-dev", "adm-f-when"].forEach(id => $(id).addEventListener("change", drawIps));
  $("adm-sort").addEventListener("change", e => { sortKey = e.target.value; sortDir = COLS.find(c => c[0] === sortKey)?.[2] || 1; drawIps(); });
  $("adm-dir").addEventListener("click", () => { sortDir = -sortDir; drawIps(); });
  $("adm-reset").addEventListener("click", () => { ["adm-q", "adm-f-country", "adm-f-isp", "adm-f-dev", "adm-f-when"].forEach(id => $(id).value = ""); sortKey = ""; sortDir = 1; drawIps(); });
  window.addEventListener("resize", () => { if(S) capIps(); });
  $("adm-kpis").addEventListener("change", e => { if(e.target.matches("input[type=date]")) drawRange(); });
  $("adm-logins").addEventListener("click", e => { if(e.target.closest(".adm-more")){ allLogins = !allLogins; drawLogins(); } });
  $("adm-ips").addEventListener("click", e => {
    const k = e.target.dataset.sort;
    if(k){ sortDir = sortKey === k ? -sortDir : COLS.find(c => c[0] === k)[2]; sortKey = k; drawIps(); return; }
    const ip = e.target.dataset.label;
    if(!ip) return;
    const label = prompt(`${ip} 이름표 (30자 이내, 비우면 삭제)`, S.ips.find(r => r.ip === ip)?.label || "");
    if(label !== null) edit({ip, label});
  });
  $("adm-ips").addEventListener("change", e => { const ip = e.target.dataset.ex; if(ip) edit({ip, excluded: e.target.checked}); });
  $("adm-csv").addEventListener("click", () => {
    // 엑셀 수식으로 해석될 수 있는 첫 글자는 막습니다.
    const q = v => { let s = String(v ?? ""); if(/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const lines = [["IP", "이름표", "오늘", "이번 주", "이번 달", "지난달", "최초 접속", "최근 접속", "국가·도시", "통신사", "기기", "제외"]]
      .concat(ipRows().map(r => [r.ip, r.label, r.today, r.week, r.month, r.prev, dayOf(r.first), when(r.last), r.loc, r.isp, r.dev, r.excluded ? "Y" : ""]))
      .concat([[], ["월별 요약"], ["월", "방문", "방문자(IP)"]], (S.monthly || []).map(x => [x.month, x.visits, x.uniq]));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.map(l => l.map(q).join(",")).join("\r\n")], {type: "text/csv;charset=utf-8"}));
    a.download = `visit_ip_${dayOf(S.now)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
})();
