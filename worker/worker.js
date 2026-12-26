// 관세 대시보드 접속 통계 서버 (Cloudflare Workers + D1)
// 설정: D1 바인딩 이름 DB, 비밀값 ADMIN_PASSWORD(12자 이상). 비밀번호는 이 파일에 적지 않습니다.
const ORIGIN = "https://loveymk1982.github.io";
const KEEP_DAYS = 365;           // IP가 들어 있는 기록의 보관 기간 (월별 요약은 IP 없이 계속 보관)
const VISIT_GAP = 10 * 60e3;     // 10분 안 재접속은 같은 방문
const SESSION_MS = 12 * 3600e3;  // 로그인 유지 12시간
const LOCK_MS = 15 * 60e3, LOCK_FAILS = 5;
const PAGES = ["map", "matrix", "sim", "cbam", "info"];
const SOURCES = ["kakao", "mail", "cn", "pl", "mx", "in"];   // 안내 링크 꼬리표(?from=)로 인정하는 값. 그 밖의 값은 저장하지 않음
const DAY = 86400e3;

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS ips(ip TEXT PRIMARY KEY, first INTEGER, last INTEGER, label TEXT DEFAULT '', excluded INTEGER DEFAULT 0, country TEXT, city TEXT, isp TEXT, dev TEXT)",
  "CREATE TABLE IF NOT EXISTS visits(id INTEGER PRIMARY KEY, ts INTEGER, last INTEGER, ip TEXT, views INTEGER DEFAULT 1, src TEXT DEFAULT '')",
  "CREATE INDEX IF NOT EXISTS visits_ip ON visits(ip, last)",
  "CREATE INDEX IF NOT EXISTS visits_ts ON visits(ts)",
  "CREATE TABLE IF NOT EXISTS daily(day TEXT PRIMARY KEY, n INTEGER)",
  "CREATE TABLE IF NOT EXISTS menu(day TEXT, page TEXT, n INTEGER, PRIMARY KEY(day, page))",
  "CREATE TABLE IF NOT EXISTS monthly(month TEXT PRIMARY KEY, visits INTEGER, uniq INTEGER)",
  "CREATE TABLE IF NOT EXISTS logins(ts INTEGER, ip TEXT, ok INTEGER)",
  "CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, exp INTEGER)",
];
let ready = false;
async function setup(db){
  if(ready) return;
  await db.batch(SCHEMA.map(q => db.prepare(q)));
  // 이전 버전에서 만든 visits 표에는 src 열이 없으므로, 없을 때만 더합니다 (기존 기록은 그대로).
  const cols = (await db.prepare("PRAGMA table_info(visits)").all()).results;
  if(!cols.some(c => c.name === "src")){
    try{ await db.prepare("ALTER TABLE visits ADD COLUMN src TEXT DEFAULT ''").run(); }
    catch(e){ if(!/duplicate column/i.test(String(e.message))) throw e; }   // 동시에 들어온 요청이 먼저 더한 경우
  }
  ready = true;
}

const kstDay = ts => new Date(ts + 9 * 3600e3).toISOString().slice(0, 10);
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const device = ua => /Mobi|Android|iPhone|iPad/i.test(ua) ? "모바일" : "PC";

// 월별 요약(방문 수·방문자 IP 수). 기록이 모두 남아 있는 달만 다시 계산해, 지워진 달의 값은 그대로 둡니다.
async function summarize(db, now){
  const [y, m] = kstDay(now - KEEP_DAYS * DAY).split("-").map(Number);
  const from = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  await db.batch([
    db.prepare("UPDATE monthly SET visits = 0, uniq = 0 WHERE month >= ?").bind(from),
    db.prepare("INSERT INTO monthly(month, visits, uniq) SELECT strftime('%Y-%m', v.ts / 1000 + 32400, 'unixepoch') AS mon, COUNT(*), COUNT(DISTINCT v.ip) FROM visits v JOIN ips i ON i.ip = v.ip WHERE i.excluded = 0 AND strftime('%Y-%m', v.ts / 1000 + 32400, 'unixepoch') >= ? GROUP BY mon ON CONFLICT(month) DO UPDATE SET visits = excluded.visits, uniq = excluded.uniq").bind(from),
  ]);
}

