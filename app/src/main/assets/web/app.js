/* Bangumi Sakura Mobile Frontend (AndroidBridge + PC Previewer unified) */

const WEEKDAY_NAMES = {
  1: "周一", 2: "周二", 3: "周三", 4: "周四", 5: "周五", 6: "周六", 7: "周日", 0: "其他"
};
const SUBJECT_TYPE_LABELS = { 1: "书籍", 2: "动画", 3: "音乐", 4: "游戏", 6: "三次元" };
const STATUS_LABELS = { 1: "想看", 2: "看过", 3: "在看", 4: "搁置", 5: "抛弃" };
const RATING_LABELS = {
  0: "未评分", 1: "1分 不忍直视", 2: "2分 很差", 3: "3分 差", 4: "4分 较差",
  5: "5分 不过不失", 6: "6分 还行", 7: "7分 推荐", 8: "8分 力荐", 9: "9分 神作", 10: "10分 超神作"
};
const TAB_TITLES = {
  collections: "追番", calendar: "每日新番", timeline: "动态", search: "发现", settings: "我的"
};
const STICKERS = [0, 79, 140, 62, 90, 54, 80, 85, 88, 104, 122, 141, 76, 60, 128, 47];

/* ---- Unified Native RPC Bridge ---- */
let __nextCallId = 1;
const __pendingCalls = new Map();

window.__onNativeResult = function (callId, jsonStr) {
  const entry = __pendingCalls.get(callId);
  if (!entry) return;
  __pendingCalls.delete(callId);
  try {
    entry.resolve(JSON.parse(jsonStr));
  } catch (err) {
    entry.resolve({ ok: false, error: "解析原生响应失败：" + err.message });
  }
};

function nativeCall(method, ...args) {
  if (window.AndroidBridge && typeof window.AndroidBridge.invoke === "function") {
    return new Promise((resolve) => {
      const id = __nextCallId++;
      __pendingCalls.set(id, { resolve });
      window.AndroidBridge.invoke(id, method, JSON.stringify(args));
    });
  }
  if (window.pywebview && window.pywebview.api && typeof window.pywebview.api[method] === "function") {
    return window.pywebview.api[method](...args);
  }
  return Promise.resolve({ ok: false, error: "原生桥接尚未就绪" });
}

/* ---- App State ---- */
const state = {
  activeTab: "collections",
  settings: {
    has_token: false,
    token_masked: "",
    domain: "bgm.tv",
    theme: "light",
    user_agent: "bangumi-sakura-android/1.0.0 (https://bgm.tv)",
    default_collection_layout: "board",
    cached_user: {},
  },
  collections: {
    subjectType: 0,
    status: 3,
    offset: 0,
    total: 0,
    items: [],
    airingById: {},
    airingFailed: {},
    hydrateSeq: 0,
    layout: "board",
    weekdayFilter: "all",
    onlyUnwatched: false,
    sortBy: "default",
    loading: false,
  },
  calendar: {
    data: [],
    weekdayBySubjectId: {},
    selectedDay: new Date().getDay() === 0 ? 7 : new Date().getDay(),
    loaded: false,
  },
  timeline: {
    mode: "all",
    cat: "",
    items: [],
    rakuenItems: [],
    rakuenOffset: 0,
    rakuenTotal: 0,
    repliesById: {},
    expandedReplies: {},
    replyDrafts: {},
    replyToById: {},
    submittingId: null,
    openPickerKey: null,
    lastId: null,
    hasMore: false,
    loading: false,
    seq: 0,
  },
  search: { keyword: "", subjectType: "", offset: 0, total: 0, items: [], loading: false, seq: 0, active: false },
  discover: {
    sort: "trending",
    subjectType: 2,
    year: null,
    tag: "",
    page: 1,
    offset: 0,
    total: 0,
    items: [],
    loading: false,
    loaded: false,
    seq: 0,
  },
  mono: {
    open: false,
    kind: "",
    id: 0,
    name: "",
    data: null,
    loading: false,
    history: [],
    seq: 0,
  },
  detail: {
    open: false,
    subjectId: null,
    bundle: null,
    extras: null,
    extrasLoading: false,
    summaryExpanded: false,
    tagsExpanded: false,
    infoboxExpanded: false,
    ratingExpanded: false,
    epTapMode: "watch",
    epSection: "main",
    history: [],
    communityTab: "comments",
    communityData: null,
    form: { type: 3, rate: 0, comment: "", tags: "", private: false },
  },
  reader: {
    open: false,
    kind: "",
    id: 0,
    title: "",
    webUrl: "",
    data: null,
    loading: false,
    sortMode: "all",
    replyTo: null,
    sending: false,
    seq: 0,
  },
  sayOpen: false,
  saySubmitting: false,
  lightboxOpen: false,
  notify: { open: false, items: [], unreadCount: 0, loading: false },
  userSheet: {
    open: false,
    paused: false,
    username: "",
    nickname: "",
    avatar: "",
    profile: null,
    tab: "timeline",
    colStatus: 3,
    timeline: [],
    lastTlId: null,
    hasMoreTl: false,
    collections: [],
    colOffset: 0,
    colTotal: 0,
    loading: false,
    seq: 0,
  },
  epSheetOpen: false,
  composeOpen: false,
  quickEdit: {
    open: false,
    subjectId: null,
    title: "",
    type: 3,
    rate: 0,
    tags: "",
    comment: "",
    private: false,
    subjectTags: [],
    saving: false,
  },
  subjectTagsCache: {},
};

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function escJs(s) {
  return esc(String(s ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r?\n/g, " "));
}

function safeImg(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (s.startsWith("//")) return "https:" + s;
  return s.replace(/^http:\/\//i, "https://");
}

function openLightbox(url) {
  const clean = safeImg(url);
  if (!clean) return;
  const lb = document.getElementById("img-lightbox");
  const img = document.getElementById("img-lightbox-img");
  if (!lb || !img) return;
  img.src = clean;
  lb.hidden = false;
  state.lightboxOpen = true;
}

function closeLightbox() {
  const lb = document.getElementById("img-lightbox");
  if (lb) lb.hidden = true;
  state.lightboxOpen = false;
}

function renderBbcode(raw) {
  if (!raw) return "";
  const dom = state.settings.domain || "bgm.tv";
  let s = esc(String(raw).replace(/\r\n/g, "\n"));

  // Quotes (up to 2 nested passes)
  for (let i = 0; i < 2; i++) {
    s = s.replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, '<div class="bb-quote">$1</div>');
  }
  // Spoilers (tap to reveal!)
  s = s.replace(
    /\[mask\]([\s\S]*?)\[\/mask\]/gi,
    '<span class="bb-mask" title="点击显示剧透" onclick="event.stopPropagation(); this.classList.toggle(\'revealed\')">$1</span>'
  );
  // Formatting
  s = s.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, "<strong>$1</strong>");
  s = s.replace(/\[i\]([\s\S]*?)\[\/i\]/gi, "<em>$1</em>");
  s = s.replace(/\[u\]([\s\S]*?)\[\/u\]/gi, "<u>$1</u>");
  s = s.replace(/\[s\]([\s\S]*?)\[\/s\]/gi, "<del>$1</del>");
  s = s.replace(/\[code\]([\s\S]*?)\[\/code\]/gi, "<code>$1</code>");
  s = s.replace(/\[size=[^\]]+\]([\s\S]*?)\[\/size\]/gi, "$1");
  s = s.replace(/\[color=([#a-zA-Z0-9]+)\]([\s\S]*?)\[\/color\]/gi, '<span style="color:$1">$2</span>');

  // Images -> inline responsive img with lightbox
  s = s.replace(/\[img\](https?:\/\/[^\s\[]+?)\[\/img\]/gi, (_, url) => {
    const clean = safeImg(url.replace(/&amp;/g, "&"));
    return `<img class="bb-img" src="${esc(clean)}" referrerpolicy="no-referrer" loading="lazy" alt="" onclick="event.stopPropagation(); openLightbox('${escJs(clean)}')" />`;
  });

  // Links
  s = s.replace(/\[url=(https?:\/\/[^\s\]]+)\]([\s\S]*?)\[\/url\]/gi, (_, url, label) => {
    const clean = url.replace(/&amp;/g, "&");
    return `<a class="bb-link" href="javascript:void(0)" onclick="event.stopPropagation(); openWeb('${escJs(clean)}', '链接')">${label}</a>`;
  });
  s = s.replace(/\[url\](https?:\/\/[^\s\[]+?)\[\/url\]/gi, (_, url) => {
    const clean = url.replace(/&amp;/g, "&");
    return `<a class="bb-link" href="javascript:void(0)" onclick="event.stopPropagation(); openWeb('${escJs(clean)}', '链接')">${url}</a>`;
  });

  // Bangumi classic/TV smileys (bgm24 ~ bgm125)
  s = s.replace(/\(bgm(\d{1,3})\)/gi, (m, numStr) => {
    const n = Number(numStr);
    if (n >= 24 && n <= 125) {
      const tvIdx = String(n - 23).padStart(2, "0");
      return `<img class="bb-smiley" src="https://${dom}/img/smiles/tv/${tvIdx}.gif" alt="${m}" />`;
    }
    if (n >= 1 && n <= 23) {
      return `<img class="bb-smiley" src="https://${dom}/img/smiles/bgm/${String(n).padStart(2, "0")}.png" alt="${m}" />`;
    }
    return m;
  });

  return s;
}

function cacheSave(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), v: value }));
  } catch {}
}

function cacheLoad(key, maxAgeMs) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || (maxAgeMs && Date.now() - obj.ts > maxAgeMs)) return null;
    return obj.v;
  } catch {
    return null;
  }
}

function findCachedSubjectPreview(sid) {
  const col = state.collections.items.find((x) => (x.subject_id || (x.subject && x.subject.id)) === sid) || null;
  if (col && col.subject) return { subject: col.subject, collection: col };

  for (const b of state.calendar.data || []) {
    const hit = (b.items || []).find((x) => x.id === sid);
    if (hit) return { subject: hit, collection: col };
  }
  const sHit = state.search.items.find((x) => x.id === sid);
  if (sHit) return { subject: sHit, collection: col };

  const dHit = state.discover.items.find((x) => x.id === sid);
  if (dHit) return { subject: dHit, collection: col };

  for (const tl of state.timeline.items || []) {
    const tHit = (tl.subjects || []).find((x) => x.id === sid);
    if (tHit) {
      return {
        subject: {
          id: tHit.id,
          name: tHit.name_orig || tHit.name,
          name_cn: tHit.name,
          type: tHit.type,
          images: { common: tHit.cover },
          rating: { score: tHit.score, rank: tHit.rank, total: tHit.rating_total },
          summary: tHit.info || "",
        },
        collection: col,
      };
    }
  }
  return { subject: null, collection: col };
}

function getTodayWeekday() {
  const d = new Date().getDay();
  return d === 0 ? 7 : d;
}

function getTodayIso() {
  const n = new Date();
  const p = (v) => String(v).padStart(2, "0");
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
}

