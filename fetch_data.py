#!/usr/bin/env python3
"""
台股上市櫃處置股與注意股每日爬蟲 + Discord Webhook 推播
資料來源：
- TWSE 臺灣證券交易所 RWD JSON API (上市處置股 / 上市注意股)
- TPEx 證券櫃檯買賣中心 Web JSON API (上櫃處置股 / 上櫃注意股)

僅使用 Python 3 標準庫，無須安裝任何第三方套件。
"""

from __future__ import annotations

import datetime as dt
import html
import json
import os
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

TZ_TAIPEI = dt.timezone(dt.timedelta(hours=8))
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

ROOT_DIR = Path(__file__).resolve().parent.parent
OUTPUT_JSON = ROOT_DIR / "docs" / "data" / "latest.json"
OUTPUT_JS = ROOT_DIR / "docs" / "data" / "latest.js"


def get_taipei_now() -> dt.datetime:
    return dt.datetime.now(TZ_TAIPEI)


def next_business_day(d: dt.date) -> dt.date:
    """回傳下一個工作日（跳過週六、週日）。"""
    nxt = d + dt.timedelta(days=1)
    while nxt.weekday() >= 5:
        nxt += dt.timedelta(days=1)
    return nxt


def fetch_json(url: str, timeout: int = 25) -> Any:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
        },
    )
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw)
    except urllib.error.URLError:
        # 部分台灣官方站台憑證鏈偶有異常，退回不驗證 SSL 重試一次
        unverified = ssl._create_unverified_context()
        with urllib.request.urlopen(req, timeout=timeout, context=unverified) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw)


def roc_to_iso(roc_str: str) -> str | None:
    """將民國日期 (115/12/04 或 115.12.04) 轉為西元 ISO (2026-12-04)。"""
    if not roc_str:
        return None
    m = re.search(r"(\d{2,3})[./-](\d{1,2})[./-](\d{1,2})", roc_str.strip())
    if not m:
        return None
    year = int(m.group(1)) + 1911
    month = int(m.group(2))
    day = int(m.group(3))
    try:
        return dt.date(year, month, day).isoformat()
    except ValueError:
        return None


def parse_period(period_str: str) -> tuple[str | None, str | None]:
    """解析處置起訖時間 (例如 115/12/04～115/12/10 或 115/12/04~115/12/10)。"""
    if not period_str:
        return None, None
    parts = re.split(r"[～~\-－至]+", period_str.strip())
    if len(parts) >= 2:
        return roc_to_iso(parts[0]), roc_to_iso(parts[1])
    single = roc_to_iso(period_str)
    return single, single


def clean_tpex_name(raw_name: str) -> str:
    """移除櫃買中心名稱附帶的相對連結括號，例如 川寶二(../../mainboard/...)。"""
    if not raw_name:
        return ""
    cleaned = re.sub(r"\(\.\./[^)]*\)\s*$", "", raw_name.strip())
    cleaned = re.sub(r"\(https?://[^)]*\)\s*$", "", cleaned)
    return cleaned.strip()


def clean_html_text(text: str) -> str:
    if not text:
        return ""
    s = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def classify_security_type(code: str, name: str) -> str:
    """區分一般個股(stock)、可轉債(cb)、權證/其他(warrant)。"""
    c = (code or "").strip()
    if len(c) == 4:
        return "stock"
    if len(c) == 5 and c.isdigit():
        return "cb"
    if len(c) >= 6:
        if any(k in (name or "") for k in ("購", "售", "牛", "熊", "展")):
            return "warrant"
        return "other"
    return "stock"


def parse_interval(detail_text: str) -> tuple[str, int | None]:
    """從處置內容解析分盤間隔：回傳 (分類標籤, 分鐘數)。"""
    t = detail_text or ""
    # 常見中文與阿拉伯數字對照
    patterns = [
        (r"約每\s*(?:2|二|兩)\s*分鐘", "2分盤", 2),
        (r"約每\s*(?:5|五)\s*分鐘", "5分盤", 5),
        (r"約每\s*(?:20|二十)\s*分鐘", "20分盤", 20),
        (r"約每\s*(?:45|四十五)\s*分鐘", "其他", 45),
        (r"約每\s*(?:60|六十)\s*分鐘", "其他", 60),
    ]
    for pat, label, mins in patterns:
        if re.search(pat, t):
            return label, mins

    m = re.search(r"約每\s*(\d+)\s*分鐘", t)
    if m:
        mins = int(m.group(1))
        if mins in (2, 5, 20):
            return f"{mins}分盤", mins
        return "其他", mins

    return "其他", None


