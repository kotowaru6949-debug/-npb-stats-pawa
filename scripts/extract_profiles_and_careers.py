import os
import sys
import re
import json
import time
from collections import Counter, defaultdict

sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.join(BASE_DIR, "data", "cache")
HAND_CACHE_PATH = os.path.join(BASE_DIR, "data", "handedness_cache.json")
PROFILES_CACHE_PATH = os.path.join(BASE_DIR, "data", "player_profiles_cache.json")

from metrics import safe_int, safe_float, parse_ip
from pawa_eval import score_to_rank, eval_batter_pawa, eval_pitcher_pawa
from fetch_and_build_all_players import resolve_team, calc_batter_sabermetrics, calc_pitcher_sabermetrics

BD_PROF_RE = re.compile(
    r"<td[^>]*class=['\"]prof['\"][^>]*>\s*(\d{4})\.(\d{1,2})\.(\d{1,2})\s*生\s*</td>",
    re.S,
)
BD_FALLBACK_RE = re.compile(r"(\d{4})\.(\d{1,2})\.(\d{1,2})\s*生")
HAND_RE = re.compile(r"[右左両]投[右左両]打")
CAPTION_RE = re.compile(r"<caption[^>]*>(.*?)</caption>", re.I | re.S)
CELL_RE = re.compile(r"<t[hd]\b([^>]*)>(.*?)</t[hd]>", re.I | re.S)
COLSPAN_RE = re.compile(r"colspan\s*=\s*['\"]?(\d+)", re.I)
TAG_RE = re.compile(r"<[^>]+>")
LINK_YEAR_SLUG_RE = re.compile(r"([0-9]{4})/([a-z0-9_\-]+)\.html", re.I)
POS_TAG_RE = re.compile(r"\(([投捕一二三遊外左中右指])\)(\d+)?")
TM_CELL_RE = re.compile(r"<td[^>]*class=['\"]tm['\"][^>]*>(.*?)</td>", re.I | re.S)

LEGACY_TEAM_RULES = [
    (("読売", "巨人"), "巨人"),
    (("阪神", "大阪タイガース"), "阪神"),
    (("南海", "グレートリング"), "南海"),
    (("中日", "中部日本", "名古屋軍"), "中日"),
    (("阪急", "オリックス"), "阪急"),
    (("東急", "急映", "フライヤーズ"), "東急"),
    (("東映",), "東映"),
    (("松竹", "大陽", "太陽ロビンス", "パシフィック"), "松竹"),
    (("西鉄", "クリッパーズ"), "西鉄"),
    (("大映", "金星", "ゴールドスター", "スター"), "大映"),
    (("毎日",), "毎日"),
    (("大毎",), "大毎"),
    (("国鉄", "スワローズ"), "国鉄"),
    (("サンケイ", "アトムズ"), "サンケイ"),
    (("ヤクルト",), "ヤクルト"),
    (("大洋", "ホエールズ", "洋松"), "大洋"),
    (("横浜",), "横浜"),
    (("DeNA", "ベイスターズ"), "DeNA"),
    (("広島", "カープ"), "広島"),
    (("近鉄", "パールス", "バファロー"), "近鉄"),
    (("楽天",), "楽天"),
    (("ロッテ", "マリーンズ"), "ロッテ"),
    (("西武", "ライオンズ"), "西武"),
    (("日本ハム", "ファイターズ"), "日本ハム"),
    (("ダイエー",), "ダイエー"),
    (("ソフトバンク", "ホークス"), "ソフトバンク"),
    (("西日本",), "西日本"),
    (("高橋", "トンボ"), "高橋"),
    (("セネタース", "翼"), "セネタース"),
    (("黒鷲", "大和"), "大和"),
    (("朝日",), "朝日"),
    (("イーグルス",), "黒鷲"),
    (("名古屋",), "名古屋"),
]


def resolve_player_row_team(year, tm_html, tm_text):
    """Resolve team name and league from a player history row."""
    m = LINK_YEAR_SLUG_RE.search(tm_html)
    team_name = "不明"
    league = "セ"
    if m:
        team_name, league = resolve_team(f"{m.group(1)}/{m.group(2)}.html")
    if year < 1950:
        league = "1リーグ"
        if team_name == "不明" or team_name in ("DeNA", "横浜"):
            for keys, abbr in LEGACY_TEAM_RULES:
                if any(k in tm_text for k in keys):
                    team_name = abbr
                    break
            else:
                team_name = tm_text.strip() or "不明"
    elif team_name == "不明":
        for keys, abbr in LEGACY_TEAM_RULES:
            if any(k in tm_text for k in keys):
                team_name = abbr
                break
        else:
            team_name = tm_text.strip() or "不明"
    return team_name, league


def parse_primary_pos(pos_tag):
    positions = POS_TAG_RE.findall(pos_tag or "")
    if not positions:
        return "指"
    pos_counts = Counter()
    for pos, g_str in positions:
        norm = "外" if pos in ("左", "中", "右") else pos
        pos_counts[norm] += int(g_str) if g_str else 1
    return pos_counts.most_common(1)[0][0]