function epAiringState(ep) {
  const d = String((ep && ep.airdate) || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "unknown";
  return d <= getTodayIso() ? "aired" : "unaired";
}

function padSort(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < 10 ? `0${n}` : String(v ?? "");
}

function reactionUrl(val) {
  const dom = state.settings.domain || "bgm.tv";
  const num = Number(val) === 0 ? 44 : Number(val) - 39;
  return `https://${dom}/img/smiles/tv/${String(Math.max(1, num)).padStart(2, "0")}.gif`;
}

function formatTime(ts) {
  if (!ts) return "";
  const ms = ts > 1e12 ? ts : ts * 1000;
  const diff = Math.floor((Date.now() - ms) / 1000);
  if (diff >= 0 && diff < 60) return "刚刚";
  if (diff >= 0 && diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
  if (diff >= 0 && diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
  const d = new Date(ms);
  const p = (v) => String(v).padStart(2, "0");
  return `${d.getMonth() + 1}-${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function haptic(kind = "tick") {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.haptic === "function") {
      window.AndroidBridge.haptic(kind);
    }
  } catch {}
}

function showAnimatedOverlay(backdropId, panelId) {
  const bd = document.getElementById(backdropId);
  const panel = document.getElementById(panelId);
  if (!bd || !panel) return;
  if (panel.__closeTimer) {
    clearTimeout(panel.__closeTimer);
    panel.__closeTimer = null;
  }
  panel.style.transform = "";
  bd.hidden = false;
  panel.hidden = false;
  void panel.offsetWidth;
  bd.classList.add("open");
  panel.classList.add("open");
}

function hideAnimatedOverlay(backdropId, panelId) {
  const bd = document.getElementById(backdropId);
  const panel = document.getElementById(panelId);
  if (!bd || !panel) return;
  bd.classList.remove("open");
  panel.classList.remove("open");
  panel.style.transform = "";
  if (panel.__closeTimer) clearTimeout(panel.__closeTimer);
  panel.__closeTimer = setTimeout(() => {
    bd.hidden = true;
    panel.hidden = true;
    panel.__closeTimer = null;
  }, 240);
}

function bindSheetSwipeToClose(sheetId, onClose) {
  const sheet = document.getElementById(sheetId);
  if (!sheet) return;
  let startY = 0;
  let deltaY = 0;
  let tracking = false;

  sheet.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1 || sheet.scrollTop > 2) return;
    startY = e.touches[0].clientY;
    deltaY = 0;
    tracking = true;
  }, { passive: true });

  sheet.addEventListener("touchmove", (e) => {
    if (!tracking) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0) {
      if (deltaY > 0) {
        deltaY = 0;
        sheet.style.transform = "";
      }
      return;
    }
    if (sheet.scrollTop > 2) {
      tracking = false;
      sheet.classList.remove("dragging");
      sheet.style.transform = "";
      return;
    }
    deltaY = dy;
    sheet.classList.add("dragging");
    sheet.style.transform = `translateY(${Math.min(dy, 360)}px)`;
  }, { passive: true });

  const endDrag = () => {
    if (!tracking) return;
    tracking = false;
    sheet.classList.remove("dragging");
    if (deltaY > 75) {
      haptic("tick");
      onClose();
    } else {
      sheet.style.transform = "";
    }
    deltaY = 0;
  };
  sheet.addEventListener("touchend", endDrag, { passive: true });
  sheet.addEventListener("touchcancel", endDrag, { passive: true });
}

function toast(msg, kind = "info") {
  const wrap = document.getElementById("toast-wrap");
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => {
    el.classList.add("leaving");
    setTimeout(() => el.remove(), 220);
  }, 2400);
}

function applyTheme(theme) {
  const allowed = new Set(["light", "dark", "amoled", "matcha", "sky"]);
  const t = allowed.has(theme) ? theme : "light";
  document.documentElement.setAttribute("data-theme", t);
  state.settings.theme = t;
  const isDark = t === "dark" || t === "amoled";
  document.getElementById("btn-theme-toggle").textContent = isDark ? "☀️" : "🌙";
  const sel = document.getElementById("select-theme");
  if (sel) sel.value = t;
}

function resolveWeekday(item) {
  const s = item.subject || {};
  const sid = item.subject_id || s.id;
  if (sid && state.calendar.weekdayBySubjectId[sid]) {
    return { day: state.calendar.weekdayBySubjectId[sid], airing: true };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.date || "");
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(dt.getTime())) {
      return { day: dt.getDay() === 0 ? 7 : dt.getDay(), airing: false };
    }
  }
  return { day: 0, airing: false };
}

async function ensureCalendar(force = false) {
  if (!force && !state.calendar.loaded) {
    const cached = cacheLoad("bgm_calendar_v1", 6 * 3600 * 1000);
    if (Array.isArray(cached) && cached.length) {
      applyCalendarData(cached);
    }
  }
  if (state.calendar.loaded && !force) return;
  const res = await nativeCall("get_calendar");
  if (res.ok && Array.isArray(res.data)) {
    applyCalendarData(res.data);
    cacheSave("bgm_calendar_v1", res.data);
  }
}

function applyCalendarData(data) {
  state.calendar.data = data;
  const map = {};
  data.forEach((b) => {
    const did = b.weekday && b.weekday.id;
    if (!did) return;
    (b.items || []).forEach((it) => { if (it.id) map[it.id] = did; });
  });
  state.calendar.weekdayBySubjectId = map;
  state.calendar.loaded = true;
}

/* ---- Navigation & Android Back Button ---- */
function switchTab(tab) {
  if (state.activeTab !== tab) haptic("tick");
  state.activeTab = tab;
  document.getElementById("topbar-title").textContent = TAB_TITLES[tab] || "Bangumi";
  document.querySelectorAll(".bnav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab-view").forEach((v) => {
    const isTarget = v.id === `view-${tab}`;
    if (isTarget) {
      v.classList.remove("active");
      void v.offsetWidth;
      v.classList.add("active");
    } else {
      v.classList.remove("active");
    }
  });
  document.getElementById("main-scroll").scrollTop = 0;

  if (tab === "collections") {
    if (!state.collections.items.length) {
      loadCollections(true);
    } else {
      renderCollections();
      const missing = state.collections.items.filter((it) => {
        const sid = it.subject_id || (it.subject && it.subject.id);
        const t = (it.subject && it.subject.type) || state.collections.subjectType;
        return sid && (t === 2 || t === 6) && !state.collections.airingById[sid] && !state.collections.airingFailed[sid];
      });
      if (missing.length) hydrateAiring(missing);
    }
  } else if (tab === "calendar") loadCalendar();
  else if (tab === "timeline" && !state.timeline.items.length) loadTimeline(true);
  else if (tab === "search" && !state.search.active && !state.discover.loaded) loadDiscover(true);
  else if (tab === "settings") renderSettings();
}

window.handleAndroidBack = function () {
  if (state.lightboxOpen) { closeLightbox(); return true; }
  if (state.quickEdit.open) { closeQuickEditSheet(); return true; }
  if (state.epSheetOpen) { closeEpSheet(); return true; }
  if (state.sayOpen) { closeSaySheet(); return true; }
  if (state.composeOpen) { closeComposeSheet(); return true; }
  if (state.userSheet.open) { closeUserSheet(); return true; }
  if (state.notify.open) { closeNotifySheet(); return true; }
  if (state.mono.open) { closeMonoSheet(); return true; }
  if (state.reader.open) { closeReaderSheet(); return true; }
  if (state.detail.open) { closeDetailSheet(); return true; }
  return false;
};

/* ---- Collections (Weekday Inline Board + Poster Cards) ---- */
async function loadCollections(reset = true) {
  const container = document.getElementById("collections-container");
  const moreWrap = document.getElementById("collections-more-wrap");
  const wdStrip = document.getElementById("collection-weekday-strip");

  if (!state.settings.has_token) {
    moreWrap.hidden = true;
    wdStrip.innerHTML = "";
    container.innerHTML = `
      <div class="empty-box">
        <div style="font-size:32px;margin-bottom:6px;">🌸</div>
        <h3 style="margin:0 0 6px;">连接 Bangumi 账号开始追番</h3>
        <p class="muted" style="margin:0 0 14px;">前往「我的」粘贴 Access Token 即可同步追番列表、按星期平铺点格子与打分吐槽。</p>
        <div class="btn-row" style="justify-content:center;">
          <button class="btn-primary" onclick="switchTab('settings')">去配置 Token</button>
          <button class="btn-soft" onclick="openWeb('https://next.bgm.tv/demo/access-token', '申请 Access Token')">打开申请页</button>
        </div>
      </div>
    `;
    return;
  }

  if (state.collections.loading) return;
  state.collections.loading = true;
  const cacheKey = `bgm_col_${state.collections.subjectType}_${state.collections.status}`;
  if (reset) {
    state.collections.offset = 0;
    const cachedCol = cacheLoad(cacheKey, 24 * 3600 * 1000);
    if (cachedCol && Array.isArray(cachedCol.data) && cachedCol.data.length) {
      state.collections.items = cachedCol.data;
      state.collections.total = cachedCol.total || cachedCol.data.length;
      renderCollections();
    } else if (!state.collections.items.length) {
      container.innerHTML = `<div class="empty-box">正在同步追番列表...</div>`;
    }
  }

  try {
    const [res] = await Promise.all([
      nativeCall("get_collections", state.collections.subjectType || null, state.collections.status, 30, state.collections.offset),
      ensureCalendar(),
    ]);
    if (!res.ok) {
      toast(res.error || "加载失败", "error");
      if (reset && !state.collections.items.length) container.innerHTML = `<div class="empty-box">${esc(res.error)}</div>`;
      return;
    }
    const payload = res.data || {};
    const rows = payload.data || [];
    state.collections.total = payload.total || rows.length;
    state.collections.items = reset ? rows : state.collections.items.concat(rows);
    state.collections.offset = state.collections.items.length;
    if (reset) {
      cacheSave(cacheKey, { data: rows, total: state.collections.total });
    }
    renderCollections();

    const eligible = rows.filter((it) => {
      const t = (it.subject && it.subject.type) || state.collections.subjectType;
      return t === 2 || t === 6;
    });
    if (eligible.length) hydrateAiring(eligible);
  } finally {
    state.collections.loading = false;
  }
}

async function hydrateAiring(rows, force = false) {
  const today = getTodayWeekday();
  const ordered = (rows || [])
    .map((item) => {
      const sid = item.subject_id || (item.subject && item.subject.id);
      const wd = resolveWeekday(item);
      const rank = wd.day === today ? 0 : wd.day > 0 ? wd.day : 99;
      return { sid, rank };
    })
    .filter((x) => x.sid && (force || !state.collections.airingById[x.sid]))
    .sort((a, b) => a.rank - b.rank);

  const uniqueIds = [];
  const seen = new Set();
  ordered.forEach((x) => {
    if (!seen.has(x.sid)) {
      seen.add(x.sid);
      uniqueIds.push(x.sid);
      delete state.collections.airingFailed[x.sid];
    }
  });
  if (!uniqueIds.length) return;

  const mySeq = ++state.collections.hydrateSeq;
  const CHUNK_SIZE = 5;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    if (state.collections.hydrateSeq !== mySeq) return;
    // Pause background batch hydration while user is viewing a Detail Sheet so foreground gets full bandwidth
    while (state.detail.open && state.collections.hydrateSeq === mySeq) {
      await new Promise((r) => setTimeout(r, 350));
    }
    if (state.collections.hydrateSeq !== mySeq) return;
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    try {
      const res = await nativeCall("get_airing_progress_batch", chunk, force);
      if (res.ok && res.data) {
        chunk.forEach((sid) => {
          const info = res.data[String(sid)];
          if (info) {
            state.collections.airingById[sid] = info;
            delete state.collections.airingFailed[sid];
          } else {
            state.collections.airingFailed[sid] = true;
          }
        });
        cacheSave("bgm_airing_v1", state.collections.airingById);
      } else {
        chunk.forEach((sid) => { state.collections.airingFailed[sid] = true; });
      }
    } catch {
      chunk.forEach((sid) => { state.collections.airingFailed[sid] = true; });
    }
    if (state.activeTab === "collections") {
      renderCollections();
    }
  }
}

async function retrySingleAiring(sid) {
  delete state.collections.airingFailed[sid];
  delete state.collections.airingById[sid];
  renderCollections();
  const res = await nativeCall("get_airing_progress_batch", [sid], true);
  if (res.ok && res.data && res.data[String(sid)]) {
    state.collections.airingById[sid] = res.data[String(sid)];
  } else {
    state.collections.airingFailed[sid] = true;
    toast("加载集数失败，请检查网络后再试", "error");
  }
  renderCollections();
}

function setWdFilter(val) {
  haptic("tick");
  state.collections.weekdayFilter = val;
  renderCollections();
}

function renderCollections() {
  const container = document.getElementById("collections-container");
  const wdStrip = document.getElementById("collection-weekday-strip");
  const moreWrap = document.getElementById("collections-more-wrap");
  const today = getTodayWeekday();

  document.getElementById("btn-toggle-layout").textContent =
    state.collections.layout === "board" ? "格子" : "卡片";

  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 0: 0 };
  const enriched = state.collections.items.map((item) => {
    const wd = resolveWeekday(item);
    counts[wd.day] = (counts[wd.day] || 0) + 1;
    return { item, wd };
  });

  wdStrip.innerHTML = ["all", 1, 2, 3, 4, 5, 6, 7, 0]
    .map((d) => {
      const cnt = d === "all" ? enriched.length : counts[d] || 0;
      if (d === 0 && cnt === 0) return "";
      const active = String(state.collections.weekdayFilter) === String(d);
      const label = d === "all" ? `全部 ${cnt}` : `${WEEKDAY_NAMES[d]}${d === today ? "·今" : ""} ${cnt}`;
      return `<button class="wd-pill ${active ? "active" : ""}" onclick="setWdFilter('${d}')">${label}</button>`;
    })
    .join("");

  const unwatchedCountForItem = (it) => {
    const sid = it.subject_id || (it.subject && it.subject.id);
    const air = state.collections.airingById[sid];
    if (!air) return 0;
    return Math.max(0, (air.aired_count || 0) - Math.max(air.watched_aired || 0, it.ep_status || 0));
  };

  const totalUnwatchedShows = enriched.filter((x) => unwatchedCountForItem(x.item) > 0).length;
  const unwBtn = document.getElementById("btn-only-unwatched");
  if (unwBtn) {
    unwBtn.classList.toggle("active", state.collections.onlyUnwatched);
    unwBtn.textContent = totalUnwatchedShows > 0 ? `仅看未看 (${totalUnwatchedShows})` : "仅看未看";
  }

  let visible =
    state.collections.weekdayFilter === "all"
      ? enriched.slice()
      : enriched.filter((x) => String(x.wd.day) === String(state.collections.weekdayFilter));

  if (state.collections.onlyUnwatched) {
    visible = visible.filter((x) => unwatchedCountForItem(x.item) > 0);
  }
  if (state.collections.sortBy === "unwatched") {
    visible.sort((a, b) => unwatchedCountForItem(b.item) - unwatchedCountForItem(a.item));
  } else if (state.collections.sortBy === "rate") {
    visible.sort((a, b) => (b.item.rate || 0) - (a.item.rate || 0));
  } else if (state.collections.sortBy === "progress") {
    visible.sort((a, b) => (b.item.ep_status || 0) - (a.item.ep_status || 0));
  }

  if (!visible.length) {
    container.innerHTML = `<div class="empty-box">该分类下暂无作品</div>`;
  } else if (state.collections.layout === "board") {
    const order =
      state.collections.weekdayFilter === "all"
        ? [today, ...[1, 2, 3, 4, 5, 6, 7].filter((d) => d !== today), 0]
        : [Number(state.collections.weekdayFilter)];

    const sections = order
      .map((day) => {
        const rows = visible.filter((x) => x.wd.day === day);
        if (!rows.length) return "";
        return `
          <div class="day-section">
            <div class="day-section-head">
              <span>${WEEKDAY_NAMES[day]}</span>
              ${day === today ? `<span class="badge-pill soft">🌸 今日</span>` : ""}
              <span class="muted">${rows.length}</span>
            </div>
            <div class="board-list">
              ${rows.map(({ item }) => buildBoardRowHtml(item)).join("")}
            </div>
          </div>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="board-surface">
        <div class="board-legend">
          <span class="lg-dot lg-watched">看过</span>
          <span class="lg-dot lg-aired">已更新未看</span>
          <span class="lg-dot lg-unaired">未放送</span>
          <span class="lg-dot lg-wish">想看</span>
        </div>
        ${sections}
      </div>
    `;
  } else {
    container.innerHTML = `<div class="poster-list">${visible.map(({ item, wd }) => buildPosterCardHtml(item, wd)).join("")}</div>`;
  }

  moreWrap.hidden = state.collections.items.length >= state.collections.total;
}

function buildBoardRowHtml(item) {
  const s = item.subject || {};
  const sid = item.subject_id || s.id;
  const name = s.name_cn || s.name || `#${sid}`;
  const cover = safeImg((s.images && (s.images.grid || s.images.small || s.images.common)) || "");
  const stype = s.type || state.collections.subjectType;
  const hasEps = stype === 2 || stype === 6;
  const air = state.collections.airingById[sid] || null;
  const eps = (air && air.episodes) || [];
  const epDone = eps.length ? eps.filter((e) => e.status === 2).length : item.ep_status || 0;
  const epTotal = s.eps || (air && air.total_main) || 0;

  let epsHtml = "";
  if (hasEps) {
    if (!air) {
      epsHtml = state.collections.airingFailed[sid]
        ? `<button class="tl-meta-action" style="padding:0;font-size:12px;" onclick="retrySingleAiring(${sid})">加载集数失败 · 点此重试 ↻</button>`
        : `<div class="muted">加载集数格子中...</div>`;
    } else if (!eps.length) {
      epsHtml = `<div class="muted">暂无分集数据</div>`;
    } else {
      epsHtml = `<div class="ep-grid">${eps
        .map((ep) => {
          const st = ep.status || 0;
          const aState = epAiringState(ep);
          const cls = st === 0 && aState === "aired" ? "aired-unwatched" : "";
          return `<button class="ep-cell status-${st} ${cls}" onclick="openEpSheet(${sid}, ${ep.id})">${esc(padSort(ep.sort))}</button>`;
        })
        .join("")}</div>`;
    }
  } else {
    epsHtml = `<div class="muted">${SUBJECT_TYPE_LABELS[stype] || "条目"} · 进度 ${epDone} 话${item.rate ? ` · 评分 ${item.rate}` : ""}</div>`;
  }

  return `
    <div class="board-row">
      ${cover ? `<img class="board-thumb" src="${esc(cover)}" referrerpolicy="no-referrer" alt="" loading="lazy" onclick="openDetailSheet(${sid})" />` : `<div class="board-thumb" onclick="openDetailSheet(${sid})"></div>`}
      <div class="board-main">
        <div class="board-title-line" onclick="openDetailSheet(${sid})">
          <span class="board-title">${esc(name)}</span>
          <span class="board-count">[${epDone}/${epTotal || "??"}]</span>
          <button class="board-edit" onclick="event.stopPropagation(); openQuickEditSheet(${sid})">edit</button>
        </div>
        ${epsHtml}
      </div>
    </div>
  `;
}

function buildPosterCardHtml(item, wd) {
  const s = item.subject || {};
  const sid = item.subject_id || s.id;
  const name = s.name_cn || s.name || `#${sid}`;
  const cover = safeImg((s.images && (s.images.common || s.images.medium || s.images.small)) || "");
  const air = state.collections.airingById[sid] || null;
  const epDone = item.ep_status || 0;
  const epTotal = s.eps || (air && air.total_main) || 0;
  const wPct = epTotal > 0 ? Math.min(100, Math.round((epDone / epTotal) * 100)) : 0;
  const aPct = air && epTotal > 0 ? Math.min(100, Math.round((air.aired_count / epTotal) * 100)) : 0;
  const unwatched = air ? Math.max(0, air.aired_count - Math.max(air.watched_aired, epDone)) : 0;
  const stype = s.type || state.collections.subjectType;
  const showPlus = stype === 2 || stype === 6;

  return `
    <article class="poster-card" onclick="openDetailSheet(${sid})">
      ${cover ? `<img class="poster-cover" src="${esc(cover)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="poster-cover"></div>`}
      <div class="poster-body">
        <div class="poster-title">${esc(name)}</div>
        <div class="muted">已看 ${epDone} / ${air ? `更新至 ${air.latest_aired_sort ?? air.aired_count}` : `${epTotal || "?"}`} 话</div>
        <div class="progress-bar">
          ${aPct > 0 ? `<div class="progress-aired" style="width:${aPct}%"></div>` : ""}
          <div class="progress-fill" style="width:${wPct}%"></div>
        </div>
        <div class="btn-row" style="margin-top:auto;padding-top:4px;">
          ${unwatched > 0 ? `<span class="badge-pill alert">有 ${unwatched} 话未看</span>` : ""}
          ${wd && wd.day ? `<span class="badge-pill soft">${WEEKDAY_NAMES[wd.day]}</span>` : ""}
          ${showPlus ? `<button class="btn-primary btn-xs" style="margin-left:auto;" onclick="event.stopPropagation(); quickPlusOne(${sid})">+1 话</button>` : ""}
          <button class="btn-soft btn-xs" onclick="event.stopPropagation(); openQuickEditSheet(${sid})">edit</button>
        </div>
      </div>
    </article>
  `;
}

async function quickPlusOne(sid) {
  const res = await nativeCall("quick_watch_next", sid);
  if (!res.ok) { toast(res.error || "更新失败", "error"); return; }
  if (res.data && res.data.ok) {
    toast(`已标记 ep.${res.data.sort ?? ""} 看过 🌸`, "success");
    delete state.collections.airingById[sid];
    loadCollections(true);
  } else {
    toast((res.data && res.data.message) || "已全部看过", "info");
  }
}

/* ---- Quick Edit Collection Sheet (Bangumi edit popup) ---- */
function getMyFrequentTags() {
  const freq = new Map();
  state.collections.items.forEach((it) => {
    (it.tags || []).forEach((t) => {
      const clean = String(t || "").trim();
      if (clean) freq.set(clean, (freq.get(clean) || 0) + 1);
    });
  });
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([tag]) => tag);
}

async function openQuickEditSheet(sid) {
  const item = state.collections.items.find((x) => (x.subject_id || (x.subject && x.subject.id)) === sid);
  const s = (item && item.subject) || {};
  const title = s.name_cn || s.name || `条目 #${sid}`;

  state.quickEdit = {
    open: true,
    subjectId: sid,
    title,
    type: (item && item.type) || state.collections.status || 3,
    rate: (item && item.rate) || 0,
    tags: item && Array.isArray(item.tags) ? item.tags.join(" ") : "",
    comment: (item && item.comment) || "",
    private: Boolean(item && item.private),
    subjectTags: state.subjectTagsCache[sid] || (Array.isArray(s.tags) ? s.tags.slice(0, 14).map((t) => t.name || t) : []),
    saving: false,
  };

  renderQuickEditSheet();
  haptic("tap");
  showAnimatedOverlay("edit-backdrop", "edit-sheet");

  // Hydrate popular subject tags in background if not cached yet
  if (!state.quickEdit.subjectTags.length) {
    const res = await nativeCall("get_subject_bundle", sid);
    if (res.ok && res.data && res.data.subject) {
      const tags = (res.data.subject.tags || []).slice(0, 14).map((t) => t.name).filter(Boolean);
      state.subjectTagsCache[sid] = tags;
      if (state.quickEdit.open && state.quickEdit.subjectId === sid) {
        state.quickEdit.subjectTags = tags;
        renderQuickEditSheet();
      }
    }
  }
}

function closeQuickEditSheet() {
  state.quickEdit.open = false;
  hideAnimatedOverlay("edit-backdrop", "edit-sheet");
}

function toggleQuickEditTag(tag) {
  const parts = state.quickEdit.tags
    .split(/[\s,，]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const idx = parts.indexOf(tag);
  if (idx >= 0) parts.splice(idx, 1);
  else if (parts.length < 10) parts.push(tag);
  else toast("最多添加 10 个标签", "info");
  state.quickEdit.tags = parts.join(" ");
  renderQuickEditSheet();
}

function renderQuickEditSheet() {
  const q = state.quickEdit;
  if (!q.open) return;

  const pickedSet = new Set(
    q.tags.split(/[\s,，]+/).map((x) => x.trim()).filter(Boolean)
  );
  const myTags = getMyFrequentTags();

  const statusOrder = [1, 2, 3, 4, 5];
  const radiosHtml = statusOrder
    .map(
      (st) => `
        <button class="edit-radio-btn ${q.type === st ? "active" : ""}" onclick="state.quickEdit.type=${st}; renderQuickEditSheet();">
          <span class="edit-radio-dot"></span>
          <span>${STATUS_LABELS[st]}</span>
        </button>
      `
    )
    .join("");

  const starsHtml = Array.from({ length: 10 }, (_, i) => i + 1)
    .map(
      (n) =>
        `<button class="star-btn ${q.rate >= n ? "lit" : ""}" onclick="state.quickEdit.rate=${n}; renderQuickEditSheet();">★</button>`
    )
    .join("");

  const renderTagChips = (arr) =>
    arr
      .map(
        (t) =>
          `<button class="tag-chip ${pickedSet.has(t) ? "picked" : ""}" onclick="toggleQuickEditTag('${escJs(t)}')">${esc(t)}</button>`
      )
      .join("");

  document.getElementById("edit-sheet-content").innerHTML = `
    <div class="edit-sheet-head">
      <div class="edit-sheet-title">修改 ${esc(q.title)}</div>
      <button class="icon-btn" onclick="closeQuickEditSheet()" title="关闭">✕</button>
    </div>

    <div class="edit-radio-row">${radiosHtml}</div>

    <div class="edit-section-label">我的评价 <span class="muted">${RATING_LABELS[q.rate] || ""}</span></div>
    <div class="star-row">
      <button class="star-clear-btn" title="清除评分" onclick="state.quickEdit.rate=0; renderQuickEditSheet();">−</button>
      ${starsHtml}
    </div>

    <div class="edit-section-label">标签（使用空格或逗号隔开，至多 10 个）</div>
    <input
      class="field-input"
      value="${esc(q.tags)}"
      placeholder="例如：原创 治愈 神回"
      oninput="state.quickEdit.tags = this.value"
    />

    ${
      q.subjectTags.length
        ? `<div class="edit-section-label">常用标签</div><div class="tag-cloud">${renderTagChips(q.subjectTags)}</div>`
        : ""
    }
    ${
      myTags.length
        ? `<div class="edit-section-label">我的标签</div><div class="tag-cloud">${renderTagChips(myTags)}</div>`
        : ""
    }

    <div class="edit-section-label">吐槽（${q.comment.length} / 380）</div>
    <textarea
      class="field-input"
      rows="3"
      maxlength="380"
      placeholder="写下你的简短评价..."
      oninput="state.quickEdit.comment = this.value"
    >${esc(q.comment)}</textarea>

    <div class="btn-row" style="margin-top:6px;">
      <button class="btn-pill-sakura" ${q.saving ? "disabled" : ""} onclick="submitQuickEdit()">${q.saving ? "保存中..." : "保存"}</button>
      <label class="muted" style="display:inline-flex;align-items:center;gap:5px;">
        <input type="checkbox" ${q.private ? "checked" : ""} onchange="state.quickEdit.private = this.checked" />
        仅自己可见
      </label>
      <button class="muted" style="margin-left:auto;font-size:12.5px;" onclick="const id=state.quickEdit.subjectId; closeQuickEditSheet(); openDetailSheet(id);">完整详情 ↗</button>
    </div>
  `;
}

async function submitQuickEdit() {
  const q = state.quickEdit;
  if (!state.settings.has_token) { toast("请先配置 Access Token", "error"); return; }
  const tags = q.tags.split(/[\s,，]+/).map((x) => x.trim()).filter(Boolean).slice(0, 10);

  q.saving = true;
  renderQuickEditSheet();
  try {
    const res = await nativeCall("save_collection_review", q.subjectId, q.type, q.rate, q.comment, tags, q.private);
    if (!res.ok) {
      toast(res.error || "保存失败", "error");
      return;
    }
    // Update local list immediately
    const idx = state.collections.items.findIndex((x) => (x.subject_id || (x.subject && x.subject.id)) === q.subjectId);
    if (idx >= 0) {
      if (q.type !== state.collections.status) {
        state.collections.items.splice(idx, 1);
        state.collections.total = Math.max(0, state.collections.total - 1);
      } else {
        state.collections.items[idx] = {
          ...state.collections.items[idx],
          type: q.type,
          rate: q.rate,
          tags,
          comment: q.comment,
          private: q.private,
        };
      }
    }
    closeQuickEditSheet();
    renderCollections();
    haptic("confirm");
    toast("修改已保存到 Bangumi 🌸", "success");
  } finally {
    q.saving = false;
  }
}

/* ---- Episode Bottom Sheet ---- */
function openEpSheet(sid, epId) {
  const air = state.collections.airingById[sid];
  const ep = air && (air.episodes || []).find((e) => e.id === epId);
  if (!ep) return;
  const aState = epAiringState(ep);
  const badge =
    aState === "aired"
      ? `<span class="badge-pill ok">已更新 · ${esc(ep.airdate)}</span>`
      : aState === "unaired"
      ? `<span class="badge-pill">未放送 · 预计 ${esc(ep.airdate)}</span>`
      : "";

  document.getElementById("ep-sheet-content").innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
      <strong>ep.${esc(ep.sort)} ${esc(ep.name || "未命名章节")}</strong>
      ${badge}
    </div>
    <div class="btn-row">
      <button class="btn-primary" onclick="setBoardEp(${sid}, ${ep.id}, 2)">看过</button>
      <button class="btn-outline" onclick="setBoardEp(${sid}, ${ep.id}, 1)">想看</button>
      <button class="btn-outline" onclick="setBoardEp(${sid}, ${ep.id}, 3)">抛弃</button>
      <button class="btn-outline" onclick="setBoardEp(${sid}, ${ep.id}, 0)">撤销</button>
      <button class="btn-soft" onclick="closeEpSheet(); openReaderSheet('episode', ${ep.id}, '单集吐槽 ep.${escJs(ep.sort)}')">💬 讨论</button>
    </div>
  `;
  state.epSheetOpen = true;
  haptic("tap");
  showAnimatedOverlay("ep-backdrop", "ep-sheet");
}

function closeEpSheet() {
  state.epSheetOpen = false;
  hideAnimatedOverlay("ep-backdrop", "ep-sheet");
}

async function setBoardEp(sid, epId, status) {
  closeEpSheet();
  haptic(status === 2 ? "confirm" : "tick");
  const res = await nativeCall("set_episode_status", epId, status, sid);
  if (!res.ok) { toast(res.error || "更新失败", "error"); return; }
  const air = state.collections.airingById[sid];
  if (air && air.episodes) {
    const ep = air.episodes.find((e) => e.id === epId);
    if (ep) ep.status = status;
    const done = air.episodes.filter((e) => e.status === 2).length;
    air.watched_aired = air.episodes.filter((e) => e.status === 2 && epAiringState(e) === "aired").length;
    air.unwatched_aired = Math.max(0, air.aired_count - air.watched_aired);
    const col = state.collections.items.find((x) => (x.subject_id || (x.subject && x.subject.id)) === sid);
    if (col) col.ep_status = done;
  }
  renderCollections();
  const cell = document.querySelector(`.ep-cell[onclick*="openEpSheet(${sid}, ${epId})"]`);
  if (cell) cell.classList.add("pop-anim");
  toast(status === 2 ? "已标记看过 🌸" : "已更新章节状态", "success");
}

async function watchUpToBoardEp(sid, epId) {
  closeEpSheet();
  const air = state.collections.airingById[sid];
  const eps = (air && air.episodes) || [];
  const target = eps.find((e) => e.id === epId);
  if (!target) return;
  const ids = eps.filter((e) => e.sort <= target.sort && e.status !== 2).map((e) => e.id);
  if (!ids.length) { toast("前面各集都已经看过啦！", "info"); return; }
  const res = await nativeCall("batch_set_episodes", sid, ids, 2);
  if (!res.ok) { toast(res.error || "批量更新失败", "error"); return; }
  eps.forEach((e) => { if (ids.includes(e.id)) e.status = 2; });
  const done = eps.filter((e) => e.status === 2).length;
  air.watched_aired = eps.filter((e) => e.status === 2 && epAiringState(e) === "aired").length;
  air.unwatched_aired = Math.max(0, air.aired_count - air.watched_aired);
  const col = state.collections.items.find((x) => (x.subject_id || (x.subject && x.subject.id)) === sid);
  if (col) col.ep_status = done;
  renderCollections();
  toast(`已批量标记 ${ids.length} 话看过 🌸`, "success");
}

/* ---- Calendar Tab ---- */
async function loadCalendar(force = false) {
  const container = document.getElementById("calendar-container");
  if (!state.calendar.loaded) {
    const cached = cacheLoad("bgm_calendar_v1", 24 * 3600 * 1000);
    if (Array.isArray(cached) && cached.length) {
      applyCalendarData(cached);
      renderCalendar();
    } else {
      container.innerHTML = `<div class="empty-box" style="border:none;">正在加载每日放送表...</div>`;
    }
  }
  await ensureCalendar(force);
  renderCalendar();
}

function renderCalendar() {
  const day = state.calendar.selectedDay;
  document.querySelectorAll("#calendar-day-bar .day-pill").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.day) === day);
  });
  const now = new Date();
  document.getElementById("calendar-date-label").textContent = `${now.getFullYear()}年${now.getMonth() + 1}月 · ${WEEKDAY_NAMES[day]}`;
  const totalAll = state.calendar.data.reduce((acc, b) => acc + ((b.items && b.items.length) || 0), 0);
  document.getElementById("calendar-count-label").textContent = `当季共 ${totalAll} 部`;

  const watchingIds = new Set(state.collections.items.map((x) => x.subject_id || (x.subject && x.subject.id)));
  const block = state.calendar.data.find((b) => b.weekday && b.weekday.id === day);
  const items = (block && block.items) || [];
  const container = document.getElementById("calendar-container");

  if (!items.length) {
    container.innerHTML = `<div class="empty-box" style="border:none;">当天暂无放送条目</div>`;
    return;
  }
  container.innerHTML = items
    .map((s) => {
      const name = s.name_cn || s.name || "";
      const cover = safeImg((s.images && (s.images.common || s.images.medium || s.images.small || s.images.grid)) || "");
      const score = (s.rating && s.rating.score) || 0;
      const lead = score ? `★ ${Number(score).toFixed(1)}` : "暂无评分";
      const dateTag = s.air_date ? s.air_date.slice(5) : "";
      const isWatch = watchingIds.has(s.id);
      return `
        <div class="cal-row" onclick="openDetailSheet(${s.id})">
          ${cover ? `<img class="cal-thumb" src="${esc(cover)}" referrerpolicy="no-referrer" alt="" loading="lazy" onerror="this.style.opacity='0.2'" />` : `<div class="cal-thumb"></div>`}
          <div class="cal-info">
            <div class="cal-name">${esc(name)}</div>
            <div class="cal-subline">
              <span class="cal-lead">${esc(lead)}</span>
              ${dateTag ? `<span>首播 ${esc(dateTag)}</span>` : ""}
              ${isWatch ? `<span class="badge-pill ok">在看</span>` : ""}
            </div>
          </div>
          <button class="cal-star ${isWatch ? "starred" : ""}" onclick="event.stopPropagation(); onCalStarClick(${s.id}, ${isWatch}, '${escJs(name)}')">${isWatch ? "★" : "☆"}</button>
        </div>
      `;
    })
    .join("");
}

async function onCalStarClick(sid, isWatching, name) {
  if (!state.settings.has_token) { toast("请先配置 Access Token", "error"); return; }
  if (!isWatching) {
    haptic("confirm");
    // Optimistically add to watching list
    const calItem = findCachedSubjectPreview(sid).subject;
    if (calItem && !state.collections.items.some((x) => (x.subject_id || (x.subject && x.subject.id)) === sid)) {
      state.collections.items.unshift({ subject_id: sid, type: 3, ep_status: 0, rate: 0, tags: [], comment: "", subject: calItem });
      state.collections.total = Math.max(state.collections.total + 1, state.collections.items.length);
      renderCalendar();
      const starBtn = document.querySelector(`.cal-star[onclick*="onCalStarClick(${sid},"]`);
      if (starBtn) starBtn.classList.add("pop-anim");
    }
    const res = await nativeCall("save_collection_review", sid, 3, 0, "", [], false);
    if (!res.ok) {
      toast(res.error || "添加失败", "error");
      await loadCollections(true);
      renderCalendar();
      return;
    }
    toast("已加入「在看」🌸", "success");
    loadCollections(true);
    return;
  }

  // Already in watching -> show quick sheet to move out of watching or remove on web
  document.getElementById("ep-sheet-content").innerHTML = `
    <div style="font-weight:700;font-size:15px;margin-bottom:4px;">${esc(name || "该条目")} 已在「在看」中</div>
    <div class="muted" style="margin-bottom:12px;">Bangumi 官方 API 不支持直接删除条目收藏记录，可一键移出「在看」或前往内置网页彻底删除：</div>
    <div class="btn-row" style="margin-bottom:10px;">
      <button class="btn-soft" onclick="moveCalStatus(${sid}, 1, '想看')">改为「想看」</button>
      <button class="btn-outline" onclick="moveCalStatus(${sid}, 4, '搁置')">改为「搁置」</button>
      <button class="btn-outline" onclick="moveCalStatus(${sid}, 5, '抛弃')">改为「抛弃」</button>
      <button class="btn-outline" onclick="closeEpSheet(); openQuickEditSheet(${sid})">✏️ 修改评价</button>
    </div>
    <div class="btn-row">
      <button class="btn-ghost-danger" style="padding-left:0;" onclick="closeEpSheet(); openWeb('/subject/${sid}', '在网页删除收藏')">🗑️ 去内置网页彻底删除收藏 ↗</button>
    </div>
  `;
  state.epSheetOpen = true;
  haptic("tap");
  showAnimatedOverlay("ep-backdrop", "ep-sheet");
}

async function moveCalStatus(sid, newType, label) {
  closeEpSheet();
  const existing = state.collections.items.find((x) => (x.subject_id || (x.subject && x.subject.id)) === sid) || {};
  const res = await nativeCall(
    "save_collection_review",
    sid,
    newType,
    existing.rate || 0,
    existing.comment || "",
    Array.isArray(existing.tags) ? existing.tags : [],
    Boolean(existing.private)
  );
  if (!res.ok) { toast(res.error || "修改状态失败", "error"); return; }
  const idx = state.collections.items.findIndex((x) => (x.subject_id || (x.subject && x.subject.id)) === sid);
  if (idx >= 0 && state.collections.status === 3) {
    state.collections.items.splice(idx, 1);
    state.collections.total = Math.max(0, state.collections.total - 1);
  }
  renderCalendar();
  toast(`已移出「在看」→「${label}」`, "success");
}

/* ---- Timeline Tab (All / Friends / Me / Rakuen) ---- */
async function loadTimeline(reset = true) {
  const container = document.getElementById("timeline-container");
  const moreWrap = document.getElementById("timeline-more-wrap");
  const catRow = document.getElementById("timeline-cat-row");
  const isRakuen = state.timeline.mode === "rakuen";
  if (catRow) catRow.hidden = isRakuen;

  if (isRakuen) {
    if (!reset && state.timeline.loading) return;
    const mySeq = ++state.timeline.seq;
    state.timeline.loading = true;
    if (reset) {
      state.timeline.rakuenItems = [];
      state.timeline.rakuenOffset = 0;
      state.timeline.rakuenTotal = 0;
      moreWrap.hidden = true;
      container.innerHTML = `<div class="empty-box">正在加载超展开小组话题...</div>`;
    }
    try {
      const res = await nativeCall("get_group_topics", 20, state.timeline.rakuenOffset);
      if (state.timeline.seq !== mySeq) return;
      if (!res.ok) {
        toast(res.error || "加载超展开失败", "error");
        if (reset) container.innerHTML = `<div class="empty-box">${esc(res.error)}</div>`;
        return;
      }
      const rows = (res.data && res.data.data) || [];
      state.timeline.rakuenTotal = (res.data && res.data.total) || rows.length;
      state.timeline.rakuenItems = reset ? rows : state.timeline.rakuenItems.concat(rows);
      state.timeline.rakuenOffset = state.timeline.rakuenItems.length;
      renderTimeline();
    } finally {
      if (state.timeline.seq === mySeq) state.timeline.loading = false;
    }
    return;
  }

  if ((state.timeline.mode === "friends" || state.timeline.mode === "me") && !state.settings.has_token) {
    moreWrap.hidden = true;
    container.innerHTML = `<div class="empty-box"><p>查看好友或我的动态需先配置 Access Token。</p><button class="btn-primary" onclick="switchTab('settings')">去配置</button></div>`;
    return;
  }
  if (!reset && state.timeline.loading) return;
  const mySeq = ++state.timeline.seq;
  state.timeline.loading = true;
  if (reset) {
    state.timeline.items = [];
    state.timeline.lastId = null;
    container.innerHTML = `<div class="empty-box">正在加载动态...</div>`;
  }
  try {
    const catVal = state.timeline.cat ? Number(state.timeline.cat) : null;
    const res = await nativeCall("get_timeline", state.timeline.mode, state.timeline.lastId, 20, catVal);
    if (state.timeline.seq !== mySeq) return;
    if (!res.ok) {
      toast(res.error || "加载动态失败", "error");
      if (reset) container.innerHTML = `<div class="empty-box">${esc(res.error)}</div>`;
      return;
    }
    const rows = res.data || [];
    state.timeline.items = reset ? rows : state.timeline.items.concat(rows);
    if (rows.length) state.timeline.lastId = rows[rows.length - 1].id;
    state.timeline.hasMore = rows.length >= 10;
    renderTimeline();
  } finally {
    if (state.timeline.seq === mySeq) state.timeline.loading = false;
  }
}

function buildReactionsHtml(reactions, kind, id, fallbackUrl) {
  if (!kind || !id) return "";
  const me = (state.settings.cached_user && state.settings.cached_user.username) || "";
  const key = `${kind}:${id}`;
  const open = state.timeline.openPickerKey === key;

  const pills = (reactions || [])
    .map((r) => {
      const users = r.users || [];
      const mine = Boolean(me && users.some((u) => u.username === me));
      return `
        <button class="reaction-pill ${mine ? "mine" : ""}" onclick="doReaction('${escJs(kind)}', ${id}, ${mine ? "null" : Number(r.value)}, '${escJs(fallbackUrl)}')">
          <img src="${esc(reactionUrl(r.value))}" alt="" />
          <span>${users.length}</span>
        </button>
      `;
    })
    .join("");

  const picker = open
    ? `<div class="sticker-grid">${STICKERS.map(
        (v) => `<button class="sticker-btn" onclick="doReaction('${escJs(kind)}', ${id}, ${v}, '${escJs(fallbackUrl)}')"><img src="${esc(reactionUrl(v))}" alt="" /></button>`
      ).join("")}</div>`
    : "";

  return `
    <div class="reactions-bar">
      ${pills}
      <button class="reaction-pill" onclick="togglePicker('${escJs(key)}')">+ 贴表情</button>
    </div>
    ${picker}
  `;
}

function togglePicker(key) {
  state.timeline.openPickerKey = state.timeline.openPickerKey === key ? null : key;
  if (state.activeTab === "timeline") renderTimeline();
  if (state.detail.open) renderDetailCommunity();
  if (state.reader.open) renderReaderSheet();
}

function optimisticReactions(list, value) {
  const me = state.settings.cached_user || {};
  if (!me.username) return list || [];
  const cleaned = [];
  (list || []).forEach((r) => {
    const rem = (r.users || []).filter((u) => u.username !== me.username);
    if (rem.length) cleaned.push({ value: r.value, users: rem });
  });
  if (value !== null && value !== undefined) {
    const hit = cleaned.find((r) => Number(r.value) === Number(value));
    const u = { id: me.id, username: me.username, nickname: me.nickname || me.username };
    if (hit) hit.users.push(u);
    else cleaned.push({ value: Number(value), users: [u] });
  }
  return cleaned;
}

async function doReaction(kind, id, val, fallbackUrl) {
  state.timeline.openPickerKey = null;
  const res = await nativeCall("set_reaction", kind, id, val);
  if (!res.ok) {
    toast(res.error || "贴表情失败", "error");
    if (res.status_code === 403 && fallbackUrl) openWeb(fallbackUrl, "贴表情与回复");
    return;
  }
  if (kind === "timeline" || kind === "collect") {
    const it = state.timeline.items.find((x) => x.reaction_target && x.reaction_target.kind === kind && x.reaction_target.id === id);
    if (it) it.reactions = optimisticReactions(it.reactions, val);
    renderTimeline();
  } else if (kind === "comment" && state.detail.communityData) {
    const target = (state.detail.communityData.data || []).find((x) => x.id === id);
    if (target) target.reactions = optimisticReactions(target.reactions, val);
    renderDetailCommunity();
  } else if (kind === "ep_comment" && state.reader.open && state.reader.data) {
    const list = state.reader.data.comments || [];
    for (const c of list) {
      if (c.id === id) c.reactions = optimisticReactions(c.reactions, val);
      for (const sub of c.replies || []) {
        if (sub.id === id) sub.reactions = optimisticReactions(sub.reactions, val);
      }
    }
    renderReaderSheet();
  }
  toast(val === null ? "已取消表情" : "贴表情成功 🌸", "success");
}

async function toggleTlReplies(tid, refresh = false) {
  if (state.timeline.expandedReplies[tid] && !refresh) {
    state.timeline.expandedReplies[tid] = false;
    renderTimeline();
    return;
  }
  state.timeline.expandedReplies[tid] = true;
  if (!state.timeline.repliesById[tid] || refresh) {
    state.timeline.repliesById[tid] = { loading: true, items: [] };
    renderTimeline();
    const res = await nativeCall("get_timeline_replies", tid);
    state.timeline.repliesById[tid] = res.ok
      ? { loading: false, items: res.data || [] }
      : { loading: false, error: res.error, items: [] };
  }
  renderTimeline();
}

function renderFiveStars(rate10) {
  if (!rate10 || rate10 <= 0) return "";
  const filled = Math.max(1, Math.min(5, Math.round(Number(rate10) / 2)));
  return `<span class="tl-stars">${"★".repeat(filled)}<span class="tl-stars-dim">${"★".repeat(5 - filled)}</span></span>`;
}

function setReplyTo(tid, replyId, nickname) {
  state.timeline.replyToById[tid] = { id: replyId, nickname };
  state.timeline.expandedReplies[tid] = true;
  renderTimeline();
  const ta = document.getElementById(`tl-textarea-${tid}`);
  if (ta) ta.focus();
}

function clearReplyTo(tid) {
  delete state.timeline.replyToById[tid];
  renderTimeline();
}

function closeTlComposer(tid) {
  state.timeline.expandedReplies[tid] = false;
  delete state.timeline.replyToById[tid];
  renderTimeline();
}

async function submitInlineReply(tid) {
  const ta = document.getElementById(`tl-textarea-${tid}`);
  const content = ((ta && ta.value) || state.timeline.replyDrafts[tid] || "").trim();
  if (!content) {
    toast("请先输入回复内容", "info");
    return;
  }
  const replyTarget = state.timeline.replyToById[tid];
  const replyToId = replyTarget ? Number(replyTarget.id) : 0;

  state.timeline.submittingId = tid;
  renderTimeline();
  try {
    const res = await nativeCall("create_timeline_reply", tid, content, replyToId);
    if (!res.ok) {
      toast(res.error || "发送回复失败", "error");
      return;
    }
    if (res.data && res.data.cancelled) {
      toast("已取消发送", "info");
      return;
    }
    state.timeline.replyDrafts[tid] = "";
    delete state.timeline.replyToById[tid];
    toast("回复已发送 🌸", "success");
    await toggleTlReplies(tid, true);
  } finally {
    state.timeline.submittingId = null;
    renderTimeline();
  }
}

function renderTimeline() {
  const container = document.getElementById("timeline-container");
  const moreWrap = document.getElementById("timeline-more-wrap");
  if (state.timeline.mode === "rakuen") {
    const rows = state.timeline.rakuenItems || [];
    if (!rows.length) {
      container.innerHTML = `<div class="empty-box">暂无超展开小组话题</div>`;
      moreWrap.hidden = true;
      return;
    }
    container.innerHTML = rows
      .map((t) => {
        const g = t.group || {};
        const u = t.creator || {};
        const uname = String(u.username || u.id || "").trim();
        const nick = u.nickname || u.username || "用户";
        const av = safeImg((u.avatar && (u.avatar.small || u.avatar.medium)) || "");
        const gicon = safeImg((g.icon && (g.icon.small || g.icon.medium)) || "");
        const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(nick)}', '${escJs(av)}')"` : "";
        return `
          <article class="rakuen-card" onclick="openReaderSheet('group_topic', ${t.id}, '${escJs(t.title || "小组话题")}')">
            <div class="rakuen-title">${esc(t.title || "无标题话题")}</div>
            <div class="rakuen-meta">
              ${gicon ? `<img class="rakuen-group-icon" src="${esc(gicon)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : ""}
              <span class="badge-pill soft">${esc(g.title || g.name || "小组")}</span>
              <span class="tl-user-link ${uname ? "user-tap" : ""}" ${uTap}>${esc(nick)}</span>
              <span>· ${formatTime(t.updatedAt || t.createdAt)}</span>
              <span class="badge-pill" style="margin-left:auto;">💬 ${t.replyCount || 0}</span>
            </div>
          </article>
        `;
      })
      .join("");
    moreWrap.hidden = rows.length >= state.timeline.rakuenTotal;
    return;
  }

  if (!state.timeline.items.length) {
    container.innerHTML = `<div class="empty-box">暂无动态</div>`;
    moreWrap.hidden = true;
    return;
  }
  container.innerHTML = state.timeline.items
    .map((it) => {
      const u = it.user || {};
      const firstSub = (it.subjects || [])[0] || null;
      const headSubjectTitle = firstSub
        ? ` <span class="tl-user-link" onclick="openDetailSheet(${firstSub.id})">${esc(firstSub.name_orig || firstSub.name)}</span>`
        : "";

      const commentHtml =
        it.text || it.rate
          ? `<div class="tl-comment-bubble">${renderFiveStars(it.rate)}${esc(it.text || `${it.rate} 分`)}</div>`
          : "";

      const subs = (it.subjects || [])
        .map((s) => {
          const rankPart = s.rank ? `#${s.rank} ` : "";
          const scorePart = s.score ? `★ ${Number(s.score).toFixed(1)}` : "";
          const totalPart = s.rating_total ? ` (${s.rating_total})` : "";
          const rankLine = `${rankPart}${scorePart}${totalPart}`.trim();
          return `
            <div class="tl-subject-card" onclick="openDetailSheet(${s.id})">
              ${s.cover ? `<img src="${esc(safeImg(s.cover))}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : ""}
              <div class="tl-subject-meta">
                <div style="font-weight:700;font-size:13.5px;">${esc(s.name)}</div>
                ${s.info ? `<div class="tl-subject-info">${esc(s.info)}</div>` : ""}
                ${rankLine ? `<div class="tl-subject-rank">${esc(rankLine)}</div>` : ""}
              </div>
            </div>
          `;
        })
        .join("");

      const blog = it.blog
        ? `<div class="tl-subject-card" onclick="openReaderSheet('blog', ${it.blog.id}, '${escJs(it.blog.title || "日志")}')"><div class="tl-subject-meta"><strong>📝 ${esc(it.blog.title)}</strong><div class="tl-subject-info">${esc((it.blog.summary || "").slice(0, 110))}</div></div></div>`
        : "";

      const rt = it.reaction_target;
      const reactHtml = rt ? buildReactionsHtml(it.reactions, rt.kind, rt.id, it.reply_url) : "";
      const quickHeart = rt
        ? `<button class="tl-heart-btn" title="点个赞" onclick="doReaction('${escJs(rt.kind)}', ${rt.id}, 0, '${escJs(it.reply_url)}')">♡</button>`
        : "";

      const isOpen = Boolean(state.timeline.expandedReplies[it.id]);
      let repHtml = "";
      if (isOpen) {
        const rs = state.timeline.repliesById[it.id] || { items: [] };
        const repliesListHtml = rs.loading
          ? `<div class="muted">加载回复中...</div>`
          : rs.items.length
          ? rs.items
              .map((r) => {
                const ru = r.user || {};
                const runame = String(ru.username || ru.id || "").trim();
                const rn = ru.nickname || ru.username || "用户";
                const rav = safeImg((ru.avatar && (ru.avatar.small || ru.avatar.medium)) || "");
                const uTap = runame ? `onclick="event.stopPropagation(); openUserSheet('${escJs(runame)}', '${escJs(rn)}', '${escJs(rav)}')"` : "";
                return `
                  <div class="tl-reply">
                    <div class="comm-head">
                      ${rav ? `<img class="comm-avatar ${runame ? "user-tap" : ""}" src="${esc(rav)}" referrerpolicy="no-referrer" alt="" loading="lazy" ${uTap} />` : `<div class="comm-avatar ${runame ? "user-tap" : ""}" ${uTap}></div>`}
                      <strong class="tl-user-link ${runame ? "user-tap" : ""}" ${uTap}>${esc(rn)}</strong>
                      <span class="muted">${formatTime(r.createdAt)}</span>
                      <button class="tl-meta-action" style="margin-left:auto;font-size:11.5px;" onclick="setReplyTo(${it.id}, ${r.id}, '${escJs(rn)}')">回复</button>
                    </div>
                    <div style="margin-top:2px;">${esc(r.content || "")}</div>
                  </div>
                `;
              })
              .join("")
          : "";

        const draft = state.timeline.replyDrafts[it.id] || "";
        const replyTarget = state.timeline.replyToById[it.id];
        const busy = state.timeline.submittingId === it.id;

        repHtml = `
          <div class="tl-replies">
            ${repliesListHtml}
            <div class="tl-composer">
              ${
                replyTarget
                  ? `<div class="tl-reply-target-hint"><span>正在回复 @${esc(replyTarget.nickname)}</span><button class="muted" onclick="clearReplyTo(${it.id})">取消 @</button></div>`
                  : ""
              }
              <textarea
                id="tl-textarea-${it.id}"
                placeholder="写下你的回复..."
                oninput="state.timeline.replyDrafts[${it.id}] = this.value"
              >${esc(draft)}</textarea>
              <div class="tl-composer-actions">
                <button class="btn-pill-sakura" ${busy ? "disabled" : ""} onclick="submitInlineReply(${it.id})">${busy ? "验证发送中..." : "写好了"}</button>
                <button class="muted" style="font-size:13.5px;padding:6px 8px;" onclick="closeTlComposer(${it.id})">取消</button>
                <button class="muted" style="margin-left:auto;font-size:12px;" onclick="openWeb('${escJs(it.reply_url)}', '网页查看')">网页版 ↗</button>
              </div>
            </div>
          </div>
        `;
      }

      const uname = String(u.username || u.id || "").trim();
      const uav = safeImg(u.avatar || "");
      const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(u.nickname || uname)}', '${escJs(uav)}')"` : "";
      return `
        <article class="tl-card">
          ${uav ? `<img class="tl-avatar ${uname ? "user-tap" : ""}" src="${esc(uav)}" referrerpolicy="no-referrer" alt="" loading="lazy" ${uTap} />` : `<div class="tl-avatar ${uname ? "user-tap" : ""}" ${uTap}></div>`}
          <div class="tl-body-col">
            <div class="tl-head-line">
              <span class="tl-user-link ${uname ? "user-tap" : ""}" ${uTap}>${esc(u.nickname)}</span>
              <span> ${esc(it.action_text)}</span>${headSubjectTitle}
            </div>
            ${commentHtml}
            ${subs}
            ${blog}
            ${reactHtml}
            <div class="tl-meta-bar">
              ${quickHeart}
              <button class="tl-meta-action" onclick="toggleTlReplies(${it.id})">回复${it.replies ? ` (${it.replies})` : ""}</button>
              <span>· ${formatTime(it.created_at)}${it.source ? ` · ${esc(it.source)}` : ""}</span>
            </div>
            ${repHtml}
          </div>
        </article>
      `;
    })
    .join("");
  moreWrap.hidden = !state.timeline.hasMore;
}

/* ---- Discover / Rankings & Search Tab ---- */
function setSearchMode(active) {
  state.search.active = active;
  const dp = document.getElementById("discover-panel");
  const sp = document.getElementById("search-results-panel");
  const clearBtn = document.getElementById("btn-search-clear");
  if (dp) dp.hidden = active;
  if (sp) sp.hidden = !active;
  if (clearBtn) clearBtn.hidden = !document.getElementById("search-input").value.trim();
}

async function loadDiscover(reset = true) {
  const container = document.getElementById("discover-container");
  const moreWrap = document.getElementById("discover-more-wrap");
  const yearRow = document.getElementById("discover-year-row");
  const tagBar = document.getElementById("discover-tag-bar");
  const d = state.discover;
  if (yearRow) yearRow.hidden = d.sort === "trending";
  if (tagBar) {
    if (d.tag && d.sort !== "trending") {
      tagBar.hidden = false;
      tagBar.innerHTML = `<span class="badge-pill soft">标签筛选：#${esc(d.tag)}</span><button class="tl-meta-action" onclick="state.discover.tag=''; loadDiscover(true);">清除标签 ✕</button>`;
    } else {
      tagBar.hidden = true;
      tagBar.innerHTML = "";
    }
  }
  if (!reset && d.loading) return;
  const mySeq = ++d.seq;
  d.loading = true;
  if (reset) {
    d.page = 1;
    d.offset = 0;
    d.items = [];
    moreWrap.hidden = true;
    container.innerHTML = `<div class="empty-box">正在加载榜单...</div>`;
  }
  try {
    const res =
      d.sort === "trending"
        ? await nativeCall("get_trending_subjects", d.subjectType, 20, d.offset)
        : await nativeCall("browse_subjects", d.subjectType, d.sort, d.page, d.year, d.tag || null);
    if (d.seq !== mySeq) return;
    if (!res.ok) {
      toast(res.error || "加载榜单失败", "error");
      if (reset) {
        container.innerHTML = `<div class="empty-box"><div style="margin-bottom:8px;">加载失败：${esc(res.error)}</div><button class="btn-primary btn-sm" onclick="loadDiscover(true)">重试 ↻</button></div>`;
      }
      return;
    }
    const rows = (res.data && res.data.data) || [];
    d.total = (res.data && res.data.total) || rows.length;
    d.items = reset ? rows : d.items.concat(rows);
    d.offset = d.items.length;
    d.page += 1;
    d.loaded = true;

    container.innerHTML = d.items.length
      ? d.items
          .map((s, idx) => {
            const name = s.name_cn || s.name || "";
            const cover = safeImg((s.images && (s.images.common || s.images.medium || s.images.small)) || "");
            const score = (s.rating && s.rating.score) || s.score || 0;
            const rank = (s.rating && s.rating.rank) || 0;
            const pos = idx + 1;
            const topCls = pos === 1 ? "top1" : pos === 2 ? "top2" : pos === 3 ? "top3" : "";
            const metaTags = Array.isArray(s.meta_tags) ? s.meta_tags.slice(0, 4) : [];
            return `
              <article class="poster-card" onclick="openDetailSheet(${s.id})">
                <div class="poster-cover-wrap">
                  ${cover ? `<img class="poster-cover" src="${esc(cover)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="poster-cover"></div>`}
                  <span class="rank-badge ${topCls}">${pos}</span>
                </div>
                <div class="poster-body">
                  <div class="poster-title">${esc(name)}</div>
                  <div class="muted">${rank ? `全站 #${rank}` : SUBJECT_TYPE_LABELS[s.type] || "条目"}${score ? ` · ★ ${Number(score).toFixed(1)}` : ""}${s.trend_count ? ` · 🔥 ${s.trend_count} 讨论` : ""}</div>
                  ${metaTags.length ? `<div class="btn-row" style="gap:4px;margin-top:2px;">${metaTags.map((t) => `<span class="badge-pill" style="font-size:10.5px;padding:1px 6px;">${esc(t)}</span>`).join("")}</div>` : ""}
                  <div class="muted" style="margin-top:3px;">${esc((s.summary || "").slice(0, 68))}</div>
                </div>
              </article>
            `;
          })
          .join("")
      : `<div class="empty-box">该筛选条件下暂无条目</div>`;
    moreWrap.hidden = rows.length < 10 || d.items.length >= d.total;
  } finally {
    if (d.seq === mySeq) d.loading = false;
  }
}

async function runSearch(reset = true) {
  const kw = document.getElementById("search-input").value.trim();
  const st = document.getElementById("search-type").value;
  const container = document.getElementById("search-container");
  const moreWrap = document.getElementById("search-more-wrap");
  if (!kw) {
    setSearchMode(false);
    if (!state.discover.loaded) loadDiscover(true);
    return;
  }
  setSearchMode(true);
  const metaEl = document.getElementById("search-result-meta");
  if (metaEl) metaEl.textContent = `“${kw}” 的搜索结果`;
  if (!reset && state.search.loading) return;

  const mySeq = ++state.search.seq;
  state.search.loading = true;
  state.search.keyword = kw;
  state.search.subjectType = st;
  if (reset) {
    state.search.offset = 0;
    state.search.items = [];
    moreWrap.hidden = true;
    container.innerHTML = `<div class="empty-box">搜索 “${esc(kw)}” 中...</div>`;
  }
  try {
    const res = await nativeCall("search_subjects", kw, st ? Number(st) : null, state.search.offset);
    if (state.search.seq !== mySeq) return;
    if (!res.ok) {
      toast(res.error || "搜索超时或失败", "error");
      if (reset) {
        container.innerHTML = `
          <div class="empty-box">
            <div style="margin-bottom:8px;">搜索失败：${esc(res.error || "请求超时")}</div>
            <button class="btn-primary btn-sm" onclick="runSearch(true)">重试搜索 ↻</button>
          </div>
        `;
      }
      return;
    }
    const rows = (res.data && res.data.data) || [];
    state.search.total = (res.data && res.data.total) || rows.length;
    state.search.items = reset ? rows : state.search.items.concat(rows);
    state.search.offset = state.search.items.length;

    container.innerHTML = state.search.items.length
      ? state.search.items
          .map((s) => {
            const name = s.name_cn || s.name || "";
            const cover = safeImg((s.images && (s.images.common || s.images.medium || s.images.small)) || "");
            const score = (s.rating && s.rating.score) || s.score || 0;
            const rank = (s.rating && s.rating.rank) || 0;
            return `
              <article class="poster-card" onclick="openDetailSheet(${s.id})">
                ${cover ? `<img class="poster-cover" src="${esc(cover)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="poster-cover"></div>`}
                <div class="poster-body">
                  <div class="poster-title">${esc(name)}</div>
                  <div class="muted">${SUBJECT_TYPE_LABELS[s.type] || "条目"}${rank ? ` · #${rank}` : ""}${score ? ` · ★ ${Number(score).toFixed(1)}` : ""}${s.date ? ` · ${esc(s.date)}` : ""}</div>
                  <div class="muted" style="margin-top:4px;">${esc((s.summary || "").slice(0, 75))}</div>
                </div>
              </article>
            `;
          })
          .join("")
      : `<div class="empty-box">未找到与 “${esc(kw)}” 相关的条目</div>`;
    moreWrap.hidden = state.search.items.length >= state.search.total;
  } finally {
    if (state.search.seq === mySeq) state.search.loading = false;
  }
}

/* ---- Subject Detail Full Sheet (0ms Optimistic Open + Parallel Load) ---- */
function computeRatingStats(rating) {
  const cntMap = (rating && rating.count) || {};
  let total = 0;
  let sum = 0;
  const bars = [];
  let maxCount = 0;
  for (let i = 10; i >= 1; i--) {
    const n = Number(cntMap[String(i)] || cntMap[i] || 0);
    total += n;
    sum += i * n;
    if (n > maxCount) maxCount = n;
    bars.push({ score: i, count: n });
  }
  if (!total) return null;
  const mean = sum / total;
  let varSum = 0;
  for (const b of bars) {
    const d = b.score - mean;
    varSum += b.count * d * d;
  }
  const sd = Math.sqrt(varSum / total);
  let label = "极具争议";
  if (sd < 0.85) label = "力荐一致";
  else if (sd < 1.15) label = "较为一致";
  else if (sd < 1.45) label = "略有分歧";
  else if (sd < 1.85) label = "分歧较大";
  return { total, mean, sd, label, bars, maxCount };
}

function formatInfoboxValue(val) {
  if (val == null) return "";
  if (typeof val === "string" || typeof val === "number") return String(val);
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const k = item.k ? `${item.k}: ` : "";
          return `${k}${item.v ?? ""}`.trim();
        }
        return "";
      })
      .filter(Boolean)
      .join(" / ");
  }
  return "";
}

function searchByTag(tag) {
  state.detail.history = [];
  state.mono.open = false;
  hideAnimatedOverlay("mono-backdrop", "mono-sheet");
  if (state.detail.open) closeDetailSheet();
  state.discover.sort = "rank";
  state.discover.tag = tag;
  state.discover.loaded = true;
  document.querySelectorAll("#discover-sort-row .chip").forEach((b) => {
    b.classList.toggle("active", b.dataset.dsort === "rank");
  });
  switchTab("search");
  setSearchMode(false);
  loadDiscover(true);
}

async function openDetailSheet(sid, pushHistory = true) {
  const fromUser = state.userSheet.open;
  const fromMono = state.mono.open;
  if (pushHistory && state.detail.open && state.detail.subjectId && state.detail.subjectId !== sid) {
    state.detail.history.push(state.detail.subjectId);
  }
  if (fromMono) {
    if (pushHistory) state.detail.history.push("__MONO__");
    state.mono.open = false;
    hideAnimatedOverlay("mono-backdrop", "mono-sheet");
  }
  if (fromUser) {
    if (pushHistory) state.detail.history.push("__USER__");
    state.userSheet.open = false;
    hideAnimatedOverlay("user-backdrop", "user-sheet");
  }
  state.detail.open = true;
  state.detail.subjectId = sid;
  state.detail.communityTab = "comments";
  state.detail.communityData = null;
  state.detail.extras = null;
  state.detail.extrasLoading = true;
  state.detail.summaryExpanded = false;
  state.detail.tagsExpanded = false;
  state.detail.infoboxExpanded = false;
  state.detail.ratingExpanded = false;
  state.detail.epSection = "main";

  haptic("tap");
  showAnimatedOverlay("detail-backdrop", "detail-sheet");
  const scrollEl = document.getElementById("detail-body");
  if (scrollEl) scrollEl.scrollTop = 0;

  // 1. Instant 0ms render from already-loaded preview + cached episodes
  const preview = findCachedSubjectPreview(sid);
  const air = state.collections.airingById[sid];
  const previewEps = air && Array.isArray(air.episodes)
    ? {
        data: air.episodes.map((e) => ({
          type: e.status || 0,
          episode: { id: e.id, sort: e.sort, type: 0, airdate: e.airdate, name_cn: e.name },
        })),
      }
    : null;

  if (preview.subject) {
    state.detail.bundle = {
      subject: preview.subject,
      collection: preview.collection,
      episodes: previewEps || { data: [] },
      _loading: true,
    };
    const col = preview.collection || {};
    state.detail.form = {
      type: col.type || 3,
      rate: col.rate || 0,
      comment: col.comment || "",
      tags: Array.isArray(col.tags) ? col.tags.join(" ") : "",
      private: Boolean(col.private),
    };
    renderDetailSheet();
  } else {
    state.detail.bundle = null;
    document.getElementById("detail-title").textContent = `加载 #${sid}...`;
    document.getElementById("detail-body").innerHTML = `<div class="empty-box">加载条目详情中...</div>`;
  }

  // 2. Fire full bundle + community comments + extras (characters & relations) ALL IN PARALLEL!
  const communityPromise = nativeCall("get_subject_community", sid, "comments", 0);
  const extrasPromise = nativeCall("get_subject_extras", sid);

  extrasPromise.then((exRes) => {
    if (!state.detail.open || state.detail.subjectId !== sid) return;
    state.detail.extrasLoading = false;
    state.detail.extras = exRes.ok ? (exRes.data || { characters: [], relations: [] }) : { characters: [], relations: [] };
    renderDetailExtras();
  });

  const bundleRes = await nativeCall("get_subject_bundle", sid, false);
  if (!state.detail.open || state.detail.subjectId !== sid) return;

  if (!bundleRes.ok) {
    if (!state.detail.bundle) {
      document.getElementById("detail-body").innerHTML = `
        <div class="empty-box">
          <div style="margin-bottom:10px;">${esc(bundleRes.error || "加载超时")}</div>
          <button class="btn-primary btn-sm" onclick="openDetailSheet(${sid}, false)">重试加载 ↻</button>
        </div>
      `;
    } else {
      state.detail.bundle._loading = false;
      state.detail.bundle._error = bundleRes.error || "网络超时";
      renderDetailSheet();
      toast(bundleRes.error || "刷新条目详情超时", "error");
    }
    return;
  }

  // Merge with existing preview if partial response missed subject fields
  const prevSubj = (state.detail.bundle && state.detail.bundle.subject) || {};
  const nextSubj = bundleRes.data.subject || {};
  const mergedSubj = bundleRes.data.subject_error ? { ...prevSubj, ...nextSubj } : nextSubj;
  const prevEps = state.detail.bundle && state.detail.bundle.episodes;
  const nextEps = bundleRes.data.episodes;
  const mergedEps = bundleRes.data.episodes_error && prevEps && prevEps.data && prevEps.data.length ? prevEps : nextEps;

  state.detail.bundle = {
    ...bundleRes.data,
    subject: mergedSubj,
    episodes: mergedEps,
    _loading: false,
  };
  const col = bundleRes.data.collection || {};
  state.detail.form = {
    type: col.type || 3,
    rate: col.rate || 0,
    comment: col.comment || "",
    tags: Array.isArray(col.tags) ? col.tags.join(" ") : "",
    private: Boolean(col.private),
  };
  renderDetailSheet();

  // Attach comments once ready (only updates community container, never flashes whole page)
  const commRes = await communityPromise;
  if (!state.detail.open || state.detail.subjectId !== sid) return;
  if (commRes.ok) {
    state.detail.communityData = commRes.data;
    renderDetailCommunity();
  } else {
    const list = document.getElementById("detail-community-list");
    if (list) list.innerHTML = `<div class="muted">加载评论失败：${esc(commRes.error)}</div>`;
  }
}

function closeDetailSheet() {
  if (state.detail.history.length > 0) {
    const prev = state.detail.history.pop();
    if (prev === "__USER__" || prev === "__MONO__") {
      if (state.detail.history.length > 0 && typeof state.detail.history[state.detail.history.length - 1] === "number") {
        const underlyingSid = state.detail.history.pop();
        openDetailSheet(underlyingSid, false);
      } else {
        state.detail.open = false;
        hideAnimatedOverlay("detail-backdrop", "detail-sheet");
      }
      if (prev === "__USER__") {
        state.userSheet.open = true;
        showAnimatedOverlay("user-backdrop", "user-sheet");
      } else {
        state.mono.open = true;
        showAnimatedOverlay("mono-backdrop", "mono-sheet");
      }
      return;
    }
    openDetailSheet(prev, false);
    return;
  }
  state.detail.open = false;
  hideAnimatedOverlay("detail-backdrop", "detail-sheet");
}

function renderDetailExtras() {
  const charWrap = document.getElementById("detail-characters-wrap");
  const relWrap = document.getElementById("detail-relations-wrap");
  if (!charWrap || !relWrap) return;
  const sid = state.detail.subjectId;

  if (state.detail.extrasLoading && !state.detail.extras) {
    charWrap.innerHTML = `<div class="muted">正在加载角色介绍...</div>`;
    relWrap.innerHTML = `<div class="muted">正在加载关联条目...</div>`;
    return;
  }

  const chars = (state.detail.extras && state.detail.extras.characters) || [];
  const rels = (state.detail.extras && state.detail.extras.relations) || [];

  const charCardEl = document.getElementById("detail-characters-card");
  if (chars.length) {
    if (charCardEl) charCardEl.hidden = false;
    charWrap.innerHTML = `
      <div class="hscroll-strip">
        ${chars
          .slice(0, 24)
          .map((c) => {
            const img = safeImg((c.images && (c.images.medium || c.images.grid || c.images.small)) || "");
            const role = c.relation || "";
            const isMain = role.includes("主角");
            const cv = ((c.actors || [])[0] && (c.actors[0].name || "")) || "";
            return `
              <div class="char-card" onclick="openMonoSheet('character', ${c.id}, '${escJs(c.name || "角色")}')">
                ${img ? `<img class="char-img" src="${esc(img)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="char-img"></div>`}
                <div class="char-name">${esc(c.name || "")}</div>
                ${role ? `<span class="char-role ${isMain ? "main" : ""}">${esc(role)}</span>` : ""}
                ${cv ? `<div class="char-cv">CV ${esc(cv)}</div>` : ""}
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  } else if (charCardEl) {
    charCardEl.hidden = true;
  }

  const relCardEl = document.getElementById("detail-relations-card");
  if (rels.length) {
    if (relCardEl) relCardEl.hidden = false;
    relWrap.innerHTML = `
      <div class="hscroll-strip">
        ${rels
          .slice(0, 24)
          .map((r) => {
            const img = safeImg((r.images && (r.images.common || r.images.medium || r.images.small || r.images.grid)) || "");
            const name = r.name_cn || r.name || `#${r.id}`;
            return `
              <div class="rel-card" onclick="openDetailSheet(${r.id}, true)">
                <div class="rel-type">${esc(r.relation || "关联")}</div>
                ${img ? `<img class="rel-cover" src="${esc(img)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="rel-cover"></div>`}
                <div class="rel-name">${esc(name)}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  } else if (relCardEl) {
    relCardEl.hidden = true;
  }
}

function renderDetailSheet() {
  const b = state.detail.bundle;
  if (!b) return;
  const s = b.subject || {};
  const sid = s.id || state.detail.subjectId;
  const eps = (b.episodes && b.episodes.data) || [];
  const title = s.name_cn || s.name || `#${sid}`;
  document.getElementById("detail-title").textContent = title;

  const cover = safeImg((s.images && (s.images.common || s.images.large || s.images.medium)) || "");
  const rating = s.rating || {};
  const rStats = computeRatingStats(rating);
  const mainEps = eps.filter((x) => ((x.episode || {}).type || 0) === 0);
  const spEps = eps.filter((x) => ((x.episode || {}).type || 0) !== 0);
  const activeEpList = state.detail.epSection === "sp" && spEps.length ? spEps : mainEps;
  const airedCnt = mainEps.filter((x) => epAiringState(x.episode) === "aired").length;
  const epTypeTag = (t) => (t === 1 ? "SP" : t === 2 ? "OP" : t === 3 ? "ED" : t === 4 ? "PV" : "番外");

  const rawSummary = (s.summary || "").trim();
  const isLongSummary = rawSummary.length > 130;
  const displaySummary = rawSummary
    ? state.detail.summaryExpanded || !isLongSummary
      ? rawSummary
      : rawSummary.slice(0, 130) + "..."
    : b._loading
    ? "正在加载完整简介..."
    : "暂无简介";

  const ratingDistHtml =
    rStats && state.detail.ratingExpanded
      ? `
        <div class="rating-dist">
          ${rStats.bars
            .map((bar) => {
              const pct = rStats.maxCount ? Math.round((bar.count / rStats.maxCount) * 100) : 0;
              return `
                <div class="rdist-row">
                  <span class="rdist-label">${bar.score}分</span>
                  <div class="rdist-track"><div class="rdist-fill" style="width:${pct}%"></div></div>
                  <span class="rdist-cnt">${bar.count}</span>
                </div>
              `;
            })
            .join("")}
        </div>
      `
      : "";

  const tags = Array.isArray(s.tags) ? s.tags.filter((t) => t && t.name) : [];
  const visibleTags = state.detail.tagsExpanded ? tags : tags.slice(0, 14);
  const tagsSectionHtml = tags.length
    ? `
      <div class="card-block" style="margin-bottom:0;">
        <div class="card-block-head">
          <h3>🏷️ 大家标注为</h3>
          <span class="muted">共 ${tags.length} 个标签</span>
        </div>
        <div class="subject-tag-cloud">
          ${visibleTags
            .map(
              (t) =>
                `<button class="subject-tag-pill" onclick="searchByTag('${escJs(t.name)}')"><span>${esc(t.name)}</span>${t.count ? `<span class="subject-tag-cnt">${t.count}</span>` : ""}</button>`
            )
            .join("")}
          ${
            tags.length > 14
              ? `<button class="subject-tag-pill" style="color:var(--sakura-deep);" onclick="state.detail.tagsExpanded=!state.detail.tagsExpanded; renderDetailSheet();">${state.detail.tagsExpanded ? "收起 ▴" : `更多 +${tags.length - 14}`}</button>`
              : ""
          }
        </div>
      </div>
    `
    : "";

  const infoboxRaw = Array.isArray(s.infobox) ? s.infobox : [];
  const infoboxItems = infoboxRaw
    .map((entry) => ({ key: entry && entry.key, val: formatInfoboxValue(entry && entry.value) }))
    .filter((x) => x.key && x.val);
  const visibleInfo = state.detail.infoboxExpanded ? infoboxItems : infoboxItems.slice(0, 8);
  const infoboxSectionHtml = infoboxItems.length
    ? `
      <div class="card-block" style="margin-bottom:0;">
        <div class="card-block-head">
          <h3>📋 详细信息 / 制作人员</h3>
          ${
            infoboxItems.length > 8
              ? `<button class="link-toggle-btn" style="padding:0;" onclick="state.detail.infoboxExpanded=!state.detail.infoboxExpanded; renderDetailSheet();">${state.detail.infoboxExpanded ? "收起 ▴" : `展开全部 (${infoboxItems.length}) ▾`}</button>`
              : ""
          }
        </div>
        <div class="infobox-list">
          ${visibleInfo
            .map(
              (row) => `
                <div class="infobox-row">
                  <span class="infobox-key">${esc(row.key)}</span>
                  <span class="infobox-val">${esc(row.val)}</span>
                </div>
              `
            )
            .join("")}
        </div>
        ${
          infoboxItems.length > 8 && !state.detail.infoboxExpanded
            ? `<button class="link-toggle-btn" style="margin-top:6px;" onclick="state.detail.infoboxExpanded=true; renderDetailSheet();">查看完整制作人员名单（还有 ${infoboxItems.length - 8} 项）▾</button>`
            : ""
        }
      </div>
    `
    : "";

  const isDiscussMode = state.detail.epTapMode === "discuss";
  const epsHtml = activeEpList
    .map((entry) => {
      const ep = entry.episode || {};
      const st = entry.type || 0;
      const cls = st === 0 && epAiringState(ep) === "aired" ? "aired-unwatched" : "";
      const isSp = (ep.type || 0) !== 0;
      const lbl = isSp ? `${epTypeTag(ep.type)}${ep.sort ?? ""}` : padSort(ep.sort);
      const clickJs = isDiscussMode
        ? `openReaderSheet('episode', ${ep.id}, '单集吐槽 ${escJs(lbl)}')`
        : `detailToggleEp(${ep.id}, ${st === 2 ? 0 : 2})`;
      return `<button class="ep-cell status-${st} ${cls}" ${isSp ? 'style="min-width:46px;padding:0 6px;font-size:11.5px;"' : ""} onclick="${clickJs}">${esc(lbl)}</button>`;
    })
    .join("");

  const statusBtns = [1, 3, 2, 4, 5]
    .map((st) => `<button class="chip-tab ${state.detail.form.type === st ? "active" : ""}" onclick="state.detail.form.type=${st}; renderDetailSheet();">${STATUS_LABELS[st]}</button>`)
    .join("");

  const starBtns = Array.from({ length: 10 }, (_, i) => i + 1)
    .map((n) => `<button class="star-btn ${state.detail.form.rate >= n ? "lit" : ""}" onclick="state.detail.form.rate=(state.detail.form.rate===${n}?0:${n}); renderDetailSheet();">★</button>`)
    .join("");

  document.getElementById("detail-body").innerHTML = `
    <div class="card-block" style="margin-bottom:0;">
      <div class="poster-card" style="border:none;padding:0;background:transparent;">
        ${cover ? `<img class="poster-cover" src="${esc(cover)}" referrerpolicy="no-referrer" alt="" />` : ""}
        <div class="poster-body">
          <div class="poster-title">${esc(title)}</div>
          ${s.name && s.name !== title ? `<div class="muted">${esc(s.name)}</div>` : ""}
          <div class="btn-row" style="margin-top:4px;">
            <span class="badge-pill soft">${SUBJECT_TYPE_LABELS[s.type] || "条目"}</span>
            ${rating.score ? `<span class="badge-pill">★ ${Number(rating.score).toFixed(1)}</span>` : ""}
            ${rating.rank ? `<span class="badge-pill">#${rating.rank}</span>` : ""}
            ${rating.total ? `<span class="muted">${rating.total} 人评分</span>` : ""}
          </div>
          ${
            rStats
              ? `<div class="rating-meta-row">
                  <span>标准差 ${rStats.sd.toFixed(3)}</span>
                  <span class="badge-pill ok">${rStats.label}</span>
                  <button class="link-toggle-btn" style="padding:0;" onclick="state.detail.ratingExpanded=!state.detail.ratingExpanded; renderDetailSheet();">${state.detail.ratingExpanded ? "收起分布 ▴" : "评分分布 ▾"}</button>
                </div>`
              : ""
          }
        </div>
      </div>
      ${ratingDistHtml}
      <div class="summary-text">${esc(displaySummary)}</div>
      ${
        isLongSummary
          ? `<button class="link-toggle-btn" onclick="state.detail.summaryExpanded=!state.detail.summaryExpanded; renderDetailSheet();">${state.detail.summaryExpanded ? "收起简介 ▴" : "展开完整简介 ▾"}</button>`
          : ""
      }
    </div>

    <div class="card-block" style="margin-bottom:0;">
      <div class="card-block-head">
        <h3>📺 点格子${mainEps.length ? `（已更新 ${airedCnt} / ${mainEps.length} 话）` : ""}</h3>
        ${
          b._error || b.episodes_error
            ? `<button class="tl-meta-action" style="font-size:12px;" onclick="openDetailSheet(${sid}, false)">重试加载 ↻</button>`
            : `<div class="seg-control">
                <button class="seg-btn ${!isDiscussMode ? "active" : ""}" style="padding:3px 8px;font-size:11.5px;" onclick="state.detail.epTapMode='watch'; renderDetailSheet();">点格子</button>
                <button class="seg-btn ${isDiscussMode ? "active" : ""}" style="padding:3px 8px;font-size:11.5px;" onclick="state.detail.epTapMode='discuss'; renderDetailSheet();">💬 吐槽</button>
              </div>`
        }
      </div>
      ${
        spEps.length
          ? `<div class="chip-scroll-row compact" style="margin-bottom:8px;">
              <button class="chip-tab ${state.detail.epSection !== "sp" ? "active" : ""}" onclick="state.detail.epSection='main'; renderDetailSheet();">正片 (${mainEps.length})</button>
              <button class="chip-tab ${state.detail.epSection === "sp" ? "active" : ""}" onclick="state.detail.epSection='sp'; renderDetailSheet();">SP / 特别篇 (${spEps.length})</button>
            </div>`
          : ""
      }
      ${
        activeEpList.length
          ? `<div class="ep-grid">${epsHtml}</div>`
          : `<div class="muted">${
              b._loading
                ? "正在加载分集..."
                : b._error || b.episodes_error
                ? `分集加载超时，请点右上角「重试加载 ↻」`
                : "暂无分集数据"
            }</div>`
      }
    </div>

    <div class="card-block" style="margin-bottom:0;">
      <div class="card-block-head"><h3>✍️ 我的状态与评价</h3></div>
      <div class="chip-scroll-row" style="margin-bottom:8px;">${statusBtns}</div>
      <div class="star-row">${starBtns} <span class="muted">${RATING_LABELS[state.detail.form.rate]}</span></div>
      <input class="field-input" value="${esc(state.detail.form.tags)}" placeholder="标签（空格分隔）" oninput="state.detail.form.tags=this.value" />
      <textarea class="field-input" rows="3" maxlength="380" placeholder="写下短评吐槽..." oninput="state.detail.form.comment=this.value">${esc(state.detail.form.comment)}</textarea>
      <div class="btn-row" style="justify-content:space-between;">
        <label class="muted"><input type="checkbox" ${state.detail.form.private ? "checked" : ""} onchange="state.detail.form.private=this.checked" /> 仅自己可见</label>
        <button class="btn-primary" onclick="submitDetailReview()">保存评价</button>
      </div>
    </div>

    ${tagsSectionHtml}

    <div class="card-block" id="detail-characters-card" style="margin-bottom:0;">
      <div class="card-block-head">
        <h3>👥 角色介绍</h3>
        <button class="link-toggle-btn" style="padding:0;" onclick="openWeb('/subject/${sid}/characters', '全部角色')">更多角色 ↗</button>
      </div>
      <div id="detail-characters-wrap"><div class="muted">正在加载角色介绍...</div></div>
    </div>

    <div class="card-block" id="detail-relations-card" style="margin-bottom:0;">
      <div class="card-block-head">
        <h3>🔗 关联条目</h3>
        <button class="link-toggle-btn" style="padding:0;" onclick="openWeb('/subject/${sid}/relations', '关联条目')">更多关联 ↗</button>
      </div>
      <div id="detail-relations-wrap"><div class="muted">正在加载关联条目...</div></div>
    </div>

    ${infoboxSectionHtml}

    <div class="card-block" style="margin-bottom:0;">
      <div class="card-block-head">
        <h3>💬 社区讨论</h3>
        <div class="seg-control" id="detail-comm-seg">
          <button class="seg-btn ${state.detail.communityTab === "comments" ? "active" : ""}" data-ctab="comments" onclick="loadDetailCommunity('comments')">短评</button>
          <button class="seg-btn ${state.detail.communityTab === "reviews" ? "active" : ""}" data-ctab="reviews" onclick="loadDetailCommunity('reviews')">长评</button>
          <button class="seg-btn ${state.detail.communityTab === "topics" ? "active" : ""}" data-ctab="topics" onclick="loadDetailCommunity('topics')">讨论</button>
        </div>
      </div>
      <div id="detail-community-list" class="timeline-list">
        <div class="muted">正在加载社区内容...</div>
      </div>
    </div>
  `;
  renderDetailExtras();
  if (state.detail.communityData) {
    renderDetailCommunity();
  }
}

async function detailToggleEp(epId, nextStatus) {
  if (!state.settings.has_token) { toast("请先配置 Access Token", "error"); return; }
  const sid = state.detail.subjectId;
  haptic(nextStatus === 2 ? "confirm" : "tick");
  if (!state.detail.bundle.collection) {
    await nativeCall("save_collection_review", sid, 3, 0, "", [], false);
    state.detail.bundle.collection = { type: 3 };
  }
  const res = await nativeCall("set_episode_status", epId, nextStatus, sid);
  if (!res.ok) { toast(res.error || "更新失败", "error"); return; }
  const eps = (state.detail.bundle.episodes && state.detail.bundle.episodes.data) || [];
  const target = eps.find((e) => e.episode && e.episode.id === epId);
  if (target) target.type = nextStatus;

  // Sync updated episode state back to collections list & airing cache immediately
  const mainEps = eps.filter((x) => ((x.episode || {}).type || 0) === 0);
  const doneCount = mainEps.filter((x) => (x.type || 0) === 2).length;
  const col = state.collections.items.find((x) => (x.subject_id || (x.subject && x.subject.id)) === sid);
  if (col) col.ep_status = doneCount;

  const air = state.collections.airingById[sid];
  if (air && Array.isArray(air.episodes)) {
    const aep = air.episodes.find((e) => e.id === epId);
    if (aep) aep.status = nextStatus;
    air.watched_aired = air.episodes.filter((e) => e.status === 2 && epAiringState(e) === "aired").length;
    air.unwatched_aired = Math.max(0, (air.aired_count || 0) - air.watched_aired);
    cacheSave("bgm_airing_v1", state.collections.airingById);
  }
  if (state.collections.items.length) renderCollections();

  renderDetailSheet();
  renderDetailCommunity();
  toast(nextStatus === 2 ? "已标记看过 🌸" : "已撤销", "success");
}

async function submitDetailReview() {
  if (!state.settings.has_token) { toast("请先配置 Access Token", "error"); return; }
  const f = state.detail.form;
  const tags = f.tags.split(/[\s,，]+/).map((x) => x.trim()).filter(Boolean);
  const res = await nativeCall("save_collection_review", state.detail.subjectId, f.type, f.rate, f.comment, tags, f.private);
  if (!res.ok) { toast(res.error || "保存失败", "error"); return; }
  toast("评价已同步到 Bangumi 🌸", "success");
  loadCollections(true);
  setTimeout(checkUnreadNotifications, 1200);
}

async function loadDetailCommunity(tab) {
  state.detail.communityTab = tab;
  document.querySelectorAll("#detail-comm-seg .seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.ctab === tab);
  });
  const list = document.getElementById("detail-community-list");
  if (list) list.innerHTML = `<div class="muted">加载中...</div>`;
  const sid = state.detail.subjectId;
  const res = await nativeCall("get_subject_community", sid, tab, 0);
  if (!state.detail.open || state.detail.subjectId !== sid || state.detail.communityTab !== tab) return;
  if (!res.ok) {
    if (list) list.innerHTML = `<div class="muted">加载失败：${esc(res.error)}</div>`;
    return;
  }
  state.detail.communityData = res.data;
  renderDetailCommunity();
}

function renderDetailCommunity() {
  const list = document.getElementById("detail-community-list");
  if (!list || !state.detail.communityData) return;
  const rows = state.detail.communityData.data || [];
  if (!rows.length) { list.innerHTML = `<div class="muted">暂无内容</div>`; return; }

  if (state.detail.communityTab === "comments") {
    list.innerHTML = rows
      .map((c) => {
        const u = c.user || {};
        const uname = String(u.username || u.id || "").trim();
        const nick = u.nickname || u.username || "用户";
        const av = safeImg((u.avatar && (u.avatar.small || u.avatar.medium)) || "");
        const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(nick)}', '${escJs(av)}')"` : "";
        return `
          <div class="tl-reply">
            <div class="comm-head">
              ${av ? `<img class="comm-avatar ${uname ? "user-tap" : ""}" src="${esc(av)}" referrerpolicy="no-referrer" alt="" loading="lazy" ${uTap} />` : `<div class="comm-avatar ${uname ? "user-tap" : ""}" ${uTap}></div>`}
              <strong class="tl-user-link ${uname ? "user-tap" : ""}" ${uTap}>${esc(nick)}</strong>
              ${c.rate ? `<span class="badge-pill soft">★ ${c.rate}</span>` : ""}
              <span class="muted" style="margin-left:auto;">${formatTime(c.updatedAt)}</span>
            </div>
            <div style="margin-top:3px;">${esc(c.comment || "")}</div>
            ${buildReactionsHtml(c.reactions || [], "comment", c.id, `/subject/${state.detail.subjectId}/comments`)}
          </div>
        `;
      })
      .join("");
  } else if (state.detail.communityTab === "reviews") {
    list.innerHTML = rows
      .map((r) => {
        const u = r.user || {};
        const uname = String(u.username || u.id || "").trim();
        const nick = u.nickname || u.username || "";
        const e = r.entry || {};
        const av = safeImg((u.avatar && (u.avatar.small || u.avatar.medium)) || "");
        const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(nick)}', '${escJs(av)}')"` : "";
        return `
          <div class="tl-reply">
            <div class="comm-head">
              ${av ? `<img class="comm-avatar ${uname ? "user-tap" : ""}" src="${esc(av)}" referrerpolicy="no-referrer" alt="" loading="lazy" ${uTap} />` : `<div class="comm-avatar ${uname ? "user-tap" : ""}" ${uTap}></div>`}
              <strong style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(e.title || "长评")}</strong>
              <span class="tl-user-link ${uname ? "user-tap" : ""}" style="font-size:12px;" ${uTap}>${esc(nick)}</span>
            </div>
            <div class="muted" style="margin:3px 0 6px;">${esc((e.summary || "").slice(0, 120))}</div>
            <button class="btn-soft btn-xs" onclick="openReaderSheet('blog', ${e.id}, '${escJs(e.title || "长评")}')">💬 阅读全文并评论 (${e.replies || 0})</button>
          </div>
        `;
      })
      .join("");
  } else {
    list.innerHTML = rows
      .map((t) => {
        const u = t.creator || {};
        const uname = String(u.username || u.id || "").trim();
        const nick = u.nickname || u.username || "";
        const av = safeImg((u.avatar && (u.avatar.small || u.avatar.medium)) || "");
        const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(nick)}', '${escJs(av)}')"` : "";
        return `
          <div class="tl-reply">
            <div class="comm-head">
              ${av ? `<img class="comm-avatar ${uname ? "user-tap" : ""}" src="${esc(av)}" referrerpolicy="no-referrer" alt="" loading="lazy" ${uTap} />` : `<div class="comm-avatar ${uname ? "user-tap" : ""}" ${uTap}></div>`}
              <strong style="flex:1;min-width:0;">${esc(t.title || "讨论")}</strong>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;">
              <span class="muted"><span class="tl-user-link ${uname ? "user-tap" : ""}" ${uTap}>${esc(nick)}</span> · ${formatTime(t.updatedAt || t.createdAt)}</span>
              <button class="btn-soft btn-xs" onclick="openReaderSheet('subject_topic', ${t.id}, '${escJs(t.title || "讨论")}')">💬 进入回复 (${t.replyCount || 0})</button>
            </div>
          </div>
        `;
      })
      .join("");
  }
}

