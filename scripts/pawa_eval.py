"""
パワプロ風能力査定モジュール
スタッツとセイバーメトリクス指標から 1〜100 (G〜S) の能力値をロジカルに算出する。
"""

from typing import Dict, Any

def score_to_rank(score: int) -> str:
    """1〜100の数値をパワプロのG〜Sランクに変換"""
    if score >= 90: return "S"
    if score >= 80: return "A"
    if score >= 70: return "B"
    if score >= 60: return "C"
    if score >= 50: return "D"
    if score >= 40: return "E"
    if score >= 20: return "F"
    return "G"

def eval_batter_pawa(stats: Dict[str, Any], lg: Dict[str, float], position: str, fielding_info: Dict[str, Any] = None) -> Dict[str, Any]:
    """打者のパワプロ能力（ミート、パワー、走力、守備力、捕球）を査定"""
    avg = stats["avg"]
    hr = stats["hr"]
    sb = stats["sb"]
    cs = stats["cs"]
    b3 = stats["3b"]
    gdp = stats["gdp"]
    pa = stats["pa"]
    isop = stats["isop"]
    k_pct = stats["k_pct"]
    e = stats["e"]

    # 1. ミート (1〜99) : OBP+ (出塁率傑出度) を主軸にし、AVG+ (打率傑出度) をブレンド
    obp_plus = stats.get("obp_plus", 100.0)
    avg_plus = stats.get("avg_plus", 100.0)
    meet_score = 52.0 + (obp_plus - 100.0) * 0.55 + (avg_plus - 100.0) * 0.55
    meet = int(min(max(round(meet_score), 15), 99))

    # 2. パワー (1〜99) : ISO+ (純長打力傑出度) を主軸に査定
    isop_plus = stats.get("isop_plus", 100.0)
    power_score = 30.0 + (isop_plus * 0.25)
    power = int(min(max(round(power_score), 15), 99))

    # 3. 走力 (1〜99) : 盗塁・三塁打・併打回避の時代補正ペース＋盗塁成功率補正（小サンプル平滑化付き）
    lg_sb_rate = lg.get("lg_sb_rate", 1.5) if lg else 1.5
    lg_3b_rate = lg.get("lg_3b_rate", 0.35) if lg else 0.35
    lg_gdp_rate = lg.get("lg_gdp_rate", 1.9) if lg else 1.9
    lg_sb_succ = lg.get("lg_sb_succ", 68.0) if lg else 68.0

    # ベイズ平滑化（ダミー打席にリーグ平均を付与し、少打席の偶然による暴走を防止）
    eff_sb_rate = ((sb + lg_sb_rate * 1.0) / (pa + 100.0)) * 100.0
    sb_plus = 100.0 * (eff_sb_rate / max(lg_sb_rate, 0.01))

    eff_3b_rate = ((b3 + lg_3b_rate * 2.5) / (pa + 250.0)) * 100.0
    t3_plus = 100.0 * (eff_3b_rate / max(lg_3b_rate, 0.01))

    eff_gdp_rate = ((gdp + lg_gdp_rate * 2.0) / (pa + 200.0)) * 100.0
    gdp_minus = 100.0 * (eff_gdp_rate / max(lg_gdp_rate, 0.01))

    # 盗塁成功率のリーグ平均比較ボーナス／ペナルティ（企図5回以上）
    sb_att = sb + cs
    if sb_att >= 5:
        player_sb_succ = (sb / sb_att) * 100.0
        succ_adj = ((player_sb_succ - lg_sb_succ) / 100.0) * min(sb_att, 25) * 0.45
    else:
        succ_adj = 0.0

    speed_score = (
        54.0
        + (sb_plus - 100.0) * 0.13
        + (min(t3_plus, 300.0) - 100.0) * 0.065
        - (min(gdp_minus, 250.0) - 100.0) * 0.10
        + succ_adj
    )
    speed = int(min(max(round(speed_score), 18), 99))

    # 4. 守備力 (1〜99) : RRF (相対レンジファクター) 100% で査定（ポジション補正なし）
    # 同守備位置のリーグ平均RF (100) で 52点 (D)。アウト獲得能力・守備範囲を純粋評価。
    # 外野手はレフト・センター・ライトを合算した外野手全体で相対化。
    f_info = fielding_info or {}
    primary_pos = f_info.get("primary_pos", position)
    rrf = f_info.get("rrf", 100.0)
    rf = f_info.get("rf", 0.0)
    fpct = f_info.get("fpct", 0.0)
    avg_fpct = f_info.get("avg_fpct", 0.0)

    if primary_pos == "指":
        defense = 25
    elif primary_pos == "投":
        defense = 50
    else:
        def_score = 52.0 + (rrf - 100.0) * 2.3
        defense = int(min(max(round(def_score), 15), 99))

    # 5. 捕球 / エラー回避 (1〜99) : 相対エラー率 (ERR-) による時代・ポジション完全補正査定
    # 同年度・同ポジションの平均エラー率を基準(100)とし、期待失策数 K=1.5 のベイズ平滑化で小サンプル暴走を防止
    if primary_pos == "指":
        fielding = 30
    elif primary_pos == "投":
        fielding = 50
    elif avg_fpct > 0 and f_info.get("chances", 0) > 0:
        chances = f_info["chances"]
        pos_e = f_info.get("pos_e", 0)
        avg_err = max(1.0 - avg_fpct, 0.002)
        k_e = 1.5
        err_minus = 100.0 * (pos_e + k_e) / max(chances * avg_err + k_e, 0.1)
        field_score = 102.0 - (err_minus * 0.48)
        fielding = int(min(max(round(field_score), 15), 99))
    elif avg_fpct > 0 and fpct > 0:
        delta_fpct = fpct - avg_fpct
        field_score = 52.0 + (delta_fpct * 1800.0)
        fielding = int(min(max(round(field_score), 15), 99))
    else:
        fielding = int(min(max(round(55.0 - (e * 1.2)), 20), 90))

    return {
        "meet": meet, "meet_rank": score_to_rank(meet),
        "power": power, "power_rank": score_to_rank(power),
        "speed": speed, "speed_rank": score_to_rank(speed),
        "defense": defense, "defense_rank": score_to_rank(defense),
        "fielding": fielding, "fielding_rank": score_to_rank(fielding),
        "primary_pos": primary_pos,
        "rf": round(rf, 3),
        "rrf": round(rrf, 1),
        "fpct": round(fpct, 3)
    }


