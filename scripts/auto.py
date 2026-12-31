"""공식 원문과 기준 파일(config.json·cbam.json)을 비교해 data.json 의 "auto" 항목을 만듭니다.

- 기준 파일은 고치지 않습니다. 원문이 달라진 값만 overrides 에 남기고 화면이 덧씌웁니다.
- 읽지 못했거나 값이 이상하면 반영하지 않고 held(반영 예정) 또는 ok=False(확인 필요)로 둡니다.
- 대상: 일반관세 - 미국(USITC HTS), EU(EU 관보의 결합품목분류), 중국(재정부 세칙 PDF),
      CBAM 기본 배출계수·벤치마크(EU 관보 데이터),
      원문 변경 감지만 - 멕시코·인도·한국 (기준 표식은 watch.json).
"""
import re
import json
import time
import subprocess
import tempfile
import html as html_lib
import datetime as dt
import urllib.parse
import urllib.request

SPARQL_URL = "https://publications.europa.eu/webapi/rdf/sparql"
ACT_URL = "https://publications.europa.eu/resource/celex/"
DV_BASE, BM_BASE = "32025R2621", "32025R2620"
COUNTRIES = {"KR": "Korea, Republic of", "CN": "China", "IN": "India", "MX": "Mexico", "US": "United States"}
US_JUMP = 10.0          # 세율이 이보다 크게(%p) 바뀌면 자동 반영하지 않음
CBAM_RATIO = (0.5, 2.0)  # 배출계수·벤치마크가 이 범위를 벗어나 바뀌면 자동 반영하지 않음


def _first_seen(prev_list, key, today):
    for p in prev_list or []:
        if p.get("key") == key and p.get("first_seen"):
            return p["first_seen"]
    return today


# ── 미국 일반관세 ────────────────────────────────────────────
def parse_us_rate(text):
    t = re.sub(r"<[^>]+>", "", text or "").strip()
    if t == "Free":
        return 0.0
    m = re.fullmatch(r"(\d+(?:\.\d+)?)%", t)
    return float(m.group(1)) if m else None


def _us_lookup(rows, code):
    """(원문 세율 문구, 코드 존재 여부). 10단위 세번은 세율이 상위(8단위)에 있습니다."""
    digits = re.sub(r"\D", "", code)
    by = {re.sub(r"\D", "", r.get("htsno") or ""): r for r in rows or []}
    if digits not in by:
        return None, False
    for n in (len(digits), 8):
        row = by.get(digits[:n])
        if row and (row.get("general") or "").strip():
            return row["general"], True
    return None, True


def check_us(cfg, rows_by_hs6, prev, today):
    prev = prev or {}
    changes, missing = [], []
    old_list = prev.get("changes")
    failed = False
    for p in cfg.get("products", []):
        hs6 = p.get("hs6")
        codes = (p.get("sub_codes") or {}).get("US") or []
        if not codes:
            continue
        rows = rows_by_hs6.get(hs6)
        if not rows:
            failed = True
            continue
        for i, sc in enumerate(codes):
            key = f"{hs6}|{sc['code']}"
            raw, exists = _us_lookup(rows, sc["code"])
            if not exists:
                missing.append(sc["code"])
                continue
            new, old = parse_us_rate(raw), float(sc["mfn_rate"])
            if new is not None and abs(new - old) < 0.001:
                continue
            reason = ""
            if new is None:
                reason = "세율 표기를 읽지 못함"
            elif abs(new - old) > US_JUMP:
                reason = "변동 폭이 커서 확인 필요"
            elif p.get("is_primary") or hs6 == "8708.94":
                reason = "합산 적용세율을 함께 고쳐야 해 확인 필요"
            changes.append({"key": key, "hs6": hs6, "code": sc["code"], "old": old, "new": new,
                            "raw": re.sub(r"<[^>]+>", "", raw or "").strip(), "status": "held" if reason else "applied",
                            "reason": reason, "first_seen": _first_seen(old_list, key, today)})
    if failed:  # 일부를 못 읽으면 이전 변경분은 유지
        have = {c["key"] for c in changes}
        changes += [c for c in (old_list or []) if c["key"] not in have]
    return {"ok": not failed and not missing, "checked_at": today, "missing": missing, "changes": changes,
            "source": "https://hts.usitc.gov/"}


# ── EU CBAM ──────────────────────────────────────────────────
def celex_of(act):
    """'2025/2621' → '32025R2621'"""
    y, n = act.split("/")
    return f"3{y}R{int(n):04d}"