/* ---- Native User Profile Sheet ---- */
async function openUserSheet(username, nickname = "", avatar = "") {
  const uname = String(username || "").trim();
  if (!uname) return;

  const seq = ++state.userSheet.seq;
  state.userSheet.open = true;
  state.userSheet.paused = false;
  state.userSheet.username = uname;
  state.userSheet.nickname = nickname || uname;
  state.userSheet.avatar = safeImg(avatar || "");
  state.userSheet.profile = null;
  state.userSheet.tab = "timeline";
  state.userSheet.colStatus = 3;
  state.userSheet.timeline = [];
  state.userSheet.lastTlId = null;
  state.userSheet.hasMoreTl = false;
  state.userSheet.collections = [];
  state.userSheet.colOffset = 0;
  state.userSheet.colTotal = 0;
  state.userSheet.loading = true;

  haptic("tap");
  document.getElementById("user-sheet-title").textContent = state.userSheet.nickname;
  showAnimatedOverlay("user-backdrop", "user-sheet");
  const scrollEl = document.getElementById("user-sheet-body");
  if (scrollEl) scrollEl.scrollTop = 0;
  renderUserSheet();

  // Fire profile + initial timeline in parallel
  const [profRes, tlRes] = await Promise.all([
    nativeCall("get_user_profile", uname),
    nativeCall("get_user_timeline", uname, null, 20),
  ]);
  if (!state.userSheet.open || state.userSheet.seq !== seq) return;

  if (profRes.ok && profRes.data) {
    state.userSheet.profile = profRes.data;
    state.userSheet.nickname = profRes.data.nickname || state.userSheet.nickname;
    const avObj = profRes.data.avatar || {};
    state.userSheet.avatar = safeImg(avObj.large || avObj.medium || avObj.small || state.userSheet.avatar);
    document.getElementById("user-sheet-title").textContent = state.userSheet.nickname;
  }
  if (tlRes.ok && Array.isArray(tlRes.data)) {
    state.userSheet.timeline = tlRes.data;
    if (tlRes.data.length) state.userSheet.lastTlId = tlRes.data[tlRes.data.length - 1].id;
    state.userSheet.hasMoreTl = tlRes.data.length >= 10;
  }
  state.userSheet.loading = false;
  renderUserSheet();
}

