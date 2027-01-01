let allBatters = [];
let allPitchers = [];
let allCareerBatters = [];
let allCareerPitchers = [];
let currentTab = "battersTab";
let sortKey = "ops_plus";
let sortOrder = "desc";
let radarChart = null;

// 通算成績タブ管理
let careerType = "batter"; // "batter" or "pitcher"
let careerSortKey = "h";
let careerSortOrder = "desc";
let currentCareerList = [];
let displayedCareerCount = 0;

// ページネーション・仮想スクロール管理
const PAGE_SIZE = 200;
let currentBattersList = [];
let displayedBattersCount = 0;
let currentPitchersList = [];
let displayedPitchersCount = 0;

// 高速検索・キャリア参照用インデックス
const batterByUrlMap = new Map();
const batterByNameMap = new Map();
const pitcherByUrlMap = new Map();
const pitcherByNameMap = new Map();
const careerBatterByUrlMap = new Map();
const careerBatterByNameMap = new Map();
const careerPitcherByUrlMap = new Map();
const careerPitcherByNameMap = new Map();
let isCompareInitialized = false;

// 球団・年度別メンバー表 (Yearbook) 管理変数
let rosterYear = 2026;
let rosterTeam = "阪神";
let allAvailableYears = [];

// 球団フランチャイズ系譜グループ（年度移動時の球団名自動引き継ぎ用）
const FRANCHISE_GROUPS = [
  ["巨人"],
  ["阪神"],
  ["中日", "名古屋"],
  ["DeNA", "横浜", "大洋", "洋松"],
  ["広島"],
  ["ヤクルト", "アトムズ", "サンケイ", "国鉄"],
  ["ソフトバンク", "ダイエー", "南海"],
  ["日本ハム", "日拓", "東映", "東急"],
  ["ロッテ", "東京", "大毎", "毎日"],
  ["西武", "クラウン", "太平洋", "西鉄"],
  ["オリックス", "阪急"],
  ["楽天"],
  ["近鉄"],
  ["松竹"],
  ["西日本"],
  ["高橋", "トンボ"]
];

// モーダル管理変数
let modalTrendChart = null;
let subBattersByUrl = {};
let subPitchersByUrl = {};
let currentModalMainRecords = [];
let currentModalSubRecords = [];
let currentModalAllRecords = [];
let currentModalPlayerRecords = [];
let currentModalIsBatter = true;
let currentModalChartType = "pawa"; // "pawa", "saber", or "cum"

// デバウンス関数
function debounce(fn, delay = 150) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

// パワプロランクバッジ生成
function getRankBadge(rank, score) {
  if (score == null || !rank) return `<span style="color:#64748b;">-</span>`;
  const r = rank.toLowerCase();
  return `<span class="pawa-cell"><span class="badge badge-${r}">${rank}</span><span>${score}</span></span>`;
}

// 投打（利き手）バッジ生成
function getHandBadge(hand) {
  if (!hand) return "-";
  let cls = "hand-rr";
  if (hand === "右投左打") cls = "hand-rl";
  else if (hand === "左投左打") cls = "hand-ll";
  else if (hand.endsWith("両打")) cls = "hand-sw";
  else if (hand === "左投右打") cls = "hand-lr";
  return `<span class="hand-badge ${cls}">${hand}</span>`;
}

// 生年月日フォーマット (YYYY-MM-DD -> YYYY.MM.DD / 日本語表記)
function formatBirthDateShort(bd) {
  if (!bd) return "-";
  return bd.replace(/-/g, ".");
}

function formatBirthDateJa(bd) {
  if (!bd) return "";
  const m = bd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return bd;
  return `${parseInt(m[1], 10)}年${parseInt(m[2], 10)}月${parseInt(m[3], 10)}日生`;
}

// 初期化
document.addEventListener("DOMContentLoaded", async () => {
  setupTabs();
  setupFilters();
  setupSorting();
  setupTableInteractions();
  setupRosterControls();
  setupCareerTab();
  setupDocPages();
  setupCsvDownload();
  setupPlayerModal();
  await loadData();
});

// データ取得とインデックス構築
async function loadData() {
  try {
    const [bRes, pRes, cbRes, cpRes, subRes] = await Promise.all([
      fetch("data/batters.json?v=20270101_2"),
      fetch("data/pitchers.json?v=20270101_2"),
      fetch("data/career_batters.json?v=20270101_2"),
      fetch("data/career_pitchers.json?v=20270101_2"),
      fetch("data/sub_seasons.json?v=20270101_2")
    ]);
    allBatters = await bRes.json();
    allPitchers = await pRes.json();
    allCareerBatters = cbRes.ok ? await cbRes.json() : [];
    allCareerPitchers = cpRes.ok ? await cpRes.json() : [];
    const subJson = subRes.ok ? await subRes.json() : { bat: {}, pit: {} };
    subBattersByUrl = subJson.bat || {};
    subPitchersByUrl = subJson.pit || {};

    // 事前インデックス化（検索・モーダル起動をO(1)化）
    allBatters.forEach((b, i) => {
      b._idx = i;
      b._yearStr = b.year.toString();
      b.tb_bb = (b.tb || 0) + (b.bb || 0);
      const raw = `${b.name} ${b.team} ${b._yearStr} ${b.hand || ""} ${b.birth_date || ""}`.toLowerCase();
      b._searchRaw = raw;
      b._searchNoSpace = raw.replace(/[\s\u3000]+/g, "");

      if (b.player_url) {
        let arr = batterByUrlMap.get(b.player_url);
        if (!arr) { arr = []; batterByUrlMap.set(b.player_url, arr); }
        arr.push(b);
      }
      let nArr = batterByNameMap.get(b.name);
      if (!nArr) { nArr = []; batterByNameMap.set(b.name, nArr); }
      nArr.push(b);
    });

    allPitchers.forEach((p, i) => {
      p._idx = i;
      p._yearStr = p.year.toString();
      const raw = `${p.name} ${p.team} ${p._yearStr} ${p.hand || ""} ${p.birth_date || ""}`.toLowerCase();
      p._searchRaw = raw;
      p._searchNoSpace = raw.replace(/[\s\u3000]+/g, "");

      if (p.player_url) {
        let arr = pitcherByUrlMap.get(p.player_url);
        if (!arr) { arr = []; pitcherByUrlMap.set(p.player_url, arr); }
        arr.push(p);
      }
      let nArr = pitcherByNameMap.get(p.name);
      if (!nArr) { nArr = []; pitcherByNameMap.set(p.name, nArr); }
      nArr.push(p);
    });

    allCareerBatters.forEach(cb => {
      const raw = `${cb.name} ${cb.teams || ""} ${cb.birth_date || ""} ${cb.hand || ""} ${cb.primary_pos || ""}`.toLowerCase();
      cb._searchRaw = raw;
      cb._searchNoSpace = raw.replace(/[\s\u3000]+/g, "");
      if (cb.player_url) careerBatterByUrlMap.set(cb.player_url, cb);
      if (!careerBatterByNameMap.has(cb.name)) careerBatterByNameMap.set(cb.name, cb);
    });

    allCareerPitchers.forEach(cp => {
      const raw = `${cp.name} ${cp.teams || ""} ${cp.birth_date || ""} ${cp.hand || ""}`.toLowerCase();
      cp._searchRaw = raw;
      cp._searchNoSpace = raw.replace(/[\s\u3000]+/g, "");
      if (cp.player_url) careerPitcherByUrlMap.set(cp.player_url, cp);
      if (!careerPitcherByNameMap.has(cp.name)) careerPitcherByNameMap.set(cp.name, cp);
    });

    populateYearFilter();
    populateTeamFilter();
    if (allAvailableYears.length > 0) {
      rosterYear = allAvailableYears[0];
    }
    renderCurrentTab();
  } catch (err) {
    console.error("データの読み込みに失敗しました:", err);
  }
}

// 年度フィルターの選択肢を動的生成
function populateYearFilter() {
  const years = new Set();
  allBatters.forEach(b => years.add(b.year));
  allPitchers.forEach(p => years.add(p.year));

  const select = document.getElementById("yearFilter");
  const sortedYears = Array.from(years).sort((a, b) => b - a);
  allAvailableYears = sortedYears;
  const yearOptionsHtml = sortedYears.map(y => `<option value="${y}">${y}年</option>`).join("");
  select.innerHTML = '<option value="all">全年代 (1950〜現在)</option>' + yearOptionsHtml;

  const rosterYearSelect = document.getElementById("rosterYearSelect");
  if (rosterYearSelect) {
    rosterYearSelect.innerHTML = yearOptionsHtml;
  }
}

// 球団フィルターの選択肢を生成
function populateTeamFilter() {
  const teams = new Set();
  allBatters.forEach(b => { if (b.team && b.team !== "不明") teams.add(b.team); });
  allPitchers.forEach(p => { if (p.team && p.team !== "不明") teams.add(p.team); });

  const select = document.getElementById("teamFilter");
  const sortedTeams = Array.from(teams).sort();
  select.innerHTML = '<option value="all">全球団</option>' +
    sortedTeams.map(t => `<option value="${t}">${t}</option>`).join("");
}

// タブ切り替え
function setupTabs() {
  const tabBtns = document.querySelectorAll(".tab-btn");
  tabBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      tabBtns.forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));

      btn.classList.add("active");
      currentTab = btn.dataset.tab;
      document.getElementById(currentTab).classList.add("active");

      // 共通フィルターパネル＆守備位置フィルターの表示/非表示
      const filterPanel = document.querySelector(".filter-panel");
      const posFilterGroup = document.getElementById("posFilterGroup");
      if (filterPanel) {
        const hideFilterTabs = ["teamRosterTab", "careerTab", "compareTab", "glossaryTab", "formulasTab"];
        filterPanel.style.display = hideFilterTabs.includes(currentTab) ? "none" : "block";
      }
      if (currentTab === "battersTab") {
        posFilterGroup.style.display = "flex";
        sortKey = "ops_plus";
        sortOrder = "desc";
      } else if (currentTab === "pitchersTab") {
        posFilterGroup.style.display = "none";
        sortKey = "fip_minus";
        sortOrder = "asc";
      } else if (currentTab === "teamRosterTab") {
        posFilterGroup.style.display = "none";
      }

      renderCurrentTab();
    });
  });
}

// フィルターイベント設定
function setupFilters() {
  ["yearFilter", "leagueFilter", "teamFilter", "posFilter", "qualFilter", "handFilter"].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("change", () => {
        if (id === "yearFilter" && el.value !== "all") {
          rosterYear = parseInt(el.value, 10);
        }
        if (id === "teamFilter" && el.value !== "all") {
          rosterTeam = el.value;
        }
        renderCurrentTab();
      });
    }
  });

  const searchInput = document.getElementById("searchQuery");
  if (searchInput) {
    searchInput.addEventListener("input", debounce(() => renderCurrentTab(), 150));
  }

  const compA = document.getElementById("compareSelectA");
  const compB = document.getElementById("compareSelectB");
  if (compA && compB) {
    compA.addEventListener("change", () => updateCompareView());
    compB.addEventListener("change", () => updateCompareView());
  }

  const compSearchA = document.getElementById("compareSearchA");
  const compSearchB = document.getElementById("compareSearchB");
  if (compSearchA) {
    compSearchA.addEventListener("input", debounce(() => {
      populateSingleCompareSelect("compareSelectA", compSearchA.value, 0);
      updateCompareView();
    }, 150));
  }
  if (compSearchB) {
    compSearchB.addEventListener("input", debounce(() => {
      populateSingleCompareSelect("compareSelectB", compSearchB.value, 1);
      updateCompareView();
    }, 150));
  }
}

