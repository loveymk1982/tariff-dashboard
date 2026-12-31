#!/usr/bin/env python3
"""글로벌 관세 대시보드 데이터 수집 스크립트.
Python 3.12 표준 라이브러리만 사용합니다 (외부 패키지 불필요).
- 사내 기준: config.json
- 무료 자동 연동(키 불필요): USITC HTS REST API, Frankfurter(ECB) 환율 API, 언론사 직통 RSS
- 선택 연동(Secrets 설정 시 자동 활성화): GEMINI_API_KEY, WTO_API_KEY, UNIPASS_API_KEY
"""
import os
import re
import json
import time
import html as html_lib
import datetime as dt
import urllib.request
import urllib.error
import urllib.parse
import xml.etree.ElementTree as ET

import auto

KST = dt.timezone(dt.timedelta(hours=9))
NOW = dt.datetime.now(KST)
TODAY = NOW.date()
CFG_PATH = "config.json"
OUT_PATH = "data.json"
UA = {"User-Agent": "namyang-tariff-dashboard/1.0"}

DIRECT_RSS_FEEDS = (
    ("연합뉴스", "https://www.yna.co.kr/rss/economy.xml"),
    ("연합뉴스", "https://www.yna.co.kr/rss/industry.xml"),
    ("한국경제", "https://www.hankyung.com/feed/economy"),
    ("한국경제", "https://www.hankyung.com/feed/international"),
    ("조선비즈", "https://biz.chosun.com/arc/outboundfeeds/rss/category/economy/?outputType=xml"),
    ("파이낸셜뉴스", "https://www.fnnews.com/rss/r20/fn_realnews_industry.xml"),
    ("머니투데이", "https://rss.mt.co.kr/mt_news.xml"),
)

TARIFF_KEYWORDS = (
    "관세", "자동차 관세", "차부품", "자동차 부품", "232조", "301조", "USMCA",
    "CBAM", "탄소국경", "FTA", "상호관세", "통상", "멕시코", "인도", "EU", "원산지",
)

TRUSTED_MEDIA = (
    "연합뉴스", "연합인포맥스", "한국경제", "매일경제", "서울경제",
    "머니투데이", "이데일리", "조선비즈", "파이낸셜뉴스", "아시아경제", "뉴스1", "뉴시스",
)

GEMINI_MODELS = ("gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash")


def http_get(url, headers=None, tries=3, timeout=20):
    err = None
    host = urllib.parse.urlparse(url).netloc
    req_headers = {**UA, **(headers or {})}
    for i in range(tries):
        try:
            t0 = time.time()
            req = urllib.request.Request(url, headers=req_headers)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = r.read().decode("utf-8", errors="replace")
            print(f"  [OK] {host} ({time.time() - t0:.1f}s)", flush=True)
            return body
        except Exception as e:
            err = e
            print(f"  [RETRY {i+1}] {host}: {type(e).__name__} {getattr(e, 'code', '')}", flush=True)
            time.sleep(2 * (i + 1))
    code = getattr(err, "code", "")
    raise RuntimeError(f"{type(err).__name__} {code}".strip())


def fetch_fx_rates():
    """Frankfurter(ECB) 최신 기준환율 (USD 기준 6개국 통화)."""
    url = "https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW,MXN,CNY,INR,EUR"
    data = json.loads(http_get(url, tries=2, timeout=15))
    rates = data.get("rates") or {}
    rates["USD"] = 1.0
    return {
        "base": "USD",
        "date": data.get("date") or TODAY.isoformat(),
        "source": "ECB 기준환율 (Frankfurter API)",
        "rates": {k: round(float(v), 4) for k, v in rates.items()},
    }