function closeUserSheet() {
  state.userSheet.open = false;
  state.userSheet.paused = false;
  hideAnimatedOverlay("user-backdrop", "user-sheet");
}

async function switchUserSheetTab(tab, colStatus = null) {
  haptic("tick");
  state.userSheet.tab = tab;
  if (colStatus !== null) state.userSheet.colStatus = colStatus;
  if (tab === "timeline") {
    if (!state.userSheet.timeline.length) await loadUserSheetMore(true);
    else renderUserSheet();
  } else {
    await loadUserSheetCollections(true);
  }
}

async function loadUserSheetMore(reset = false) {
  const uname = state.userSheet.username;
  const seq = state.userSheet.seq;
  if (state.userSheet.loading) return;
  state.userSheet.loading = true;
  if (reset) {
    state.userSheet.timeline = [];
    state.userSheet.lastTlId = null;
  }
  renderUserSheet();
  try {
    const res = await nativeCall("get_user_timeline", uname, state.userSheet.lastTlId, 20);
    if (!state.userSheet.open || state.userSheet.seq !== seq) return;
    if (res.ok && Array.isArray(res.data)) {
      state.userSheet.timeline = reset ? res.data : state.userSheet.timeline.concat(res.data);
      if (res.data.length) state.userSheet.lastTlId = res.data[res.data.length - 1].id;
      state.userSheet.hasMoreTl = res.data.length >= 10;
    } else {
      toast(res.error || "加载动态失败", "error");
    }
  } finally {
    if (state.userSheet.seq === seq) {
      state.userSheet.loading = false;
      renderUserSheet();
    }
  }
}