// テーブルのスクロール自動読み込み＆イベント委譲
function setupTableInteractions() {
  const bBody = document.getElementById("battersBody");
  if (bBody) {
    bBody.addEventListener("click", (e) => {
      const cell = e.target.closest(".player-name");
      if (cell) {
        openPlayerModal(cell.dataset.url || "", cell.dataset.name || "", true);
      }
    });
  }

  const pBody = document.getElementById("pitchersBody");
  if (pBody) {
    pBody.addEventListener("click", (e) => {
      const cell = e.target.closest(".player-name");
      if (cell) {
        openPlayerModal(cell.dataset.url || "", cell.dataset.name || "", false);
      }
    });
  }

  const rbBody = document.getElementById("rosterBattersBody");
  if (rbBody) {
    rbBody.addEventListener("click", (e) => {
      const cell = e.target.closest(".player-name");
      if (cell) {
        openPlayerModal(cell.dataset.url || "", cell.dataset.name || "", true);
      }
    });
  }

  const rpBody = document.getElementById("rosterPitchersBody");
  if (rpBody) {
    rpBody.addEventListener("click", (e) => {
      const cell = e.target.closest(".player-name");
      if (cell) {
        openPlayerModal(cell.dataset.url || "", cell.dataset.name || "", false);
      }
    });
  }

  const bContainer = document.getElementById("battersTableContainer");
  if (bContainer) {
    bContainer.addEventListener("scroll", () => {
      if (displayedBattersCount < currentBattersList.length) {
        if (bContainer.scrollTop + bContainer.clientHeight >= bContainer.scrollHeight - 280) {
          appendMoreBatters();
        }
      }
    }, { passive: true });
  }

  const pContainer = document.getElementById("pitchersTableContainer");
  if (pContainer) {
    pContainer.addEventListener("scroll", () => {
      if (displayedPitchersCount < currentPitchersList.length) {
        if (pContainer.scrollTop + pContainer.clientHeight >= pContainer.scrollHeight - 280) {
          appendMorePitchers();
        }
      }
    }, { passive: true });
  }

  const bMoreBtn = document.getElementById("battersLoadMoreBtn");
  if (bMoreBtn) {
    bMoreBtn.addEventListener("click", () => appendMoreBatters());
  }

  const pMoreBtn = document.getElementById("pitchersLoadMoreBtn");
  if (pMoreBtn) {
    pMoreBtn.addEventListener("click", () => appendMorePitchers());
  }
}

// 年度を前後移動する共通関数 (delta: -1 = 前年, +1 = 翌年)
function stepYear(delta, isGlobalBtn = false) {
  if (allAvailableYears.length === 0) return;
  const minYear = allAvailableYears[allAvailableYears.length - 1];
  const maxYear = allAvailableYears[0];
  const yearFilterEl = document.getElementById("yearFilter");

  if (isGlobalBtn && currentTab !== "teamRosterTab") {
    let baseYear = yearFilterEl && yearFilterEl.value !== "all"
      ? parseInt(yearFilterEl.value, 10)
      : rosterYear;
    const nextY = Math.max(minYear, Math.min(maxYear, baseYear + delta));
    rosterYear = nextY;
    if (yearFilterEl) yearFilterEl.value = nextY.toString();
    renderCurrentTab();
    return;
  }

  const nextY = Math.max(minYear, Math.min(maxYear, rosterYear + delta));
  if (nextY !== rosterYear) {
    rosterYear = nextY;
    if (yearFilterEl && yearFilterEl.value !== "all") {
      yearFilterEl.value = rosterYear.toString();
    }
    renderCurrentTab();
  }
}

// 球団・年度別メンバー表の操作イベント設定
function setupRosterControls() {
  const prevBtn = document.getElementById("rosterPrevYearBtn");
  const nextBtn = document.getElementById("rosterNextYearBtn");
  const globalPrevBtn = document.getElementById("globalPrevYearBtn");
  const globalNextBtn = document.getElementById("globalNextYearBtn");
  const rosterYearSelect = document.getElementById("rosterYearSelect");
  const bSort = document.getElementById("rosterBatterSort");
  const pSort = document.getElementById("rosterPitcherSort");
  const pillsWrap = document.getElementById("rosterTeamPills");

  if (prevBtn) prevBtn.addEventListener("click", () => stepYear(-1, false));
  if (nextBtn) nextBtn.addEventListener("click", () => stepYear(1, false));
  if (globalPrevBtn) globalPrevBtn.addEventListener("click", () => stepYear(-1, true));
  if (globalNextBtn) globalNextBtn.addEventListener("click", () => stepYear(1, true));

  if (rosterYearSelect) {
    rosterYearSelect.addEventListener("change", () => {
      rosterYear = parseInt(rosterYearSelect.value, 10);
      const yearFilterEl = document.getElementById("yearFilter");
      if (yearFilterEl && yearFilterEl.value !== "all") {
        yearFilterEl.value = rosterYear.toString();
      }
      renderTeamRoster();
    });
  }

  // キーボードの左右矢印キーでも年度移動可能（入力欄フォーカス時を除く）
  document.addEventListener("keydown", (e) => {
    if (currentTab !== "teamRosterTab") return;
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const modal = document.getElementById("playerModal");
    if (modal && modal.classList.contains("active")) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepYear(-1, false);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stepYear(1, false);
    }
  });

  if (bSort) {
    bSort.addEventListener("change", () => renderTeamRoster());
  }
  if (pSort) {
    pSort.addEventListener("change", () => renderTeamRoster());
  }

  if (pillsWrap) {
    pillsWrap.addEventListener("click", (e) => {
      const btn = e.target.closest(".team-pill-btn");
      if (btn && btn.dataset.team) {
        rosterTeam = btn.dataset.team;
        const teamFilterEl = document.getElementById("teamFilter");
        if (teamFilterEl && teamFilterEl.value !== "all") {
          teamFilterEl.value = rosterTeam;
        }
        renderTeamRoster();
      }
    });
  }
}

// ソートイベント設定
function setupSorting() {
  document.querySelectorAll("th[data-sort]").forEach(th => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (sortKey === key) {
        sortOrder = sortOrder === "asc" ? "desc" : "asc";
      } else {
        sortKey = key;
        // FIP-, ERA, BB%-, HR%- は昇順デフォルト（低いほど優秀）、それ以外は降順デフォルト
        sortOrder = (key === "fip_minus" || key === "era" || key === "fip" || key === "bb_pct_minus" || key === "hr_pct_minus") ? "asc" : "desc";
      }
      renderCurrentTab();
    });
  });
}

// フィルター適用後のリストを取得
function getFilteredData(dataList, isBatter = true) {
  const year = document.getElementById("yearFilter").value;
  const league = document.getElementById("leagueFilter").value;
  const team = document.getElementById("teamFilter").value;
  const pos = document.getElementById("posFilter").value;
  const qual = document.getElementById("qualFilter") ? document.getElementById("qualFilter").value : "all";
  const hand = document.getElementById("handFilter") ? document.getElementById("handFilter").value : "all";
  const query = document.getElementById("searchQuery").value.trim().toLowerCase();
  const queryNoSpace = query.replace(/[\s\u3000]+/g, "");

  return dataList.filter(item => {
    if (year !== "all" && item._yearStr !== year) return false;
    if (league !== "all" && item.league !== league) return false;
    if (team !== "all" && item.team !== team) return false;
    if (isBatter && pos !== "all" && item.primary_pos !== pos) return false;
    if (qual === "mid") {
      if (isBatter ? ((item.pa || 0) < 150) : ((item.ip || 0) < 30.0)) return false;
    } else if (qual === "qual" && !item.is_qual) {
      return false;
    }
    if (hand !== "all") {
      const h = item.hand || "";
      if (hand === "throw_R") { if (!h.startsWith("右投")) return false; }
      else if (hand === "throw_L") { if (!h.startsWith("左投")) return false; }
      else if (hand === "bat_R") { if (!h.endsWith("右打")) return false; }
      else if (hand === "bat_L") { if (!h.endsWith("左打")) return false; }
      else if (hand === "bat_S") { if (!h.endsWith("両打")) return false; }
      else if (h !== hand) return false;
    }
    if (query && !item._searchRaw.includes(query) && !item._searchNoSpace.includes(queryNoSpace)) return false;
    return true;
  });
}

// 現在のタブを描画
function renderCurrentTab() {
  if (currentTab === "battersTab") {
    renderBatters();
  } else if (currentTab === "pitchersTab") {
    renderPitchers();
  } else if (currentTab === "teamRosterTab") {
    renderTeamRoster();
  } else if (currentTab === "careerTab") {
    renderCareerTab();
  } else if (currentTab === "compareTab") {
    if (!isCompareInitialized) {
      initCompareSelects();
      isCompareInitialized = true;
    }
    updateCompareView();
  }
}

// 指定年度に存在する球団リストから、現在の球団（または同一フランチャイズ）を解決
function resolveFranchiseTeam(currentTeam, teamsInYear) {
  if (teamsInYear.includes(currentTeam)) return currentTeam;
  for (const group of FRANCHISE_GROUPS) {
    if (group.includes(currentTeam)) {
      const matched = group.find(t => teamsInYear.includes(t));
      if (matched) return matched;
    }
  }
  return teamsInYear[0] || currentTeam;
}