def get_table_col_map_and_rows(html, target_caption):
    for tbl in html.split("<table")[1:]:
        cap_m = CAPTION_RE.search(tbl[:200])
        if not cap_m:
            continue
        if target_caption not in clean_text(cap_m.group(1)):
            continue
        rows = split_rows(tbl)
        header_cells = None
        data_rows = []
        for r in rows:
            head = r[:90]
            if header_cells is None and re.search(r"class=['\"]title['\"]", head, re.I):
                header_cells = expand_row_cells(r)
                continue
            if re.search(r"class=['\"]title2['\"]", head, re.I):
                continue
            if header_cells is not None:
                data_rows.append(r)
        if not header_cells:
            continue
        col_map = {}
        for idx, h in enumerate(header_cells):
            hc = h.strip()
            if hc and hc not in col_map:
                col_map[hc] = idx
        return col_map, data_rows
    return None, []


def parse_sub_batting_rows(html, existing_keys, leagues_map):
    col_map, data_rows = get_table_col_map_and_rows(html, "打撃成績")
    if not col_map:
        return []
    out = []
    seen = set(existing_keys)
    for r in data_rows:
        tm_m = TM_CELL_RE.search(r)
        if not tm_m:
            continue
        tm_html = tm_m.group(1)
        tm_text = clean_text(tm_html)
        if "小計" in tm_text:
            continue
        cells = expand_row_cells(r)
        if not cells or not re.match(r"^\d{4}$", cells[0]):
            continue
        year = int(cells[0])
        g = safe_int(get_col(col_map, cells, ["試合"]))
        if g <= 0:
            continue
        team, league = resolve_player_row_team(year, tm_html, tm_text)
        key = (year, team)
        if key in seen:
            continue
        seen.add(key)

        pa = safe_int(get_col(col_map, cells, ["打席"]))
        ab = safe_int(get_col(col_map, cells, ["打数"]))
        r_runs = safe_int(get_col(col_map, cells, ["得点"]))
        h = safe_int(get_col(col_map, cells, ["安打"]))
        b2 = safe_int(get_col(col_map, cells, ["二塁"]))
        b3 = safe_int(get_col(col_map, cells, ["三塁"]))
        hr = safe_int(get_col(col_map, cells, ["本塁"]))
        tb = safe_int(get_col(col_map, cells, ["塁打"]))
        rbi = safe_int(get_col(col_map, cells, ["打点"]))
        sb = safe_int(get_col(col_map, cells, ["盗塁"]))
        cs = safe_int(get_col(col_map, cells, ["盗刺"]))
        sh = safe_int(get_col(col_map, cells, ["犠打"]))
        sf = safe_int(get_col(col_map, cells, ["犠飛"]))
        bb = safe_int(get_col(col_map, cells, ["四球"]))
        hbp = safe_int(get_col(col_map, cells, ["死球"]))
        so = safe_int(get_col(col_map, cells, ["三振"]))
        gdp = safe_int(get_col(col_map, cells, ["併打"]))
        e = safe_int(get_col(col_map, cells, ["失策"]))
        avg = safe_float(get_col(col_map, cells, ["打率"]))
        obp = safe_float(get_col(col_map, cells, ["出塁"]))
        slg = safe_float(get_col(col_map, cells, ["長打"]))
        ops = safe_float(get_col(col_map, cells, ["OPS", "ops"]))
        age = safe_int(get_col(col_map, cells, ["年齢"]))
        pos_tag = get_col(col_map, cells, ["守備"])
        primary_pos = parse_primary_pos(pos_tag)

        if tb == 0 and (h or hr):
            b1 = max(h - b2 - b3 - hr, 0)
            tb = b1 + 2 * b2 + 3 * b3 + 4 * hr
        if ops == 0.0 and (obp or slg):
            ops = round(obp + slg, 3)

        rec = {
            "year": year, "league": league, "team": team, "age": age,
            "primary_pos": primary_pos, "is_sub": True, "is_qual": False,
            "g": g, "pa": pa, "ab": ab, "r": r_runs, "h": h,
            "2b": b2, "3b": b3, "hr": hr, "tb": tb, "rbi": rbi,
            "sb": sb, "cs": cs, "sh": sh, "sf": sf, "bb": bb,
            "hbp": hbp, "so": so, "gdp": gdp, "e": e,
            "tb_bb": tb + bb,
            "avg": round(avg, 3), "obp": round(obp, 3),
            "slg": round(slg, 3), "ops": round(ops, 3),
            "wsb": round(0.2 * sb - 0.38 * cs, 2),
        }

        if year >= 1950 and pa > 0 and year in leagues_map:
            lg_info = leagues_map[year]
            lg_league = lg_info.get("cl" if league == "セ" else "pl") or lg_info.get("cl")
            if lg_league:
                metrics = calc_batter_sabermetrics(rec, lg_league)
                pawa = eval_batter_pawa(metrics, lg_league, primary_pos, None)
                rec["ops_plus"] = metrics["ops_plus"]
                rec["obp_plus"] = metrics["obp_plus"]
                rec["isop_plus"] = metrics["isop_plus"]
                rec["wsb"] = metrics["wsb"]
                rec["meet"] = pawa["meet"]
                rec["meet_rank"] = pawa["meet_rank"]
                rec["power"] = pawa["power"]
                rec["power_rank"] = pawa["power_rank"]
                rec["speed"] = pawa["speed"]
                rec["speed_rank"] = pawa["speed_rank"]
                rec["defense"] = pawa["defense"]
                rec["defense_rank"] = pawa["defense_rank"]
                rec["fielding"] = pawa["fielding"]
                rec["fielding_rank"] = pawa["fielding_rank"]
                out.append(rec)
                continue

        rec.update({
            "ops_plus": None, "obp_plus": None, "isop_plus": None,
            "meet": None, "meet_rank": "",
            "power": None, "power_rank": "",
            "speed": None, "speed_rank": "",
            "defense": None, "defense_rank": "",
            "fielding": None, "fielding_rank": "",
        })
        out.append(rec)
    out.sort(key=lambda x: (x["year"], x["pa"]))
    return out