async function loadUserSheetCollections(reset = true) {
  const uname = state.userSheet.username;
  const seq = state.userSheet.seq;
  if (state.userSheet.loading && !reset) return;
  state.userSheet.loading = true;
  if (reset) {
    state.userSheet.collections = [];
    state.userSheet.colOffset = 0;
    state.userSheet.colTotal = 0;
  }
  renderUserSheet();
  try {
    const res = await nativeCall("get_user_collections", uname, null, state.userSheet.colStatus, 20, state.userSheet.colOffset);
    if (!state.userSheet.open || state.userSheet.seq !== seq) return;
    if (res.ok && res.data) {
      const rows = res.data.data || [];
      state.userSheet.colTotal = res.data.total || rows.length;
      state.userSheet.collections = reset ? rows : state.userSheet.collections.concat(rows);
      state.userSheet.colOffset = state.userSheet.collections.length;
    } else {
      toast(res.error || "加载用户收藏失败", "error");
    }
  } finally {
    if (state.userSheet.seq === seq) {
      state.userSheet.loading = false;
      renderUserSheet();
    }
  }
}

function renderUserSheet() {
  const u = state.userSheet;
  const body = document.getElementById("user-sheet-body");
  if (!body) return;
  const prof = u.profile || {};
  const sign = (prof.sign || "").trim();

  let contentHtml = "";
  if (u.tab === "timeline") {
    if (u.loading && !u.timeline.length) {
      contentHtml = `<div class="empty-box">正在加载 Ta 的动态...</div>`;
    } else if (!u.timeline.length) {
      contentHtml = `<div class="empty-box">暂无公开动态</div>`;
    } else {
      contentHtml = `
        <div class="timeline-list">
          ${u.timeline
            .map((it) => {
              const firstSub = (it.subjects || [])[0] || null;
              const headSub = firstSub
                ? ` <span class="tl-user-link" onclick="openDetailSheet(${firstSub.id})">${esc(firstSub.name_orig || firstSub.name)}</span>`
                : "";
              const commentHtml =
                it.text || it.rate
                  ? `<div class="tl-comment-bubble">${renderFiveStars(it.rate)}${esc(it.text || `${it.rate} 分`)}</div>`
                  : "";
              const subs = (it.subjects || [])
                .map(
                  (s) => `
                    <div class="tl-subject-card" onclick="openDetailSheet(${s.id})">
                      ${s.cover ? `<img src="${esc(safeImg(s.cover))}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : ""}
                      <div class="tl-subject-meta">
                        <div style="font-weight:700;font-size:13.5px;">${esc(s.name)}</div>
                        ${s.info ? `<div class="tl-subject-info">${esc(s.info)}</div>` : ""}
                      </div>
                    </div>
                  `
                )
                .join("");
              const blog = it.blog
                ? `<div class="tl-subject-card" onclick="openReaderSheet('blog', ${it.blog.id}, '${escJs(it.blog.title || "日志")}')"><div class="tl-subject-meta"><strong>📝 ${esc(it.blog.title)}</strong><div class="tl-subject-info">${esc((it.blog.summary || "").slice(0, 100))}</div></div></div>`
                : "";
              return `
                <article class="tl-card">
                  <div class="tl-body-col">
                    <div class="tl-head-line">
                      <span class="tl-user-link">${esc(u.nickname)}</span>
                      <span> ${esc(it.action_text)}</span>${headSub}
                    </div>
                    ${commentHtml}
                    ${subs}
                    ${blog}
                    <div class="tl-meta-bar">
                      <span>${formatTime(it.created_at)}${it.source ? ` · ${esc(it.source)}` : ""}</span>
                      <button class="tl-meta-action" style="margin-left:auto;" onclick="openWeb('${escJs(it.reply_url)}', '查看动态')">网页查看 ↗</button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
        ${u.hasMoreTl ? `<div class="more-wrap"><button class="btn-outline" ${u.loading ? "disabled" : ""} onclick="loadUserSheetMore(false)">${u.loading ? "加载中..." : "加载更早动态"}</button></div>` : ""}
      `;
    }
  } else {
    const colStatuses = [3, 2, 1, 4, 5];
    const filterBar = `
      <div class="chip-scroll-row compact" style="margin-bottom:8px;">
        ${colStatuses
          .map(
            (st) =>
              `<button class="chip-tab ${u.colStatus === st ? "active" : ""}" onclick="switchUserSheetTab('collections', ${st})">${STATUS_LABELS[st]}</button>`
          )
          .join("")}
        ${u.colTotal ? `<span class="muted" style="margin-left:auto;align-self:center;">共 ${u.colTotal} 部</span>` : ""}
      </div>
    `;
    if (u.loading && !u.collections.length) {
      contentHtml = `${filterBar}<div class="empty-box">正在加载 Ta 的收藏...</div>`;
    } else if (!u.collections.length) {
      contentHtml = `${filterBar}<div class="empty-box">该分类下暂无公开收藏</div>`;
    } else {
      contentHtml = `
        ${filterBar}
        <div class="timeline-list">
          ${u.collections
            .map((c) => {
              const s = c.subject || {};
              const sid = c.subject_id || s.id;
              const name = s.name_cn || s.name || `#${sid}`;
              const cover = safeImg((s.images && (s.images.common || s.images.medium || s.images.small)) || "");
              return `
                <article class="user-col-card" onclick="openDetailSheet(${sid})">
                  ${cover ? `<img class="user-col-cover" src="${esc(cover)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="user-col-cover"></div>`}
                  <div class="user-col-body">
                    <div class="poster-title">${esc(name)}</div>
                    <div class="btn-row" style="gap:5px;">
                      <span class="badge-pill soft">${SUBJECT_TYPE_LABELS[s.type] || "条目"}</span>
                      ${c.rate ? `<span class="badge-pill">★ ${c.rate}</span>` : ""}
                      ${c.ep_status ? `<span class="muted">进度 ${c.ep_status} 话</span>` : ""}
                    </div>
                    ${c.comment ? `<div class="muted" style="color:var(--text-secondary);margin-top:2px;">${esc(c.comment.slice(0, 90))}</div>` : ""}
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
        ${u.collections.length < u.colTotal ? `<div class="more-wrap"><button class="btn-outline" ${u.loading ? "disabled" : ""} onclick="loadUserSheetCollections(false)">${u.loading ? "加载中..." : "加载更多"}</button></div>` : ""}
      `;
    }
  }

  body.innerHTML = `
    <div class="user-hero">
      ${u.avatar ? `<img class="user-hero-avatar" src="${esc(u.avatar)}" referrerpolicy="no-referrer" alt="" />` : `<div class="user-hero-avatar" style="display:flex;align-items:center;justify-content:center;font-size:24px;">🌸</div>`}
      <div class="user-hero-meta">
        <div class="user-hero-name">${esc(u.nickname)}</div>
        <div class="user-hero-handle">@${esc(u.username)}${prof.id ? ` · UID ${prof.id}` : ""}</div>
        ${sign ? `<div class="user-hero-sign">${esc(sign)}</div>` : ""}
      </div>
    </div>

    <div class="subbar-row" style="margin-bottom:0;">
      <div class="seg-control">
        <button class="seg-btn ${u.tab === "timeline" ? "active" : ""}" onclick="switchUserSheetTab('timeline')">动态</button>
        <button class="seg-btn ${u.tab === "collections" ? "active" : ""}" onclick="switchUserSheetTab('collections', ${u.colStatus})">收藏</button>
      </div>
      <button class="btn-soft btn-xs" onclick="openWeb('/user/${escJs(u.username)}', '${escJs(u.nickname)} 的主页')">🌐 网页主页 ↗</button>
    </div>

    ${contentHtml}
  `;
}

/* ---- Settings & Helpers ---- */
function renderSettings() {
  const s = state.settings;
  const u = s.cached_user || {};
  const avEl = document.getElementById("profile-avatar");
  if (s.has_token && (u.nickname || u.username)) {
    const url = safeImg((u.avatar && (u.avatar.medium || u.avatar.small)) || "");
    if (url) avEl.outerHTML = `<img class="profile-avatar" id="profile-avatar" src="${esc(url)}" referrerpolicy="no-referrer" alt="" />`;
    document.getElementById("profile-name").textContent = u.nickname || u.username;
    document.getElementById("profile-sub").textContent = `@${u.username || u.id}`;
    document.getElementById("token-status-badge").textContent = "已连接";
    document.getElementById("token-status-badge").className = "badge-pill ok";
  } else {
    avEl.outerHTML = `<div class="profile-avatar placeholder" id="profile-avatar">🌸</div>`;
    document.getElementById("profile-name").textContent = "未连接 Bangumi 账号";
    document.getElementById("profile-sub").textContent = "配置 Access Token 同步追番与动态";
    document.getElementById("token-status-badge").textContent = "未连接";
    document.getElementById("token-status-badge").className = "badge-pill";
  }
  document.getElementById("token-hint").textContent = s.has_token
    ? `当前已保存：${s.token_masked}`
    : "尚未保存 Token，点「打开申请页」即可生成";
  document.getElementById("select-domain").value = s.domain || "bgm.tv";
  document.getElementById("select-theme").value = s.theme || "light";
  document.getElementById("select-layout").value = s.default_collection_layout || "board";
  renderWebLoginBadge();
  renderMyStats();
}

function renderMyStats() {
  const card = document.getElementById("my-stats-card");
  const body = document.getElementById("my-stats-body");
  const sub = document.getElementById("my-stats-sub");
  if (!card || !body) return;
  const items = state.collections.items || [];
  if (!state.settings.has_token || !items.length) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const rated = items.filter((x) => Number(x.rate || 0) > 0);
  const avg = rated.length ? (rated.reduce((acc, x) => acc + Number(x.rate), 0) / rated.length).toFixed(1) : "—";
  const totalEps = items.reduce((acc, x) => acc + Number(x.ep_status || 0), 0);
  const myTags = getMyFrequentTags().slice(0, 8);
  if (sub) sub.textContent = `${STATUS_LABELS[state.collections.status] || "当前"} · 共 ${state.collections.total || items.length} 部`;

  const dist = Array.from({ length: 10 }, (_, i) => ({ score: 10 - i, count: 0 }));
  rated.forEach((x) => {
    const idx = 10 - Math.min(10, Math.max(1, Number(x.rate)));
    if (dist[idx]) dist[idx].count++;
  });
  const maxC = Math.max(1, ...dist.map((d) => d.count));

  body.innerHTML = `
    <div class="stats-grid">
      <div class="stat-tile"><div class="stat-num">${state.collections.total || items.length}</div><div class="stat-lbl">${STATUS_LABELS[state.collections.status] || "作品"}</div></div>
      <div class="stat-tile"><div class="stat-num">${totalEps}</div><div class="stat-lbl">已看话数</div></div>
      <div class="stat-tile"><div class="stat-num">${rated.length}</div><div class="stat-lbl">已评分</div></div>
      <div class="stat-tile"><div class="stat-num">${avg}</div><div class="stat-lbl">平均打分</div></div>
    </div>
    ${
      rated.length
        ? `<div class="rating-dist" style="margin-top:4px;padding-top:8px;">
            ${dist
              .filter((d) => d.count > 0)
              .map(
                (d) => `<div class="rdist-row"><span class="rdist-label">${d.score}分</span><div class="rdist-track"><div class="rdist-fill" style="width:${Math.round((d.count / maxC) * 100)}%"></div></div><span class="rdist-cnt">${d.count}部</span></div>`
              )
              .join("")}
          </div>`
        : ""
    }
    ${
      myTags.length
        ? `<div style="margin-top:10px;"><div class="muted" style="margin-bottom:5px;">我的常用标签（轻触按标签逛榜）</div><div class="subject-tag-cloud">${myTags.map((t) => `<button class="subject-tag-pill" onclick="searchByTag('${escJs(t)}')">${esc(t)}</button>`).join("")}</div></div>`
        : ""
    }
  `;
}

/* ---- Native Notifications Center ---- */
const NOTIFY_TYPE_INFO = {
  1: { label: "在小组话题中回复了你", kind: "group_topic" },
  2: { label: "在小组话题中提到了你", kind: "group_topic" },
  3: { label: "在条目讨论中回复了你", kind: "subject_topic" },
  4: { label: "在单集吐槽中回复了你", kind: "episode" },
  5: { label: "在单集吐槽中提到了你", kind: "episode" },
  7: { label: "在日志中回复了你", kind: "blog" },
  8: { label: "在日志中提到了你", kind: "blog" },
  12: { label: "在小组话题回复了你", kind: "group_topic" },
  13: { label: "在小组话题中 @ 了你", kind: "group_topic" },
  14: { label: "在条目讨论回复了你", kind: "subject_topic" },
  15: { label: "在条目讨论中 @ 了你", kind: "subject_topic" },
  17: { label: "回复了你的单集吐槽", kind: "episode" },
  18: { label: "在单集吐槽中 @ 了你", kind: "episode" },
  19: { label: "回复了你的日志", kind: "blog" },
  20: { label: "在日志评论中 @ 了你", kind: "blog" },
  21: { label: "请求加你为好友", kind: "user" },
  22: { label: "通过了你的好友请求", kind: "user" },
  23: { label: "回复了你的时间线吐槽", kind: "timeline" },
  24: { label: "在时间线中 @ 了你", kind: "timeline" },
};

function updateNotifyDot() {
  const dot = document.getElementById("notify-dot");
  if (dot) dot.hidden = !(state.notify.unreadCount > 0);
}

async function checkUnreadNotifications() {
  if (!state.settings.has_token && !state.settings.next_logged_in) return;
  try {
    const res = await nativeCall("get_notifications", 25, false);
    if (res.ok && res.data) {
      const items = res.data.data || [];
      state.notify.items = items;
      state.notify.unreadCount = items.filter((x) => x.unread).length;
      updateNotifyDot();
    }
  } catch {}
}

async function openNotifySheet() {
  haptic("tap");
  state.notify.open = true;
  showAnimatedOverlay("notify-backdrop", "notify-sheet");
  const body = document.getElementById("notify-body");
  if (!state.settings.has_token && !state.settings.next_logged_in) {
    body.innerHTML = `<div class="empty-box"><p>查看站内通知需要先配置 Access Token 或登录内置浏览器。</p><button class="btn-primary" onclick="closeNotifySheet(); switchTab('settings');">去设置</button></div>`;
    return;
  }
  if (!state.notify.items.length) {
    body.innerHTML = `<div class="empty-box">正在加载站内通知...</div>`;
  } else {
    renderNotifySheet();
  }
  state.notify.loading = true;
  const res = await nativeCall("get_notifications", 30, false);
  state.notify.loading = false;
  if (!state.notify.open) return;
  if (!res.ok) {
    body.innerHTML = `<div class="empty-box"><div style="margin-bottom:8px;">${esc(res.error || "加载通知失败")}</div><button class="btn-soft btn-sm" onclick="openWeb('/notify', '站内通知')">在内置网页查看 ↗</button></div>`;
    return;
  }
  state.notify.items = (res.data && res.data.data) || [];
  state.notify.unreadCount = state.notify.items.filter((x) => x.unread).length;
  updateNotifyDot();
  renderNotifySheet();
}

function closeNotifySheet() {
  state.notify.open = false;
  hideAnimatedOverlay("notify-backdrop", "notify-sheet");
}

function onNotifyItemClick(idx) {
  const n = state.notify.items[idx];
  if (!n) return;
  const meta = NOTIFY_TYPE_INFO[n.type] || { label: "有新互动", kind: "web" };
  if (n.unread) {
    n.unread = false;
    state.notify.unreadCount = Math.max(0, state.notify.unreadCount - 1);
    updateNotifyDot();
    nativeCall("clear_notifications", [n.id]);
    renderNotifySheet();
  }
  if (meta.kind === "episode" && n.mainID) {
    closeNotifySheet();
    openReaderSheet("episode", n.mainID, n.title || "单集吐槽");
  } else if (meta.kind === "blog" && n.mainID) {
    closeNotifySheet();
    openReaderSheet("blog", n.mainID, n.title || "日志");
  } else if (meta.kind === "subject_topic" && n.mainID) {
    closeNotifySheet();
    openReaderSheet("subject_topic", n.mainID, n.title || "条目讨论");
  } else if (meta.kind === "group_topic" && n.mainID) {
    closeNotifySheet();
    openReaderSheet("group_topic", n.mainID, n.title || "小组话题");
  } else if (meta.kind === "user" && n.sender && n.sender.username) {
    const s = n.sender;
    const av = safeImg((s.avatar && (s.avatar.small || s.avatar.medium)) || "");
    openUserSheet(s.username, s.nickname || s.username, av);
  } else {
    openWeb("/notify", "站内通知");
  }
}

async function clearAllNotifications() {
  haptic("confirm");
  const res = await nativeCall("clear_notifications", null);
  if (!res.ok) { toast(res.error || "操作失败", "error"); return; }
  state.notify.items.forEach((x) => { x.unread = false; });
  state.notify.unreadCount = 0;
  updateNotifyDot();
  renderNotifySheet();
  toast("已全部标记为已读 🌸", "success");
}

function renderNotifySheet() {
  const body = document.getElementById("notify-body");
  if (!body) return;
  const items = state.notify.items || [];
  if (!items.length) {
    body.innerHTML = `<div class="empty-box">暂无站内通知 🌸</div>`;
    return;
  }
  body.innerHTML = items
    .map((n, idx) => {
      const s = n.sender || {};
      const uname = String(s.username || s.id || "").trim();
      const nick = s.nickname || s.username || "班友";
      const av = safeImg((s.avatar && (s.avatar.small || s.avatar.medium)) || "");
      const meta = NOTIFY_TYPE_INFO[n.type] || { label: "与你有新互动" };
      const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(nick)}', '${escJs(av)}')"` : "";
      return `
        <article class="notify-card ${n.unread ? "unread" : ""}" onclick="onNotifyItemClick(${idx})">
          ${av ? `<img class="tl-avatar ${uname ? "user-tap" : ""}" src="${esc(av)}" referrerpolicy="no-referrer" alt="" ${uTap} />` : `<div class="tl-avatar ${uname ? "user-tap" : ""}" ${uTap}></div>`}
          <div class="tl-body-col">
            <div class="tl-head-line" style="margin-bottom:3px;">
              <span class="tl-user-link ${uname ? "user-tap" : ""}" ${uTap}>${esc(nick)}</span>
              <span> ${esc(meta.label)}</span>
              ${n.unread ? `<span class="badge-pill alert" style="margin-left:4px;">未读</span>` : ""}
            </div>
            ${n.title ? `<div style="font-weight:600;font-size:13px;color:var(--text-primary);margin-bottom:3px;">${esc(n.title)}</div>` : ""}
            <div class="muted">${formatTime(n.createdAt)}</div>
          </div>
        </article>
      `;
    })
    .join("");
}