// 🏟️ 球団・年度別メンバー表 (Yearbook) の描画
function renderTeamRoster() {
  // 当該年度の全打者・全投手を取得
  const yearBatters = allBatters.filter(b => b.year === rosterYear);
  const yearPitchers = allPitchers.filter(p => p.year === rosterYear);

  // 当該年度に存在する球団一覧をリーグ順（セ・リーグ -> パ・リーグ）で抽出
  const centralTeams = new Set();
  const pacificTeams = new Set();
  yearBatters.forEach(b => {
    if (b.team && b.team !== "不明") {
      if (b.league === "セ") centralTeams.add(b.team);
      else pacificTeams.add(b.team);
    }
  });
  yearPitchers.forEach(p => {
    if (p.team && p.team !== "不明") {
      if (p.league === "セ") centralTeams.add(p.team);
      else pacificTeams.add(p.team);
    }
  });

  const cList = Array.from(centralTeams);
  const pList = Array.from(pacificTeams);
  const allTeamsInYear = [...cList, ...pList];

  // フランチャイズ引き継ぎ解決
  rosterTeam = resolveFranchiseTeam(rosterTeam, allTeamsInYear);

  // 前年・翌年ボタンの活性制御と年度セレクト・タイトル更新
  const minYear = allAvailableYears[allAvailableYears.length - 1] || 1950;
  const maxYear = allAvailableYears[0] || 2026;
  const prevBtn = document.getElementById("rosterPrevYearBtn");
  const nextBtn = document.getElementById("rosterNextYearBtn");
  const rosterYearSelect = document.getElementById("rosterYearSelect");
  if (prevBtn) prevBtn.disabled = (rosterYear <= minYear);
  if (nextBtn) nextBtn.disabled = (rosterYear >= maxYear);
  if (rosterYearSelect) rosterYearSelect.value = rosterYear.toString();

  const teamLeague = centralTeams.has(rosterTeam) ? "セ・リーグ" : "パ・リーグ";
  const titleEl = document.getElementById("rosterTitleHeading");
  if (titleEl) {
    titleEl.innerHTML = `${rosterYear}年 ${rosterTeam} <small style="font-size:0.85rem; color:#94a3b8; font-weight:normal;">(${teamLeague})</small>`;
  }

  // 球団クイック切替ピル描画（セ・パ2段の横並び）
  const pillsEl = document.getElementById("rosterTeamPills");
  if (pillsEl) {
    const makeRow = (teams, label, cls) => {
      if (teams.length === 0) return "";
      return `<div class="roster-league-row">` +
        `<span class="roster-league-label ${cls}">${label}</span>` +
        teams.map(t => `<button type="button" class="team-pill-btn ${t === rosterTeam ? 'active' : ''}" data-team="${t}">${t}</button>`).join("") +
        `</div>`;
    };
    pillsEl.innerHTML =
      makeRow(cList, "セ", "roster-league-cl") +
      makeRow(pList, "パ", "roster-league-pl");
  }

  // 当該球団の野手・投手を取得
  const teamBatters = yearBatters.filter(b => b.team === rosterTeam);
  const teamPitchers = yearPitchers.filter(p => p.team === rosterTeam);

  // チーム戦力サマリー計算
  const totalHr = teamBatters.reduce((sum, b) => sum + (b.hr || 0), 0);
  const totalSb = teamBatters.reduce((sum, b) => sum + (b.sb || 0), 0);
  const totalPa = teamBatters.reduce((sum, b) => sum + (b.pa || 0), 0);
  const weightedOpsPlus = totalPa > 0
    ? teamBatters.reduce((sum, b) => sum + b.ops_plus * (b.pa || 0), 0) / totalPa
    : 100;

  const totalIp = teamPitchers.reduce((sum, p) => sum + (p.ip || 0), 0);
  const weightedFipMinus = totalIp > 0
    ? teamPitchers.reduce((sum, p) => sum + p.fip_minus * (p.ip || 0), 0) / totalIp
    : 100;
  const weightedKbbPct = totalIp > 0
    ? teamPitchers.reduce((sum, p) => sum + (p.k_bb_pct || 0) * (p.ip || 0), 0) / totalIp
    : 0;
  const totalWins = teamPitchers.reduce((sum, p) => sum + (p.w || 0), 0);
  const totalSaves = teamPitchers.reduce((sum, p) => sum + (p.sv || 0), 0);

  const summaryEl = document.getElementById("rosterSummaryBadges");
  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="roster-stat-pill">野手: <strong>${teamBatters.length}名</strong> / 投手: <strong>${teamPitchers.length}名</strong></div>
      <div class="roster-stat-pill">打線OPS+: <strong style="color:${weightedOpsPlus >= 105 ? '#ef4444' : '#38bdf8'}">${weightedOpsPlus.toFixed(1)}</strong></div>
      <div class="roster-stat-pill">主要HR: <strong>${totalHr}本</strong> / 盗塁: <strong>${totalSb}個</strong></div>
      <div class="roster-stat-pill">投手FIP-: <strong style="color:${weightedFipMinus <= 95 ? '#4ade80' : '#f8fafc'}">${weightedFipMinus.toFixed(1)}</strong> / K-BB%: <strong style="color:${weightedKbbPct >= 14 ? '#f472b6' : '#38bdf8'}">${weightedKbbPct.toFixed(1)}%</strong></div>
      <div class="roster-stat-pill">主要勝星: <strong>${totalWins}勝</strong> (S:${totalSaves})</div>
    `;
  }

  // ==========================================
  // 1. 野手陣の主力スタメン自動判定＆ソート
  // ==========================================
  const POS_SLOTS = { "捕": 1, "一": 1, "二": 1, "三": 1, "遊": 1, "外": 3, "指": 1 };
  const POS_ORDER = { "捕": 1, "一": 2, "二": 3, "三": 4, "遊": 5, "外": 6, "指": 7 };
  const usedSlots = { "捕": 0, "一": 0, "二": 0, "三": 0, "遊": 0, "外": 0, "指": 0 };

  // 打席数順に走査して各ポジションの最多出場者を「主力スタメン」に割り当て
  const battersByPa = teamBatters.slice().sort((a, b) => (b.pa || 0) - (a.pa || 0));
  const starterSet = new Set();
  battersByPa.forEach(b => {
    const pos = b.primary_pos || "外";
    const maxSlot = POS_SLOTS[pos] || 1;
    if ((usedSlots[pos] || 0) < maxSlot && (b.pa || 0) >= 200) {
      usedSlots[pos] = (usedSlots[pos] || 0) + 1;
      starterSet.add(b);
    }
  });

  // もし200打席未満でも各ポジション枠が空いていてチーム上位9名以内なら補充
  battersByPa.forEach(b => {
    if (!starterSet.has(b) && starterSet.size < 8) {
      const pos = b.primary_pos || "外";
      const maxSlot = POS_SLOTS[pos] || 1;
      if ((usedSlots[pos] || 0) < maxSlot) {
        usedSlots[pos] = (usedSlots[pos] || 0) + 1;
        starterSet.add(b);
      }
    }
  });

  const bSortMode = document.getElementById("rosterBatterSort")
    ? document.getElementById("rosterBatterSort").value
    : "lineup";

  const renderBatterRosterRow = (b) => {
    const isStarter = starterSet.has(b);
    const roleBadge = isStarter
      ? `<span class="role-badge role-starter">主力</span>`
      : `<span class="role-badge role-bench">控え</span>`;
    const qualTag = b.is_qual ? "" : `<span class="tag-sub">準規定</span>`;
    const tbBb = b.tb_bb != null ? b.tb_bb : ((b.tb || 0) + (b.bb || 0));
    const tbBbColor = tbBb >= 350 ? '#ef4444' : tbBb >= 280 ? '#f472b6' : '#fff';
    return `<tr>
      <td>${roleBadge}</td>
      <td><span class="pos-tag">${b.primary_pos}</span></td>
      <td class="player-name" data-url="${b.player_url || ''}" data-name="${b.name}" title="クリックしてキャリア推移を表示">${b.name} <small>(${b.age})</small>${qualTag}</td>
      <td>${getHandBadge(b.hand)}</td>
      <td>${b.g || '-'}</td>
      <td><strong>${b.pa || '-'}</strong></td>
      <td><strong style="color:${b.ops_plus >= 140 ? '#ef4444' : b.ops_plus >= 115 ? '#38bdf8' : '#fff'}">${b.ops_plus.toFixed(1)}</strong></td>
      <td><strong style="color:${tbBbColor}" title="塁打:${b.tb || 0} + 四球:${b.bb || 0}">${tbBb}</strong></td>
      <td>.${b.avg.toFixed(3).replace(/^0\./, '')}</td>
      <td><strong>${b.hr}</strong></td>
      <td>${b.rbi}</td>
      <td>${b.sb}</td>
      <td>.${b.obp.toFixed(3).replace(/^0\./, '')}</td>
      <td>.${b.ops.toFixed(3).replace(/^0\./, '')}</td>
      <td>${getRankBadge(b.meet_rank, b.meet)}</td>
      <td>${getRankBadge(b.power_rank, b.power)}</td>
      <td>${getRankBadge(b.speed_rank, b.speed)}</td>
      <td>${getRankBadge(b.defense_rank, b.defense)}</td>
      <td>${getRankBadge(b.fielding_rank, b.fielding)}</td>
    </tr>`;
  };

  const rbBody = document.getElementById("rosterBattersBody");
  if (rbBody) {
    if (teamBatters.length === 0) {
      rbBody.innerHTML = `<tr><td colspan="19" style="text-align:center; padding:1.5rem; color:#94a3b8;">該当する野手データがありません</td></tr>`;
    } else if (bSortMode === "lineup") {
      const starters = teamBatters.filter(b => starterSet.has(b)).sort((a, b) => {
        const oa = POS_ORDER[a.primary_pos] || 9;
        const ob = POS_ORDER[b.primary_pos] || 9;
        if (oa !== ob) return oa - ob;
        return (b.pa || 0) - (a.pa || 0);
      });
      const bench = teamBatters.filter(b => !starterSet.has(b)).sort((a, b) => (b.pa || 0) - (a.pa || 0));

      let html = `<tr class="roster-divider-row"><td colspan="19">▼ 主力スタメン（守備位置順：捕・一・二・三・遊・外・指）</td></tr>`;
      html += starters.map(renderBatterRosterRow).join("");
      if (bench.length > 0) {
        html += `<tr class="roster-divider-row"><td colspan="19">▼ 準主力・控え野手（打席数順 / 100打席以上）</td></tr>`;
        html += bench.map(renderBatterRosterRow).join("");
      }
      rbBody.innerHTML = html;
    } else {
      const sorted = teamBatters.slice().sort((a, b) => (b[bSortMode] || 0) - (a[bSortMode] || 0));
      rbBody.innerHTML = sorted.map(renderBatterRosterRow).join("");
    }
  }

  // ==========================================
  // 2. 投手陣の先発・リリーフ自動分類＆ソート
  // ==========================================
  const isStarterPitcher = (p) => {
    const gs = p.gs || 0;
    const g = p.g || 1;
    // 1950年代など先発数が一部記録されていない場合へのフォールバックも考慮
    if (gs >= 6 || (gs / g >= 0.35)) return true;
    if (gs === 0 && p.is_qual && (p.sv || 0) < 5) return true;
    return false;
  };

  const startersP = teamPitchers.filter(isStarterPitcher).sort((a, b) => b.ip - a.ip);
  const relieversP = teamPitchers.filter(p => !isStarterPitcher(p)).sort((a, b) => {
    const scoreA = (a.sv || 0) * 3 + (a.hld || 0) * 1.5 + (a.g || 0);
    const scoreB = (b.sv || 0) * 3 + (b.hld || 0) * 1.5 + (b.g || 0);
    return scoreB - scoreA;
  });

  // エース（先発最多投球回）と守護神（チーム最多セーブかつ5S以上）の特定
  const acePitcher = startersP.length > 0 ? startersP[0] : null;
  let closerPitcher = null;
  let maxSv = 4;
  relieversP.forEach(p => {
    if ((p.sv || 0) > maxSv) {
      maxSv = p.sv;
      closerPitcher = p;
    }
  });

  const getPitcherRoleBadge = (p) => {
    if (isStarterPitcher(p)) {
      if (p === acePitcher && p.ip >= 100) {
        return `<span class="role-badge role-ace">先発柱</span>`;
      } else if (p.is_qual || p.ip >= 90 || (p.gs || 0) >= 15) {
        return `<span class="role-badge role-rotation">先発ローテ</span>`;
      }
      return `<span class="role-badge role-bench">先発/谷間</span>`;
    } else {
      if (p === closerPitcher || (p.sv || 0) >= 15) {
        return `<span class="role-badge role-closer">守護神</span>`;
      } else if ((p.g || 0) >= 40 || (p.hld || 0) >= 12 || (p.sv || 0) >= 5) {
        return `<span class="role-badge role-relief">主力救援</span>`;
      }
      return `<span class="role-badge role-bench">救援</span>`;
    }
  };

  const renderPitcherRosterRow = (p) => {
    const qualTag = p.is_qual ? "" : `<span class="tag-sub">準規定</span>`;
    const kbbColor = p.k_bb_pct >= 20 ? '#ef4444' : p.k_bb_pct >= 15 ? '#f472b6' : '#fff';
    const kbbDiff = p.k_bb != null ? p.k_bb : (p.so - (p.bb || 0));
    return `<tr>
      <td>${getPitcherRoleBadge(p)}</td>
      <td class="player-name" data-url="${p.player_url || ''}" data-name="${p.name}" title="クリックしてキャリア推移を表示">${p.name} <small>(${p.age})</small>${qualTag}</td>
      <td>${getHandBadge(p.hand)}</td>
      <td><strong>${p.g || '-'}</strong></td>
      <td>${p.gs != null ? p.gs : '-'}</td>
      <td>${p.cg != null ? p.cg : '-'}</td>
      <td><strong>${p.w}</strong></td>
      <td>${p.l}</td>
      <td><strong style="color:${(p.sv || 0) >= 10 ? '#f472b6' : '#cbd5e1'}">${p.sv != null ? p.sv : 0}</strong></td>
      <td><strong style="color:${(p.hld || 0) >= 15 ? '#4ade80' : '#cbd5e1'}">${p.hld != null ? p.hld : 0}</strong></td>
      <td><strong>${p.ip.toFixed(1)}</strong></td>
      <td>${p.so}</td>
      <td>${p.bb != null ? p.bb : '-'}</td>
      <td>${p.era.toFixed(2)}</td>
      <td><strong style="color:${p.fip_minus <= 75 ? '#ef4444' : p.fip_minus <= 90 ? '#38bdf8' : '#fff'}">${p.fip_minus.toFixed(1)}</strong></td>
      <td><strong style="color:${kbbColor}">${p.k_bb_pct.toFixed(1)}%</strong></td>
      <td><strong style="color:${kbbDiff >= 100 ? '#f472b6' : '#cbd5e1'}">${kbbDiff > 0 ? '+' : ''}${kbbDiff}</strong></td>
      <td style="color:#38bdf8;">${(p.k_pct_plus || 100).toFixed(1)}</td>
      <td style="color:${(p.bb_pct_minus || 100) <= 80 ? '#4ade80' : '#cbd5e1'}">${(p.bb_pct_minus || 100).toFixed(1)}</td>
      <td style="color:${(p.hr_pct_minus || 100) <= 80 ? '#4ade80' : '#cbd5e1'}">${(p.hr_pct_minus || 100).toFixed(1)}</td>
      <td>${getRankBadge(p.control_rank, p.control)}</td>
      <td>${getRankBadge(p.stuff_rank, p.stuff)}</td>
      <td>${getRankBadge(p.stamina_rank, p.stamina)}</td>
    </tr>`;
  };

  const pSortMode = document.getElementById("rosterPitcherSort")
    ? document.getElementById("rosterPitcherSort").value
    : "role";

  const rpBody = document.getElementById("rosterPitchersBody");
  if (rpBody) {
    if (teamPitchers.length === 0) {
      rpBody.innerHTML = `<tr><td colspan="23" style="text-align:center; padding:1.5rem; color:#94a3b8;">該当する投手データがありません</td></tr>`;
    } else if (pSortMode === "role") {
      let html = "";
      if (startersP.length > 0) {
        html += `<tr class="roster-divider-row"><td colspan="23">▼ 先発ローテーション・先発陣（投球回順）</td></tr>`;
        html += startersP.map(renderPitcherRosterRow).join("");
      }
      if (relieversP.length > 0) {
        html += `<tr class="roster-divider-row"><td colspan="23">▼ リリーフ・抑え陣（セーブ・ホールド・登板数順 / 20投球回以上）</td></tr>`;
        html += relieversP.map(renderPitcherRosterRow).join("");
      }
      rpBody.innerHTML = html;
    } else {
      const sorted = teamPitchers.slice().sort((a, b) => {
        if (pSortMode === "fip_minus") return a.fip_minus - b.fip_minus;
        return (b[pSortMode] || 0) - (a[pSortMode] || 0);
      });
      rpBody.innerHTML = sorted.map(renderPitcherRosterRow).join("");
    }
  }
}

// 打者1行分のHTML生成
function createBatterRowHtml(b) {
  const tbBb = b.tb_bb != null ? b.tb_bb : ((b.tb || 0) + (b.bb || 0));
  const tbBbColor = tbBb >= 350 ? '#ef4444' : tbBb >= 280 ? '#f472b6' : '#fff';
  return `<tr>
    <td>${b.year}</td>
    <td>${b.team}</td>
    <td class="player-name" data-url="${b.player_url || ''}" data-name="${b.name}" title="クリックしてキャリア推移を表示">${b.name} <small>(${b.age})</small>${!b.is_qual ? '<span class="tag-sub">準規定</span>' : ''}</td>
    <td><span class="pos-tag">${b.primary_pos}</span></td>
    <td>${getHandBadge(b.hand)}</td>
    <td><strong>${b.ops_plus.toFixed(1)}</strong></td>
    <td style="color:#38bdf8;">${(b.obp_plus || 100).toFixed(1)}</td>
    <td style="color:#f472b6;">${(b.isop_plus || 100).toFixed(1)}</td>
    <td><strong style="color:${tbBbColor}" title="塁打:${b.tb || 0} + 四球:${b.bb || 0}">${tbBb}</strong></td>
    <td>${b.ops.toFixed(3)}</td>
    <td>${b.avg.toFixed(3)}</td>
    <td>${b.hr}</td>
    <td>${b.rbi}</td>
    <td style="color:${b.wsb >= 0 ? '#38bdf8' : '#f87171'}">${b.wsb > 0 ? '+' : ''}${b.wsb.toFixed(2)}</td>
    <td>${getRankBadge(b.meet_rank, b.meet)}</td>
    <td>${getRankBadge(b.power_rank, b.power)}</td>
    <td>${getRankBadge(b.speed_rank, b.speed)}</td>
    <td>${getRankBadge(b.defense_rank, b.defense)}</td>
    <td>${getRankBadge(b.fielding_rank, b.fielding)}</td>
  </tr>`;
}

// 打者テーブル描画（チャンク描画）
function renderBatters() {
  let list = getFilteredData(allBatters, true);

  list.sort((a, b) => {
    let va = a[sortKey];
    let vb = b[sortKey];
    if (typeof va === "string") {
      return sortOrder === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    return sortOrder === "asc" ? va - vb : vb - va;
  });

  currentBattersList = list;
  displayedBattersCount = 0;

  const tbody = document.getElementById("battersBody");
  tbody.innerHTML = "";
  const container = document.getElementById("battersTableContainer");
  if (container) container.scrollTop = 0;

  appendMoreBatters();
}

function appendMoreBatters() {
  const total = currentBattersList.length;
  const nextChunk = currentBattersList.slice(displayedBattersCount, displayedBattersCount + PAGE_SIZE);
  if (nextChunk.length > 0) {
    const tbody = document.getElementById("battersBody");
    tbody.insertAdjacentHTML("beforeend", nextChunk.map(createBatterRowHtml).join(""));
    displayedBattersCount += nextChunk.length;
  }

  const countEl = document.getElementById("battersCount");
  const wrapEl = document.getElementById("battersLoadMoreWrap");
  const btnEl = document.getElementById("battersLoadMoreBtn");

  if (displayedBattersCount < total) {
    countEl.textContent = `該当: ${total.toLocaleString()}名 (${displayedBattersCount.toLocaleString()}名表示中)`;
    if (wrapEl && btnEl) {
      const rem = total - displayedBattersCount;
      wrapEl.style.display = "block";
      btnEl.textContent = `さらに${Math.min(PAGE_SIZE, rem)}件を表示 (残り ${rem.toLocaleString()}名)`;
    }
  } else {
    countEl.textContent = `表示: ${total.toLocaleString()}名`;
    if (wrapEl) wrapEl.style.display = "none";
  }
}

// 投手1行分のHTML生成
function createPitcherRowHtml(p) {
  const kbbColor = p.k_bb_pct >= 20 ? '#ef4444' : p.k_bb_pct >= 15 ? '#f472b6' : '#fff';
  const kbbDiff = p.k_bb != null ? p.k_bb : (p.so - (p.bb || 0));
  return `<tr>
    <td>${p.year}</td>
    <td>${p.team}</td>
    <td class="player-name" data-url="${p.player_url || ''}" data-name="${p.name}" title="クリックしてキャリア推移を表示">${p.name} <small>(${p.age})</small>${!p.is_qual ? '<span class="tag-sub">準規定</span>' : ''}</td>
    <td>${getHandBadge(p.hand)}</td>
    <td><strong style="color:${p.fip_minus <= 70 ? '#ef4444' : '#fff'}">${p.fip_minus.toFixed(1)}</strong></td>
    <td><strong style="color:${kbbColor}">${p.k_bb_pct.toFixed(1)}%</strong></td>
    <td><strong style="color:${kbbDiff >= 100 ? '#f472b6' : '#cbd5e1'}">${kbbDiff > 0 ? '+' : ''}${kbbDiff}</strong></td>
    <td style="color:#38bdf8;"><strong>${(p.k_pct_plus || 100).toFixed(1)}</strong></td>
    <td style="color:${(p.bb_pct_minus || 100) <= 70 ? '#4ade80' : '#cbd5e1'};">${(p.bb_pct_minus || 100).toFixed(1)}</td>
    <td style="color:${(p.hr_pct_minus || 100) <= 70 ? '#4ade80' : '#cbd5e1'};">${(p.hr_pct_minus || 100).toFixed(1)}</td>
    <td>${p.era.toFixed(2)}</td>
    <td>${p.fip.toFixed(2)}</td>
    <td>${p.w}</td>
    <td>${p.l}</td>
    <td>${p.ip.toFixed(1)}</td>
    <td>${p.so}</td>
    <td>${p.bb != null ? p.bb : '-'}</td>
    <td>${getRankBadge(p.control_rank, p.control)}</td>
    <td>${getRankBadge(p.stuff_rank, p.stuff)}</td>
    <td>${getRankBadge(p.stamina_rank, p.stamina)}</td>
  </tr>`;
}

// 投手テーブル描画（チャンク描画）
function renderPitchers() {
  let list = getFilteredData(allPitchers, false);

  list.sort((a, b) => {
    let va = a[sortKey];
    let vb = b[sortKey];
    if (typeof va === "string") {
      return sortOrder === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    return sortOrder === "asc" ? va - vb : vb - va;
  });

  currentPitchersList = list;
  displayedPitchersCount = 0;

  const tbody = document.getElementById("pitchersBody");
  tbody.innerHTML = "";
  const container = document.getElementById("pitchersTableContainer");
  if (container) container.scrollTop = 0;

  appendMorePitchers();
}

function appendMorePitchers() {
  const total = currentPitchersList.length;
  const nextChunk = currentPitchersList.slice(displayedPitchersCount, displayedPitchersCount + PAGE_SIZE);
  if (nextChunk.length > 0) {
    const tbody = document.getElementById("pitchersBody");
    tbody.insertAdjacentHTML("beforeend", nextChunk.map(createPitcherRowHtml).join(""));
    displayedPitchersCount += nextChunk.length;
  }

  const countEl = document.getElementById("pitchersCount");
  const wrapEl = document.getElementById("pitchersLoadMoreWrap");
  const btnEl = document.getElementById("pitchersLoadMoreBtn");

  if (displayedPitchersCount < total) {
    countEl.textContent = `該当: ${total.toLocaleString()}名 (${displayedPitchersCount.toLocaleString()}名表示中)`;
    if (wrapEl && btnEl) {
      const rem = total - displayedPitchersCount;
      wrapEl.style.display = "block";
      btnEl.textContent = `さらに${Math.min(PAGE_SIZE, rem)}件を表示 (残り ${rem.toLocaleString()}名)`;
    }
  } else {
    countEl.textContent = `表示: ${total.toLocaleString()}名`;
    if (wrapEl) wrapEl.style.display = "none";
  }
}

// ==========================================
// 通算成績・歴代ランキングタブ
// ==========================================
function setupCareerTab() {
  const btnBat = document.getElementById("careerTypeBatter");
  const btnPit = document.getElementById("careerTypePitcher");
  const minSel = document.getElementById("careerMinFilter");
  const posGroup = document.getElementById("careerPosFilterGroup");

  const updateMinOptions = () => {
    if (!minSel) return;
    if (careerType === "batter") {
      minSel.innerHTML = `
        <option value="0">すべて</option>
        <option value="1000">1,000打席以上</option>
        <option value="3000">3,000打席以上</option>
        <option value="5000">5,000打席以上</option>`;
    } else {
      minSel.innerHTML = `
        <option value="0">すべて</option>
        <option value="300">300投球回以上</option>
        <option value="1000">1,000投球回以上</option>
        <option value="2000">2,000投球回以上</option>`;
    }
  };

  if (btnBat) {
    btnBat.addEventListener("click", () => {
      if (careerType === "batter") return;
      careerType = "batter";
      careerSortKey = "h";
      careerSortOrder = "desc";
      btnBat.classList.add("active");
      if (btnPit) btnPit.classList.remove("active");
      if (posGroup) posGroup.style.display = "flex";
      updateMinOptions();
      renderCareerTab();
    });
  }

  if (btnPit) {
    btnPit.addEventListener("click", () => {
      if (careerType === "pitcher") return;
      careerType = "pitcher";
      careerSortKey = "w";
      careerSortOrder = "desc";
      btnPit.classList.add("active");
      if (btnBat) btnBat.classList.remove("active");
      if (posGroup) posGroup.style.display = "none";
      updateMinOptions();
      renderCareerTab();
    });
  }

  ["careerDecadeFilter", "careerPosFilter", "careerHandFilter", "careerMinFilter"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => renderCareerTab());
  });

  const searchEl = document.getElementById("careerSearchQuery");
  if (searchEl) {
    searchEl.addEventListener("input", debounce(() => renderCareerTab(), 150));
  }

  document.querySelectorAll("th[data-career-sort]").forEach(th => {
    th.addEventListener("click", () => {
      const key = th.dataset.careerSort;
      if (careerSortKey === key) {
        careerSortOrder = careerSortOrder === "asc" ? "desc" : "asc";
      } else {
        careerSortKey = key;
        const ascKeys = ["era", "fip_minus", "peak_fip_minus", "birth_date", "name"];
        careerSortOrder = ascKeys.includes(key) ? "asc" : "desc";
      }
      renderCareerTab();
    });
  });

  const cbBody = document.getElementById("careerBattersBody");
  if (cbBody) {
    cbBody.addEventListener("click", (e) => {
      const cell = e.target.closest(".player-name");
      if (cell) openPlayerModal(cell.dataset.url || "", cell.dataset.name || "", true);
    });
  }

  const cpBody = document.getElementById("careerPitchersBody");
  if (cpBody) {
    cpBody.addEventListener("click", (e) => {
      const cell = e.target.closest(".player-name");
      if (cell) openPlayerModal(cell.dataset.url || "", cell.dataset.name || "", false);
    });
  }

  const cbCont = document.getElementById("careerBattersTableContainer");
  if (cbCont) {
    cbCont.addEventListener("scroll", () => {
      if (displayedCareerCount < currentCareerList.length && cbCont.scrollTop + cbCont.clientHeight >= cbCont.scrollHeight - 280) {
        appendMoreCareer();
      }
    }, { passive: true });
  }

  const cpCont = document.getElementById("careerPitchersTableContainer");
  if (cpCont) {
    cpCont.addEventListener("scroll", () => {
      if (displayedCareerCount < currentCareerList.length && cpCont.scrollTop + cpCont.clientHeight >= cpCont.scrollHeight - 280) {
        appendMoreCareer();
      }
    }, { passive: true });
  }

  const cbMoreBtn = document.getElementById("careerBattersLoadMoreBtn");
  if (cbMoreBtn) cbMoreBtn.addEventListener("click", () => appendMoreCareer());
  const cpMoreBtn = document.getElementById("careerPitchersLoadMoreBtn");
  if (cpMoreBtn) cpMoreBtn.addEventListener("click", () => appendMoreCareer());
}

function getFilteredCareerData() {
  const isBat = careerType === "batter";
  const src = isBat ? allCareerBatters : allCareerPitchers;
  const decade = document.getElementById("careerDecadeFilter")?.value || "all";
  const pos = document.getElementById("careerPosFilter")?.value || "all";
  const hand = document.getElementById("careerHandFilter")?.value || "all";
  const minVal = parseFloat(document.getElementById("careerMinFilter")?.value || "0") || 0;
  const query = (document.getElementById("careerSearchQuery")?.value || "").trim().toLowerCase();
  const queryNoSpace = query.replace(/[\s\u3000]+/g, "");

  return src.filter(item => {
    if (decade !== "all") {
      const by = item.birth_year;
      if (!by) return false;
      if (decade === "2000" && by < 2000) return false;
      if (decade === "1990" && (by < 1990 || by > 1999)) return false;
      if (decade === "1980" && (by < 1980 || by > 1989)) return false;
      if (decade === "1970" && (by < 1970 || by > 1979)) return false;
      if (decade === "1960" && (by < 1960 || by > 1969)) return false;
      if (decade === "1950" && (by < 1950 || by > 1959)) return false;
      if (decade === "1940_pre" && by >= 1950) return false;
    }
    if (isBat && pos !== "all" && item.primary_pos !== pos) return false;
    if (hand !== "all") {
      const h = item.hand || "";
      if (hand === "throw_R") { if (!h.startsWith("右投")) return false; }
      else if (hand === "throw_L") { if (!h.startsWith("左投")) return false; }
      else if (hand === "bat_R") { if (!h.endsWith("右打")) return false; }
      else if (hand === "bat_L") { if (!h.endsWith("左打")) return false; }
      else if (hand === "bat_S") { if (!h.endsWith("両打")) return false; }
      else if (h !== hand) return false;
    }
    if (minVal > 0) {
      const metric = isBat ? (item.pa || 0) : (item.ip || 0);
      if (metric < minVal) return false;
    }
    if (query && !item._searchRaw.includes(query) && !item._searchNoSpace.includes(queryNoSpace)) return false;
    return true;
  });
}

function renderCareerTab() {
  const isBat = careerType === "batter";
  const batWrap = document.getElementById("careerBattersWrap");
  const pitWrap = document.getElementById("careerPitchersWrap");
  if (batWrap) batWrap.style.display = isBat ? "block" : "none";
  if (pitWrap) pitWrap.style.display = isBat ? "none" : "block";

  const list = getFilteredCareerData();
  list.sort((a, b) => {
    const va = a[careerSortKey];
    const vb = b[careerSortKey];
    if (va == null || va === "") return 1;
    if (vb == null || vb === "") return -1;
    if (typeof va === "string") {
      return careerSortOrder === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    return careerSortOrder === "asc" ? va - vb : vb - va;
  });

  currentCareerList = list;
  displayedCareerCount = 0;

  const tbody = document.getElementById(isBat ? "careerBattersBody" : "careerPitchersBody");
  if (tbody) tbody.innerHTML = "";
  const container = document.getElementById(isBat ? "careerBattersTableContainer" : "careerPitchersTableContainer");
  if (container) container.scrollTop = 0;

  appendMoreCareer();
}

function createCareerBatterRowHtml(b, rank) {
  const tbBb = b.tb_bb != null ? b.tb_bb : ((b.tb || 0) + (b.bb || 0));
  const opsPlusColor = b.ops_plus >= 140 ? '#ef4444' : b.ops_plus >= 115 ? '#38bdf8' : '#fff';
  return `<tr>
    <td class="career-rank-cell">${rank}</td>
    <td class="player-name" data-url="${b.player_url || ''}" data-name="${b.name}" title="在籍: ${b.teams || ''} (${b.first_year}-${b.last_year})">${b.name}</td>
    <td class="birth-date-cell">${formatBirthDateShort(b.birth_date)}</td>
    <td>${getHandBadge(b.hand)}</td>
    <td><span class="pos-tag">${b.primary_pos}</span></td>
    <td title="${b.first_year}〜${b.last_year}年 (${b.teams || ''})">${b.seasons}年</td>
    <td>${(b.g || 0).toLocaleString()}</td>
    <td>${(b.pa || 0).toLocaleString()}</td>
    <td><strong style="color:${b.h >= 2000 ? '#f472b6' : '#fff'}">${(b.h || 0).toLocaleString()}</strong></td>
    <td><strong style="color:${b.hr >= 400 ? '#ef4444' : b.hr >= 200 ? '#fbbf24' : '#fff'}">${(b.hr || 0).toLocaleString()}</strong></td>
    <td>${(b.rbi || 0).toLocaleString()}</td>
    <td>${(b.sb || 0).toLocaleString()}</td>
    <td><strong>${tbBb.toLocaleString()}</strong></td>
    <td>${b.avg.toFixed(3)}</td>
    <td>${b.ops.toFixed(3)}</td>
    <td><strong style="color:${opsPlusColor}">${b.ops_plus.toFixed(1)}</strong></td>
    <td style="color:#cbd5e1;">${b.peak_ops_plus.toFixed(1)} <small>(${b.peak_year})</small></td>
    <td>${getRankBadge(b.meet_rank, b.meet)}</td>
    <td>${getRankBadge(b.power_rank, b.power)}</td>
    <td>${getRankBadge(b.speed_rank, b.speed)}</td>
    <td>${getRankBadge(b.defense_rank, b.defense)}</td>
    <td>${getRankBadge(b.fielding_rank, b.fielding)}</td>
  </tr>`;
}

function createCareerPitcherRowHtml(p, rank) {
  const fipColor = p.fip_minus <= 75 ? '#ef4444' : p.fip_minus <= 90 ? '#4ade80' : '#fff';
  const kbbColor = p.k_bb_pct >= 18 ? '#ef4444' : p.k_bb_pct >= 13 ? '#f472b6' : '#fff';
  const kbb = p.k_bb != null ? p.k_bb : (p.so - p.bb);
  return `<tr>
    <td class="career-rank-cell">${rank}</td>
    <td class="player-name" data-url="${p.player_url || ''}" data-name="${p.name}" title="在籍: ${p.teams || ''} (${p.first_year}-${p.last_year})">${p.name}</td>
    <td class="birth-date-cell">${formatBirthDateShort(p.birth_date)}</td>
    <td>${getHandBadge(p.hand)}</td>
    <td title="${p.first_year}〜${p.last_year}年 (${p.teams || ''})">${p.seasons}年</td>
    <td>${(p.g || 0).toLocaleString()}</td>
    <td><strong style="color:${p.w >= 200 ? '#ef4444' : p.w >= 100 ? '#fbbf24' : '#fff'}">${(p.w || 0).toLocaleString()}</strong></td>
    <td>${(p.l || 0).toLocaleString()}</td>
    <td><strong style="color:${p.sv >= 100 ? '#f472b6' : '#cbd5e1'}">${(p.sv || 0).toLocaleString()}</strong></td>
    <td>${(p.hld || 0).toLocaleString()}</td>
    <td>${p.ip.toFixed(1)}</td>
    <td><strong>${(p.so || 0).toLocaleString()}</strong></td>
    <td>${(p.bb || 0).toLocaleString()}</td>
    <td>${p.era.toFixed(2)}</td>
    <td><strong style="color:${fipColor}">${p.fip_minus.toFixed(1)}</strong></td>
    <td style="color:#cbd5e1;">${p.peak_fip_minus.toFixed(1)} <small>(${p.peak_year})</small></td>
    <td><strong style="color:${kbbColor}">${p.k_bb_pct.toFixed(1)}%</strong></td>
    <td>${kbb > 0 ? '+' : ''}${kbb.toLocaleString()}</td>
    <td>${getRankBadge(p.control_rank, p.control)}</td>
    <td>${getRankBadge(p.stuff_rank, p.stuff)}</td>
    <td>${getRankBadge(p.stamina_rank, p.stamina)}</td>
  </tr>`;
}

function appendMoreCareer() {
  const isBat = careerType === "batter";
  const total = currentCareerList.length;
  const start = displayedCareerCount;
  const nextChunk = currentCareerList.slice(start, start + PAGE_SIZE);
  if (nextChunk.length > 0) {
    const tbody = document.getElementById(isBat ? "careerBattersBody" : "careerPitchersBody");
    if (tbody) {
      const html = nextChunk.map((item, i) =>
        isBat ? createCareerBatterRowHtml(item, start + i + 1) : createCareerPitcherRowHtml(item, start + i + 1)
      ).join("");
      tbody.insertAdjacentHTML("beforeend", html);
    }
    displayedCareerCount += nextChunk.length;
  }

  const countEl = document.getElementById("careerCount");
  const wrapEl = document.getElementById(isBat ? "careerBattersLoadMoreWrap" : "careerPitchersLoadMoreWrap");
  const btnEl = document.getElementById(isBat ? "careerBattersLoadMoreBtn" : "careerPitchersLoadMoreBtn");

  if (countEl) {
    if (displayedCareerCount < total) {
      countEl.textContent = `該当: ${total.toLocaleString()}名 (${displayedCareerCount.toLocaleString()}名表示中)`;
    } else {
      countEl.textContent = `表示: ${total.toLocaleString()}名`;
    }
  }
  if (wrapEl && btnEl) {
    if (displayedCareerCount < total) {
      const rem = total - displayedCareerCount;
      wrapEl.style.display = "block";
      btnEl.textContent = `さらに${Math.min(PAGE_SIZE, rem)}件を表示 (残り ${rem.toLocaleString()}名)`;
    } else {
      wrapEl.style.display = "none";
    }
  }
}

// 用語解説・計算式ページの検索、絞り込み、タブジャンプ設定
function setupDocPages() {
  const searchInput = document.getElementById("glossarySearchInput");
  const filterBtns = document.querySelectorAll(".doc-filter-btn");
  const cards = document.querySelectorAll(".glossary-card");
  const countEl = document.getElementById("glossaryCount");
  const emptyEl = document.getElementById("glossaryEmpty");

  let activeCategory = "all";

  const applyGlossaryFilter = () => {
    const q = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const qNoSpace = q.replace(/[\s\u3000]+/g, "");
    let visibleCount = 0;

    cards.forEach(card => {
      const cat = card.dataset.category || "";
      const catOk = activeCategory === "all" || cat === activeCategory;
      let textOk = true;
      if (q) {
        const hay = ((card.dataset.keywords || "") + " " + card.textContent).toLowerCase();
        const hayNoSpace = hay.replace(/[\s\u3000]+/g, "");
        textOk = hay.includes(q) || hayNoSpace.includes(qNoSpace);
      }
      const show = catOk && textOk;
      card.style.display = show ? "" : "none";
      if (show) visibleCount++;
    });

    if (countEl) countEl.textContent = `表示: ${visibleCount}項目`;
    if (emptyEl) emptyEl.style.display = visibleCount === 0 ? "block" : "none";
  };

  if (searchInput) {
    searchInput.addEventListener("input", debounce(applyGlossaryFilter, 120));
  }

  filterBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      filterBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeCategory = btn.dataset.category || "all";
      applyGlossaryFilter();
    });
  });

  // タブ間ジャンプボタン（用語解説 ↔ 計算式・査定ロジック）
  document.querySelectorAll("[data-jump-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      const targetTab = btn.dataset.jumpTab;
      const tabBtn = document.querySelector(`.tab-btn[data-tab="${targetTab}"]`);
      if (tabBtn) {
        tabBtn.click();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  });

  // 計算式ページ内の目次アンカースクロール（固定ヘッダーに隠れないようオフセット調整）
  document.querySelectorAll('.doc-toc a[href^="#"]').forEach(link => {
    link.addEventListener("click", (e) => {
      const id = link.getAttribute("href").slice(1);
      const target = document.getElementById(id);
      if (target) {
        e.preventDefault();
        const header = document.querySelector(".header");
        const offset = (header ? header.offsetHeight : 110) + 14;
        const top = target.getBoundingClientRect().top + window.scrollY - offset;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      }
    });
  });
}

// 選手直接比較の選択肢を高速生成（検索連動・上限250件）
function initCompareSelects() {
  populateSingleCompareSelect("compareSelectA", "", 0);
  populateSingleCompareSelect("compareSelectB", "", 1);
}

function populateSingleCompareSelect(selectId, queryStr, defaultIndex = 0) {
  const sel = document.getElementById(selectId);
  if (!sel) return;

  const q = (queryStr || "").trim().toLowerCase();
  const qNoSpace = q.replace(/[\s\u3000]+/g, "");
  const MAX_OPTS = 250;
  const opts = [];

  for (let i = 0; i < allBatters.length && opts.length < MAX_OPTS; i++) {
    const b = allBatters[i];
    if (!q || b._searchRaw.includes(q) || b._searchNoSpace.includes(qNoSpace)) {
      opts.push(`<option value="b_${i}">[野手] ${b.year} ${b.team} ${b.name} (OPS+ ${b.ops_plus})</option>`);
    }
  }

  for (let i = 0; i < allPitchers.length && opts.length < MAX_OPTS; i++) {
    const p = allPitchers[i];
    if (!q || p._searchRaw.includes(q) || p._searchNoSpace.includes(qNoSpace)) {
      opts.push(`<option value="p_${i}">[投手] ${p.year} ${p.team} ${p.name} (FIP- ${p.fip_minus})</option>`);
    }
  }

  sel.innerHTML = opts.join("");
  if (sel.options.length > defaultIndex) {
    sel.selectedIndex = defaultIndex;
  }
}

// 選手直接比較カード＆レーダーチャート更新
function updateCompareView() {
  const valA = document.getElementById("compareSelectA").value;
  const valB = document.getElementById("compareSelectB").value;

  const itemA = getItemByVal(valA);
  const itemB = getItemByVal(valB);

  renderCompareCard("compareCardA", itemA);
  renderCompareCard("compareCardB", itemB);
  renderCompareRadar(itemA, itemB);
}

function getItemByVal(val) {
  if (!val) return null;
  const [type, idx] = val.split("_");
  return type === "b" ? { ...allBatters[parseInt(idx)], type: "b" } : { ...allPitchers[parseInt(idx)], type: "p" };
}

function renderCompareCard(cardId, item) {
  const card = document.getElementById(cardId);
  if (!item) { card.innerHTML = ""; return; }

  if (item.type === "b") {
    const bdPart = item.birth_date ? `<small style="color:#94a3b8; font-weight:500;">${formatBirthDateShort(item.birth_date)}生</small>` : "";
    card.innerHTML = `
      <h4>${item.year}年 ${item.team}</h4>
      <h2 style="color:var(--accent);">${item.name} <small>(${item.primary_pos})</small> ${getHandBadge(item.hand)} ${bdPart}</h2>
      <p style="margin:0.5rem 0; font-size:0.9rem;">
        打率: <strong>.${item.avg.toFixed(3)}</strong> | 出塁率: <strong>.${item.obp.toFixed(3)}</strong> | HR: <strong>${item.hr}</strong> | 打点: <strong>${item.rbi}</strong><br>
        OPS+: <strong style="color:#ef4444;">${item.ops_plus}</strong> | OBP+: <strong style="color:#38bdf8;">${(item.obp_plus||100).toFixed(1)}</strong> | ISO+: <strong style="color:#f472b6;">${(item.isop_plus||100).toFixed(1)}</strong> | wSB: <strong>${item.wsb}</strong>
      </p>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(95px, 1fr)); gap:0.5rem; margin-top:0.75rem;">
        <div>ミート: ${getRankBadge(item.meet_rank, item.meet)}</div>
        <div>パワー: ${getRankBadge(item.power_rank, item.power)}</div>
        <div>走力: ${getRankBadge(item.speed_rank, item.speed)}</div>
        <div>守備力: ${getRankBadge(item.defense_rank, item.defense)}</div>
        <div>捕球: ${getRankBadge(item.fielding_rank, item.fielding)}</div>
      </div>
    `;
  } else {
    const bdPart = item.birth_date ? `<small style="color:#94a3b8; font-weight:500;">${formatBirthDateShort(item.birth_date)}生</small>` : "";
    card.innerHTML = `
      <h4>${item.year}年 ${item.team}</h4>
      <h2 style="color:var(--accent);">${item.name} ${getHandBadge(item.hand)} ${bdPart}</h2>
      <p style="margin:0.5rem 0; font-size:0.9rem;">
        防御率: <strong>${item.era}</strong> | 勝利: <strong>${item.w}勝${item.l}敗${item.sv > 0 ? item.sv + 'S' : ''}</strong> | 奪三振: <strong>${item.so}</strong><br>
        FIP-: <strong style="color:#ef4444;">${item.fip_minus}</strong> | K%+: <strong style="color:#38bdf8;">${(item.k_pct_plus||100).toFixed(1)}</strong> | BB%-: <strong style="color:#4ade80;">${(item.bb_pct_minus||100).toFixed(1)}</strong> | HR%-: <strong>${(item.hr_pct_minus||100).toFixed(1)}</strong>
      </p>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.5rem; margin-top:0.75rem;">
        <div>制球: ${getRankBadge(item.control_rank, item.control)}</div>
        <div>球威: ${getRankBadge(item.stuff_rank, item.stuff)}</div>
        <div>スタミナ: ${getRankBadge(item.stamina_rank, item.stamina)}</div>
      </div>
    `;
  }
}

function renderCompareRadar(a, b) {
  if (!a || !b) return;
  const ctx = document.getElementById("compareRadarCanvas").getContext("2d");

  let labels = [];
  let dataA = [];
  let dataB = [];

  if (a.type === "b" && b.type === "b") {
    labels = ["ミート", "パワー", "走力", "守備力(範囲)", "捕球(確実性)"];
    dataA = [a.meet, a.power, a.speed, a.defense, a.fielding || 50];
    dataB = [b.meet, b.power, b.speed, b.defense, b.fielding || 50];
  } else if (a.type === "p" && b.type === "p") {
    labels = ["コントロール", "球威/キレ", "スタミナ", "支配力(K-BB%*3)", "失点抑止(200-FIP-)"];
    dataA = [a.control, a.stuff, a.stamina, Math.min(100, Math.round(a.k_bb_pct * 3)), Math.min(100, Math.max(0, 200 - Math.round(a.fip_minus)))];
    dataB = [b.control, b.stuff, b.stamina, Math.min(100, Math.round(b.k_bb_pct * 3)), Math.min(100, Math.max(0, 200 - Math.round(b.fip_minus)))];
  } else {
    labels = ["能力1", "能力2", "能力3"];
    dataA = [a.meet || a.control, a.power || a.stuff, a.speed || a.stamina];
    dataB = [b.meet || b.control, b.power || b.stuff, b.speed || b.stamina];
  }

  if (radarChart) {
    radarChart.destroy();
  }

  radarChart = new Chart(ctx, {
    type: "radar",
    data: {
      labels: labels,
      datasets: [
        {
          label: `${a.year} ${a.name}`,
          data: dataA,
          backgroundColor: "rgba(56, 189, 248, 0.25)",
          borderColor: "#38bdf8",
          pointBackgroundColor: "#38bdf8"
        },
        {
          label: `${b.year} ${b.name}`,
          data: dataB,
          backgroundColor: "rgba(244, 63, 94, 0.25)",
          borderColor: "#f43f5e",
          pointBackgroundColor: "#f43f5e"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        r: {
          min: 0,
          max: 100,
          grid: { color: "#334155" },
          angleLines: { color: "#334155" },
          pointLabels: { color: "#cbd5e1", font: { size: 12 } },
          ticks: { color: "#94a3b8", backdropColor: "transparent" }
        }
      },
      plugins: {
        legend: { labels: { color: "#f8fafc" } }
      }
    }
  });
}

// CSVダウンロード（内部用キャッシュキーを除外して出力）
function setupCsvDownload() {
  const btn = document.getElementById("downloadCsvBtn");
  btn.addEventListener("click", () => {
    let data = [];
    let filename = "npb_stats.csv";
    if (currentTab === "careerTab") {
      const isBat = careerType === "batter";
      data = getFilteredCareerData();
      filename = `npb_career_${isBat ? "batters" : "pitchers"}_stats.csv`;
    } else {
      const isBatter = currentTab !== "pitchersTab";
      data = isBatter ? getFilteredData(allBatters, true) : getFilteredData(allPitchers, false);
      filename = `npb_${isBatter ? "batters" : "pitchers"}_stats.csv`;
    }
    if (!data.length) return;

    const headers = Object.keys(data[0]).filter(k => !k.startsWith("_"));
    const csvRows = [headers.join(",")];

    data.forEach(row => {
      const vals = headers.map(h => {
        let v = row[h];
        if (typeof v === "string") v = `"${v.replace(/"/g, '""')}"`;
        return v;
      });
      csvRows.push(vals.join(","));
    });

    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  });
}