def fetch_usitc_hts(hs_prefixes, raw_rows=None):
    """미국 USITC HTS 공식 REST API (키 불필요)로 8708.94 등 세번별 공식 MFN·FTA 조회."""
    results = {}
    for hs6 in hs_prefixes:
        q = urllib.parse.quote(hs6)
        url = f"https://hts.usitc.gov/reststop/search?keyword={q}"
        try:
            raw = json.loads(http_get(url, headers={"Accept": "application/json"}, tries=2, timeout=20))
            items = raw.get("results") if isinstance(raw, dict) else raw
            if raw_rows is not None:
                raw_rows[hs6] = items or []
            matched = []
            for row in (items or []):
                htsno = (row.get("htsno") or "").strip()
                if not htsno.startswith(hs6):
                    continue
                gen = re.sub(r"<[^>]+>", "", (row.get("general") or "")).strip()
                spc = re.sub(r"<[^>]+>", "", (row.get("special") or "")).strip()
                oth = re.sub(r"<[^>]+>", "", (row.get("other") or "")).strip()
                desc = re.sub(r"<[^>]+>", "", (row.get("description") or "")).strip()
                if gen or spc or len(htsno) >= 10:
                    matched.append({
                        "htsno": htsno,
                        "description": desc[:140],
                        "general": gen or "-",
                        "special": spc or "-",
                        "other": oth or "-",
                    })
            results[hs6] = {
                "checked_at": NOW.isoformat(timespec="minutes"),
                "count": len(matched),
                "items": matched[:12],
                "source": "USITC Harmonized Tariff Schedule REST API",
            }
        except Exception as e:
            results[hs6] = {
                "checked_at": NOW.isoformat(timespec="minutes"),
                "error": str(e),
                "items": [],
                "source": "USITC Harmonized Tariff Schedule REST API",
            }
    return results


def fetch_unipass_fx(api_key):
    """한국 관세청 UNI-PASS 주간 과세환율 API (UNIPASS_API_KEY 설정 시 선택 연동)."""
    if not api_key:
        return None
    d = TODAY.strftime("%Y%m%d")
    url = (
        "https://unipass.customs.go.kr:38010/ext/rest/trifFxrtInfoQry/retrieveTrifFxrtInfo"
        f"?crkyCn={urllib.parse.quote(api_key)}&qryYymmDd={d}&imexTp=2"
    )
    xml_text = http_get(url, tries=2, timeout=15)
    root = ET.fromstring(xml_text)
    out = {}
    for item in root.findall(".//trifFxrtInfoQryRsltVo"):
        cur = (item.findtext("currSgn") or "").strip()
        val = (item.findtext("fxrt") or "").strip()
        if cur in ("USD", "EUR", "CNY", "INR", "MXN") and val:
            out[cur] = float(val)
    return {"date": TODAY.isoformat(), "source": "관세청 UNI-PASS 수입 과세환율", "rates_krw": out} if out else None


def fetch_wto_check(api_key):
    """WTO Timeseries API (WTO_API_KEY 설정 시 6개국 자동차부품 MFN 평균 참고 조회)."""
    if not api_key:
        return None
    # Reporter codes: KR=410, US=840, EU=918, CN=156, IN=356, MX=484
    url = (
        "https://api.wto.org/timeseries/v1/data"
        "?i=TP_A_0010&r=410,840,918,156,356,484&ps=2023-2026&fmt=json&mode=codes&max=50"
    )
    body = http_get(url, headers={"Ocp-Apim-Subscription-Key": api_key}, tries=2, timeout=20)
    data = json.loads(body)
    rows = data.get("Dataset") or []
    latest = {}
    for r in rows:
        rep = str(r.get("ReportingEconomyCode") or "")
        yr = r.get("Year")
        val = r.get("Value")
        if rep and val is not None:
            if rep not in latest or (yr or 0) >= latest[rep]["year"]:
                latest[rep] = {"year": yr, "mfn_avg": round(float(val), 2)}
    return {
        "checked_at": NOW.isoformat(timespec="minutes"),
        "source": "WTO Timeseries API (TP_A_0010)",
        "economies": latest,
    }