def fetch_twse_disposals(start_date: dt.date, end_date: dt.date) -> list[dict[str, Any]]:
    url = (
        "https://www.twse.com.tw/rwd/zh/announcement/punish"
        f"?response=json&startDate={start_date:%Y%m%d}&endDate={end_date:%Y%m%d}"
    )
    payload = fetch_json(url)
    rows = payload.get("data") or []
    results: list[dict[str, Any]] = []
    for row in rows:
        if len(row) < 9:
            continue
        announce_date = roc_to_iso(str(row[1]))
        code = str(row[2]).strip()
        name = str(row[3]).strip()
        count_str = str(row[4]).strip()
        condition = str(row[5]).strip()
        period_raw = str(row[6]).strip()
        measure = str(row[7]).strip()
        detail = clean_html_text(str(row[8]))
        start_iso, end_iso = parse_period(period_raw)
        interval_group, interval_minutes = parse_interval(detail)

        results.append(
            {
                "id": f"TWSE-{code}-{announce_date or ''}-{start_iso or ''}",
                "market": "上市",
                "code": code,
                "name": name,
                "securityType": classify_security_type(code, name),
                "announceDate": announce_date,
                "startDate": start_iso,
                "endDate": end_iso,
                "periodRaw": period_raw,
                "count": count_str,
                "condition": condition,
                "measure": measure,
                "intervalGroup": interval_group,
                "intervalMinutes": interval_minutes,
                "detail": detail,
                "closePrice": None,
                "sourceUrl": f"https://www.twse.com.tw/zh/announcement/punish.html",
            }
        )
    return results


def fetch_tpex_disposals(start_date: dt.date, end_date: dt.date) -> list[dict[str, Any]]:
    url = (
        "https://www.tpex.org.tw/www/zh-tw/bulletin/disposal"
        f"?startDate={start_date:%Y/%m/%d}&endDate={end_date:%Y/%m/%d}&response=json"
    )
    payload = fetch_json(url)
    tables = payload.get("tables") or []
    rows = tables[0].get("data", []) if tables else []
    results: list[dict[str, Any]] = []
    for row in rows:
        if len(row) < 9:
            continue
        announce_date = roc_to_iso(str(row[1]))
        code = str(row[2]).strip()
        name = clean_tpex_name(str(row[3]))
        count_str = str(row[4]).strip()
        period_raw = str(row[5]).strip()
        condition = str(row[6]).strip()
        measure = str(row[7]).strip()
        detail = clean_html_text(str(row[8]))
        close_price = str(row[9]).strip() if len(row) > 9 else None
        start_iso, end_iso = parse_period(period_raw)
        interval_group, interval_minutes = parse_interval(detail)

        results.append(
            {
                "id": f"TPEX-{code}-{announce_date or ''}-{start_iso or ''}",
                "market": "上櫃",
                "code": code,
                "name": name,
                "securityType": classify_security_type(code, name),
                "announceDate": announce_date,
                "startDate": start_iso,
                "endDate": end_iso,
                "periodRaw": period_raw,
                "count": count_str,
                "condition": condition,
                "measure": measure,
                "intervalGroup": interval_group,
                "intervalMinutes": interval_minutes,
                "detail": detail,
                "closePrice": close_price if close_price not in ("", "N/A", "-----") else None,
                "sourceUrl": f"https://www.tpex.org.tw/zh-tw/announce/market/disposal.html",
            }
        )
    return results


def fetch_twse_notices(start_date: dt.date, end_date: dt.date) -> list[dict[str, Any]]:
    url = (
        "https://www.twse.com.tw/rwd/zh/announcement/notice"
        f"?response=json&startDate={start_date:%Y%m%d}&endDate={end_date:%Y%m%d}"
    )
    payload = fetch_json(url)
    rows = payload.get("data") or []
    results: list[dict[str, Any]] = []
    for row in rows:
        if len(row) < 6:
            continue
        code = str(row[1]).strip()
        name = str(row[2]).strip()
        count_str = str(row[3]).strip()
        reason = clean_html_text(str(row[4]))
        notice_date = roc_to_iso(str(row[5]))
        close_price = str(row[6]).strip() if len(row) > 6 else None
        pe_ratio = str(row[7]).strip() if len(row) > 7 else None

        results.append(
            {
                "id": f"TWSE-N-{code}-{notice_date or ''}",
                "market": "上市",
                "code": code,
                "name": name,
                "securityType": classify_security_type(code, name),
                "date": notice_date,
                "count": count_str,
                "reason": reason,
                "closePrice": close_price if close_price not in ("", "N/A", "-----") else None,
                "peRatio": pe_ratio if pe_ratio not in ("", "N/A", "-----") else None,
            }
        )
    return results