// ==========================================
// 選手個別キャリア推移モーダル
// ==========================================
function setupPlayerModal() {
  const modal = document.getElementById("playerModal");
  const closeBtn = document.getElementById("modalCloseBtn");
  const tabPawa = document.getElementById("modalChartTabPawa");
  const tabSaber = document.getElementById("modalChartTabSaber");
  const tabCum = document.getElementById("modalChartTabCum");

  if (closeBtn) {
    closeBtn.addEventListener("click", closePlayerModal);
  }

  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        closePlayerModal();
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal && modal.classList.contains("active")) {
      closePlayerModal();
    }
  });

  const setActiveChartTab = (type) => {
    if (currentModalChartType === type) return;
    currentModalChartType = type;
    if (tabPawa) tabPawa.classList.toggle("active", type === "pawa");
    if (tabSaber) tabSaber.classList.toggle("active", type === "saber");
    if (tabCum) tabCum.classList.toggle("active", type === "cum");
    renderModalTrendChart();
  };

  if (tabPawa) tabPawa.addEventListener("click", () => setActiveChartTab("pawa"));
  if (tabSaber) tabSaber.addEventListener("click", () => setActiveChartTab("saber"));
  if (tabCum) tabCum.addEventListener("click", () => setActiveChartTab("cum"));

  const subToggle = document.getElementById("modalShowSubToggle");
  if (subToggle) {
    subToggle.addEventListener("change", () => {
      currentModalPlayerRecords = subToggle.checked ? currentModalAllRecords : currentModalMainRecords;
      renderModalTrendChart();
      renderModalCareerTable();
    });
  }
}