def parse_sub_pitching_rows(html, existing_keys, leagues_map):
    col_map, data_rows = get_table_col_map_and_rows(html, "投手成績")
    if not col_map:
        return []
    out = []
    seen = set(existing_keys)
    for r in data_rows:
        tm_m = TM_CELL_RE.search(r)
        if not tm_m:
            continue
        tm_html = tm_m.group(1)
        tm_text = clean_text(tm_html)
        if "小計" in tm_text:
            continue
        cells = expand_row_cells(r)
        if not cells or not re.match(r"^\d{4}$", cells[0]):
            continue
        year = int(cells[0])
        g = safe_int(get_col(col_map, cells, ["登板"]))
        if g <= 0:
            continue
        team, league = resolve_player_row_team(year, tm_html, tm_text)
        key = (year, team)
        if key in seen:
            continue
        seen.add(key)

        gs = safe_int(get_col(col_map, cells, ["先発"]))
        cg = safe_int(get_col(col_map, cells, ["完投"]))
        sho = safe_int(get_col(col_map, cells, ["完封"]))
        w = safe_int(get_col(col_map, cells, ["勝利", "勝"]))
        l = safe_int(get_col(col_map, cells, ["敗戦", "敗"]))
        sv = safe_int(get_col(col_map, cells, ["Ｓ", "S", "セーブ"]))
        hld = safe_int(get_col(col_map, cells, ["Ｈ", "H", "ホールド"]))
        ip_raw = parse_ip(get_col(col_map, cells, ["投回", "投球回"]))
        ip = round(ip_raw, 1)
        tbf = safe_int(get_col(col_map, cells, ["打者"]))
        h = safe_int(get_col(col_map, cells, ["安打", "被安"]))
        hr = safe_int(get_col(col_map, cells, ["本塁", "被本"]))
        bb = safe_int(get_col(col_map, cells, ["四球", "与四"]))
        hbp = safe_int(get_col(col_map, cells, ["死球", "与死"]))
        so = safe_int(get_col(col_map, cells, ["奪三", "三振"]))
        er = safe_int(get_col(col_map, cells, ["自責"]))
        era = safe_float(get_col(col_map, cells, ["防率", "防御率"]))
        age = safe_int(get_col(col_map, cells, ["年齢"]))

        rec = {
            "year": year, "league": league, "team": team, "age": age,
            "is_sub": True, "is_qual": False,
            "g": g, "gs": gs, "cg": cg, "sho": sho,
            "w": w, "l": l, "sv": sv, "hld": hld,
            "ip": ip, "tbf": tbf, "h": h, "hr": hr,
            "bb": bb, "hbp": hbp, "so": so, "er": er,
            "era": round(era, 2), "k_bb": so - bb,
        }

        if year >= 1950 and ip_raw > 0 and tbf > 0 and year in leagues_map:
            lg_info = leagues_map[year]
            lg_league = lg_info.get("cl" if league == "セ" else "pl") or lg_info.get("cl")
            if lg_league:
                metrics = calc_pitcher_sabermetrics({**rec, "ip": ip_raw}, lg_league)
                pawa = eval_pitcher_pawa(metrics, lg_league)
                rec["fip"] = metrics["fip"]
                rec["fip_minus"] = metrics["fip_minus"]
                rec["k_bb_pct"] = metrics["k_bb_pct"]
                rec["k_pct_plus"] = metrics["k_pct_plus"]
                rec["bb_pct_minus"] = metrics["bb_pct_minus"]
                rec["hr_pct_minus"] = metrics["hr_pct_minus"]
                rec["control"] = pawa["control"]
                rec["control_rank"] = pawa["control_rank"]
                rec["stuff"] = pawa["stuff"]
                rec["stuff_rank"] = pawa["stuff_rank"]
                rec["stamina"] = pawa["stamina"]
                rec["stamina_rank"] = pawa["stamina_rank"]
                out.append(rec)
                continue

        rec.update({
            "fip": None, "fip_minus": None, "k_bb_pct": None,
            "k_pct_plus": None, "bb_pct_minus": None, "hr_pct_minus": None,
            "control": None, "control_rank": "",
            "stuff": None, "stuff_rank": "",
            "stamina": None, "stamina_rank": "",
        })
        out.append(rec)
    out.sort(key=lambda x: (x["year"], x["ip"]))
    return out