def fetch_tariff_news(limit=6):
    """언론사 직통 RSS 우선 수집 → 부족 시 Google News KR RSS 폴백."""
    candidates, seen = [], set()
    for source, url in DIRECT_RSS_FEEDS:
        try:
            xml_text = http_get(url, tries=1, timeout=12)
            root = ET.fromstring(xml_text)
            for item in root.findall(".//item")[:40]:
                title = (item.findtext("title") or "").strip()
                link = (item.findtext("link") or "").strip()
                pub = (item.findtext("pubDate") or "").strip()
                desc = (item.findtext("description") or "").strip()
                if not title or not link.startswith("http") or link in seen:
                    continue
                blob = f"{title} {desc[:120]}".lower()
                hits = sum(2 for kw in TARIFF_KEYWORDS if kw.lower() in title.lower())
                hits += sum(1 for kw in TARIFF_KEYWORDS if kw.lower() in blob)
                # 자동차/관세/통상 가중치
                if ("관세" in title or "fta" in title.lower() or "cbam" in title.lower()) and hits >= 2:
                    seen.add(link)
                    candidates.append((-hits, {"title": title[:88], "source": source, "url": link, "pub": pub[:16]}))
        except Exception as e:
            print(f"  [rss:{source}] 생략: {e}", flush=True)

    candidates.sort(key=lambda x: x[0])
    picked, used_src = [], set()
    for _, row in candidates:
        if row["source"] not in used_src:
            used_src.add(row["source"])
            picked.append(row)
        if len(picked) >= limit:
            break

    if len(picked) < 3:
        q = urllib.parse.quote('"자동차 관세" OR "미국 관세 232조" OR "CBAM" OR "USMCA" OR "인도 EU FTA" when:14d')
        g_url = f"https://news.google.com/rss/search?q={q}&hl=ko&gl=KR&ceid=KR:ko"
        try:
            root = ET.fromstring(http_get(g_url, tries=1, timeout=15))
            for item in root.findall(".//item")[:15]:
                raw_title = (item.findtext("title") or "").strip()
                link = (item.findtext("link") or "").strip()
                pub = (item.findtext("pubDate") or "").strip()
                src_el = item.find("source")
                source = (src_el.text or "").strip() if src_el is not None else "뉴스"
                if " - " in raw_title:
                    raw_title, tail = raw_title.rsplit(" - ", 1)
                    if source == "뉴스":
                        source = tail.strip()
                if raw_title and link.startswith("http") and raw_title not in seen:
                    if any(bad in raw_title or bad in source for bad in ("다나와", "견적", "가격비교", "중고차", "렌터카")):
                        continue
                    seen.add(raw_title)
                    picked.append({"title": raw_title[:88], "source": source[:20], "url": link, "pub": pub[:16]})
                if len(picked) >= limit:
                    break
        except Exception as e:
            print(f"  [google_news] 생략: {e}", flush=True)

    return picked[:limit]


def summarize_news_gemini(api_key, news_items):
    """GEMINI_API_KEY 설정 시 자동차 부품 관세 브리핑 3줄 요약 생성."""
    if not api_key or not news_items:
        return []
    lines = [f"[{i}] {n['title']} | {n['source']} | {n['pub']}" for i, n in enumerate(news_items)]
    prompt = (
        f"오늘(KST): {TODAY.isoformat()}\n"
        "역할: 한국·멕시코·인도·폴란드(EU)·중국에 생산법인을 두고 미국에 수출하는 자동차 부품회사(HS 8708.94)의 관세·통상 브리핑 담당자.\n"
        "아래 최신 기사 중 당사 글로벌 법인 관세·FTA·CBAM·미국 통상 정책에 가장 중요한 2~3건을 골라 각 1문장(40~58자, 명사형 종결)으로 요약하라.\n"
        "기사 목록:\n" + "\n".join(lines) + "\n\n"
        'JSON 배열로만 응답: [{"idx":0,"summary":"요약 1문장","tag":"미국관세|EU·CBAM|FTA|멕시코|인도|중국"}]'
    )
    payload = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
    }).encode("utf-8")
    for model in GEMINI_MODELS:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        try:
            req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json", **UA}, method="POST")
            with urllib.request.urlopen(req, timeout=30) as r:
                body = json.loads(r.read().decode("utf-8"))
            items = json.loads(body["candidates"][0]["content"]["parts"][0]["text"])
            out = []
            for it in (items or [])[:3]:
                idx = it.get("idx")
                if isinstance(idx, int) and 0 <= idx < len(news_items):
                    src = news_items[idx]
                    out.append({
                        "tag": str(it.get("tag") or "통상")[:12],
                        "summary": str(it.get("summary") or src["title"])[:80],
                        "source": src["source"],
                        "url": src["url"],
                        "pub": src["pub"],
                    })
            if out:
                return out
        except Exception as e:
            print(f"  [Gemini:{model}] 실패: {e}", flush=True)
    return []


CBAM_PRICE_URL = "https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/price-cbam-certificates_en"