function closePlayerModal() {
  const modal = document.getElementById("playerModal");
  if (modal) modal.classList.remove("active");
}

function openPlayerModal(playerUrl, playerName, isBatter) {
  const urlMap = isBatter ? batterByUrlMap : pitcherByUrlMap;
  const nameMap = isBatter ? batterByNameMap : pitcherByNameMap;
  const cleanUrl = (playerUrl || "").trim().replace(/^\/+/, "");

  // O(1) インデックスから基準到達年度の記録を抽出
  let mainRecords = [];
  if (cleanUrl && cleanUrl !== "null" && cleanUrl !== "undefined") {
    mainRecords = (urlMap.get(cleanUrl) || []).slice();
  }
  if (mainRecords.length === 0) {
    mainRecords = (nameMap.get(playerName) || []).slice();
  }
  const sortKeyRec = isBatter ? "pa" : "ip";
  mainRecords.sort((a, b) => (a.year - b.year) || ((b[sortKeyRec] || 0) - (a[sortKeyRec] || 0)));

  // 基準未満年度（100打席/20回未満、および1949年以前）の記録を取得
  const subSource = isBatter ? subBattersByUrl : subPitchersByUrl;
  let subRecords = (cleanUrl && subSource[cleanUrl]) ? subSource[cleanUrl].slice() : [];
  if (subRecords.length === 0 && mainRecords.length > 0 && mainRecords[0].player_url) {
    const fallbackUrl = mainRecords[0].player_url.trim().replace(/^\/+/, "");
    subRecords = (subSource[fallbackUrl] || []).slice();
  }

  const allRecords = mainRecords.concat(subRecords);
  allRecords.sort((a, b) => (a.year - b.year) || ((b[sortKeyRec] || 0) - (a[sortKeyRec] || 0)));

  currentModalMainRecords = mainRecords;
  currentModalSubRecords = subRecords;
  currentModalAllRecords = allRecords;
  currentModalIsBatter = isBatter;
  currentModalChartType = "pawa";

  // 基準未満年度トグル設定（デフォルトON）
  const subWrap = document.getElementById("modalSubToggleWrap");
  const subToggle = document.getElementById("modalShowSubToggle");
  const subLabel = document.getElementById("modalSubToggleLabel");
  if (subToggle) subToggle.checked = true;
  if (subWrap && subLabel) {
    if (subRecords.length > 0) {
      subWrap.style.display = "inline-flex";
      const thrLabel = isBatter ? "100打席未満" : "20回未満";
      subLabel.textContent = `基準未満の年度も表示 (+${subRecords.length}件 / ${thrLabel}・1L含む)`;
    } else {
      subWrap.style.display = "none";
    }
  }
  currentModalPlayerRecords = (subToggle && !subToggle.checked) ? mainRecords : allRecords;

  // タブボタン状態のリセット
  const tabPawa = document.getElementById("modalChartTabPawa");
  const tabSaber = document.getElementById("modalChartTabSaber");
  const tabCum = document.getElementById("modalChartTabCum");
  if (tabPawa) tabPawa.classList.add("active");
  if (tabSaber) tabSaber.classList.remove("active");
  if (tabCum) tabCum.classList.remove("active");

  // 公式通算レコード取得
  const careerMapUrl = isBatter ? careerBatterByUrlMap : careerPitcherByUrlMap;
  const careerMapName = isBatter ? careerBatterByNameMap : careerPitcherByNameMap;
  const careerRec = (cleanUrl && careerMapUrl.get(cleanUrl)) || careerMapName.get(playerName) || null;

  // ヘッダー情報の設定
  const nameEl = document.getElementById("modalPlayerName");
  const metaEl = document.getElementById("modalPlayerMeta");

  if (nameEl) nameEl.textContent = playerName;

  if (metaEl && allRecords.length > 0) {
    const allYears = [...new Set(allRecords.map(r => r.year))].sort((a, b) => a - b);
    const mainYearsCount = new Set(mainRecords.map(r => r.year)).size;
    const minYear = allYears[0];
    const maxYear = allYears[allYears.length - 1];

    const teamList = [];
    allRecords.forEach(r => {
      if (r.team && r.team !== "不明" && !teamList.includes(r.team)) teamList.push(r.team);
    });
    const teamsStr = teamList.join(" → ");
    const handStr = (careerRec && careerRec.hand) || (mainRecords.find(r => r.hand) || {}).hand || "";
    const bdStr = (careerRec && careerRec.birth_date) || (mainRecords.find(r => r.birth_date) || {}).birth_date || "";
    const bdPart = bdStr ? `🎂 ${formatBirthDateJa(bdStr)} | ` : "";
    const handPart = handStr ? `投打: ${handStr} | ` : "";
    const thrText = isBatter ? "100打席以上" : "20回以上";

    if (isBatter) {
      const posList = [...new Set(mainRecords.map(r => r.primary_pos))].join("/");
      metaEl.textContent = `${bdPart}${handPart}在籍球団: ${teamsStr} | 主な守備: ${posList} | 出場期間: ${minYear}〜${maxYear}年 (実働${allYears.length}年 / ${thrText}${mainYearsCount}回)`;
    } else {
      metaEl.textContent = `${bdPart}${handPart}在籍球団: ${teamsStr} | 出場期間: ${minYear}〜${maxYear}年 (実働${allYears.length}年 / ${thrText}${mainYearsCount}回)`;
    }
  }

  renderModalCareerSummary(careerRec, mainRecords, isBatter);
  renderModalTrendChart();
  renderModalCareerTable();

  const modal = document.getElementById("playerModal");
  if (modal) modal.classList.add("active");
}

