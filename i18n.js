/* KO · EN · 中文 전환.
   화면은 한국어로 그린 뒤, 글자 노드를 사전(i18n-dict.js)으로 바꿔 끼웁니다. 값·계산식은 건드리지 않습니다.
   - 숫자·국가명·품목명은 자리표시로 바꿔 찾고, 긴 문구는 조각으로 나눠 번역합니다.
   - 번역이 없는 문구는 틀린 말 대신 한국어 그대로 둡니다.
   - 통상·API 화면과 관리자 화면은 번역하지 않습니다(한국어 고정). */
(function(){
const DICT = window.I18N_DICT || {};
const HANGUL = /[가-힣]/;
const SKIP = "#view-info,#view-admin,script,style,.lang-seg";
const ATTRS = ["title", "aria-label", "placeholder"];
let lang = "ko";        // 열 때는 항상 한국어(선택을 기억하지 않음)
let koOnly = false;     // 통상·API, 관리자 화면에 있는 동안
const cur = () => koOnly ? "ko" : lang;

const COUNTRY = /한국|멕시코|중국|인도(?!가)|폴란드|미국/g;
const PNAME = () => (window.I18N_PRODUCTS || []);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let pre = null;
const prodRe = () => pre || (pre = PNAME().length ? new RegExp(PNAME().slice().sort((a, b) => b.length - a.length).map(esc).join("|"), "g") : null);

/* 자리표시: # 숫자, {c} 국가, {p} 품목 */
function template(s){
  const v = {n: [], c: [], p: []};
  let t = s;
  const re = prodRe();
  if(re) t = t.replace(re, m => { v.p.push(m); return "{p}"; });
  t = t.replace(COUNTRY, m => { v.c.push(m); return "{c}"; });
  t = t.replace(/\d+(?:[.,]\d+)*/g, m => { v.n.push(m); return "#"; });
  return [t, v];
}
function fill(out, v, i){
  let n = 0, c = 0, p = 0;
  return out.replace(/#(\d)?|\{c(\d)?\}|\{p\}/g, (m, ni, ci) => {
    if(m[0] === "#") return v.n[ni ? ni - 1 : n++] ?? m;
    if(m === "{p}"){ const k = v.p[p++]; return DICT[k]?.[i] ?? k; }
    const k = v.c[ci ? ci - 1 : c++]; return DICT[k]?.[i] ?? k;
  });
}
function lookup(s, i){
  if(DICT[s]) return DICT[s][i];
  const [t, v] = template(s);
  return t !== s && DICT[t] ? fill(DICT[t][i], v, i) : null;
}

/* 괄호가 끝에 붙은 "앞 (안)" 형태를 짝을 맞춰 나눕니다. */
function lastParen(s){
  if(!s.endsWith(")")) return null;
  for(let k = s.length - 1, d = 0; k >= 0; k--){
    if(s[k] === ")") d++;
    else if(s[k] === "(" && --d === 0) return k > 0 ? [s.slice(0, k).trimEnd(), s.slice(k + 1, -1), s[k - 1] === " "] : null;
  }
  return null;
}
function topSplit(s, sep){
  const out = []; let d = 0, from = 0;
  for(let k = 0; k < s.length; k++){
    if(s[k] === "(") d++; else if(s[k] === ")") d--;
    else if(d === 0 && s.startsWith(sep, k)){ out.push(s.slice(from, k)); from = k + sep.length; k = from - 1; }
  }
  out.push(s.slice(from));
  return out.length > 1 ? out : null;
}
/* 번역 결과를 돌려주고, 못 찾은 조각은 miss 에 담습니다. */
function tr(s, i, miss){
  const t = s.trim();
  if(!t || !HANGUL.test(t)) return s;
  const hit = lookup(t, i);
  if(hit !== null) return s.replace(t, () => hit);
  const go = x => tr(x, i, miss);
  const done = x => s.replace(t, () => x);
  let m;
  if((m = t.match(/^(※|✓|⚠|▶|①|②|③|④|⑤|✕|●)\s*(.+)$/))) return done(`${m[1]} ${go(m[2])}`);
  if((m = t.match(/^(.+?)\s*:$/))) return done(`${go(m[1])}:`);
  if((m = t.match(/^(역내산율 · 원산지 전제|기준|수입국|수출국|원산지 결정기준|품목·원산지 전제):\s*(.+)$/))) return done(`${go(m[1])}: ${go(m[2])}`);
  if((m = t.match(/^HS (\S+) \((.+?)\) · (.+?) 기준: (.+)$/))) return done(`HS ${m[1]} (${go(m[2])}) · ${go(m[3])} ${i ? "标准" : "rule"}: ${go(m[4])}`);
  for(const sep of [" / ", " · ", " → "]){
    const parts = topSplit(t, sep);
    if(parts) return done(parts.map(go).join(sep));
  }
  const p = lastParen(t);
  if(p) return done(`${go(p[0])}${p[2] ? " " : ""}(${go(p[1])})`);
  if((m = t.match(/^([^:]{1,60}?):\s+(.+)$/))) return done(`${go(m[1])}: ${go(m[2])}`);
  if(miss) miss.push(template(t)[0]);
  return s;
}
const idx = () => cur() === "en" ? 0 : 1;
window.T = s => cur() === "ko" ? s : tr(String(s), idx());
window.i18nMissing = (s, i = 0) => { const miss = []; tr(s, i, miss); return miss; };

function doText(n){
  const p = n.parentElement;
  if(!p || p.closest(SKIP)) return;
  const src = n.__tr !== undefined && n.nodeValue === n.__tr ? n.__ko : n.nodeValue;
  const out = cur() === "ko" ? src : tr(src, idx());
  if(out !== n.nodeValue){ n.__ko = src; n.__tr = out; n.nodeValue = out; }
}
function doAttrs(el){
  if(el.closest(SKIP)) return;
  ATTRS.forEach(a => {
    const now = el.getAttribute(a);
    if(now === null) return;
    const store = el.__a || (el.__a = {});
    const src = store[a] && store[a].tr === now ? store[a].ko : now;
    const out = cur() === "ko" ? src : tr(src, idx());
    if(out !== now){ store[a] = {ko: src, tr: out}; el.setAttribute(a, out); }
  });
}
function walk(node){
  if(node.nodeType === 3) return doText(node);
  if(node.nodeType !== 1) return;
  doAttrs(node);
  const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for(let n; (n = w.nextNode());) n.nodeType === 3 ? doText(n) : doAttrs(n);
}
new MutationObserver(list => {
  if(cur() === "ko") return;
  list.forEach(m => m.type === "characterData" ? doText(m.target) : m.addedNodes.forEach(walk));
}).observe(document.body, {childList: true, subtree: true, characterData: true});

window.applyLang = () => {
  const l = cur();
  document.documentElement.lang = l === "zh" ? "zh-CN" : l;
  walk(document.body);
  document.querySelectorAll("[data-lang]").forEach(b => { const on = b.dataset.lang === lang; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  const seg = document.querySelector(".lang-seg"); if(seg) seg.style.visibility = koOnly ? "hidden" : "";
  fitNotice();
};
window.setKoOnly = v => { if(koOnly !== v){ koOnly = v; window.applyLang(); } };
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
  if(cur() === "ko" || !svg || !svg.getClientRects().length) return;
  svg.querySelectorAll(".c-title").forEach(t => {
    const meta = t.nextElementSibling, room = +t.dataset.w - 24;
    if(meta.textContent.trim()){ shrink(meta, room * 0.55); shrink(t, room - meta.getComputedTextLength() - 8); }
    else shrink(t, room);
  });
  svg.querySelectorAll("[data-fit]").forEach(t => shrink(t, +t.dataset.fit));
};

window.initLang = onChange => {
  document.querySelectorAll("[data-lang]").forEach(b => b.addEventListener("click", () => {
    if(lang === b.dataset.lang) return;
    lang = b.dataset.lang;
    window.applyLang(); onChange();
  }));
  window.applyLang();
};
})();