def parse_cbam_price(page):
    """EU 집행위 분기별 CBAM 인증서 가격표에서 발표된 최신 행을 읽는다."""
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", page, re.S):
        cells = [html_lib.unescape(re.sub(r"<[^>]+>", " ", c)).replace("\xa0", " ").strip()
                 for c in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]
        if len(cells) < 3:
            continue
        q = re.fullmatch(r"Q([1-4])\s+(20\d\d)", cells[0])
        v = re.fullmatch(r"\d{2,3}\.\d{1,2}", cells[2].replace("€", "").strip())
        if not (q and v and 20 <= float(v.group()) <= 300):
            continue
        published = dt.datetime.strptime(" ".join(cells[1].split()), "%d %B %Y").date()
        rows.append({
            "key": (int(q.group(2)), int(q.group(1))),
            "price": float(v.group()),
            "label": f"{q.group(2)}년 {q.group(1)}분기",
            "published": published.isoformat(),
        })
    if not rows:
        raise RuntimeError("가격표를 찾지 못함(페이지 형식 변경 가능)")
    latest = max(rows, key=lambda r: r.pop("key"))
    return latest


CBAM_ACTS_URL = "https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/cbam-legislation-and-guidance_en"


def parse_default_value_acts(page):
    """법령 목록에서 '기본값(default values)' 시행규정 번호를 모은다. 값은 고치지 않고 새 규정 감지에만 쓴다."""
    text = " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", page)).replace("\xa0", " ").split())
    acts = set(re.findall(
        r"Implementing Regulation \(EU\) (20\d\d/\d+)(?:(?!Regulation \()[^.;]){0,100}?default values", text))
    if "2025/2621" not in acts:
        raise RuntimeError("기본값 규정 목록을 찾지 못함(페이지 형식 변경 가능)")
    return sorted(acts)