function renderModalCareerSummary(careerRec, records, isBatter) {
  const el = document.getElementById("modalCareerSummary");
  if (!el) return;
  if (!careerRec) {
    el.style.display = "none";
    el.innerHTML = "";
    return;
  }
  el.style.display = "block";
  const noteText = careerRec.is_official_total
    ? "公式国内通算（100打席/20回未満の年度含む）・加重指標は100打席/20回以上の年度ベース"
    : "集計対象年度（100打席/20回以上）の合算値";

  if (isBatter) {
    const tbBb = careerRec.tb_bb != null ? careerRec.tb_bb : ((careerRec.tb || 0) + (careerRec.bb || 0));
    el.innerHTML = `
      <div class="career-summary-title">
        <span>🏆 通算成績サマリー</span>
        <small>${noteText}</small>
      </div>
      <div class="career-summary-grid">
        <div class="career-stat-card"><div class="career-stat-label">試合 / 打席</div><div class="career-stat-value">${(careerRec.g || 0).toLocaleString()}</div><div class="career-stat-sub">${(careerRec.pa || 0).toLocaleString()} 打席</div></div>
        <div class="career-stat-card"><div class="career-stat-label">通算安打</div><div class="career-stat-value" style="color:${careerRec.h >= 2000 ? '#f472b6' : '#f8fafc'}">${(careerRec.h || 0).toLocaleString()}</div><div class="career-stat-sub">二塁${careerRec['2b'] || 0} / 三塁${careerRec['3b'] || 0}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">本塁打</div><div class="career-stat-value" style="color:${careerRec.hr >= 400 ? '#ef4444' : '#f8fafc'}">${(careerRec.hr || 0).toLocaleString()}</div><div class="career-stat-sub">打点 ${(careerRec.rbi || 0).toLocaleString()}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">盗塁</div><div class="career-stat-value">${(careerRec.sb || 0).toLocaleString()}</div><div class="career-stat-sub">四球 ${(careerRec.bb || 0).toLocaleString()}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">打率 / OPS</div><div class="career-stat-value">${careerRec.avg.toFixed(3)}</div><div class="career-stat-sub">OPS ${careerRec.ops.toFixed(3)}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">塁打+四球</div><div class="career-stat-value">${tbBb.toLocaleString()}</div><div class="career-stat-sub">塁打 ${(careerRec.tb || 0).toLocaleString()}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">加重OPS+</div><div class="career-stat-value" style="color:${careerRec.ops_plus >= 140 ? '#ef4444' : '#38bdf8'}">${careerRec.ops_plus.toFixed(1)}</div><div class="career-stat-sub">最高 ${careerRec.peak_ops_plus.toFixed(1)} (${careerRec.peak_year})</div></div>
      </div>`;
  } else {
    const kbb = careerRec.k_bb != null ? careerRec.k_bb : ((careerRec.so || 0) - (careerRec.bb || 0));
    el.innerHTML = `
      <div class="career-summary-title">
        <span>🏆 通算成績サマリー</span>
        <small>${noteText}</small>
      </div>
      <div class="career-summary-grid">
        <div class="career-stat-card"><div class="career-stat-label">登板 / 先発</div><div class="career-stat-value">${(careerRec.g || 0).toLocaleString()}</div><div class="career-stat-sub">先発 ${careerRec.gs || 0} / 完投 ${careerRec.cg || 0}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">勝 - 敗</div><div class="career-stat-value" style="color:${careerRec.w >= 200 ? '#ef4444' : '#f8fafc'}">${careerRec.w}-${careerRec.l}</div><div class="career-stat-sub">${careerRec.sv || 0}S / ${careerRec.hld || 0}H</div></div>
        <div class="career-stat-card"><div class="career-stat-label">投球回</div><div class="career-stat-value">${careerRec.ip.toFixed(1)}</div><div class="career-stat-sub">規定 ${careerRec.qual_seasons || 0}回</div></div>
        <div class="career-stat-card"><div class="career-stat-label">奪三振</div><div class="career-stat-value">${(careerRec.so || 0).toLocaleString()}</div><div class="career-stat-sub">与四球 ${(careerRec.bb || 0).toLocaleString()}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">防御率 / WHIP</div><div class="career-stat-value">${careerRec.era.toFixed(2)}</div><div class="career-stat-sub">WHIP ${(careerRec.whip || 0).toFixed(2)}</div></div>
        <div class="career-stat-card"><div class="career-stat-label">通算K-BB</div><div class="career-stat-value">${kbb > 0 ? '+' : ''}${kbb.toLocaleString()}</div><div class="career-stat-sub">加重K-BB% ${careerRec.k_bb_pct.toFixed(1)}%</div></div>
        <div class="career-stat-card"><div class="career-stat-label">加重FIP-</div><div class="career-stat-value" style="color:${careerRec.fip_minus <= 75 ? '#ef4444' : '#4ade80'}">${careerRec.fip_minus.toFixed(1)}</div><div class="career-stat-sub">最高 ${careerRec.peak_fip_minus.toFixed(1)} (${careerRec.peak_year})</div></div>
      </div>`;
  }
}