/* ---- Pull-to-Refresh ---- */
async function refreshCurrentTab() {
  if (state.activeTab === "collections") {
    await nativeCall("clear_airing_cache");
    state.collections.airingById = {};
    state.collections.airingFailed = {};
    await loadCollections(true);
  } else if (state.activeTab === "calendar") {
    await loadCalendar(true);
  } else if (state.activeTab === "timeline") {
    await loadTimeline(true);
  } else if (state.activeTab === "search") {
    if (state.search.active) await runSearch(true);
    else await loadDiscover(true);
  } else if (state.activeTab === "settings") {
    await refreshWebLoginStatus();
    renderSettings();
  }
}

function bindPullToRefresh() {
  const scroller = document.getElementById("main-scroll");
  const ind = document.getElementById("ptr-indicator");
  if (!scroller || !ind) return;
  let startY = 0;
  let pulling = false;
  let ready = false;
  let busy = false;

  scroller.addEventListener("touchstart", (e) => {
    if (busy || e.touches.length !== 1 || scroller.scrollTop > 2) return;
    startY = e.touches[0].clientY;
    pulling = true;
    ready = false;
  }, { passive: true });

  scroller.addEventListener("touchmove", (e) => {
    if (!pulling || busy) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 6 || scroller.scrollTop > 2) {
      ind.classList.remove("pulling");
      ind.style.height = "";
      ready = false;
      return;
    }
    const h = Math.min(62, Math.round(dy * 0.45));
    ind.classList.add("pulling");
    ind.style.height = `${h}px`;
    const nextReady = h >= 46;
    if (nextReady && !ready) haptic("tick");
    ready = nextReady;
    ind.textContent = ready ? "✨ 松手立即刷新" : "🌸 下拉刷新";
  }, { passive: true });

  const finishPull = async () => {
    if (!pulling) return;
    pulling = false;
    ind.classList.remove("pulling");
    if (ready && !busy) {
      busy = true;
      ind.classList.add("refreshing");
      ind.style.height = "";
      ind.textContent = "↻ 正在刷新...";
      try {
        await refreshCurrentTab();
      } finally {
        ind.classList.remove("refreshing");
        ind.textContent = "🌸 下拉刷新";
        busy = false;
      }
    } else {
      ind.style.height = "";
    }
    ready = false;
  };
  scroller.addEventListener("touchend", finishPull, { passive: true });
  scroller.addEventListener("touchcancel", finishPull, { passive: true });
}