def clean_text(s):
    return TAG_RE.sub("", s).replace("&nbsp;", " ").strip()


def expand_row_cells(row_html):
    """Expand colspan attributes so column indices align between header and total rows."""
    expanded = []
    for attrs, inner in CELL_RE.findall(row_html):
        m = COLSPAN_RE.search(attrs)
        span = int(m.group(1)) if m else 1
        txt = clean_text(inner)
        expanded.append(txt)
        for _ in range(span - 1):
            expanded.append("")
    return expanded


def extract_birth_date(html):
    m = BD_PROF_RE.search(html)
    if not m:
        m = BD_FALLBACK_RE.search(html[:15000])
    if not m:
        return "", None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if not (1880 <= y <= 2015 and 1 <= mo <= 12 and 1 <= d <= 31):
        return "", None
    return f"{y:04d}-{mo:02d}-{d:02d}", y


def split_rows(tbl_html):
    """Split HTML table into rows safely even when <tr> lacks closing </tr>."""
    parts = re.split(r"(?=<tr\b)", tbl_html, flags=re.I)
    return [p for p in parts if p.lower().startswith("<tr")]


def extract_domestic_total_row(html, target_caption):
    """Extract the '国内通算' row mapped by expanded column headers."""
    for tbl in html.split("<table"):
        cap_m = CAPTION_RE.search(tbl)
        if not cap_m:
            continue
        cap_txt = clean_text(cap_m.group(1))
        if target_caption not in cap_txt:
            continue

        rows = split_rows(tbl)
        header_cells = None
        total_cells = None
        for r in rows:
            if header_cells is None and re.search(r"class=['\"]title['\"]", r[:80], re.I):
                header_cells = expand_row_cells(r)
            if "国内通算" in r and re.search(r"class=['\"]title2['\"]", r[:80], re.I):
                total_cells = expand_row_cells(r)
                break

        if not header_cells or not total_cells:
            continue

        col_map = {}
        for idx, h in enumerate(header_cells):
            h_clean = h.strip()
            if h_clean and h_clean not in col_map:
                col_map[h_clean] = idx
        return col_map, total_cells
    return None, None


def get_col(col_map, cells, keys, default=""):
    for k in keys:
        if k in col_map:
            idx = col_map[k]
            if 0 <= idx < len(cells):
                return cells[idx]
    return default


def parse_official_batting_total(html):
    col_map, cells = extract_domestic_total_row(html, "打撃成績")
    if not col_map:
        return None
    g = safe_int(get_col(col_map, cells, ["試合"]))
    pa = safe_int(get_col(col_map, cells, ["打席"]))
    ab = safe_int(get_col(col_map, cells, ["打数"]))
    r = safe_int(get_col(col_map, cells, ["得点"]))
    h = safe_int(get_col(col_map, cells, ["安打"]))
    b2 = safe_int(get_col(col_map, cells, ["二塁"]))
    b3 = safe_int(get_col(col_map, cells, ["三塁"]))
    hr = safe_int(get_col(col_map, cells, ["本塁"]))
    tb = safe_int(get_col(col_map, cells, ["塁打"]))
    rbi = safe_int(get_col(col_map, cells, ["打点"]))
    sb = safe_int(get_col(col_map, cells, ["盗塁"]))
    cs = safe_int(get_col(col_map, cells, ["盗刺"]))
    bb = safe_int(get_col(col_map, cells, ["四球"]))
    hbp = safe_int(get_col(col_map, cells, ["死球"]))
    so = safe_int(get_col(col_map, cells, ["三振"]))
    avg = safe_float(get_col(col_map, cells, ["打率"]))
    obp = safe_float(get_col(col_map, cells, ["出塁"]))
    slg = safe_float(get_col(col_map, cells, ["長打"]))
    ops = safe_float(get_col(col_map, cells, ["OPS", "ops"]))

    if pa == 0 and h == 0 and g == 0:
        return None
    if tb == 0 and (h or hr):
        b1 = max(h - b2 - b3 - hr, 0)
        tb = b1 + 2 * b2 + 3 * b3 + 4 * hr
    if ops == 0.0 and (obp or slg):
        ops = round(obp + slg, 3)

    return {
        "g": g, "pa": pa, "ab": ab, "r": r, "h": h,
        "2b": b2, "3b": b3, "hr": hr, "tb": tb, "rbi": rbi,
        "sb": sb, "cs": cs, "bb": bb, "hbp": hbp, "so": so,
        "tb_bb": tb + bb,
        "avg": round(avg, 3), "obp": round(obp, 3),
        "slg": round(slg, 3), "ops": round(ops, 3),
    }