function clampChartVal(val, minV, maxV, isSub) {
  if (val == null) return null;
  if (!isSub) return val;
  return Math.max(minV, Math.min(maxV, val));
}

function renderModalTrendChart() {
  const ctx = document.getElementById("playerTrendCanvas").getContext("2d");
  if (modalTrendChart) {
    modalTrendChart.destroy();
    modalTrendChart = null;
  }

  const isCum = currentModalChartType === "cum";
  let chartRecords = currentModalPlayerRecords.slice();
  if (!isCum) {
    chartRecords = chartRecords.filter(r => {
      if (currentModalIsBatter) {
        return currentModalChartType === "pawa" ? (r.meet != null) : (r.ops_plus != null);
      } else {
        return currentModalChartType === "pawa" ? (r.control != null) : (r.fip_minus != null);
      }
    });
  }
  if (chartRecords.length === 0) return;

  const labels = chartRecords.map(r => `${r.year}${r.is_sub ? '*' : ''} (${r.team})`);
  const mkPtBg = (color) => chartRecords.map(r => r.is_sub ? "#0f172a" : color);
  const mkPtBorder = (color) => chartRecords.map(() => color);
  const mkPtRadius = (base) => chartRecords.map(r => r.is_sub ? Math.max(3, base - 1) : base);
  let datasets = [];
  let scalesConfig = {};

  if (currentModalIsBatter) {
    if (currentModalChartType === "pawa") {
      datasets = [
        {
          label: "ミート",
          data: chartRecords.map(r => r.meet),
          borderColor: "#38bdf8",
          backgroundColor: "#38bdf8",
          pointBackgroundColor: mkPtBg("#38bdf8"),
          pointBorderColor: mkPtBorder("#38bdf8"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        },
        {
          label: "パワー",
          data: chartRecords.map(r => r.power),
          borderColor: "#f43f5e",
          backgroundColor: "#f43f5e",
          pointBackgroundColor: mkPtBg("#f43f5e"),
          pointBorderColor: mkPtBorder("#f43f5e"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        },
        {
          label: "走力",
          data: chartRecords.map(r => r.speed),
          borderColor: "#22c55e",
          backgroundColor: "#22c55e",
          pointBackgroundColor: mkPtBg("#22c55e"),
          pointBorderColor: mkPtBorder("#22c55e"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        },
        {
          label: "守備力 (範囲)",
          data: chartRecords.map(r => r.defense),
          borderColor: "#eab308",
          backgroundColor: "#eab308",
          pointBackgroundColor: mkPtBg("#eab308"),
          pointBorderColor: mkPtBorder("#eab308"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        },
        {
          label: "捕球 (エラー回避)",
          data: chartRecords.map(r => r.fielding != null ? r.fielding : 50),
          borderColor: "#a855f7",
          backgroundColor: "#a855f7",
          pointBackgroundColor: mkPtBg("#a855f7"),
          pointBorderColor: mkPtBorder("#a855f7"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        }
      ];
      scalesConfig = {
        y: {
          min: 0,
          max: 100,
          title: { display: true, text: "査定能力値 (1〜100 / 中抜き=基準未満参考値)", color: "#94a3b8" },
          grid: { color: "#334155" },
          ticks: { color: "#cbd5e1" }
        }
      };
    } else if (currentModalChartType === "saber") {
      datasets = [
        {
          label: "OPS+ (打撃傑出度)",
          data: chartRecords.map(r => clampChartVal(r.ops_plus, 0, 300, r.is_sub)),
          borderColor: "#f97316",
          backgroundColor: "#f97316",
          pointBackgroundColor: mkPtBg("#f97316"),
          pointBorderColor: mkPtBorder("#f97316"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2.5,
          pointRadius: mkPtRadius(5)
        },
        {
          label: "OBP+ (出塁傑出度)",
          data: chartRecords.map(r => clampChartVal(r.obp_plus != null ? r.obp_plus : 100, 0, 300, r.is_sub)),
          borderColor: "#38bdf8",
          backgroundColor: "#38bdf8",
          pointBackgroundColor: mkPtBg("#38bdf8"),
          pointBorderColor: mkPtBorder("#38bdf8"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        },
        {
          label: "ISO+ (純長打傑出度)",
          data: chartRecords.map(r => clampChartVal(r.isop_plus != null ? r.isop_plus : 100, 0, 300, r.is_sub)),
          borderColor: "#ec4899",
          backgroundColor: "#ec4899",
          pointBackgroundColor: mkPtBg("#ec4899"),
          pointBorderColor: mkPtBorder("#ec4899"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        }
      ];
      scalesConfig = {
        y: {
          title: { display: true, text: "セイバー指標 (100=平均 / 中抜き=基準未満・上限300表示)", color: "#94a3b8" },
          grid: { color: "#334155" },
          ticks: { color: "#cbd5e1" }
        }
      };
    } else {
      let cumH = 0;
      let cumHR = 0;
      const cumHArr = chartRecords.map(r => (cumH += (r.h || 0)));
      const cumHRArr = chartRecords.map(r => (cumHR += (r.hr || 0)));
      datasets = [
        {
          label: "累積安打",
          data: cumHArr,
          borderColor: "#38bdf8",
          backgroundColor: "rgba(56, 189, 248, 0.15)",
          pointBackgroundColor: mkPtBg("#38bdf8"),
          pointBorderColor: mkPtBorder("#38bdf8"),
          pointBorderWidth: 2,
          fill: true,
          tension: 0.2,
          borderWidth: 2.5,
          pointRadius: mkPtRadius(4),
          yAxisID: "y"
        },
        {
          label: "累積本塁打",
          data: cumHRArr,
          borderColor: "#f43f5e",
          backgroundColor: "#f43f5e",
          pointBackgroundColor: mkPtBg("#f43f5e"),
          pointBorderColor: mkPtBorder("#f43f5e"),
          pointBorderWidth: 2,
          tension: 0.2,
          borderWidth: 2.5,
          pointRadius: mkPtRadius(4),
          yAxisID: "y1"
        }
      ];
      scalesConfig = {
        y: {
          type: "linear",
          display: true,
          position: "left",
          beginAtZero: true,
          title: { display: true, text: "累積安打", color: "#38bdf8" },
          grid: { color: "#334155" },
          ticks: { color: "#cbd5e1" }
        },
        y1: {
          type: "linear",
          display: true,
          position: "right",
          beginAtZero: true,
          title: { display: true, text: "累積本塁打", color: "#f43f5e" },
          grid: { drawOnChartArea: false },
          ticks: { color: "#cbd5e1" }
        }
      };
    }
  } else {
    // 投手
    if (currentModalChartType === "pawa") {
      datasets = [
        {
          label: "コントロール",
          data: chartRecords.map(r => r.control),
          borderColor: "#38bdf8",
          backgroundColor: "#38bdf8",
          pointBackgroundColor: mkPtBg("#38bdf8"),
          pointBorderColor: mkPtBorder("#38bdf8"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        },
        {
          label: "球威/キレ",
          data: chartRecords.map(r => r.stuff),
          borderColor: "#ef4444",
          backgroundColor: "#ef4444",
          pointBackgroundColor: mkPtBg("#ef4444"),
          pointBorderColor: mkPtBorder("#ef4444"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        },
        {
          label: "スタミナ",
          data: chartRecords.map(r => r.stamina),
          borderColor: "#eab308",
          backgroundColor: "#eab308",
          pointBackgroundColor: mkPtBg("#eab308"),
          pointBorderColor: mkPtBorder("#eab308"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2,
          pointRadius: mkPtRadius(4)
        }
      ];
      scalesConfig = {
        y: {
          min: 0,
          max: 100,
          title: { display: true, text: "査定能力値 (1〜100 / 中抜き=基準未満参考値)", color: "#94a3b8" },
          grid: { color: "#334155" },
          ticks: { color: "#cbd5e1" }
        }
      };
    } else if (currentModalChartType === "saber") {
      datasets = [
        {
          label: "FIP- (時代補正FIP・低いほど優秀)",
          data: chartRecords.map(r => clampChartVal(r.fip_minus, 20, 250, r.is_sub)),
          borderColor: "#ef4444",
          backgroundColor: "#ef4444",
          pointBackgroundColor: mkPtBg("#ef4444"),
          pointBorderColor: mkPtBorder("#ef4444"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2.5,
          pointRadius: mkPtRadius(5),
          yAxisID: "y"
        },
        {
          label: "K-BB% (奪三振四球差率・高いほど優秀)",
          data: chartRecords.map(r => r.k_bb_pct),
          borderColor: "#38bdf8",
          backgroundColor: "#38bdf8",
          pointBackgroundColor: mkPtBg("#38bdf8"),
          pointBorderColor: mkPtBorder("#38bdf8"),
          pointBorderWidth: 2,
          tension: 0.25,
          borderWidth: 2.5,
          pointRadius: mkPtRadius(5),
          yAxisID: "y1"
        }
      ];
      scalesConfig = {
        y: {
          type: "linear",
          display: true,
          position: "left",
          title: { display: true, text: "FIP- (100=平均 / 中抜き=基準未満・20〜250表示)", color: "#ef4444" },
          grid: { color: "#334155" },
          ticks: { color: "#cbd5e1" }
        },
        y1: {
          type: "linear",
          display: true,
          position: "right",
          title: { display: true, text: "K-BB% (%)", color: "#38bdf8" },
          grid: { drawOnChartArea: false },
          ticks: { color: "#cbd5e1" }
        }
      };
    } else {
      let cumW = 0;
      let cumSO = 0;
      const cumWArr = chartRecords.map(r => (cumW += (r.w || 0)));
      const cumSOArr = chartRecords.map(r => (cumSO += (r.so || 0)));
      datasets = [
        {
          label: "累積勝利",
          data: cumWArr,
          borderColor: "#f97316",
          backgroundColor: "rgba(249, 115, 22, 0.15)",
          pointBackgroundColor: mkPtBg("#f97316"),
          pointBorderColor: mkPtBorder("#f97316"),
          pointBorderWidth: 2,
          fill: true,
          tension: 0.2,
          borderWidth: 2.5,
          pointRadius: mkPtRadius(4),
          yAxisID: "y"
        },
        {
          label: "累積奪三振",
          data: cumSOArr,
          borderColor: "#38bdf8",
          backgroundColor: "#38bdf8",
          pointBackgroundColor: mkPtBg("#38bdf8"),
          pointBorderColor: mkPtBorder("#38bdf8"),
          pointBorderWidth: 2,
          tension: 0.2,
          borderWidth: 2.5,
          pointRadius: mkPtRadius(4),
          yAxisID: "y1"
        }
      ];
      scalesConfig = {
        y: {
          type: "linear",
          display: true,
          position: "left",
          beginAtZero: true,
          title: { display: true, text: "累積勝利", color: "#f97316" },
          grid: { color: "#334155" },
          ticks: { color: "#cbd5e1" }
        },
        y1: {
          type: "linear",
          display: true,
          position: "right",
          beginAtZero: true,
          title: { display: true, text: "累積奪三振", color: "#38bdf8" },
          grid: { drawOnChartArea: false },
          ticks: { color: "#cbd5e1" }
        }
      };
    }
  }

  modalTrendChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false
      },
      plugins: {
        legend: { labels: { color: "#f8fafc", font: { size: 12 } } },
        tooltip: {
          backgroundColor: "#1e293b",
          titleColor: "#f8fafc",
          bodyColor: "#cbd5e1",
          borderColor: "#475569",
          borderWidth: 1
        }
      },
      scales: {
        x: {
          grid: { color: "#334155" },
          ticks: { color: "#cbd5e1" }
        },
        ...scalesConfig
      }
    }
  });
}

function renderModalCareerTable() {
  const thead = document.getElementById("modalCareerThead");
  const tbody = document.getElementById("modalCareerTbody");
  if (!thead || !tbody) return;

  if (currentModalIsBatter) {
    thead.innerHTML = `
      <tr>
        <th>年度</th>
        <th>球団</th>
        <th>年齢</th>
        <th>守備</th>
        <th>試合</th>
        <th>打席</th>
        <th>OPS+</th>
        <th>OBP+</th>
        <th>ISO+</th>
        <th>塁打+四球</th>
        <th>打率</th>
        <th>出塁率</th>
        <th>長打率</th>
        <th>OPS</th>
        <th>本塁打</th>
        <th>打点</th>
        <th>盗塁</th>
        <th>ミート</th>
        <th>パワー</th>
        <th>走力</th>
        <th>守備力</th>
        <th>捕球</th>
      </tr>
    `;

    tbody.innerHTML = currentModalPlayerRecords.map(b => {
      const isSub = !!b.is_sub;
      const subTag = isSub
        ? (b.year < 1950 ? `<span class="tag-sub tag-pre">1L</span>` : `<span class="tag-sub tag-below">基準未満</span>`)
        : "";
      const tbBb = b.tb_bb != null ? b.tb_bb : ((b.tb || 0) + (b.bb || 0));
      const tbBbColor = isSub ? '#94a3b8' : (tbBb >= 350 ? '#ef4444' : tbBb >= 280 ? '#f472b6' : '#fff');
      const opsPlusHtml = b.ops_plus != null
        ? `<strong style="color:${!isSub && b.ops_plus >= 150 ? '#ef4444' : (isSub ? '#94a3b8' : '#fff')};">${b.ops_plus.toFixed(1)}</strong>`
        : '-';
      const obpPlusStr = b.obp_plus != null ? b.obp_plus.toFixed(1) : '-';
      const isopPlusStr = b.isop_plus != null ? b.isop_plus.toFixed(1) : '-';
      const hasAb = (b.ab || 0) > 0;
      const hasPa = (b.pa || 0) > 0;
      return `
      <tr class="${isSub ? 'sub-season-row' : ''}">
        <td>${b.year}${subTag}</td>
        <td>${b.team}</td>
        <td>${b.age || '-'}</td>
        <td><span class="pos-tag">${b.primary_pos}</span></td>
        <td>${b.g != null ? b.g : '-'}</td>
        <td>${b.pa != null ? b.pa : '-'}</td>
        <td>${opsPlusHtml}</td>
        <td style="color:${isSub ? '#94a3b8' : '#38bdf8'};">${obpPlusStr}</td>
        <td style="color:${isSub ? '#94a3b8' : '#f472b6'};">${isopPlusStr}</td>
        <td><strong style="color:${tbBbColor}" title="塁打:${b.tb || 0} + 四球:${b.bb || 0}">${tbBb}</strong></td>
        <td>${hasAb ? b.avg.toFixed(3) : '-'}</td>
        <td>${hasPa ? b.obp.toFixed(3) : '-'}</td>
        <td>${hasAb ? b.slg.toFixed(3) : '-'}</td>
        <td>${hasPa ? b.ops.toFixed(3) : '-'}</td>
        <td>${b.hr}</td>
        <td>${b.rbi}</td>
        <td>${b.sb}</td>
        <td>${getRankBadge(b.meet_rank, b.meet)}</td>
        <td>${getRankBadge(b.power_rank, b.power)}</td>
        <td>${getRankBadge(b.speed_rank, b.speed)}</td>
        <td>${getRankBadge(b.defense_rank, b.defense)}</td>
        <td>${getRankBadge(b.fielding_rank, b.fielding)}</td>
      </tr>
    `;
    }).join("");
  } else {
    // 投手
    thead.innerHTML = `
      <tr>
        <th>年度</th>
        <th>球団</th>
        <th>年齢</th>
        <th>登板</th>
        <th>FIP-</th>
        <th>K-BB%</th>
        <th>K%+</th>
        <th>BB%-</th>
        <th>HR%-</th>
        <th>防御率</th>
        <th>FIP</th>
        <th>勝</th>
        <th>敗</th>
        <th>S</th>
        <th>回数</th>
        <th>奪三振</th>
        <th>与四球</th>
        <th>制球</th>
        <th>球威</th>
        <th>スタミナ</th>
      </tr>
    `;

    tbody.innerHTML = currentModalPlayerRecords.map(p => {
      const isSub = !!p.is_sub;
      const subTag = isSub
        ? (p.year < 1950 ? `<span class="tag-sub tag-pre">1L</span>` : `<span class="tag-sub tag-below">基準未満</span>`)
        : "";
      const fipMinusHtml = p.fip_minus != null
        ? `<strong style="color:${!isSub && p.fip_minus <= 70 ? '#ef4444' : (isSub ? '#94a3b8' : '#fff')};">${p.fip_minus.toFixed(1)}</strong>`
        : '-';
      const kbbHtml = p.k_bb_pct != null
        ? `<strong style="color:${isSub ? '#94a3b8' : (p.k_bb_pct >= 20 ? '#ef4444' : p.k_bb_pct >= 15 ? '#f472b6' : '#fff')}" title="K-BB実数: ${(p.k_bb != null ? p.k_bb : (p.so - (p.bb || 0)))}">${p.k_bb_pct.toFixed(1)}%</strong>`
        : '-';
      const kPlusStr = p.k_pct_plus != null ? p.k_pct_plus.toFixed(1) : '-';
      const bbMinusStr = p.bb_pct_minus != null ? p.bb_pct_minus.toFixed(1) : '-';
      const hrMinusStr = p.hr_pct_minus != null ? p.hr_pct_minus.toFixed(1) : '-';
      const fipStr = p.fip != null ? p.fip.toFixed(2) : '-';
      const eraStr = (p.ip || 0) > 0 ? p.era.toFixed(2) : '-';
      return `
      <tr class="${isSub ? 'sub-season-row' : ''}">
        <td>${p.year}${subTag}</td>
        <td>${p.team}</td>
        <td>${p.age || '-'}</td>
        <td>${p.g != null ? p.g : '-'}</td>
        <td>${fipMinusHtml}</td>
        <td>${kbbHtml}</td>
        <td style="color:${isSub ? '#94a3b8' : '#38bdf8'};"><strong>${kPlusStr}</strong></td>
        <td style="color:${isSub ? '#94a3b8' : ((p.bb_pct_minus || 100) <= 70 ? '#4ade80' : '#cbd5e1')};">${bbMinusStr}</td>
        <td style="color:${isSub ? '#94a3b8' : ((p.hr_pct_minus || 100) <= 70 ? '#4ade80' : '#cbd5e1')};">${hrMinusStr}</td>
        <td>${eraStr}</td>
        <td>${fipStr}</td>
        <td>${p.w}</td>
        <td>${p.l}</td>
        <td>${p.sv != null ? p.sv : 0}</td>
        <td>${p.ip.toFixed(1)}</td>
        <td>${p.so}</td>
        <td>${p.bb != null ? p.bb : '-'}</td>
        <td>${getRankBadge(p.control_rank, p.control)}</td>
        <td>${getRankBadge(p.stuff_rank, p.stuff)}</td>
        <td>${getRankBadge(p.stamina_rank, p.stamina)}</td>
      </tr>
    `;
    }).join("");
  }
}