function renderWebLoginBadge() {
  const s = state.settings;
  const badge = document.getElementById("web-login-badge");
  const hint = document.getElementById("web-login-hint");
  const logoutBtn = document.getElementById("btn-clear-web-login");
  if (!badge || !hint) return;
  if (s.next_logged_in) {
    badge.textContent = "✓ 已登录";
    badge.className = "badge-pill ok";
    hint.textContent = "已检测到 Bangumi 持久化登录态，可直接写日志、贴表情与回复好友动态。";
    if (logoutBtn) logoutBtn.hidden = false;
  } else if (s.classic_logged_in) {
    badge.textContent = "主站已登录";
    badge.className = "badge-pill soft";
    hint.textContent = "主站已登录；建议再点「登录 Bangumi」完成新站会话登录，即可直接原生贴表情和回复好友。";
    if (logoutBtn) logoutBtn.hidden = false;
  } else {
    badge.textContent = "未登录";
    badge.className = "badge-pill";
    hint.textContent = "尚未登录内置浏览器。点「登录 Bangumi」登录一次即可长期保持，用于写日志、贴表情与回复好友。";
    if (logoutBtn) logoutBtn.hidden = true;
  }
}

async function refreshWebLoginStatus() {
  const res = await nativeCall("get_web_login_status");
  if (res.ok && res.data) {
    state.settings.web_logged_in = Boolean(res.data.web_logged_in);
    state.settings.next_logged_in = Boolean(res.data.next_logged_in);
    state.settings.classic_logged_in = Boolean(res.data.classic_logged_in);
    renderWebLoginBadge();
    checkUnreadNotifications();
  }
}
window.refreshWebLoginStatus = refreshWebLoginStatus;

function openWeb(pathOrUrl, title = "Bangumi") {
  nativeCall("open_bangumi_window", pathOrUrl, title);
}

function closeComposeSheet() {
  state.composeOpen = false;
  hideAnimatedOverlay("compose-backdrop", "compose-sheet");
}

/* ---- Native Timeline Say Composer ---- */
function openSaySheet() {
  state.sayOpen = true;
  haptic("tap");
  const ta = document.getElementById("say-textarea");
  const cnt = document.getElementById("say-counter");
  if (ta) {
    ta.value = "";
    if (cnt) cnt.textContent = "0 / 380";
  }
  showAnimatedOverlay("say-backdrop", "say-sheet");
  setTimeout(() => { if (ta) ta.focus(); }, 180);
}

function closeSaySheet() {
  state.sayOpen = false;
  hideAnimatedOverlay("say-backdrop", "say-sheet");
}

async function submitTimelineSay() {
  if (state.saySubmitting) return;
  const ta = document.getElementById("say-textarea");
  const btn = document.getElementById("btn-say-submit");
  const content = ((ta && ta.value) || "").trim();
  if (!content) { toast("请先输入吐槽内容", "info"); return; }

  state.saySubmitting = true;
  if (btn) { btn.disabled = true; btn.textContent = "验证发布中..."; }
  try {
    const res = await nativeCall("create_timeline_say", content);
    if (!res.ok) {
      toast(res.error || "发布失败", "error");
      return;
    }
    if (res.data && res.data.cancelled) {
      toast("已取消发布", "info");
      return;
    }
    closeSaySheet();
    haptic("confirm");
    toast("吐槽已发布到时间线 🌸", "success");
    if (state.activeTab === "timeline" && state.timeline.mode !== "rakuen") {
      loadTimeline(true);
    }
  } finally {
    state.saySubmitting = false;
    if (btn) { btn.disabled = false; btn.textContent = "发布吐槽"; }
  }
}

/* ---- Native Character / Person (CV/Staff) Full Sheet ---- */
async function openMonoSheet(kind, id, name = "", pushHistory = true) {
  const numId = Number(id);
  if (!numId) return;
  if (pushHistory && state.mono.open && (state.mono.kind !== kind || state.mono.id !== numId)) {
    state.mono.history.push({ kind: state.mono.kind, id: state.mono.id, name: state.mono.name });
  }
  const seq = ++state.mono.seq;
  state.mono.open = true;
  state.mono.kind = kind;
  state.mono.id = numId;
  state.mono.name = name || (kind === "character" ? "角色详情" : "人物 / CV 详情");
  state.mono.data = null;
  state.mono.loading = true;

  haptic("tap");
  document.getElementById("mono-title").textContent = state.mono.name;
  document.getElementById("mono-body").innerHTML = `<div class="empty-box">正在加载${kind === "character" ? "角色" : "人物"}信息...</div>`;
  showAnimatedOverlay("mono-backdrop", "mono-sheet");
  const scrollEl = document.getElementById("mono-body");
  if (scrollEl) scrollEl.scrollTop = 0;

  const method = kind === "character" ? "get_character_bundle" : "get_person_bundle";
  const res = await nativeCall(method, numId);
  if (!state.mono.open || state.mono.seq !== seq) return;
  state.mono.loading = false;
  if (!res.ok) {
    document.getElementById("mono-body").innerHTML = `
      <div class="empty-box">
        <div style="margin-bottom:10px;">加载失败：${esc(res.error || "网络超时")}</div>
        <button class="btn-primary btn-sm" onclick="openMonoSheet('${escJs(kind)}', ${numId}, '${escJs(state.mono.name)}', false)">重试 ↻</button>
      </div>
    `;
    return;
  }
  state.mono.data = res.data;
  renderMonoSheet();
}

function closeMonoSheet() {
  if (state.mono.history.length > 0) {
    const prev = state.mono.history.pop();
    openMonoSheet(prev.kind, prev.id, prev.name, false);
    return;
  }
  state.mono.open = false;
  hideAnimatedOverlay("mono-backdrop", "mono-sheet");
}