def list_acts(get):
    """기본값·벤치마크 규정을 개정·정정한 법령 목록."""
    values = " ".join(f'"{c}"^^<http://www.w3.org/2001/XMLSchema#string>' for c in (DV_BASE, BM_BASE))
    query = f"""PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT DISTINCT ?celex ?base ?date WHERE {{
 VALUES ?base {{ {values} }}
 ?b cdm:resource_legal_id_celex ?base . ?a ?rel ?b . ?a cdm:resource_legal_id_celex ?celex .
 OPTIONAL {{ ?a cdm:work_date_document ?date }}
 FILTER(?rel IN (cdm:resource_legal_amends_resource_legal, cdm:resource_legal_corrects_resource_legal))
}}"""
    url = SPARQL_URL + "?" + urllib.parse.urlencode({"query": query, "format": "application/sparql-results+json"})
    rows = json.loads(get(url, headers={"Accept": "application/sparql-results+json"}, timeout=90))
    acts = [{"celex": r["celex"]["value"], "base": r["base"]["value"], "date": r.get("date", {}).get("value", "")}
            for r in rows["results"]["bindings"]]
    if not any(a["celex"] == "32026R1740" for a in acts):
        raise RuntimeError("개정 법령 목록을 확인하지 못함")
    return sorted(acts, key=lambda a: (a["date"], a["celex"]))


def _text(fragment):
    return " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", fragment)).replace("\xa0", " ").split())