def main():
    print(f"관세 대시보드 데이터 수집 시작 ({NOW.isoformat(timespec='minutes')})", flush=True)
    prev = {}
    if os.path.exists(OUT_PATH):
        try:
            prev = json.load(open(OUT_PATH, encoding="utf-8"))
        except Exception:
            prev = {}

    cfg = json.load(open(CFG_PATH, encoding="utf-8"))
    errors = []

    # 1. 실시간 환율 (Frankfurter ECB)
    fx = prev.get("fx") or {
        "base": "USD",
        "date": TODAY.isoformat(),
        "source": "기본 참고 환율 (오프라인 폴백)",
        "rates": {"USD": 1.0, "KRW": 1380.0, "MXN": 19.5, "CNY": 7.25, "INR": 84.5, "EUR": 0.92},
        "stale": True,
    }
    try:
        fx = fetch_fx_rates()
    except Exception as e:
        errors.append(f"환율 API: {e}")
        fx = dict(fx, stale=True)

    # CBAM 인증서 가격 (EU 집행위), 실패 시 이전값 유지
    cbam_price = prev.get("cbam_price")
    try:
        cbam_price = dict(parse_cbam_price(http_get(CBAM_PRICE_URL)),
                          checked_at=TODAY.isoformat(), source=CBAM_PRICE_URL, ok=True)
    except Exception as e:
        errors.append(f"CBAM 인증서 가격: {e}")
        if cbam_price:
            cbam_price = dict(cbam_price, ok=False)

    # CBAM 기본 배출계수 개정 감지 (cbam.json에 반영해 둔 규정과 비교)
    ef_check = prev.get("ef_check")
    try:
        with open("cbam.json", encoding="utf-8") as f:
            known = set(json.load(f)["ef_basis"]["acts"])
        acts = parse_default_value_acts(http_get(CBAM_ACTS_URL))
        ef_check = {"checked_at": TODAY.isoformat(), "new_acts": [a for a in acts if a not in known],
                    "source": CBAM_ACTS_URL, "ok": True}
    except Exception as e:
        errors.append(f"CBAM 배출계수 개정 확인: {e}")
        ef_check = dict(ef_check or {}, ok=False)

    # 2. 미국 USITC HTS 공식 API 대조
    hs_list = [p["hs6"] for p in cfg.get("products", []) if p.get("hs6")]
    usitc = prev.get("api_checks", {}).get("usitc") or {}
    us_rows = {}
    try:
        got_usitc = fetch_usitc_hts(hs_list, us_rows)
        if any(v.get("items") for v in got_usitc.values()):
            usitc = got_usitc
        else:
            errors.append("USITC HTS API: 조회 결과 없음(이전값 유지)")
    except Exception as e:
        errors.append(f"USITC HTS API: {e}")

    # 원문 대비 변경분 (자동 반영·안내). 기준 파일은 고치지 않는다.
    prev_auto = prev.get("auto") or {}
    with open("cbam.json", encoding="utf-8") as f:
        cbam_base = json.load(f)
    with open("watch.json", encoding="utf-8") as f:
        watch = json.load(f)
    auto_data = {
        "us": auto.check_us(cfg, us_rows, prev_auto.get("us"), TODAY.isoformat()),
        "cbam": auto.check_cbam(cbam_base, http_get, prev_auto.get("cbam"), TODAY.isoformat()),
        "pl": auto.check_eu(cfg, http_get, watch["eu"], prev_auto.get("pl"), TODAY.isoformat()),
        "cn": auto.check_cn(cfg, http_get, watch["cn"], prev_auto.get("cn"), TODAY.isoformat()),
        "watch": auto.check_watch(http_get, watch["files"], prev_auto.get("watch"), TODAY.isoformat()),
    }
    if not auto_data["us"]["ok"]:
        errors.append("미국 일반관세 자동 확인 실패 또는 세번 없음")
    if not auto_data["cbam"]["ok"]:
        errors.append("CBAM 개정 자동 확인 실패")
    for name, key in (("EU", "pl"), ("중국", "cn")):
        if not auto_data[key]["ok"]:
            errors.append(f"{name} 일반관세 자동 확인 실패 또는 세번 없음")
    for cc, w in auto_data["watch"].items():
        if w["status"] == "failed":
            errors.append(f"{cc} 원문 변경 확인 실패")

    # 3. 선택 API: 관세청 UNI-PASS & WTO
    unipass_fx = prev.get("api_checks", {}).get("unipass_fx")
    unipass_key = os.environ.get("UNIPASS_API_KEY", "").strip()
    if unipass_key:
        try:
            unipass_fx = fetch_unipass_fx(unipass_key)
        except Exception as e:
            errors.append(f"UNI-PASS API: {e}")

    wto_check = prev.get("api_checks", {}).get("wto")
    wto_key = os.environ.get("WTO_API_KEY", "").strip()
    if wto_key:
        try:
            wto_check = fetch_wto_check(wto_key)
        except Exception as e:
            errors.append(f"WTO API: {e}")

    # 4. 통상·관세 뉴스 & Gemini 요약
    news = prev.get("news") or []
    brief = prev.get("ai_brief") or []
    try:
        got_news = fetch_tariff_news(limit=6)
        if got_news:
            news = got_news
            g_key = os.environ.get("GEMINI_API_KEY", "").strip()
            if g_key:
                got_brief = summarize_news_gemini(g_key, got_news)
                if got_brief:
                    brief = got_brief
    except Exception as e:
        errors.append(f"통상 뉴스: {e}")

    if not brief and news:
        brief = [
            {"tag": "통상", "summary": n["title"][:70], "source": n["source"], "url": n["url"], "pub": n["pub"]}
            for n in news[:3]
        ]

    out = {
        "generated_at": NOW.isoformat(timespec="minutes"),
        "meta": cfg.get("meta", {}),
        "origin_glossary": cfg.get("origin_glossary", []),
        "countries": cfg.get("countries", {}),
        "products": cfg.get("products", []),
        "importers": cfg.get("importers", {}),
        "notes": cfg.get("notes", []),
        "manual_brief": cfg.get("manual_brief", []),
        "fx": fx,
        "cbam_price": cbam_price,
        "ef_check": ef_check,
        "api_checks": {
            "usitc": usitc,
            "unipass_fx": unipass_fx,
            "wto": wto_check,
        },
        "auto": auto_data,
        "ai_brief": brief,
        "news": news,
        "errors": errors,
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)

    print(f"수집 완료 → {OUT_PATH} (오류 {len(errors)}건)", flush=True)
    for e in errors:
        print(" -", e, flush=True)


if __name__ == "__main__":
    main()