def parse_official_pitching_total(html):
    col_map, cells = extract_domestic_total_row(html, "投手成績")
    if not col_map:
        return None
    g = safe_int(get_col(col_map, cells, ["登板"]))
    gs = safe_int(get_col(col_map, cells, ["先発"]))
    cg = safe_int(get_col(col_map, cells, ["完投"]))
    sho = safe_int(get_col(col_map, cells, ["完封"]))
    w = safe_int(get_col(col_map, cells, ["勝利", "勝"]))
    l = safe_int(get_col(col_map, cells, ["敗戦", "敗"]))
    sv = safe_int(get_col(col_map, cells, ["Ｓ", "S", "セーブ"]))
    hld = safe_int(get_col(col_map, cells, ["Ｈ", "H", "ホールド"]))
    ip = round(parse_ip(get_col(col_map, cells, ["投回", "投球回"])), 1)
    tbf = safe_int(get_col(col_map, cells, ["打者"]))
    h = safe_int(get_col(col_map, cells, ["安打", "被安"]))
    hr = safe_int(get_col(col_map, cells, ["本塁", "被本"]))
    bb = safe_int(get_col(col_map, cells, ["四球", "与四"]))
    hbp = safe_int(get_col(col_map, cells, ["死球", "与死"]))
    so = safe_int(get_col(col_map, cells, ["奪三", "三振"]))
    er = safe_int(get_col(col_map, cells, ["自責"]))
    era = safe_float(get_col(col_map, cells, ["防率", "防御率"]))
    whip = safe_float(get_col(col_map, cells, ["WHIP", "whip"]))

    if g == 0 and ip == 0.0:
        return None
    if whip == 0.0 and ip > 0:
        whip = (h + bb) / ip

    return {
        "g": g, "gs": gs, "cg": cg, "sho": sho,
        "w": w, "l": l, "sv": sv, "hld": hld,
        "ip": ip, "tbf": tbf, "h": h, "hr": hr,
        "bb": bb, "hbp": hbp, "so": so, "er": er,
        "era": round(era, 2), "whip": round(whip, 2),
        "k_bb": so - bb,
    }


def weighted_avg(records, val_key, weight_key, default=0.0):
    num = 0.0
    den = 0.0
    for r in records:
        w = r.get(weight_key, 0) or 0
        v = r.get(val_key)
        if w > 0 and v is not None:
            num += v * w
            den += w
    return (num / den) if den > 0 else default


def build_teams_str(records_sorted):
    seen = []
    for r in records_sorted:
        t = r.get("team", "")
        if t and t != "不明" and t not in seen:
            seen.append(t)
    return "→".join(seen)