def fetch_tpex_notices(start_date: dt.date, end_date: dt.date) -> list[dict[str, Any]]:
    url = (
        "https://www.tpex.org.tw/www/zh-tw/bulletin/attention"
        f"?startDate={start_date:%Y/%m/%d}&endDate={end_date:%Y/%m/%d}&response=json"
    )
    payload = fetch_json(url)
    tables = payload.get("tables") or []
    rows = tables[0].get("data", []) if tables else []
    results: list[dict[str, Any]] = []
    for row in rows:
        if len(row) < 6:
            continue
        code = str(row[1]).strip()
        name = clean_tpex_name(str(row[2]))
        count_str = str(row[3]).strip()
        reason = clean_html_text(str(row[4]))
        notice_date = roc_to_iso(str(row[5]))
        close_price = str(row[6]).strip() if len(row) > 6 else None
        pe_ratio = str(row[7]).strip() if len(row) > 7 else None

        results.append(
            {
                "id": f"TPEX-N-{code}-{notice_date or ''}",
                "market": "上櫃",
                "code": code,
                "name": name,
                "securityType": classify_security_type(code, name),
                "date": notice_date,
                "count": count_str,
                "reason": reason,
                "closePrice": close_price if close_price not in ("", "N/A", "-----") else None,
                "peRatio": pe_ratio if pe_ratio not in ("", "N/A", "-----") else None,
            }
        )
    return results