def eval_pitcher_pawa(stats: Dict[str, Any], lg: Dict[str, float]) -> Dict[str, Any]:
    """投手のパワプロ能力（コントロール、球威、スタミナ）を査定"""
    ip = stats["ip"]
    cg = stats["cg"]
    bb_pct = stats["bb_pct"]
    k_pct = stats["k_pct"]
    hr = stats["hr"]

    # 1. コントロール (1〜99) : BB%- (与四球抑止力傑出度、100が平均) を主軸に査定
    # リーグ平均 (100) で約58点 (D)。50以下で80+(A), 25以下で87+(A〜S)
    bb_pct_minus = stats.get("bb_pct_minus", 100.0)
    ctrl_score = 96.0 - (bb_pct_minus * 0.38)
    control = int(min(max(round(ctrl_score), 15), 99))

    # 2. 球威 / 奪三振力 (1〜99) : K%+ (奪三振傑出度) と HR%- (被弾抑止傑出度) で査定
    # リーグ平均 (100) で約62点 (C)。K%+ 150+ で80+(A), 180+ で90+(S)
    # 被本塁打が平均より多ければ減点、少なければ加点
    k_pct_plus = stats.get("k_pct_plus", 100.0)
    hr_pct_minus = stats.get("hr_pct_minus", 100.0)
    stuff_score = 30.0 + (k_pct_plus * 0.32) - ((hr_pct_minus - 100.0) * 0.12)
    stuff = int(min(max(round(stuff_score), 15), 99))

    # 3. スタミナ (1〜99) : 時代補正イニング比率と完投力で査定
    # その時代の規定到達者平均投球回 (qual_avg_ip) および 最多完投数 (max_cg) を基準に相対化
    qual_avg_ip = lg.get("qual_avg_ip", 160.0) if lg else 160.0
    max_cg = max(lg.get("max_cg", 5), 1) if lg else 5
    gs = stats.get("gs", 0)

    # 先発としてのスタミナスコア (規定平均イニングで約75点/B、最多イニング・完投多数で90点超/S)
    ip_ratio = ip / max(qual_avg_ip, 1.0)
    cg_bonus = min((cg / max(max_cg, 1)) * 10.0, 10.0)
    starter_score = 40.0 + (ip_ratio * 40.0) + cg_bonus

    # 救援としてのスタミナスコア (登板回数・マルチイニングに応じた適正値 35〜55点/E〜D)
    reliever_score = min(30.0 + (ip * 0.28), 60.0)

    # 先発登板数に応じた重み付け (gs<=2:純救援, gs>=10:本格先発)
    starter_weight = min(max((gs - 2) / 8.0, 0.0), 1.0)
    stam_score = starter_score * starter_weight + reliever_score * (1.0 - starter_weight)
    stamina = int(min(max(round(stam_score), 25), 99))

    return {
        "control": control, "control_rank": score_to_rank(control),
        "stuff": stuff, "stuff_rank": score_to_rank(stuff),
        "stamina": stamina, "stamina_rank": score_to_rank(stamina)
    }