def main():
    t0 = time.time()
    batters = json.load(open(os.path.join(BASE_DIR, "site", "data", "batters.json"), encoding="utf-8"))
    pitchers = json.load(open(os.path.join(BASE_DIR, "site", "data", "pitchers.json"), encoding="utf-8"))
    leagues_list = json.load(open(os.path.join(BASE_DIR, "site", "data", "leagues.json"), encoding="utf-8"))
    leagues_map = {l["year"]: l for l in leagues_list}
    handedness_db = {}
    if os.path.exists(HAND_CACHE_PATH):
        handedness_db = json.load(open(HAND_CACHE_PATH, encoding="utf-8"))

    # Group annual records by player_url (fallback to name if missing)
    bat_groups = defaultdict(list)
    for b in batters:
        key = b.get("player_url", "").strip().lstrip("/") or f"name:{b['name']}"
        bat_groups[key].append(b)

    pit_groups = defaultdict(list)
    for p in pitchers:
        key = p.get("player_url", "").strip().lstrip("/") or f"name:{p['name']}"
        pit_groups[key].append(p)

    all_keys = sorted(set(bat_groups.keys()) | set(pit_groups.keys()))
    print(f"Unique players: total={len(all_keys)} (batters={len(bat_groups)}, pitchers={len(pit_groups)})")

    profiles = {}
    bat_official_map = {}
    pit_official_map = {}
    sub_bat_map = {}
    sub_pit_map = {}

    bd_ok = 0
    bd_miss = []
    bat_off_ok = 0
    pit_off_ok = 0
    sub_bat_total = 0
    sub_pit_total = 0
    no_cache = 0

    for idx, u in enumerate(all_keys):
        if (idx + 1) % 1000 == 0:
            print(f"  Processed {idx + 1}/{len(all_keys)} ({time.time() - t0:.1f}s)...", flush=True)
        if u.startswith("name:"):
            no_cache += 1
            continue
        cache_path = os.path.join(CACHE_DIR, "player_" + u.replace("/", "_"))
        if not os.path.exists(cache_path):
            no_cache += 1
            continue

        with open(cache_path, "r", encoding="utf-8", errors="ignore") as fp:
            html = fp.read()

        bd, by = extract_birth_date(html)
        hand = handedness_db.get(u, "")
        if not hand:
            hm = HAND_RE.search(html[:15000])
            hand = hm.group(0) if hm else ""

        profiles[u] = {
            "birth_date": bd,
            "birth_year": by,
            "hand": hand,
        }
        if bd:
            bd_ok += 1
        else:
            bd_miss.append(u)

        if u in bat_groups:
            tot_b = parse_official_batting_total(html)
            if tot_b:
                bat_official_map[u] = tot_b
                bat_off_ok += 1
            exist_b = {(r["year"], r["team"]) for r in bat_groups[u]}
            sub_b = parse_sub_batting_rows(html, exist_b, leagues_map)
            if sub_b:
                sub_bat_map[u] = sub_b
                sub_bat_total += len(sub_b)

        if u in pit_groups:
            tot_p = parse_official_pitching_total(html)
            if tot_p:
                pit_official_map[u] = tot_p
                pit_off_ok += 1
            exist_p = {(r["year"], r["team"]) for r in pit_groups[u]}
            sub_p = parse_sub_pitching_rows(html, exist_p, leagues_map)
            if sub_p:
                sub_pit_map[u] = sub_p
                sub_pit_total += len(sub_p)

    # Save profiles cache
    with open(PROFILES_CACHE_PATH, "w", encoding="utf-8") as fp:
        json.dump(profiles, fp, ensure_ascii=False, indent=2, sort_keys=True)

    print(f"Profiles extracted in {time.time() - t0:.1f}s:")
    print(f"  Cache missing: {no_cache}")
    print(f"  Birthdate OK: {bd_ok}/{len(all_keys)} ({bd_ok / max(len(all_keys), 1) * 100:.2f}%), missing: {len(bd_miss)}")
    if bd_miss:
        print(f"  Sample birthdate missing: {bd_miss[:10]}")
    print(f"  Batting official totals OK: {bat_off_ok}/{len(bat_groups)} ({bat_off_ok / max(len(bat_groups), 1) * 100:.2f}%)")
    print(f"  Pitching official totals OK: {pit_off_ok}/{len(pit_groups)} ({pit_off_ok / max(len(pit_groups), 1) * 100:.2f}%)")
    print(f"  Sub-threshold batting seasons: {sub_bat_total} (across {len(sub_bat_map)} players)")
    print(f"  Sub-threshold pitching seasons: {sub_pit_total} (across {len(sub_pit_map)} players)")

    # Build career_batters.json
    career_batters = []
    for u, recs in bat_groups.items():
        recs_sorted = sorted(recs, key=lambda x: (x["year"], x.get("pa", 0)))
        sub_recs = sub_bat_map.get(u, [])
        prof = profiles.get(u, {})
        name = recs_sorted[-1]["name"]
        main_years = sorted({r["year"] for r in recs_sorted})
        all_years = sorted(set(main_years) | {r["year"] for r in sub_recs})
        years = all_years
        main_seasons = len(main_years)
        pos_counts = Counter()
        for r in recs_sorted:
            pos_counts[r.get("primary_pos", "外")] += r.get("g", 0) or 1
        primary_pos = pos_counts.most_common(1)[0][0] if pos_counts else "外"

        off = bat_official_map.get(u)
        if off:
            totals = off
            is_official = True
        else:
            sum_g = sum(r.get("g", 0) for r in recs_sorted)
            sum_pa = sum(r.get("pa", 0) for r in recs_sorted)
            sum_ab = sum(r.get("ab", 0) for r in recs_sorted)
            sum_r = sum(r.get("r", 0) for r in recs_sorted)
            sum_h = sum(r.get("h", 0) for r in recs_sorted)
            sum_2b = sum(r.get("2b", 0) for r in recs_sorted)
            sum_3b = sum(r.get("3b", 0) for r in recs_sorted)
            sum_hr = sum(r.get("hr", 0) for r in recs_sorted)
            sum_tb = sum(r.get("tb", 0) for r in recs_sorted)
            sum_rbi = sum(r.get("rbi", 0) for r in recs_sorted)
            sum_sb = sum(r.get("sb", 0) for r in recs_sorted)
            sum_cs = sum(r.get("cs", 0) for r in recs_sorted)
            sum_bb = sum(r.get("bb", 0) for r in recs_sorted)
            sum_hbp = sum(r.get("hbp", 0) for r in recs_sorted)
            sum_sf = sum(r.get("sf", 0) for r in recs_sorted)
            sum_so = sum(r.get("so", 0) for r in recs_sorted)
            f_avg = sum_h / max(sum_ab, 1)
            f_obp = (sum_h + sum_bb + sum_hbp) / max(sum_ab + sum_bb + sum_hbp + sum_sf, 1)
            f_slg = sum_tb / max(sum_ab, 1)
            totals = {
                "g": sum_g, "pa": sum_pa, "ab": sum_ab, "r": sum_r, "h": sum_h,
                "2b": sum_2b, "3b": sum_3b, "hr": sum_hr, "tb": sum_tb, "rbi": sum_rbi,
                "sb": sum_sb, "cs": sum_cs, "bb": sum_bb, "hbp": sum_hbp, "so": sum_so,
                "tb_bb": sum_tb + sum_bb,
                "avg": round(f_avg, 3), "obp": round(f_obp, 3),
                "slg": round(f_slg, 3), "ops": round(f_obp + f_slg, 3),
            }
            is_official = False

        # PA-weighted sabermetrics & Pawa ratings
        ops_plus = round(weighted_avg(recs_sorted, "ops_plus", "pa", 100.0), 1)
        obp_plus = round(weighted_avg(recs_sorted, "obp_plus", "pa", 100.0), 1)
        isop_plus = round(weighted_avg(recs_sorted, "isop_plus", "pa", 100.0), 1)
        meet = int(round(weighted_avg(recs_sorted, "meet", "pa", 50)))
        power = int(round(weighted_avg(recs_sorted, "power", "pa", 50)))
        speed = int(round(weighted_avg(recs_sorted, "speed", "pa", 50)))
        defense = int(round(weighted_avg(recs_sorted, "defense", "pa", 50)))
        fielding = int(round(weighted_avg(recs_sorted, "fielding", "pa", 50)))
        peak_rec = max(recs_sorted, key=lambda r: r.get("ops_plus", 0.0))

        career_batters.append({
            "player_url": "" if u.startswith("name:") else u,
            "name": name,
            "birth_date": prof.get("birth_date", ""),
            "birth_year": prof.get("birth_year"),
            "hand": prof.get("hand", "") or recs_sorted[-1].get("hand", ""),
            "primary_pos": primary_pos,
            "teams": build_teams_str(recs_sorted),
            "first_year": years[0],
            "last_year": years[-1],
            "seasons": len(years),
            "main_seasons": main_seasons,
            "qual_seasons": len({r["year"] for r in recs_sorted if r.get("is_qual")}),
            "is_official_total": is_official,
            **totals,
            "ops_plus": ops_plus,
            "obp_plus": obp_plus,
            "isop_plus": isop_plus,
            "peak_ops_plus": round(peak_rec.get("ops_plus", 0.0), 1),
            "peak_year": peak_rec["year"],
            "meet": meet, "meet_rank": score_to_rank(meet),
            "power": power, "power_rank": score_to_rank(power),
            "speed": speed, "speed_rank": score_to_rank(speed),
            "defense": defense, "defense_rank": score_to_rank(defense),
            "fielding": fielding, "fielding_rank": score_to_rank(fielding),
        })

    career_batters.sort(key=lambda x: (x["h"], x["hr"], x["pa"]), reverse=True)

    # Build career_pitchers.json
    career_pitchers = []
    for u, recs in pit_groups.items():
        recs_sorted = sorted(recs, key=lambda x: (x["year"], x.get("ip", 0.0)))
        sub_recs = sub_pit_map.get(u, [])
        prof = profiles.get(u, {})
        name = recs_sorted[-1]["name"]
        main_years = sorted({r["year"] for r in recs_sorted})
        all_years = sorted(set(main_years) | {r["year"] for r in sub_recs})
        years = all_years
        main_seasons = len(main_years)

        off = pit_official_map.get(u)
        if off:
            totals = off
            is_official = True
        else:
            sum_g = sum(r.get("g", 0) for r in recs_sorted)
            sum_gs = sum(r.get("gs", 0) for r in recs_sorted)
            sum_cg = sum(r.get("cg", 0) for r in recs_sorted)
            sum_sho = sum(r.get("sho", 0) for r in recs_sorted)
            sum_w = sum(r.get("w", 0) for r in recs_sorted)
            sum_l = sum(r.get("l", 0) for r in recs_sorted)
            sum_sv = sum(r.get("sv", 0) for r in recs_sorted)
            sum_hld = sum(r.get("hld", 0) for r in recs_sorted)
            sum_ip = round(sum(r.get("ip", 0.0) for r in recs_sorted), 1)
            sum_tbf = sum(r.get("tbf", 0) for r in recs_sorted)
            sum_h = sum(r.get("h", 0) for r in recs_sorted)
            sum_hr = sum(r.get("hr", 0) for r in recs_sorted)
            sum_bb = sum(r.get("bb", 0) for r in recs_sorted)
            sum_hbp = sum(r.get("hbp", 0) for r in recs_sorted)
            sum_so = sum(r.get("so", 0) for r in recs_sorted)
            sum_er = sum(r.get("er", 0) for r in recs_sorted)
            f_era = (sum_er * 9.0) / max(sum_ip, 1.0)
            f_whip = (sum_h + sum_bb) / max(sum_ip, 1.0)
            totals = {
                "g": sum_g, "gs": sum_gs, "cg": sum_cg, "sho": sum_sho,
                "w": sum_w, "l": sum_l, "sv": sum_sv, "hld": sum_hld,
                "ip": sum_ip, "tbf": sum_tbf, "h": sum_h, "hr": sum_hr,
                "bb": sum_bb, "hbp": sum_hbp, "so": sum_so, "er": sum_er,
                "era": round(f_era, 2), "whip": round(f_whip, 2),
                "k_bb": sum_so - sum_bb,
            }
            is_official = False

        # IP-weighted sabermetrics & Pawa ratings
        fip_minus = round(weighted_avg(recs_sorted, "fip_minus", "ip", 100.0), 1)
        k_bb_pct = round(weighted_avg(recs_sorted, "k_bb_pct", "ip", 0.0), 1)
        k_pct_plus = round(weighted_avg(recs_sorted, "k_pct_plus", "ip", 100.0), 1)
        bb_pct_minus = round(weighted_avg(recs_sorted, "bb_pct_minus", "ip", 100.0), 1)
        hr_pct_minus = round(weighted_avg(recs_sorted, "hr_pct_minus", "ip", 100.0), 1)
        control = int(round(weighted_avg(recs_sorted, "control", "ip", 50)))
        stuff = int(round(weighted_avg(recs_sorted, "stuff", "ip", 50)))
        stamina = int(round(weighted_avg(recs_sorted, "stamina", "ip", 50)))
        peak_rec = min(recs_sorted, key=lambda r: r.get("fip_minus", 999.0))

        career_pitchers.append({
            "player_url": "" if u.startswith("name:") else u,
            "name": name,
            "birth_date": prof.get("birth_date", ""),
            "birth_year": prof.get("birth_year"),
            "hand": prof.get("hand", "") or recs_sorted[-1].get("hand", ""),
            "teams": build_teams_str(recs_sorted),
            "first_year": years[0],
            "last_year": years[-1],
            "seasons": len(years),
            "main_seasons": main_seasons,
            "qual_seasons": len({r["year"] for r in recs_sorted if r.get("is_qual")}),
            "is_official_total": is_official,
            **totals,
            "fip_minus": fip_minus,
            "k_bb_pct": k_bb_pct,
            "k_pct_plus": k_pct_plus,
            "bb_pct_minus": bb_pct_minus,
            "hr_pct_minus": hr_pct_minus,
            "peak_fip_minus": round(peak_rec.get("fip_minus", 100.0), 1),
            "peak_year": peak_rec["year"],
            "control": control, "control_rank": score_to_rank(control),
            "stuff": stuff, "stuff_rank": score_to_rank(stuff),
            "stamina": stamina, "stamina_rank": score_to_rank(stamina),
        })

    career_pitchers.sort(key=lambda x: (x["w"], x["so"], x["ip"]), reverse=True)

    sub_data = {"bat": sub_bat_map, "pit": sub_pit_map}
    outputs = [
        (os.path.join(BASE_DIR, "site", "data", "career_batters.json"), career_batters),
        (os.path.join(BASE_DIR, "data", "processed", "career_batters.json"), career_batters),
        (os.path.join(BASE_DIR, "site", "data", "career_pitchers.json"), career_pitchers),
        (os.path.join(BASE_DIR, "data", "processed", "career_pitchers.json"), career_pitchers),
        (os.path.join(BASE_DIR, "site", "data", "sub_seasons.json"), sub_data),
        (os.path.join(BASE_DIR, "data", "processed", "sub_seasons.json"), sub_data),
    ]
    for path, data in outputs:
        with open(path, "w", encoding="utf-8") as fp:
            json.dump(data, fp, ensure_ascii=False, separators=(",", ":"))

    cb_sz = os.path.getsize(os.path.join(BASE_DIR, "site", "data", "career_batters.json")) / 1024
    cp_sz = os.path.getsize(os.path.join(BASE_DIR, "site", "data", "career_pitchers.json")) / 1024
    ss_sz = os.path.getsize(os.path.join(BASE_DIR, "site", "data", "sub_seasons.json")) / 1024
    print(f"\n[COMPLETE] Saved career & sub-season datasets:")
    print(f"  career_batters.json:  {len(career_batters)} players ({cb_sz:.1f} KB)")
    print(f"  career_pitchers.json: {len(career_pitchers)} players ({cp_sz:.1f} KB)")
    print(f"  sub_seasons.json:     {sub_bat_total} bat + {sub_pit_total} pit rows ({ss_sz:.1f} KB)")


if __name__ == "__main__":
    main()
