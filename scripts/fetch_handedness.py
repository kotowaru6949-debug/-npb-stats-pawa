import os
import sys
import re
import json
import time
import threading
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.join(BASE_DIR, "data", "cache")
HAND_CACHE_PATH = os.path.join(BASE_DIR, "data", "handedness_cache.json")
BASE_URL = "https://2689web.com"

HAND_RE = re.compile(r"[右左両]投[右左両]打")
file_lock = threading.Lock()


def save_cache(db):
    with file_lock:
        with open(HAND_CACHE_PATH, "w", encoding="utf-8") as fp:
            json.dump(db, fp, ensure_ascii=False, indent=2, sort_keys=True)


def extract_hand(text):
    m = HAND_RE.search(text)
    return m.group(0) if m else ""


def fetch_one(clean_url):
    cache_name = "player_" + clean_url.replace("/", "_")
    cache_path = os.path.join(CACHE_DIR, cache_name)
    full_url = f"{BASE_URL}/{clean_url}"

    last_err = None
    for attempt in range(3):
        try:
            time.sleep(0.02 + attempt * 0.25)
            req = urllib.request.Request(
                full_url,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                content = resp.read().decode("cp932", errors="replace")
            with open(cache_path, "w", encoding="utf-8") as fp:
                fp.write(content)
            return clean_url, extract_hand(content), None
        except Exception as e:
            last_err = str(e)
    return clean_url, "", last_err


def main():
    os.makedirs(CACHE_DIR, exist_ok=True)
    handedness_db = {}
    if os.path.exists(HAND_CACHE_PATH):
        with open(HAND_CACHE_PATH, "r", encoding="utf-8") as fp:
            handedness_db = json.load(fp)
        print(f"Loaded existing handedness cache: {len(handedness_db)} entries")

    batters = json.load(open(os.path.join(BASE_DIR, "site", "data", "batters.json"), encoding="utf-8"))
    pitchers = json.load(open(os.path.join(BASE_DIR, "site", "data", "pitchers.json"), encoding="utf-8"))

    all_urls = set()
    for item in batters:
        u = item.get("player_url", "").strip().lstrip("/")
        if u:
            all_urls.add(u)
    for item in pitchers:
        u = item.get("player_url", "").strip().lstrip("/")
        if u:
            all_urls.add(u)
    all_urls = sorted(all_urls)
    print(f"Total unique player_urls: {len(all_urls)}")

    # 1. ローカルキャッシュ済み選手から抽出
    to_fetch = []
    local_hits = 0
    for u in all_urls:
        if u in handedness_db and handedness_db[u]:
            continue
        cache_name = "player_" + u.replace("/", "_")
        cache_path = os.path.join(CACHE_DIR, cache_name)
        if os.path.exists(cache_path):
            with open(cache_path, "r", encoding="utf-8", errors="ignore") as fp:
                text = fp.read()
            handedness_db[u] = extract_hand(text)
            local_hits += 1
        else:
            to_fetch.append(u)

    print(f"Extracted from local cache: {local_hits}, remaining to fetch: {len(to_fetch)}")
    if local_hits:
        save_cache(handedness_db)

    # 2. 未キャッシュ選手を並列取得
    failed = []
    if to_fetch:
        t0 = time.time()
        done = 0
        with ThreadPoolExecutor(max_workers=6) as ex:
            futures = [ex.submit(fetch_one, u) for u in to_fetch]
            for fut in as_completed(futures):
                u, hand, err = fut.result()
                handedness_db[u] = hand
                if err:
                    failed.append((u, err))
                done += 1
                if done % 500 == 0 or done == len(to_fetch):
                    elapsed = time.time() - t0
                    print(f"  Fetched {done}/{len(to_fetch)} (failed={len(failed)}, elapsed={elapsed:.1f}s)", flush=True)
                    save_cache(handedness_db)

    save_cache(handedness_db)
    counts = Counter(handedness_db.get(u, "") for u in all_urls)
    missing = counts.get("", 0)
    print("\n[COMPLETE] Handedness cache saved to data/handedness_cache.json")
    print(f"  Total players: {len(all_urls)}, with hand: {len(all_urls) - missing}, missing: {missing}, HTTP failed: {len(failed)}")
    print("  Breakdown:", dict(counts.most_common()))
    if failed:
        print("  Sample failures:", failed[:10])


if __name__ == "__main__":
    main()