def deduplicate(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: dict[str, dict[str, Any]] = {}
    for item in items:
        seen[item["id"]] = item
    return list(seen.values())


def send_discord_notification(
    webhook_url: str,
    site_url: str,
    disposals: list[dict[str, Any]],
    notices: list[dict[str, Any]],
    target_date: dt.date,
) -> None:
    """透過 Discord Webhook 推播下個交易日的處置股重點名單。"""
    target_iso = target_date.isoformat()

    starting = [d for d in disposals if d.get("startDate") == target_iso]
    ending = [d for d in disposals if d.get("endDate") == target_iso]
    ongoing = [
        d
        for d in disposals
        if d.get("startDate")
        and d.get("endDate")
        and d["startDate"] <= target_iso <= d["endDate"]
    ]

    def fmt_list(items: list[dict[str, Any]], limit: int = 18) -> str:
        if not items:
            return "無"
        lines = []
        for item in items[:limit]:
            mins = f"{item['intervalMinutes']}分盤" if item.get("intervalMinutes") else item["intervalGroup"]
            lines.append(
                f"• **[{item['market']}] {item['code']} {item['name']}**（{mins}｜{item.get('startDate')}～{item.get('endDate')}）"
            )
        if len(items) > limit:
            lines.append(f"…其餘 {len(items) - limit} 檔請至網站查看")
        return "\n".join(lines)

    # 最新一日注意股統計（僅計個股）
    latest_notice_date = max((n["date"] for n in notices if n.get("date")), default=None)
    latest_stock_notices = [
        n for n in notices if n.get("date") == latest_notice_date and n.get("securityType") == "stock"
    ]

    fields = [
        {
            "name": f"🚨 明日新進處置（{len(starting)} 檔）",
            "value": fmt_list(starting),
            "inline": False,
        },
        {
            "name": f"🏁 明日最後一天處置／即將出關（{len(ending)} 檔）",
            "value": fmt_list(ending),
            "inline": False,
        },
        {
            "name": "📊 明日總覽",
            "value": (
                f"• 處置中總計：**{len(ongoing)} 檔**\n"
                f"• 最新注意股（{latest_notice_date or '無'}，個股）：**{len(latest_stock_notices)} 檔**"
            ),
            "inline": False,
        },
    ]

    embed: dict[str, Any] = {
        "title": f"📅 {target_iso} 台股處置股日報",
        "description": f"每日盤後自動彙整上市（TWSE）與上櫃（TPEx）處置股公告。"
        + (f"\n🔗 [開啟處置股月曆網站]({site_url})" if site_url else ""),
        "color": 0xF5B700 if starting else 0x3B82F6,
        "fields": fields,
        "footer": {"text": f"更新時間：{get_taipei_now().strftime('%Y-%m-%d %H:%M')} (TST)"},
    }

    payload = json.dumps({"embeds": [embed]}).encode("utf-8")
    req = urllib.request.Request(
        webhook_url,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        print(f"Discord 推播成功，HTTP {resp.status}")


def main() -> int:
    now = get_taipei_now()
    today = now.date()
    next_td = next_business_day(today)

    # 處置股抓近 75 天至未來 14 天（避免交易所依「處置起始日」篩選而漏掉明日/連假後新進處置）
    disposal_start = today - dt.timedelta(days=75)
    disposal_end = today + dt.timedelta(days=14)
    # 注意股抓近 14 天
    notice_start = today - dt.timedelta(days=14)

    print(f"[{now.isoformat()}] 開始抓取台股處置股 ({disposal_start} ~ {disposal_end}) 與注意股 ({notice_start} ~ {today})...")

    errors: list[str] = []
    disposals: list[dict[str, Any]] = []
    notices: list[dict[str, Any]] = []

    for label, fn in [
        ("TWSE 處置股", lambda: fetch_twse_disposals(disposal_start, disposal_end)),
        ("TPEx 處置股", lambda: fetch_tpex_disposals(disposal_start, disposal_end)),
    ]:
        try:
            items = fn()
            print(f"  ✓ {label}: {len(items)} 筆")
            disposals.extend(items)
        except Exception as exc:
            msg = f"{label} 抓取失敗: {exc}"
            print(f"  ✗ {msg}", file=sys.stderr)
            errors.append(msg)

    for label, fn in [
        ("TWSE 注意股", lambda: fetch_twse_notices(notice_start, today)),
        ("TPEx 注意股", lambda: fetch_tpex_notices(notice_start, today)),
    ]:
        try:
            items = fn()
            print(f"  ✓ {label}: {len(items)} 筆")
            notices.extend(items)
        except Exception as exc:
            msg = f"{label} 抓取失敗: {exc}"
            print(f"  ✗ {msg}", file=sys.stderr)
            errors.append(msg)

    disposals = deduplicate(disposals)
    notices = deduplicate(notices)

    # 依公布日與代號排序（最新在前）
    disposals.sort(key=lambda x: (x.get("announceDate") or "", x.get("startDate") or "", x.get("code") or ""), reverse=True)
    notices.sort(key=lambda x: (x.get("date") or "", int(x["count"]) if str(x.get("count", "")).isdigit() else 0, x.get("code") or ""), reverse=True)

    output = {
        "updatedAt": now.isoformat(),
        "today": today.isoformat(),
        "nextTradingDay": next_td.isoformat(),
        "range": {
            "disposalStart": disposal_start.isoformat(),
            "noticeStart": notice_start.isoformat(),
            "end": today.isoformat(),
        },
        "errors": errors,
        "disposals": disposals,
        "notices": notices,
    }

    OUTPUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    json_str = json.dumps(output, ensure_ascii=False, indent=2)
    OUTPUT_JSON.write_text(json_str, encoding="utf-8")
    OUTPUT_JS.write_text(f"window.__DISPOSAL_DATA__ = {json_str};\n", encoding="utf-8")
    print(f"已寫入 {OUTPUT_JSON} 與 {OUTPUT_JS}（處置股 {len(disposals)} 筆、注意股 {len(notices)} 筆）")

    webhook_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    site_url = os.environ.get("SITE_URL", "").strip()
    skip_notify = os.environ.get("SKIP_DISCORD", "").lower() in ("1", "true", "yes")

    if webhook_url and not skip_notify:
        try:
            send_discord_notification(webhook_url, site_url, disposals, notices, next_td)
        except Exception as exc:
            print(f"Discord 推播失敗: {exc}", file=sys.stderr)
            return 1
    else:
        print("未設定 DISCORD_WEBHOOK_URL（或已略過），本次不發送 Discord 推播。")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