async function purge(db, now){
  await summarize(db, now);   // 삭제하기 전에 요약부터 저장
  const cut = now - KEEP_DAYS * DAY;
  await db.batch([
    db.prepare("DELETE FROM visits WHERE ts < ?").bind(cut),
    db.prepare("DELETE FROM ips WHERE last < ?").bind(cut),
    db.prepare("DELETE FROM logins WHERE ts < ?").bind(cut),
    db.prepare("DELETE FROM sessions WHERE exp < ?").bind(now),
  ]);
}

async function hit(req, db, ip, body){
  const page = PAGES.includes(body.page) ? body.page : null;
  if(!page) return;
  const now = Date.now(), day = kstDay(now), cf = req.cf || {};
  const known = await db.prepare("SELECT excluded FROM ips WHERE ip = ?").bind(ip).first();
  const counted = !(known && known.excluded);
  const info = [cf.country || "", cf.city || "", cf.asOrganization || "", device(req.headers.get("User-Agent") || "")];
  await db.prepare("INSERT INTO ips(ip, first, last, country, city, isp, dev) VALUES(?,?,?,?,?,?,?) ON CONFLICT(ip) DO UPDATE SET last = excluded.last, country = excluded.country, city = excluded.city, isp = excluded.isp, dev = excluded.dev")
    .bind(ip, now, now, ...info).run();
  const open = await db.prepare("SELECT id, views FROM visits WHERE ip = ? AND last > ? ORDER BY last DESC LIMIT 1").bind(ip, now - VISIT_GAP).first();
  if(open){
    if(open.views >= 100) return;   // 반복 전송으로 수치가 부풀지 않게 제한
    await db.prepare("UPDATE visits SET last = ?, views = views + 1 WHERE id = ?").bind(now, open.id).run();
  }else{
    // 꼬리표가 우선. 없으면 카카오톡 안의 브라우저인지 확인
    const src = SOURCES.includes(body.from) ? body.from : /KAKAOTALK/i.test(req.headers.get("User-Agent") || "") ? "kakao" : "";
    await db.prepare("INSERT INTO visits(ts, last, ip, src) VALUES(?,?,?,?)").bind(now, now, ip, src).run();
    if(counted){
      const row = await db.prepare("INSERT INTO daily(day, n) VALUES(?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n").bind(day).first();
      if(row && row.n === 1) await purge(db, now);   // 하루 첫 방문 때 오래된 기록 삭제
    }
  }
  if(counted) await db.prepare("INSERT INTO menu(day, page, n) VALUES(?,?,1) ON CONFLICT(day, page) DO UPDATE SET n = n + 1").bind(day, page).run();
}

async function login(env, db, ip, body){
  const now = Date.now();
  if(!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return [500, {error: "서버에 12자 이상의 ADMIN_PASSWORD를 설정해야 합니다."}];
  // 마지막 성공 이후의 실패만 셉니다.
  const f = await db.prepare("SELECT COUNT(*) AS n FROM logins WHERE ip = ? AND ok = 0 AND ts > MAX(?, IFNULL((SELECT MAX(ts) FROM logins WHERE ip = ? AND ok = 1), 0))").bind(ip, now - LOCK_MS, ip).first();
  if(f.n >= LOCK_FAILS) return [429, {error: "5회 틀려 15분 동안 잠겼습니다."}];
  const ok = (await sha(String(body.password || ""))) === (await sha(env.ADMIN_PASSWORD));
  await db.prepare("INSERT INTO logins(ts, ip, ok) VALUES(?,?,?)").bind(now, ip, ok ? 1 : 0).run();
  if(!ok) return [401, {error: "비밀번호가 다릅니다."}];
  await purge(db, now);
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, "0")).join("");
  await db.prepare("INSERT INTO sessions(hash, exp) VALUES(?,?)").bind(await sha(token), now + SESSION_MS).run();
  return [200, {token}];
}