function renderMonoSheet() {
  const m = state.mono;
  const body = document.getElementById("mono-body");
  if (!body || !m.data) return;
  const info = m.data.info || {};
  const name = info.name || m.name;
  document.getElementById("mono-title").textContent = name;

  const img = safeImg((info.images && (info.images.large || info.images.medium || info.images.grid || info.images.small)) || "");
  const thumb = safeImg((info.images && (info.images.medium || info.images.grid || info.images.small)) || "");
  const summary = (info.summary || "").trim();
  const careers = Array.isArray(info.career) ? info.career : [];
  const careerMap = { seiyu: "声优", artist: "音乐人", illustrator: "插画", mangaka: "漫画家", producer: "制作/监督", writer: "脚本/作家", actor: "演员" };

  const infoboxItems = (Array.isArray(info.infobox) ? info.infobox : [])
    .map((entry) => ({ key: entry && entry.key, val: formatInfoboxValue(entry && entry.value) }))
    .filter((x) => x.key && x.val);

  const heroHtml = `
    <div class="mono-hero">
      ${thumb ? `<img class="mono-portrait" src="${esc(thumb)}" referrerpolicy="no-referrer" alt="" onclick="openLightbox('${escJs(img || thumb)}')" />` : `<div class="mono-portrait"></div>`}
      <div class="poster-body">
        <div class="poster-title" style="font-size:16px;">${esc(name)}</div>
        <div class="btn-row" style="margin-top:4px;gap:5px;">
          <span class="badge-pill soft">${m.kind === "character" ? "角色" : "现实人物"}</span>
          ${careers.map((c) => `<span class="badge-pill">${esc(careerMap[c] || c)}</span>`).join("")}
          ${info.gender ? `<span class="badge-pill">${info.gender === "male" ? "男" : info.gender === "female" ? "女" : esc(info.gender)}</span>` : ""}
          ${info.birth_mon && info.birth_day ? `<span class="muted">🎂 ${info.birth_mon}月${info.birth_day}日</span>` : ""}
        </div>
        ${summary ? `<div class="summary-text" style="margin-top:6px;">${esc(summary.slice(0, 320))}${summary.length > 320 ? "..." : ""}</div>` : ""}
      </div>
    </div>
  `;

  let linkedStripHtml = "";
  if (m.kind === "character") {
    const persons = Array.isArray(m.data.persons) ? m.data.persons : [];
    // Deduplicate CVs by person id
    const seen = new Set();
    const uniqueCv = persons.filter((p) => {
      if (!p || !p.id || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    if (uniqueCv.length) {
      linkedStripHtml = `
        <div class="card-block" style="margin-bottom:0;">
          <div class="card-block-head"><h3>🎙️ 配音声优 (CV)</h3><span class="muted">${uniqueCv.length} 位</span></div>
          <div class="hscroll-strip">
            ${uniqueCv
              .slice(0, 16)
              .map((p) => {
                const pimg = safeImg((p.images && (p.images.medium || p.images.grid || p.images.small)) || "");
                return `
                  <div class="char-card" onclick="openMonoSheet('person', ${p.id}, '${escJs(p.name || "")}', true)">
                    ${pimg ? `<img class="char-img" src="${esc(pimg)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="char-img"></div>`}
                    <div class="char-name">${esc(p.name || "")}</div>
                    ${p.subject_name_cn || p.subject_name ? `<div class="char-cv">${esc(p.subject_name_cn || p.subject_name)}</div>` : ""}
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `;
    }
  } else {
    const chars = Array.isArray(m.data.characters) ? m.data.characters : [];
    if (chars.length) {
      linkedStripHtml = `
        <div class="card-block" style="margin-bottom:0;">
          <div class="card-block-head"><h3>🎭 代表配音角色</h3><span class="muted">共 ${chars.length} 个</span></div>
          <div class="hscroll-strip">
            ${chars
              .slice(0, 24)
              .map((c) => {
                const cimg = safeImg((c.images && (c.images.medium || c.images.grid || c.images.small)) || "");
                return `
                  <div class="char-card" onclick="openMonoSheet('character', ${c.id}, '${escJs(c.name || "")}', true)">
                    ${cimg ? `<img class="char-img" src="${esc(cimg)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="char-img"></div>`}
                    <div class="char-name">${esc(c.name || "")}</div>
                    ${c.staff ? `<span class="char-role ${c.staff.includes("主角") ? "main" : ""}">${esc(c.staff)}</span>` : ""}
                    ${c.subject_name_cn || c.subject_name ? `<div class="char-cv">${esc(c.subject_name_cn || c.subject_name)}</div>` : ""}
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `;
    }
  }

  const subjects = Array.isArray(m.data.subjects) ? m.data.subjects : [];
  const subjHtml = subjects.length
    ? `
      <div class="card-block" style="margin-bottom:0;">
        <div class="card-block-head"><h3>🎬 ${m.kind === "character" ? "出演作品" : "参与作品"}</h3><span class="muted">共 ${subjects.length} 部</span></div>
        <div class="hscroll-strip">
          ${subjects
            .slice(0, 24)
            .map((s) => {
              const simg = safeImg(s.image || "");
              const sname = s.name_cn || s.name || `#${s.id}`;
              return `
                <div class="rel-card" onclick="openDetailSheet(${s.id}, true)">
                  <div class="rel-type">${esc(s.staff || SUBJECT_TYPE_LABELS[s.type] || "作品")}</div>
                  ${simg ? `<img class="rel-cover" src="${esc(simg)}" referrerpolicy="no-referrer" alt="" loading="lazy" />` : `<div class="rel-cover"></div>`}
                  <div class="rel-name">${esc(sname)}</div>
                </div>
              `;
            })
            .join("")}
        </div>
      </div>
    `
    : "";

  const infoHtml = infoboxItems.length
    ? `
      <div class="card-block" style="margin-bottom:0;">
        <div class="card-block-head"><h3>📋 详细资料</h3></div>
        <div class="infobox-list">
          ${infoboxItems
            .slice(0, 14)
            .map((row) => `<div class="infobox-row"><span class="infobox-key">${esc(row.key)}</span><span class="infobox-val">${esc(row.val)}</span></div>`)
            .join("")}
        </div>
      </div>
    `
    : "";

  body.innerHTML = heroHtml + linkedStripHtml + subjHtml + infoHtml;
}

/* ---- Native Community Reader Full Sheet (Episode / Blog / Subject Topic / Group Topic) ---- */
function readerWebPath(kind, id) {
  if (kind === "episode") return `/ep/${id}`;
  if (kind === "blog") return `/blog/${id}`;
  if (kind === "subject_topic") return `/subject/topic/${id}`;
  if (kind === "group_topic") return `/group/topic/${id}`;
  return "/";
}

async function openReaderSheet(kind, id, title = "") {
  const numId = Number(id);
  if (!numId) return;
  if (state.userSheet.open) {
    state.reader.returnToUser = true;
    state.userSheet.open = false;
    hideAnimatedOverlay("user-backdrop", "user-sheet");
  } else {
    state.reader.returnToUser = false;
  }
  const seq = ++state.reader.seq;
  state.reader.open = true;
  state.reader.kind = kind;
  state.reader.id = numId;
  state.reader.title = title || "讨论详情";
  state.reader.webUrl = readerWebPath(kind, numId);
  state.reader.data = null;
  state.reader.loading = true;
  state.reader.sortMode = "all";
  state.reader.replyTo = null;
  state.reader.sending = false;

  haptic("tap");
  document.getElementById("reader-title").textContent = state.reader.title;
  document.getElementById("reader-body").innerHTML = `<div class="empty-box">正在加载内容...</div>`;
  const composer = document.getElementById("reader-composer");
  if (composer) composer.hidden = false;
  const inp = document.getElementById("reader-reply-input");
  if (inp) inp.value = "";
  updateReaderReplyHint();

  showAnimatedOverlay("reader-backdrop", "reader-sheet");
  const scrollEl = document.getElementById("reader-body");
  if (scrollEl) scrollEl.scrollTop = 0;

  await fetchReaderData(seq);
}

async function fetchReaderData(seq) {
  const { kind, id } = state.reader;
  let res;
  if (kind === "episode") res = await nativeCall("get_episode_bundle", id);
  else if (kind === "blog") res = await nativeCall("get_blog_bundle", id);
  else if (kind === "subject_topic") res = await nativeCall("get_subject_topic", id);
  else if (kind === "group_topic") res = await nativeCall("get_group_topic", id);
  else return;

  if (!state.reader.open || state.reader.seq !== seq) return;
  state.reader.loading = false;
  if (!res.ok) {
    document.getElementById("reader-body").innerHTML = `
      <div class="empty-box">
        <div style="margin-bottom:10px;">加载失败：${esc(res.error || "网络超时")}</div>
        <button class="btn-primary btn-sm" onclick="openReaderSheet('${escJs(kind)}', ${id}, '${escJs(state.reader.title)}')">重试加载 ↻</button>
      </div>
    `;
    return;
  }
  state.reader.data = res.data;
  renderReaderSheet();
}

function closeReaderSheet() {
  state.reader.open = false;
  state.reader.replyTo = null;
  hideAnimatedOverlay("reader-backdrop", "reader-sheet");
  if (state.reader.returnToUser) {
    state.reader.returnToUser = false;
    state.userSheet.open = true;
    showAnimatedOverlay("user-backdrop", "user-sheet");
  }
}

function setReaderReplyTo(commentId, nickname) {
  state.reader.replyTo = { id: Number(commentId), nickname };
  updateReaderReplyHint();
  const inp = document.getElementById("reader-reply-input");
  if (inp) inp.focus();
}

function clearReaderReplyTo() {
  state.reader.replyTo = null;
  updateReaderReplyHint();
}

function updateReaderReplyHint() {
  const hint = document.getElementById("reader-reply-hint");
  if (!hint) return;
  if (state.reader.replyTo) {
    hint.hidden = false;
    hint.innerHTML = `<span>正在回复 @${esc(state.reader.replyTo.nickname)}</span><button class="muted" onclick="clearReaderReplyTo()">取消 @</button>`;
  } else {
    hint.hidden = true;
    hint.innerHTML = "";
  }
}

async function sendReaderReply() {
  if (state.reader.sending) return;
  const inp = document.getElementById("reader-reply-input");
  const btn = document.getElementById("btn-reader-send");
  const content = ((inp && inp.value) || "").trim();
  if (!content) { toast("请先输入回复内容", "info"); return; }

  const replyToId = state.reader.replyTo ? state.reader.replyTo.id : 0;
  state.reader.sending = true;
  if (btn) { btn.disabled = true; btn.textContent = "发送中..."; }
  try {
    const res = await nativeCall("create_reader_reply", state.reader.kind, state.reader.id, content, replyToId);
    if (!res.ok) {
      toast(res.error || "发送失败", "error");
      return;
    }
    if (res.data && res.data.cancelled) {
      toast("已取消发送", "info");
      return;
    }
    if (inp) inp.value = "";
    state.reader.replyTo = null;
    updateReaderReplyHint();
    haptic("confirm");
    toast("回复已发送 🌸", "success");
    await fetchReaderData(state.reader.seq);
  } finally {
    state.reader.sending = false;
    if (btn) { btn.disabled = false; btn.textContent = "发送"; }
  }
}

function buildFloorHtml(item, idx, allowReactionKind = null, webFallback = "") {
  const u = item.user || item.creator || {};
  const uname = String(u.username || u.id || "").trim();
  const nick = u.nickname || u.username || "用户";
  const av = safeImg((u.avatar && (u.avatar.small || u.avatar.medium)) || "");
  const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(nick)}', '${escJs(av)}')"` : "";
  const isDeleted = item.state && Number(item.state) !== 0 && !item.content;
  const bodyHtml = isDeleted
    ? `<div class="muted">（该楼层已被删除或折叠）</div>`
    : `<div class="bb-content">${renderBbcode(item.content || "")}</div>`;

  const reactHtml = allowReactionKind && item.id
    ? buildReactionsHtml(item.reactions || [], allowReactionKind, item.id, webFallback)
    : "";

  const subs = Array.isArray(item.replies) && item.replies.length
    ? `
      <div class="reader-subreplies">
        ${item.replies
          .map((sub, sIdx) => {
            const su = sub.user || sub.creator || {};
            const suname = String(su.username || su.id || "").trim();
            const snick = su.nickname || su.username || "用户";
            const sav = safeImg((su.avatar && (su.avatar.small || su.avatar.medium)) || "");
            const suTap = suname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(suname)}', '${escJs(snick)}', '${escJs(sav)}')"` : "";
            return `
              <div class="reader-subreply">
                <div class="comm-head">
                  ${sav ? `<img class="comm-avatar ${suname ? "user-tap" : ""}" src="${esc(sav)}" referrerpolicy="no-referrer" alt="" loading="lazy" ${suTap} />` : `<div class="comm-avatar ${suname ? "user-tap" : ""}" ${suTap}></div>`}
                  <strong class="tl-user-link ${suname ? "user-tap" : ""}" ${suTap}>${esc(snick)}</strong>
                  <span class="muted">#${idx + 1}-${sIdx + 1} · ${formatTime(sub.createdAt)}</span>
                  <button class="tl-meta-action" style="margin-left:auto;font-size:11.5px;" onclick="setReaderReplyTo(${item.id}, '${escJs(snick)}')">回复</button>
                </div>
                <div class="bb-content" style="font-size:12.5px;">${renderBbcode(sub.content || "")}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `
    : "";

  return `
    <div class="reader-floor">
      <div class="comm-head">
        ${av ? `<img class="comm-avatar ${uname ? "user-tap" : ""}" src="${esc(av)}" referrerpolicy="no-referrer" alt="" loading="lazy" ${uTap} />` : `<div class="comm-avatar ${uname ? "user-tap" : ""}" ${uTap}></div>`}
        <strong class="tl-user-link ${uname ? "user-tap" : ""}" ${uTap}>${esc(nick)}</strong>
        <span class="muted">#${idx + 1} · ${formatTime(item.createdAt)}</span>
        <button class="tl-meta-action" style="margin-left:auto;font-size:11.5px;" onclick="setReaderReplyTo(${item.id}, '${escJs(nick)}')">回复</button>
      </div>
      ${bodyHtml}
      ${reactHtml}
      ${subs}
    </div>
  `;
}

function renderReaderSheet() {
  const r = state.reader;
  const body = document.getElementById("reader-body");
  if (!body || !r.data) return;

  if (r.kind === "episode") {
    const ep = r.data.episode || {};
    const allComms = Array.isArray(r.data.comments) ? r.data.comments : [];
    const epTitle = `ep.${ep.sort ?? ""} ${ep.nameCN || ep.name || ""}`.trim() || r.title;
    document.getElementById("reader-title").textContent = epTitle;

    let displayComms = allComms.slice();
    if (r.sortMode === "hot") {
      displayComms.sort((a, b) => {
        const score = (x) => ((x.reactions || []).reduce((acc, g) => acc + ((g.users && g.users.length) || 0), 0) * 3) + ((x.replies && x.replies.length) || 0);
        return score(b) - score(a);
      });
    } else if (r.sortMode === "latest") {
      displayComms.reverse();
    }

    const headHtml = `
      <div class="reader-article">
        <div class="reader-article-title">${esc(epTitle)}</div>
        <div class="btn-row" style="margin-bottom:6px;">
          ${ep.airdate ? `<span class="badge-pill soft">放送 ${esc(ep.airdate)}</span>` : ""}
          ${ep.duration ? `<span class="badge-pill">时长 ${esc(ep.duration)}</span>` : ""}
          <span class="badge-pill">💬 ${allComms.length} 条讨论</span>
        </div>
        ${ep.name && ep.nameCN && ep.name !== ep.nameCN ? `<div class="muted" style="margin-bottom:6px;">${esc(ep.name)}</div>` : ""}
        ${ep.desc ? `<div class="summary-text" style="margin-top:4px;">${esc(ep.desc)}</div>` : ""}
      </div>
      <div class="subbar-row" style="margin-bottom:0;">
        <span class="muted">单集吐槽楼（点击黑幕可刮开剧透）</span>
        <div class="seg-control">
          <button class="seg-btn ${r.sortMode === "all" ? "active" : ""}" style="padding:3px 9px;font-size:11.5px;" onclick="state.reader.sortMode='all'; renderReaderSheet();">正序</button>
          <button class="seg-btn ${r.sortMode === "hot" ? "active" : ""}" style="padding:3px 9px;font-size:11.5px;" onclick="state.reader.sortMode='hot'; renderReaderSheet();">高赞</button>
          <button class="seg-btn ${r.sortMode === "latest" ? "active" : ""}" style="padding:3px 9px;font-size:11.5px;" onclick="state.reader.sortMode='latest'; renderReaderSheet();">最新</button>
        </div>
      </div>
    `;
    const listHtml = displayComms.length
      ? displayComms.slice(0, 80).map((c, idx) => buildFloorHtml(c, idx, "ep_comment", r.webUrl)).join("")
      : `<div class="empty-box">本话还没有吐槽，来抢沙发吧！</div>`;
    body.innerHTML = headHtml + listHtml;
    return;
  }

  if (r.kind === "blog") {
    const b = r.data.blog || {};
    const comms = Array.isArray(r.data.comments) ? r.data.comments : [];
    const u = b.user || {};
    const uname = String(u.username || u.id || "").trim();
    const nick = u.nickname || u.username || "作者";
    const av = safeImg((u.avatar && (u.avatar.small || u.avatar.medium)) || "");
    const uTap = uname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(uname)}', '${escJs(nick)}', '${escJs(av)}')"` : "";
    document.getElementById("reader-title").textContent = b.title || "日志";

    const tags = Array.isArray(b.tags) ? b.tags.filter(Boolean) : [];
    const articleHtml = `
      <article class="reader-article">
        <h3 class="reader-article-title">${esc(b.title || "无标题日志")}</h3>
        <div class="comm-head" style="margin-bottom:10px;">
          ${av ? `<img class="comm-avatar ${uname ? "user-tap" : ""}" src="${esc(av)}" referrerpolicy="no-referrer" alt="" ${uTap} />` : `<div class="comm-avatar ${uname ? "user-tap" : ""}" ${uTap}></div>`}
          <strong class="tl-user-link ${uname ? "user-tap" : ""}" ${uTap}>${esc(nick)}</strong>
          <span class="muted">${formatTime(b.createdAt)} · ${b.views || 0} 阅读</span>
        </div>
        ${tags.length ? `<div class="btn-row" style="margin-bottom:10px;">${tags.map((t) => `<span class="badge-pill soft">#${esc(t)}</span>`).join("")}</div>` : ""}
        <div class="bb-content">${renderBbcode(b.content || "")}</div>
      </article>
      <div class="muted" style="padding:2px 4px;">全部评论 (${comms.length})</div>
    `;
    const listHtml = comms.length
      ? comms.map((c, idx) => buildFloorHtml(c, idx, null, r.webUrl)).join("")
      : `<div class="empty-box">暂无评论，来写下第一条回复吧</div>`;
    body.innerHTML = articleHtml + listHtml;
    return;
  }

  // subject_topic or group_topic
  const t = r.data || {};
  const allReplies = Array.isArray(t.replies) ? t.replies : [];
  const op = allReplies[0] || null;
  const rest = allReplies.slice(1);
  const cu = (op && (op.creator || op.user)) || t.creator || {};
  const cuname = String(cu.username || cu.id || "").trim();
  const cnick = cu.nickname || cu.username || "楼主";
  const cav = safeImg((cu.avatar && (cu.avatar.small || cu.avatar.medium)) || "");
  const cuTap = cuname ? `onclick="event.stopPropagation(); openUserSheet('${escJs(cuname)}', '${escJs(cnick)}', '${escJs(cav)}')"` : "";
  document.getElementById("reader-title").textContent = t.title || "讨论帖";

  const contextBadge = t.group
    ? `<span class="badge-pill soft">小组 · ${esc(t.group.title || t.group.name || "")}</span>`
    : t.subject
    ? `<button class="badge-pill soft" onclick="closeReaderSheet(); openDetailSheet(${t.subject.id})">条目 · ${esc(t.subject.nameCN || t.subject.name || "")} ↗</button>`
    : "";

  const opHtml = `
    <article class="reader-article">
      <div style="margin-bottom:6px;">${contextBadge}</div>
      <h3 class="reader-article-title">${esc(t.title || "无标题讨论")}</h3>
      <div class="comm-head" style="margin-bottom:10px;">
        ${cav ? `<img class="comm-avatar ${cuname ? "user-tap" : ""}" src="${esc(cav)}" referrerpolicy="no-referrer" alt="" ${cuTap} />` : `<div class="comm-avatar ${cuname ? "user-tap" : ""}" ${cuTap}></div>`}
        <strong class="tl-user-link ${cuname ? "user-tap" : ""}" ${cuTap}>${esc(cnick)}</strong>
        <span class="badge-pill">楼主</span>
        <span class="muted" style="margin-left:auto;">${formatTime(t.createdAt)}</span>
      </div>
      <div class="bb-content">${renderBbcode((op && op.content) || "")}</div>
    </article>
    <div class="muted" style="padding:2px 4px;">全部回复 (${rest.length})</div>
  `;
  const listHtml = rest.length
    ? rest.map((c, idx) => buildFloorHtml(c, idx, null, r.webUrl)).join("")
    : `<div class="empty-box">暂无回复</div>`;
  body.innerHTML = opHtml + listHtml;
}

/* ---- Event Bindings & Boot ---- */
function bindEvents() {
  bindSheetSwipeToClose("compose-sheet", closeComposeSheet);
  bindSheetSwipeToClose("say-sheet", closeSaySheet);
  bindSheetSwipeToClose("ep-sheet", closeEpSheet);
  bindSheetSwipeToClose("edit-sheet", closeQuickEditSheet);
  bindPullToRefresh();

  document.getElementById("btn-notify").addEventListener("click", openNotifySheet);
  document.getElementById("btn-notify-close").addEventListener("click", closeNotifySheet);
  document.getElementById("notify-backdrop").addEventListener("click", closeNotifySheet);
  document.getElementById("btn-notify-clear").addEventListener("click", clearAllNotifications);
  document.getElementById("btn-notify-web").addEventListener("click", () => openWeb("/notify", "站内通知"));

  document.getElementById("btn-only-unwatched").addEventListener("click", () => {
    haptic("tick");
    state.collections.onlyUnwatched = !state.collections.onlyUnwatched;
    renderCollections();
  });
  document.getElementById("select-col-sort").addEventListener("change", (e) => {
    haptic("tick");
    state.collections.sortBy = e.target.value;
    renderCollections();
  });

  document.querySelectorAll(".bnav-item").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

  document.getElementById("btn-theme-toggle").addEventListener("click", async () => {
    haptic("tick");
    const cur = state.settings.theme || "light";
    const next = cur === "dark" || cur === "amoled" ? "light" : "dark";
    applyTheme(next);
    await nativeCall("set_theme", next);
  });

  document.getElementById("select-theme").addEventListener("change", async (e) => {
    haptic("tick");
    const next = e.target.value;
    applyTheme(next);
    await nativeCall("set_theme", next);
  });

  document.getElementById("btn-refresh").addEventListener("click", async () => {
    haptic("tick");
    const btn = document.getElementById("btn-refresh");
    btn.classList.remove("spinning");
    void btn.offsetWidth;
    btn.classList.add("spinning");
    await refreshCurrentTab();
  });

  document.getElementById("btn-quick-compose").addEventListener("click", () => {
    haptic("tap");
    state.composeOpen = true;
    showAnimatedOverlay("compose-backdrop", "compose-sheet");
  });
  document.getElementById("compose-backdrop").addEventListener("click", closeComposeSheet);
  document.getElementById("btn-sheet-say").addEventListener("click", () => { closeComposeSheet(); openSaySheet(); });
  document.getElementById("btn-sheet-blog").addEventListener("click", () => { closeComposeSheet(); openWeb("/blog/create", "写新日志"); });
  document.getElementById("btn-sheet-home").addEventListener("click", () => { closeComposeSheet(); openWeb("/", "Bangumi 首页"); });

  document.getElementById("say-backdrop").addEventListener("click", closeSaySheet);
  document.getElementById("btn-say-close").addEventListener("click", closeSaySheet);
  document.getElementById("btn-say-web").addEventListener("click", () => { closeSaySheet(); openWeb("/timeline", "发时间线吐槽"); });
  document.getElementById("btn-say-submit").addEventListener("click", submitTimelineSay);
  document.getElementById("say-textarea").addEventListener("input", (e) => {
    const cnt = document.getElementById("say-counter");
    if (cnt) cnt.textContent = `${e.target.value.length} / 380`;
  });

  document.getElementById("btn-mono-close").addEventListener("click", closeMonoSheet);
  document.getElementById("mono-backdrop").addEventListener("click", closeMonoSheet);
  document.getElementById("btn-mono-web").addEventListener("click", () => {
    if (state.mono.id) {
      const p = state.mono.kind === "character" ? `/character/${state.mono.id}` : `/person/${state.mono.id}`;
      openWeb(p, state.mono.name || "详情");
    }
  });

  document.getElementById("btn-reader-close").addEventListener("click", closeReaderSheet);
  document.getElementById("reader-backdrop").addEventListener("click", closeReaderSheet);
  document.getElementById("btn-reader-refresh").addEventListener("click", () => {
    if (state.reader.open) fetchReaderData(state.reader.seq);
  });
  document.getElementById("btn-reader-web").addEventListener("click", () => {
    if (state.reader.webUrl) openWeb(state.reader.webUrl, state.reader.title || "讨论详情");
  });
  document.getElementById("btn-reader-send").addEventListener("click", sendReaderReply);
  document.getElementById("img-lightbox").addEventListener("click", closeLightbox);

  document.getElementById("ep-backdrop").addEventListener("click", closeEpSheet);
  document.getElementById("edit-backdrop").addEventListener("click", closeQuickEditSheet);
  document.getElementById("btn-detail-close").addEventListener("click", closeDetailSheet);
  document.getElementById("detail-backdrop").addEventListener("click", closeDetailSheet);
  document.getElementById("btn-detail-blog").addEventListener("click", () => openWeb("/blog/create", "写长评日志"));
  document.getElementById("btn-detail-web").addEventListener("click", () => {
    if (state.detail.subjectId) openWeb(`/subject/${state.detail.subjectId}`, "Bangumi 条目页");
  });

  document.getElementById("btn-user-close").addEventListener("click", closeUserSheet);
  document.getElementById("user-backdrop").addEventListener("click", closeUserSheet);
  document.getElementById("btn-user-web").addEventListener("click", () => {
    if (state.userSheet.username) openWeb(`/user/${state.userSheet.username}`, `${state.userSheet.nickname} 的主页`);
  });
  document.getElementById("profile-banner").addEventListener("click", () => {
    const u = state.settings.cached_user || {};
    if (state.settings.has_token && u.username) {
      const av = (u.avatar && (u.avatar.medium || u.avatar.small)) || "";
      openUserSheet(u.username, u.nickname || u.username, av);
    }
  });

  document.querySelectorAll("#subject-type-row .chip").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#subject-type-row .chip").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.collections.subjectType = Number(b.dataset.subjectType);
      state.collections.weekdayFilter = "all";
      loadCollections(true);
    });
  });

  document.querySelectorAll("#collection-status-row .chip-tab").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#collection-status-row .chip-tab").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.collections.status = Number(b.dataset.status);
      state.collections.weekdayFilter = "all";
      loadCollections(true);
    });
  });

  document.getElementById("btn-toggle-layout").addEventListener("click", () => {
    state.collections.layout = state.collections.layout === "board" ? "grid" : "board";
    renderCollections();
  });
  document.getElementById("btn-collections-more").addEventListener("click", () => loadCollections(false));

  document.querySelectorAll("#calendar-day-bar .day-pill").forEach((b) => {
    b.addEventListener("click", () => {
      haptic("tick");
      state.calendar.selectedDay = Number(b.dataset.day);
      renderCalendar();
    });
  });

  document.querySelectorAll("#timeline-mode-seg .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      haptic("tick");
      document.querySelectorAll("#timeline-mode-seg .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.timeline.mode = b.dataset.mode;
      loadTimeline(true);
    });
  });
  document.querySelectorAll("#timeline-cat-row .chip-tab").forEach((b) => {
    b.addEventListener("click", () => {
      haptic("tick");
      document.querySelectorAll("#timeline-cat-row .chip-tab").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.timeline.cat = b.dataset.cat;
      loadTimeline(true);
    });
  });
  document.getElementById("btn-tl-open-web").addEventListener("click", () => openWeb("/timeline", "Bangumi 好友动态"));
  document.getElementById("btn-timeline-more").addEventListener("click", () => loadTimeline(false));

  document.getElementById("btn-search-go").addEventListener("click", () => runSearch(true));
  document.getElementById("search-input").addEventListener("keydown", (e) => { if (e.key === "Enter") runSearch(true); });
  document.getElementById("search-input").addEventListener("input", (e) => {
    const val = e.target.value.trim();
    const cb = document.getElementById("btn-search-clear");
    if (cb) cb.hidden = !val;
    if (!val && state.search.active) setSearchMode(false);
  });
  document.getElementById("btn-search-clear").addEventListener("click", () => {
    document.getElementById("search-input").value = "";
    setSearchMode(false);
    if (!state.discover.loaded) loadDiscover(true);
  });
  document.getElementById("btn-back-discover").addEventListener("click", () => {
    document.getElementById("search-input").value = "";
    setSearchMode(false);
    if (!state.discover.loaded) loadDiscover(true);
  });
  document.getElementById("search-type").addEventListener("change", () => {
    if (document.getElementById("search-input").value.trim()) runSearch(true);
  });
  document.getElementById("btn-search-more").addEventListener("click", () => runSearch(false));

  document.querySelectorAll("#discover-sort-row .chip").forEach((b) => {
    b.addEventListener("click", () => {
      haptic("tick");
      document.querySelectorAll("#discover-sort-row .chip").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.discover.sort = b.dataset.dsort;
      loadDiscover(true);
    });
  });
  document.querySelectorAll("#discover-type-row .chip-tab").forEach((b) => {
    b.addEventListener("click", () => {
      haptic("tick");
      document.querySelectorAll("#discover-type-row .chip-tab").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.discover.subjectType = Number(b.dataset.dtype);
      loadDiscover(true);
    });
  });
  document.querySelectorAll("#discover-year-row .wd-pill").forEach((b) => {
    b.addEventListener("click", () => {
      haptic("tick");
      document.querySelectorAll("#discover-year-row .wd-pill").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.discover.year = b.dataset.dyear ? Number(b.dataset.dyear) : null;
      loadDiscover(true);
    });
  });
  document.getElementById("btn-discover-more").addEventListener("click", () => loadDiscover(false));

  // Settings
  document.getElementById("btn-get-token").addEventListener("click", () => openWeb("https://next.bgm.tv/demo/access-token", "申请 Access Token"));
  document.getElementById("btn-open-login").addEventListener("click", () => openWeb("https://next.bgm.tv/login", "登录 Bangumi"));
  document.getElementById("btn-open-blog").addEventListener("click", () => openWeb("/blog/create", "发表日志"));
  document.getElementById("btn-open-say").addEventListener("click", openSaySheet);
  document.getElementById("btn-open-space").addEventListener("click", () => {
    const u = state.settings.cached_user && state.settings.cached_user.username;
    openWeb(u ? `/user/${u}` : "/", "我的主页");
  });
  document.getElementById("btn-clear-web-login").addEventListener("click", async () => {
    const res = await nativeCall("clear_web_cookies");
    if (res.ok) {
      state.settings.web_logged_in = false;
      state.settings.next_logged_in = false;
      state.settings.classic_logged_in = false;
      renderWebLoginBadge();
      toast("已退出内置浏览器登录态", "info");
    }
  });

  document.getElementById("btn-verify-token").addEventListener("click", async () => {
    const raw = document.getElementById("input-token").value.trim();
    if (!raw && !state.settings.has_token) { toast("请先粘贴 Access Token", "error"); return; }
    toast("正在验证...", "info");
    const res = await nativeCall("verify_token", raw || null);
    if (!res.ok) { toast(res.error || "验证失败", "error"); return; }
    document.getElementById("input-token").value = "";
    state.settings = res.data.settings;
    state.collections.items = [];
    renderSettings();
    toast(`欢迎回来，${res.data.user.nickname || res.data.user.username} 🌸`, "success");
  });

  document.getElementById("btn-clear-token").addEventListener("click", async () => {
    const res = await nativeCall("clear_token");
    if (res.ok) {
      try { localStorage.clear(); } catch {}
      state.settings = res.data;
      state.collections.items = [];
      state.collections.airingById = {};
      renderSettings();
      toast("已清除 Token", "info");
    }
  });

  document.getElementById("btn-save-prefs").addEventListener("click", async () => {
    const domain = document.getElementById("select-domain").value;
    const theme = document.getElementById("select-theme").value;
    const layout = document.getElementById("select-layout").value;
    const res = await nativeCall("save_settings", null, domain, theme, null, layout);
    if (res.ok) {
      state.settings = res.data;
      state.collections.layout = res.data.default_collection_layout || "board";
      applyTheme(res.data.theme);
      renderSettings();
      if (state.collections.items.length) renderCollections();
      toast("设置已保存 🌸", "success");
    } else {
      toast(res.error || "保存失败", "error");
    }
  });

  document.getElementById("btn-test-conn").addEventListener("click", async () => {
    const box = document.getElementById("conn-result");
    box.hidden = false;
    box.innerHTML = `<div class="conn-row">正在测试连通性...</div>`;
    const res = await nativeCall("test_connectivity");
    if (!res.ok) { box.innerHTML = `<div class="conn-row">${esc(res.error)}</div>`; return; }
    box.innerHTML = (res.data || [])
      .map((x) => `<div class="conn-row"><span>${esc(x.name)}</span><strong style="color:${x.ok ? "var(--success)" : "var(--danger)"}">${x.ok ? `${x.latency_ms} ms` : "不可达"}</strong></div>`)
      .join("");
  });
}

let initialized = false;
async function boot() {
  if (initialized) return;
  initialized = true;
  bindEvents();
  // Hydrate airing & calendar caches immediately for 0ms startup paint
  const cachedAiring = cacheLoad("bgm_airing_v1", 24 * 3600 * 1000);
  if (cachedAiring && typeof cachedAiring === "object") {
    state.collections.airingById = cachedAiring;
  }
  const cachedCal = cacheLoad("bgm_calendar_v1", 24 * 3600 * 1000);
  if (Array.isArray(cachedCal) && cachedCal.length) {
    applyCalendarData(cachedCal);
  }
  const res = await nativeCall("get_settings");
  if (res.ok && res.data) {
    state.settings = res.data;
    state.collections.layout = state.settings.default_collection_layout || "board";
    applyTheme(state.settings.theme);
    renderSettings();
  }
  loadCollections(true);
  setTimeout(checkUnreadNotifications, 1200);
}

if (window.AndroidBridge || (window.pywebview && window.pywebview.api)) {
  boot();
} else {
  window.addEventListener("pywebviewready", boot);
  window.addEventListener("DOMContentLoaded", () => {
    setTimeout(() => { if (!initialized && (window.AndroidBridge || (window.pywebview && window.pywebview.api))) boot(); }, 200);
  });
}