def table_rows(doc):
    return [[_text(c) for c in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", tr, re.S)]
            for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr>", doc, re.S)]


def _num(s):
    return float(s.replace(",", ".")) if re.fullmatch(r"\d+,\d+", s or "") else None


def _find(table, cn):
    for n in (8, 6, 4):
        if cn[:n] in table:
            return table[cn[:n]]
    return None


def applies_from(doc, fallback):
    m = re.search(r"shall apply from (\d{1,2} [A-Z][a-z]+ \d{4})", _text(doc))
    if not m:
        return fallback
    return dt.datetime.strptime(m.group(1), "%d %B %Y").date().isoformat()


def parse_dv(doc, codes):
    """(값 {(cn, 국가): (직접배출, 생산경로)}, 읽지 못한 항목). 화면의 5개국·CN코드만 봅니다."""
    tables, current = {}, None
    for c in table_rows(doc):
        if len(c) == 1:
            current = next((k for k, name in COUNTRIES.items() if c[0].startswith(name)), None)
        elif current and len(c) >= 5:
            tables.setdefault(current, {})[c[0].replace(" ", "")] = c
    values, problems = {}, []
    # 국가명이 부속서 I 에 있는데 표를 못 읽었으면 "영향 없음"으로 넘기지 않습니다.
    text = _text(doc)
    start = text.find("ANNEX")
    end = text.find("ANNEX II", start + 1)
    annex = text[start:end if end > 0 else len(text)]
    for cc, name in COUNTRIES.items():
        if cc not in tables:
            if re.search(r"\b" + re.escape(name) + r"\b", annex):
                problems.append(f"{cc} 표를 읽지 못함")
            continue
        for code in codes:
            row = _find(tables[cc], code["cn"].replace(" ", ""))
            if not row:
                continue
            v = _num(row[2])
            if v is None:
                problems.append(f"{code['cn']} {cc} 값을 읽지 못함")
            else:
                values[(code["cn"], cc)] = (v, row[-1])
    return values, problems


def parse_bm(doc, codes):
    """(값 {(cn, 국가 또는 연도 또는 ''): 값}, 읽지 못한 항목). Column B 의 생산경로 글자로 고릅니다."""
    table = {c[0].replace(" ", ""): c for c in table_rows(doc) if len(c) >= 4}
    values, problems = {}, []
    for code in codes:
        row = table.get(code["cn"].replace(" ", ""))
        if not row:
            continue
        found = {(m[1], m[2] or ""): _num(m[0])
                 for m in re.findall(r"(\d+,\d+) \(([A-Z])\)(?:\s?\((\d)\))?", row[3])}
        if "bm_by_country" in code:
            wanted = {cc: (("K" if v > 1 else "L"), "") for cc, v in code["bm_by_country"].items()}
        elif isinstance(code.get("bm"), dict):
            wanted = {"2027": ("F", "1"), "2028": ("F", "2")}
        else:
            wanted = {"": ("C", "")}
        for slot, route in wanted.items():
            if found.get(route) is None:
                problems.append(f"{code['cn']} 벤치마크를 읽지 못함")
                break
            values[(code["cn"], slot)] = found[route]
    return values, problems


def _odd(old, new):
    return new <= 0 or not (CBAM_RATIO[0] <= new / old <= CBAM_RATIO[1])


def check_cbam(cbam, get, prev, today):
    prev = prev or {}
    try:
        acts = list_acts(get)
        basis = cbam["ef_basis"]
        known = {celex_of(a) for a in basis["acts"]} | set(basis.get("reviewed", []))
        codes = cbam["codes"]
        by_cn = {c["cn"]: c for c in codes}
        out, overrides = [], {}
        for act in acts:
            if act["celex"] in known:
                continue
            seen = _first_seen(prev.get("acts"), act["celex"], today)
            item = {"key": act["celex"], "celex": act["celex"], "date": act["date"], "first_seen": seen,
                    "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:" + urllib.parse.quote(act["celex"])}
            try:
                doc = get(ACT_URL + urllib.parse.quote(act["celex"]),
                          headers={"Accept": "application/xhtml+xml", "Accept-Language": "eng"}, timeout=120)
                item["applies"] = applies_from(doc, act["date"])
                is_dv = act["base"] == DV_BASE
                values, problems = parse_dv(doc, codes) if is_dv else parse_bm(doc, codes)
                changed = []
                for (cn, slot), v in values.items():
                    code = by_cn[cn]
                    if is_dv:
                        kind, v = "dv", v[0]
                        old = code["dv"][slot]
                    else:
                        kind = "bm"
                        old = code["bm_by_country"][slot] if "bm_by_country" in code else (code["bm"][slot] if slot else code["bm"])
                    if abs(v - old) < 0.0005:
                        continue
                    if _odd(old, v):
                        problems.append(f"{cn} {slot} 변동 폭이 커서 확인 필요 ({old} → {v})")
                        continue
                    changed.append({"kind": kind, "cn": cn, "slot": slot, "old": old, "new": v,
                                    "from": item["applies"], "act": act["celex"]})
                for c in changed:
                    overrides[(c["kind"], c["cn"], c["slot"])] = c
                item["count"] = len(changed)
                if problems:
                    item.update(status="held", reason="; ".join(problems[:3]))
                elif changed:
                    item["status"] = "applied"
                elif is_dv:
                    item["status"] = "no_effect"
                else:  # 벤치마크 규정은 산식이 바뀔 수 있어 값이 같아도 확인 대상
                    item.update(status="held", reason="산정 규정 개정, 내용 확인 필요")
            except Exception as e:
                item.update(status="held", reason=f"원문을 읽지 못함 ({type(e).__name__})", applies=act["date"], count=0)
            out.append(item)
        return {"ok": True, "checked_at": today, "acts": out, "overrides": list(overrides.values()),
                "source": "EU 관보 데이터(publications.europa.eu)"}
    except Exception as e:
        print(f"  CBAM 개정 확인 실패: {e}", flush=True)
        return {"ok": False, "checked_at": today, "acts": prev.get("acts", []),
                "overrides": prev.get("overrides", []), "source": "EU 관보 데이터(publications.europa.eu)"}


# ── 공통: 코드별 세율 비교 (EU·중국) ─────────────────────────
def _compare(cfg, imp, lookup, prev, today, applies, source_doc):
    """lookup(code) → ("rate", 값) | ("odd", 원문 문구) | ("missing", "") | None(이 문서에는 없음)"""
    changes, missing = [], []
    old_list = (prev or {}).get("changes")
    for p in cfg.get("products", []):
        hs6 = p.get("hs6")
        for sc in (p.get("sub_codes") or {}).get(imp) or []:
            got = lookup(sc["code"])
            if got is None:
                continue
            kind, val = got
            if kind == "missing":
                missing.append(sc["code"])
                continue
            old, key = float(sc["mfn_rate"]), f"{hs6}|{sc['code']}"
            new = val if kind == "rate" else None
            if new is not None and abs(new - old) < 0.001:
                continue
            reason = ""
            if new is None:
                reason = "세율 표기를 읽지 못함"
            elif abs(new - old) > US_JUMP:
                reason = "변동 폭이 커서 확인 필요"
            elif p.get("is_primary") or hs6 == "8708.94":
                reason = "합산 적용세율을 함께 고쳐야 해 확인 필요"
            changes.append({"key": key, "hs6": hs6, "code": sc["code"], "old": old, "new": new,
                            "raw": "" if new is not None else str(val), "status": "held" if reason else "applied",
                            "reason": reason, "from": applies, "doc": source_doc,
                            "first_seen": _first_seen(old_list, key, today)})
    return changes, missing


# ── EU 일반관세 (결합품목분류, 규정 2658/87 부속서) ──────────────
EU_BASE = "31987R2658"


def parse_eu_rate(text):
    t = re.sub(r"\(\s*\d+\s*\)", "", text or "").strip()
    if t == "Free":
        return 0.0
    return float(t.replace(",", ".")) if re.fullmatch(r"\d+(?:,\d+)?", t) else None


def list_eu_acts(get, since):
    query = f"""PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT DISTINCT ?celex ?date WHERE {{
 ?b cdm:resource_legal_id_celex "{EU_BASE}"^^<http://www.w3.org/2001/XMLSchema#string> .
 ?a cdm:resource_legal_amends_resource_legal ?b ; cdm:resource_legal_id_celex ?celex ; cdm:work_date_document ?date .
 FILTER(?date >= "{since}"^^<http://www.w3.org/2001/XMLSchema#date>)
}}"""
    url = SPARQL_URL + "?" + urllib.parse.urlencode({"query": query, "format": "application/sparql-results+json"})
    rows = json.loads(get(url, headers={"Accept": "application/sparql-results+json"}, timeout=90))
    acts = [{"celex": r["celex"]["value"], "date": r["date"]["value"]} for r in rows["results"]["bindings"]]
    if not acts:
        raise RuntimeError("개정 법령 목록을 확인하지 못함")
    return sorted(acts, key=lambda a: (a["date"], a["celex"]))


def eu_lookup(doc):
    rows = table_rows(doc)
    table = {}
    for c in rows:
        d = re.sub(r"\D", "", c[0].split("(")[0]) if c else ""
        if len(c) >= 3 and len(d) == 8:
            table.setdefault(d, c[2])
    full, text = len(table) > 5000, _text(doc)

    def look(code):
        d = re.sub(r"\D", "", code)[:8]
        if d in table:
            v = parse_eu_rate(table[d])
            return ("rate", v) if v is not None else ("odd", table[d])
        if full:
            return ("missing", "")
        if f"{d[:4]} {d[4:6]} {d[6:]}" in text:
            return ("odd", "개정문에 언급")
        return None
    return look


def check_eu(cfg, get, watch, prev, today):
    prev = prev or {}
    source = "https://eur-lex.europa.eu/oj/direct-access.html"
    try:
        acts = [a for a in list_eu_acts(get, watch["since"]) if a["celex"] not in watch["known"]]
        merged, missing, notices = {}, [], []
        for act in acts:
            url = "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:" + act["celex"]
            doc = get(ACT_URL + act["celex"], headers={"Accept": "application/xhtml+xml", "Accept-Language": "eng"},
                      timeout=180)
            applies = applies_from(doc, act["date"])
            changes, miss = _compare(cfg, "PL", eu_lookup(doc), prev, today, applies, act["celex"])
            for c in changes:
                merged[c["key"]] = c
            missing += miss
            source = url
            notices.append({"celex": act["celex"], "applies": applies, "count": len(changes), "url": url,
                            "first_seen": _first_seen([{"key": n.get("celex"), **n} for n in prev.get("acts", [])],
                                                      act["celex"], today)})
        return {"ok": not missing, "checked_at": today, "missing": sorted(set(missing)),
                "changes": list(merged.values()), "acts": notices, "source": source}
    except Exception as e:
        print(f"  EU 관세 확인 실패: {e}", flush=True)
        return {"ok": False, "checked_at": today, "missing": [], "changes": prev.get("changes", []),
                "acts": prev.get("acts", []), "source": source}


# ── 중국 일반관세 (재정부 세칙 PDF와 공지 목록) ───────────────
CN_LIST = "https://gss.mof.gov.cn/gzdt/zhengcefabu/"


def download(url, path, timeout=300):
    req = urllib.request.Request(url, headers={"User-Agent": "tariff-dashboard/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r, open(path, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)


def pdf_text(url):
    with tempfile.TemporaryDirectory() as d:
        download(url, f"{d}/a.pdf")
        subprocess.run(["pdftotext", "-layout", f"{d}/a.pdf", f"{d}/a.txt"], check=True, capture_output=True)
        with open(f"{d}/a.txt", encoding="utf-8") as f:
            return f.read()


def cn_lookup(text):
    table = {}
    for line in text.split("\n"):
        m = re.match(r"\s*\d+\s+(\d{4})\.(\d{4})\s.*?\s(\d+(?:\.\d+)?)\s+\d+(?:\.\d+)?\s+东盟", line)
        if m:
            table[m[1] + m[2]] = float(m[3])
    if len(table) < 5000:
        raise RuntimeError("세칙 표를 읽지 못함")

    def look(code):
        d = re.sub(r"\D", "", code)[:8]
        if d in table:
            return ("rate", table[d])
        same = {v for k, v in table.items() if k.startswith(d[:6])} if d[6:] == "00" else set()
        return ("rate", same.pop()) if len(same) == 1 else ("missing", "")
    return look


def check_cn(cfg, get, watch, prev, today, read_pdf=pdf_text):
    prev = prev or {}
    try:
        page = get(CN_LIST, timeout=60)
        links = re.findall(r'<a href="\./(\d{6}/t\d+_\d+\.htm)"[^>]*title="([^"]+)"', page)
        if not links:
            raise RuntimeError("공지 목록을 읽지 못함")
        notices, changes, missing = [], prev.get("changes", []), prev.get("missing", [])
        year = watch["schedule_year"]
        for path, title in links:
            if path in watch["seen"] or not re.search("关税|进出口税则", title):
                continue
            url = CN_LIST + path
            notices.append({"key": path, "title": title, "url": url,
                            "first_seen": _first_seen(prev.get("notices"), path, today)})
            m = re.search(r"进出口税则（(\d{4})）", title)
            if m and int(m[1]) > year:
                pdfs = re.findall(r'href="\./([^"]+\.pdf)"', get(url, timeout=60))
                text = read_pdf(url.rsplit("/", 1)[0] + "/" + pdfs[0])
                changes, missing = _compare(cfg, "CN", cn_lookup(text), prev, today, f"{m[1]}-01-01", url)
        return {"ok": not missing, "checked_at": today, "missing": missing, "changes": changes,
                "notices": notices, "source": CN_LIST}
    except Exception as e:
        print(f"  중국 관세 확인 실패: {e}", flush=True)
        return {"ok": False, "checked_at": today, "missing": [], "changes": prev.get("changes", []),
                "notices": prev.get("notices", []), "source": CN_LIST}


# ── 원문 변경 감지만 (멕시코·인도·한국) ───────────────────────
def last_modified(url):
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "tariff-dashboard/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.headers.get("Last-Modified") or ""


def _retry(fn, tries=4, wait=8):
    for i in range(tries):
        try:
            return fn()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(wait)


def check_watch(get, watch, prev, today, head=last_modified, wait=8):
    """기준 표식(watch.json)과 다르면 changed, 읽지 못하면 failed."""
    prev, out = prev or {}, {}

    def files(entry):
        changed = []
        for url, known in entry["files"].items():
            now = _retry(lambda: head(url), wait=wait)
            if not now:
                raise RuntimeError("수정일 없음")
            if now != known:
                changed.append(f"{url.rsplit('/', 1)[-1]} 수정 {now}")
        return changed

    def kr(entry):
        name = json.loads(_retry(lambda: get(entry["url"], tries=1), wait=wait)).get("alternateName", "")
        if not name:
            raise RuntimeError("파일명 없음")
        return [] if name == entry["name"] else [f"새 파일 {name}"]

    for cc, entry in watch.items():
        try:
            diff = kr(entry) if "name" in entry else files(entry)
            item = {"status": "changed" if diff else "ok", "detail": diff}
        except Exception as e:
            print(f"  {cc} 원문 확인 실패: {e}", flush=True)
            old = prev.get(cc) or {}
            fails = old.get("fails", 1 if old.get("status") == "failed" else 0) + 1
            # 이미 감지한 변경은 접속 실패로 지우지 않는다
            item = ({"status": "changed", "detail": old.get("detail", [])} if old.get("status") == "changed"
                    else {"status": "failed", "detail": []})
            item["fails"] = fails
        item.update(url=entry.get("page") or entry["url"], checked_at=today)
        if item["status"] == "changed":
            item["first_seen"] = (prev.get(cc) or {}).get("first_seen") or today
        out[cc] = item
    return out