async function stats(db, ip){
  const now = Date.now();
  const q = async (sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;
  const ips = await q("SELECT * FROM ips ORDER BY last DESC");
  const index = new Map(ips.map((r, i) => [r.ip, i]));
  await summarize(db, now);
  const visits = (await q("SELECT ts, last, ip, views, src FROM visits WHERE ts >= ? ORDER BY ts", now - KEEP_DAYS * DAY))
    .filter(v => index.has(v.ip)).map(v => [v.ts, index.get(v.ip), v.views, v.last - v.ts, v.src || ""]);   // [시작, IP 번호, 조회수, 머문 시간(ms), 유입 경로]
  return {
    now, me: ip, keepDays: KEEP_DAYS, ips, visits,
    daily: Object.fromEntries((await q("SELECT day, n FROM daily")).map(r => [r.day, r.n])),
    menu: Object.fromEntries((await q("SELECT page, SUM(n) AS n FROM menu WHERE day >= ? GROUP BY page", kstDay(now).slice(0, 8) + "01")).map(r => [r.page, r.n])),
    logins: await q("SELECT ts, ip, ok FROM logins ORDER BY ts DESC LIMIT 20"),
    monthly: await q("SELECT month, visits, uniq FROM monthly ORDER BY month DESC"),
  };
}

// 이름표 저장, 통계 제외 설정. 제외를 바꾸면 일별 합계도 함께 고칩니다.
async function editIp(db, body){
  const row = await db.prepare("SELECT ip, label, excluded FROM ips WHERE ip = ?").bind(String(body.ip || "")).first();
  if(!row) return [404, {error: "없는 IP입니다."}];
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 30) : row.label;
  const excluded = typeof body.excluded === "boolean" ? Number(body.excluded) : row.excluded;
  await db.prepare("UPDATE ips SET label = ?, excluded = ? WHERE ip = ?").bind(label, excluded, row.ip).run();
  if(excluded !== row.excluded){
    const sign = excluded ? -1 : 1;
    const vs = (await db.prepare("SELECT ts FROM visits WHERE ip = ?").bind(row.ip).all()).results;
    const byDay = new Map();
    vs.forEach(v => byDay.set(kstDay(v.ts), (byDay.get(kstDay(v.ts)) || 0) + 1));
    for(const [day, n] of byDay)
      await db.prepare("INSERT INTO daily(day, n) VALUES(?, MAX(0, ?)) ON CONFLICT(day) DO UPDATE SET n = MAX(0, n + ?)").bind(day, sign * n, sign * n).run();
  }
  return [200, {ok: true}];
}

export default {
  async fetch(req, env){
    const origin = env.ALLOWED_ORIGIN || ORIGIN;
    const cors = {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST", "Vary": "Origin", "Cache-Control": "no-store"};
    const json = (status, data) => new Response(JSON.stringify(data), {status, headers: {...cors, "Content-Type": "application/json; charset=utf-8"}});
    if(req.method === "OPTIONS") return new Response(null, {status: 204, headers: cors});
    if(req.headers.get("Origin") !== origin) return json(403, {error: "허용되지 않은 출처입니다."});
    try{
      const path = new URL(req.url).pathname;
      const ip = req.headers.get("CF-Connecting-IP") || "0.0.0.0";
      const db = env.DB;
      await setup(db);
      let body = {};
      if(req.method === "POST"){
        const text = await req.text();
        if(text.length > 1000) return json(413, {error: "요청이 너무 큽니다."});
        try{ body = JSON.parse(text || "{}") || {}; }catch{ return json(400, {error: "형식 오류"}); }
      }
      if(path === "/hit" && req.method === "POST"){ await hit(req, db, ip, body); return new Response(null, {status: 204, headers: cors}); }
      if(path === "/login" && req.method === "POST") return json(...await login(env, db, ip, body));

      const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
      const hash = await sha(token);
      const sess = token && await db.prepare("SELECT exp FROM sessions WHERE hash = ?").bind(hash).first();
      if(!sess || sess.exp < Date.now()) return json(401, {error: "다시 로그인해 주세요."});
      if(path === "/stats" && req.method === "GET") return json(200, await stats(db, ip));
      if(path === "/ip" && req.method === "POST") return json(...await editIp(db, body));
      if(path === "/logout" && req.method === "POST"){ await db.prepare("DELETE FROM sessions WHERE hash = ?").bind(hash).run(); return json(200, {ok: true}); }
      return json(404, {error: "없는 주소입니다."});
    }catch(e){
      console.error(e);
      return json(500, {error: "서버 오류"});
    }
  },
};
