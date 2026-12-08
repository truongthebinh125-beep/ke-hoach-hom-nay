/*
 * Hôm Nay — giao diện và tương tác.
 * Phần lõi (ngày giờ, việc lặp lại, file Lịch, Phím tắt, kiểm tra dữ liệu) nằm trong core.js.
 * Không dùng thư viện bên ngoài. Máy chủ duy nhất app kết nối tới là Gemini API của Google (từ bản 1.8.0),
 * chỉ khi bạn đã dán khoá API của mình và chạm micro / bấm "AI đề xuất".
 */
(function () {
  'use strict';

  // Phải giống CORE_VERSION trong core.js và VERSION trong sw.js (xem sw.js).
  const APP_VERSION = '1.8.0';
  const C = window.HomNayCore;

  // Màn hình khôi phục (lỗi L1): thay cho trang trắng khi core.js thiếu hoặc khác phiên bản với app.js,
  // hoặc khi khởi động bị lỗi. Không đọc, không ghi dữ liệu nên dữ liệu trên máy không bị ảnh hưởng.
  function showRecovery(kind, detail) {
    const view = document.getElementById('view');
    ['fab', 'tabbar', 'focus-pill', 'desk', 'sheet-root'].forEach((id) => { const el = document.getElementById(id); if (el) el.hidden = true; });
    document.body.classList.remove('has-head', 'scrolled');
    const lead = kind === 'version'
      ? 'Bản cập nhật chưa tải xong nên các file của app đang lệch phiên bản.'
      : 'App gặp lỗi khi khởi động.';
    view.innerHTML = `<section class="recover">
      <h1>Chưa mở được app</h1>
      <p>${lead} Dữ liệu của bạn vẫn nằm nguyên trên máy, không bị ảnh hưởng.</p>
      <p>Hãy bật mạng rồi bấm <b>Thử lại</b>. Nếu vẫn không được, bấm <b>Tải lại toàn bộ</b> (cần có mạng).</p>
      <div class="recover-actions">
        <button class="btn primary" type="button" id="rc-retry">Thử lại</button>
        <button class="btn" type="button" id="rc-hard">Tải lại toàn bộ</button>
      </div>
      <p class="set-note">Mã lỗi: <span id="rc-detail"></span></p>
    </section>`;
    document.getElementById('rc-detail').textContent = detail;
    document.getElementById('rc-retry').addEventListener('click', () => location.reload());
    document.getElementById('rc-hard').addEventListener('click', async () => {
      // Chỉ xoá bộ nhớ đệm file của app; dữ liệu (IndexedDB) giữ nguyên.
      try {
        if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        if (window.caches) for (const k of await caches.keys()) if (k.startsWith('homnay-')) await caches.delete(k);
      } catch (e) { /* vẫn tải lại */ }
      location.reload();
    });
    if ('serviceWorker' in navigator) {
      // Có mạng thì bản đầy đủ sẽ được cài ở nền; cài xong tự mở lại app.
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());
      navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
    }
  }
  if (!C || C.VERSION !== APP_VERSION) {
    showRecovery('version', `app.js ${APP_VERSION}, core.js ${C ? C.VERSION || 'bản cũ' : 'không tải được'}`);
    return;
  }

  const {
    pad, uid, parseDate, addDays, dow, toMin, fromMin, weekStart, RE_DATE, RE_TIME,
    DAY_NAMES, DAY_SHORT, fmtLong, fmtShort, fmtDur, fmtCountdown, normDays,
  } = C;
  const PRIO = C.PRIORITY_LABELS;

  /* ================= Tiện ích ================= */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  const todayStr = () => C.isoDate(new Date());
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const fmtClock = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const msAt = (date, minutes) => parseDate(date).getTime() + minutes * 60000;
  function fmtDateTime(ms) {
    const d = new Date(ms);
    return `${pad(d.getHours())}:${pad(d.getMinutes())} ngày ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
  }
  function relLabel(s) {
    const t = todayStr();
    if (s === t) return 'Hôm nay';
    if (s === addDays(t, 1)) return 'Ngày mai';
    if (s === addDays(t, -1)) return 'Hôm qua';
    return '';
  }

  /* ================= Biểu tượng (tự vẽ) ================= */
  const svg = (paths, fill) =>
    `<svg viewBox="0 0 24 24" width="24" height="24" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const ICON = {
    left: svg('<path d="M15 18l-6-6 6-6"/>'),
    right: svg('<path d="M9 18l6-6-6-6"/>'),
    settings: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    star: svg('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>', true),
    bell: svg('<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
    note: svg('<path d="M6 4h9l3 3v13H6z"/><path d="M9 11h6M9 15h4"/>'),
    today: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/><circle cx="12" cy="15" r="1.7" fill="currentColor" stroke="none"/>'),
    week: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16M8 14h1M11.5 14h1M15 14h1M8 17h1M11.5 17h1"/>'),
    habit: svg('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4.5V9h-4.5"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>'),
    review: svg('<path d="M5 20V12M12 20V6M19 20v-5"/>'),
    calendarPlus: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16M12 12.5v5M9.5 15h5"/>'),
    arrowRight: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
    download: svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
    upload: svg('<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    share: svg('<path d="M12 3v12M8 7l4-4 4 4"/><path d="M7 11H6v10h12V11h-1"/>'),
    moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
    shield: svg('<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>'),
    clock: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2.5"/>'),
    desk: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>'),
    repeat: svg('<path d="M17 3l3 3-3 3"/><path d="M4 12v-2a4 4 0 0 1 4-4h12"/><path d="M7 21l-3-3 3-3"/><path d="M20 12v2a4 4 0 0 1-4 4H4"/>'),
    focus: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M10 2h4"/>'),
    play: svg('<path d="M8 5.5v13l10.5-6.5z"/>', true),
    pause: svg('<path d="M9 5v14M15 5v14"/>'),
    stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>', true),
    bolt: svg('<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'),
    alert: svg('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>'),
    expand: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>'),
    sparkle: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'),
  };
  // Nút micro cạnh ô chữ (1.7.0): data-target là id của ô chữ nhận lời nói.
  const micBtn = (id, label) => `<button class="mic" type="button" data-action="voice" data-target="${id}" aria-label="${label || 'Nhập bằng giọng nói'}">${ICON.mic}</button>`;
  const vfield = (html, id, ta) => `<div class="vfield${ta ? ' ta' : ''}">${html}${micBtn(id)}</div>`;

  /* ================= Đồng hồ cát ================= */
  // Thân đồng hồ cát: bầu trên từ y=10 đến cổ ở y=32, bầu dưới từ y=32 đến y=54.
  const HG_PATH = 'M9 7h22v3c0 9-9 13-9 22c0 9 9 13 9 22v3H9v-3c0-9 9-13 9-22c0-9-9-13-9-22z';
  let hgSeq = 0;
  // frac = phần thời gian đã trôi (0 → cát đầy bầu trên, 1 → cát rơi hết xuống dưới).
  function hourglass(frac, o = {}) {
    const id = `hg${++hgSeq}`;
    const live = o.focus ? 'data-hg="focus"' : o.a != null ? `data-hg="range" data-a="${o.a}" data-b="${o.b}"` : '';
    return `<svg class="hg ${o.cls || ''} ${o.running ? 'run' : ''}" viewBox="0 0 40 64" ${live} aria-hidden="true">
      <defs><clipPath id="${id}"><path d="${HG_PATH}"/></clipPath></defs>
      <path class="hg-back" d="${HG_PATH}"/>
      <g clip-path="url(#${id})">${hgSand(frac)}</g>
      <path class="hg-glass" d="${HG_PATH}"/>
      <rect class="hg-cap" x="5" y="2" width="30" height="5" rx="2"/>
      <rect class="hg-cap" x="5" y="57" width="30" height="5" rx="2"/>
    </svg>`;
  }
  function hgLevels(frac) {
    const f = Math.min(1, Math.max(0, frac));
    const top = (1 - f) * 25, bot = f * 25;
    return { top, bot, topY: 32 - top, botY: 57 - bot };
  }
  function hgSand(frac) {
    const l = hgLevels(frac);
    return `<rect class="hg-sand hg-top" x="0" y="${l.topY.toFixed(2)}" width="40" height="${l.top.toFixed(2)}"/>
      <rect class="hg-sand hg-bot" x="0" y="${l.botY.toFixed(2)}" width="40" height="${l.bot.toFixed(2)}"/>
      <line class="hg-stream" x1="20" y1="31" x2="20" y2="${l.botY.toFixed(2)}"/>`;
  }
  function setHourglass(el, frac) {
    const l = hgLevels(frac);
    const top = el.querySelector('.hg-top'), bot = el.querySelector('.hg-bot'), st = el.querySelector('.hg-stream');
    if (top) { top.setAttribute('y', l.topY.toFixed(2)); top.setAttribute('height', l.top.toFixed(2)); }
    if (bot) { bot.setAttribute('y', l.botY.toFixed(2)); bot.setAttribute('height', l.bot.toFixed(2)); }
    if (st) st.setAttribute('y2', l.botY.toFixed(2));
  }

  /* ================= Lưu trữ ================= */
  // IndexedDB trên máy; nếu không dùng được thì dùng localStorage.
  const Store = {
    dbPromise: null,
    fallback: false,
    open() {
      if (this.dbPromise) return this.dbPromise;
      this.dbPromise = new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) { reject(new Error('no-idb')); return; }
        const req = indexedDB.open('homnay', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('blocked'));
      });
      return this.dbPromise;
    },
    async get() {
      try {
        const db = await this.open();
        return await new Promise((resolve, reject) => {
          const r = db.transaction('kv', 'readonly').objectStore('kv').get('state');
          r.onsuccess = () => resolve(r.result || null);
          r.onerror = () => reject(r.error);
        });
      } catch (e) {
        this.fallback = true;
        const raw = localStorage.getItem('homnay-state');
        return raw ? JSON.parse(raw) : null;
      }
    },
    async set(data) {
      if (!this.fallback) {
        try {
          const db = await this.open();
          await new Promise((resolve, reject) => {
            const tx = db.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(data, 'state');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
          });
          return;
        } catch (e) {
          this.fallback = true;
        }
      }
      localStorage.setItem('homnay-state', JSON.stringify(data));
    },
    // Khoá API Gemini (1.8.0): lưu riêng một mục, không nằm trong dữ liệu chính nên không vào file sao lưu.
    async getKey() {
      if (!this.fallback) {
        try {
          const db = await this.open();
          return await new Promise((resolve, reject) => {
            const r = db.transaction('kv', 'readonly').objectStore('kv').get('aiKey');
            r.onsuccess = () => resolve(typeof r.result === 'string' ? r.result : '');
            r.onerror = () => reject(r.error);
          });
        } catch (e) { /* dùng localStorage */ }
      }
      return localStorage.getItem('homnay-ai-key') || '';
    },
    async setKey(v) {
      if (!this.fallback) {
        try {
          const db = await this.open();
          await new Promise((resolve, reject) => {
            const tx = db.transaction('kv', 'readwrite');
            const os = tx.objectStore('kv');
            if (v) os.put(v, 'aiKey'); else os.delete('aiKey');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
          });
          localStorage.removeItem('homnay-ai-key');
          return;
        } catch (e) { /* dùng localStorage */ }
      }
      if (v) localStorage.setItem('homnay-ai-key', v); else localStorage.removeItem('homnay-ai-key');
    },
  };

  let state = C.defaultState();
  let saveTimer = null;
  // loaded: đã đọc xong dữ liệu trên máy — trước đó không ghi gì, tránh ghi đè dữ liệu thật bằng dữ liệu rỗng.
  // demo: đang xem dữ liệu mẫu — không ghi gì xuống máy.
  let loaded = false;
  let demo = false;
  const demoAiUsage = []; // lượt gọi Gemini trong lúc xem dữ liệu mẫu (vẫn tốn tiền thật): cộng vào bộ đếm thật khi thoát
  let halted = false; // khởi động lỗi: giữ nguyên màn hình khôi phục, không vẽ lại
  function commit() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 250);
  }
  async function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!loaded || demo) return;
    try { await Store.set(state); } catch (e) { toast('Không lưu được dữ liệu!'); }
  }

  const findTask = (id) => state.tasks.find((t) => t.id === id);
  const findHabit = (id) => state.habits.find((h) => h.id === id);
  const findRepeat = (id) => state.repeats.find((r) => r.id === id);
  const tasksOn = (date) => state.tasks.filter((t) => t.date === date);
  const taskEnd = (t) => toMin(t.start) + (t.duration || 30);
  const byStart = (a, b) => toMin(a.start) - toMin(b.start) || a.createdAt - b.createdAt;
  const byCreated = (a, b) => a.createdAt - b.createdAt;
  const sortDay = (list) => list.filter((t) => t.start).sort(byStart).concat(list.filter((t) => !t.start).sort(byCreated));
  const habitDone = (id, date) => (state.habitLog[date] || []).includes(id);

  // Tạo các việc lặp lại còn thiếu cho khoảng ngày đang xem.
  function ensureRange(from, to) {
    const add = C.expandRepeats(state, from, to);
    if (add.length) {
      state.tasks.push(...add);
      commit();
    }
  }

  /* ================= Trạng thái giao diện ================= */
  const ui = { tab: 'today', date: todayStr(), weekOf: weekStart(todayStr()), reviewDate: todayStr(), quickPrio: 3, showDone: false, month: null, trend: 'who' };
  let lastToday = todayStr();
  let draft = null;

  function syncToday() {
    const t = todayStr();
    if (t === lastToday) return;
    if (ui.date === lastToday) ui.date = t;
    if (ui.reviewDate === lastToday) ui.reviewDate = t;
    if (ui.weekOf === weekStart(lastToday)) ui.weekOf = weekStart(t);
    lastToday = t;
  }

  /* ================= Vẽ giao diện ================= */
  const view = $('#view');

  function ensureVisible() {
    const t0 = todayStr();
    ensureRange(t0, t0);
    if (ui.tab === 'today') ensureRange(ui.date, ui.date);
    else if (ui.tab === 'week') ensureRange(ui.weekOf, addDays(ui.weekOf, 6));
    else if (ui.tab === 'review') ensureRange(addDays(ui.reviewDate, -6), ui.reviewDate);
  }

  function render() {
    if (halted) return;
    syncToday();
    ensureVisible();
    applyCalm();
    const fn = { today: renderToday, week: renderWeek, habits: renderHabits, review: renderReview }[ui.tab] || renderToday;
    // 1.8.0: giữ chữ đang dở trong ô Thêm nhanh khi vẽ lại trang (vd chữ Gemini vừa chép từ micro mà bạn
    // chưa chạm vào ô; trước đây lần vẽ lại đầu phút làm mất chữ này).
    const quick = $('#quick-input');
    const quickText = quick ? quick.value : '';
    view.innerHTML = fn();
    if (quickText) { const q = $('#quick-input'); if (q) q.value = quickText; }
    syncHead();
    $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
    const fab = $('#fab');
    fab.hidden = ui.tab === 'review';
    fab.setAttribute('aria-label', ui.tab === 'habits' ? 'Thêm thói quen' : 'Thêm việc');
    updateFocusPill();
    computeBoundary();
    Voice.check();
  }

  /* ---------- Cập nhật từng giây (đếm ngược, đồng hồ cát) ---------- */
  // Phần tử có data-live tự đổi chữ mỗi giây; data-hg là đồng hồ cát; data-bar là thanh tiến độ.
  let liveBoundary = Infinity;
  function liveText(kind, a, b, now) {
    if (kind === 'remain') return fmtCountdown(b - now);
    if (kind === 'until') return fmtCountdown(a - now);
    if (kind === 'over') return `+${fmtCountdown(now - b)}`;
    if (kind === 'focus') return fmtCountdown(C.focusRemaining(state.focus, now));
    if (kind === 'since') return fmtCountdown(now - a);
    if (kind === 'clock') return fmtClock(now);
    return '';
  }
  // Dải ô phút của phiên tập trung: mỗi ô là 1 phút (phiên dài hơn 60 phút thì gộp), ô đã qua được tô màu.
  function segsHTML(f, frac) {
    const n = Math.max(1, Math.min(60, f.durationMin));
    const k = Math.floor(frac * n + 1e-9);
    return `<div class="fx-segs" data-segs="focus" data-k="${k}" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${i < k ? ' class="on"' : ''}></i>`).join('')}</div>`;
  }
  function setSegs(el, frac) {
    const n = el.children.length;
    const k = Math.floor(Math.min(1, Math.max(0, frac)) * n + 1e-9);
    if (Number(el.dataset.k) === k) return;
    el.dataset.k = k;
    Array.from(el.children).forEach((c, i) => c.classList.toggle('on', i < k));
  }
  const PHASE_LABEL = { start: 'Vào việc', half: 'Nửa sau', final: 'Nước rút · 5 phút cuối', paused: 'Đang tạm dừng', break: 'Đang nghỉ' };
  function focusFrac(now) {
    const f = state.focus;
    if (!f) return 0;
    return 1 - C.focusRemaining(f, now) / (f.durationMin * 60000);
  }
  function updateLive(root) {
    if (!root) return;
    const now = Date.now();
    $$('[data-live]', root).forEach((el) => {
      const txt = liveText(el.dataset.live, Number(el.dataset.a), Number(el.dataset.b), now);
      if (el.textContent !== txt) el.textContent = txt;
    });
    $$('[data-hg]', root).forEach((el) => {
      setHourglass(el, el.dataset.hg === 'focus' ? focusFrac(now) : C.elapsedFrac(Number(el.dataset.a), Number(el.dataset.b), now));
    });
    $$('[data-bar]', root).forEach((el) => {
      const f = el.dataset.bar === 'focus' ? focusFrac(now) : C.elapsedFrac(Number(el.dataset.a), Number(el.dataset.b), now);
      el.style.width = `${(f * 100).toFixed(2)}%`;
    });
    $$('[data-segs]', root).forEach((el) => setSegs(el, focusFrac(now)));
    // Đổi màu theo giai đoạn (vào việc → nửa sau → nước rút) mà không cần vẽ lại cả trang.
    const ph = C.focusPhase(state.focus, now);
    $$('[data-phase]', root).forEach((el) => {
      if (!ph || el.dataset.ph === ph) return;
      el.classList.remove(`ph-${el.dataset.ph}`);
      el.classList.add(`ph-${ph}`);
      el.dataset.ph = ph;
      const lab = el.querySelector('[data-phase-label]');
      if (lab) lab.textContent = PHASE_LABEL[ph];
    });
  }
  // Mốc thời gian gần nhất làm trạng thái thay đổi (việc bắt đầu/kết thúc, giờ thói quen, nửa đêm...) → vẽ lại.
  function computeBoundary() {
    const now = Date.now(), t0 = todayStr();
    let b = new Date(new Date().setHours(24, 0, 0, 0)).getTime();
    const consider = (ms) => { if (ms > now && ms < b) b = ms; };
    for (const t of tasksOn(t0)) {
      if (t.done || !t.start) continue;
      const w = C.taskWindow(t);
      consider(w.a);
      consider(w.b);
      consider(w.b + 3600000);
    }
    consider(msAt(t0, toMin(state.settings.morning)));
    consider(msAt(t0, toMin(state.settings.evening)));
    for (const h of state.habits) {
      if (!h.time) continue;
      consider(msAt(t0, toMin(h.time)));
      consider(msAt(t0, toMin(h.time) + C.HABIT_DUE_MIN)); // hết "đến giờ" → "đã lỡ"
    }
    liveBoundary = b;
  }

  function renderTabbar() {
    const tabs = [
      ['today', 'Hôm nay', ICON.today],
      ['week', 'Tuần', ICON.week],
      ['habits', 'Thói quen', ICON.habit],
      ['review', 'Tổng kết', ICON.review],
    ];
    $('#tabbar').innerHTML = tabs
      .map(([k, label, icon]) => `<button class="tab" type="button" data-action="tab" data-tab="${k}">${icon}<span>${label}</span></button>`)
      .join('');
  }

  /* ---------- Đầu trang đứng yên khi cuộn (1.6.2) ---------- */
  // Đầu trang (ngày, đồng hồ, các nút) nằm cố định ở trên; chỉ phần nội dung bên dưới cuộn.
  // Đầu trang không chiếm chỗ trong trang nên đo chiều cao của nó để nội dung bắt đầu ngay bên dưới.
  let headObs = null;
  function syncHead() {
    if (headObs) { headObs.disconnect(); headObs = null; }
    const hd = view.querySelector('.page-head');
    document.body.classList.toggle('has-head', !!hd);
    if (!hd) return;
    const setH = () => document.documentElement.style.setProperty('--head-h', `${Math.ceil(hd.getBoundingClientRect().height)}px`);
    setH();
    if (window.ResizeObserver) { headObs = new ResizeObserver(setH); headObs.observe(hd); }
    markScrolled();
  }
  // Có nội dung chạy bên dưới thì đầu trang hiện nền mờ và đường kẻ mảnh để tách khỏi nội dung.
  function markScrolled() {
    if (document.body.classList.contains('locked')) return; // đang mở bảng: giữ nguyên như lúc mở
    document.body.classList.toggle('scrolled', window.scrollY > 2);
  }
  let scrollRaf = 0;
  window.addEventListener('scroll', () => {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; markScrolled(); });
    if (!document.body.classList.contains('locked')) showNav(); // cuộn trang → hiện thanh tab
  }, { passive: true });

  /* ---------- Thanh tab tự ẩn (1.7.0) ---------- */
  // Thanh tab ở dưới chỉ hiện khi cuộn hoặc chạm màn hình; để yên 3 giây thì tự ẩn (tắt được trong Cài đặt › Màn hình).
  // Khi thanh đang ẩn, dải #nav-reveal ở mép dưới đón cú chạm đầu tiên để chỉ hiện thanh, không bấm nhầm thứ nằm bên dưới.
  const NAV_IDLE_MS = 3000;
  let navTimer = 0;
  const navAutoOn = () => !!(state && state.settings && state.settings.autoHideNav !== false);
  function showNav() {
    clearTimeout(navTimer);
    document.body.classList.remove('nav-hidden');
    if (navAutoOn()) navTimer = setTimeout(hideNav, NAV_IDLE_MS);
  }
  function hideNav() {
    clearTimeout(navTimer);
    if (!navAutoOn()) return;
    const ae = document.activeElement;
    // Đang mở bảng, hoặc đang chọn nút trong thanh tab bằng bàn phím / VoiceOver: chờ thêm.
    if (sheetOpen() || (ae && ae.closest && ae.closest('#tabbar'))) { navTimer = setTimeout(hideNav, NAV_IDLE_MS); return; }
    document.body.classList.add('nav-hidden');
  }
  document.addEventListener('pointerdown', showNav, { capture: true, passive: true });
  document.addEventListener('keydown', showNav, true);
  document.addEventListener('focusin', (e) => { if (e.target.closest && e.target.closest('#tabbar')) showNav(); });

  function pageHead(o) {
    const demoBar = demo
      ? `<div class="demo-bar"><span>👀 Đang xem dữ liệu mẫu · không lưu</span><button class="btn sm" type="button" data-action="demo-exit">Thoát</button></div>`
      : '';
    return `<header class="page-head">${demoBar}
      <div class="head-row">
        <span class="eyebrow">${esc(o.eyebrow)}</span>
        <div class="head-actions">
          ${o.prev ? `<button class="icon-btn" type="button" data-action="${o.prev}" aria-label="Trước">${ICON.left}</button>` : ''}
          ${o.next ? `<button class="icon-btn" type="button" data-action="${o.next}" aria-label="Sau">${ICON.right}</button>` : ''}
          ${o.desk ? `<button class="icon-btn" type="button" data-action="open-desk" aria-label="Chế độ để bàn">${ICON.desk}</button>` : ''}
          <button class="icon-btn" type="button" data-action="open-settings" aria-label="Cài đặt">${ICON.settings}</button>
        </div>
      </div>
      <div class="title-row">
        ${o.titleAction
          ? `<button class="head-title" type="button" data-action="${o.titleAction}"><span class="h1">${esc(o.title)}</span></button>`
          : `<div class="head-title"><span class="h1">${esc(o.title)}</span></div>`}
        ${o.clock ? `<span class="head-clock" data-live="clock">${fmtClock(Date.now())}</span>` : ''}
      </div>
    </header>${o.extra || ''}`;
  }

  function ring(pct, label) {
    const r = 28, c = 2 * Math.PI * r;
    return `<div class="ring"><svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <circle class="track" cx="32" cy="32" r="${r}" stroke-width="7" fill="none"/>
      <circle class="val ${pct <= 0 ? 'zero' : ''}" cx="32" cy="32" r="${r}" stroke-width="7" fill="none"
        stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - pct / 100)).toFixed(2)}"/>
    </svg><b>${esc(label)}</b></div>`;
  }

  // o.live: hiện đồng hồ cát nhỏ và đếm ngược từng giây (chỉ dùng cho ngày hôm nay).
  function taskRow(t, o = {}) {
    const p = C.prioOf(t);
    const meta = [];
    if (p !== 3 && !o.hidePrio) meta.push(`<span class="m ptxt">${PRIO[p]}</span>`);
    if (t.start && !o.noRange) meta.push(`<span class="m time">${t.start}–${fromMin(taskEnd(t))}</span>`);
    if (t.start && o.noRange) meta.push(`<span class="m">${esc(fmtDur(t.duration))}</span>`);
    if (t.start && t.remind != null && !t.done) meta.push(`<span class="m">${ICON.bell}${t.remind ? `${t.remind} phút` : 'Đúng giờ'}</span>`);
    if (t.repeatId) {
      const r = findRepeat(t.repeatId);
      if (r) meta.push(`<span class="m">${ICON.repeat}${esc(C.repeatLabel(r.days))}</span>`);
    }
    if (t.focusMin) meta.push(`<span class="m">${ICON.focus}${esc(fmtDur(t.focusMin))}</span>`);
    if (t.note) meta.push(`<span class="m">${ICON.note}Ghi chú</span>`);
    const side = o.live && t.start ? timeChip(t, o.now || Date.now()) : '';
    const cls = ['task', `p${p}`, t.done ? 'done' : '', o.late ? 'late' : ''].join(' ').trim();
    return `<div class="${cls}" data-id="${t.id}">
      <button class="check" type="button" data-action="toggle-task" data-id="${t.id}" aria-label="${t.done ? 'Bỏ đánh dấu xong' : 'Đánh dấu xong'}"><span class="box">${ICON.check}</span></button>
      <button class="task-main" type="button" data-action="edit-task" data-id="${t.id}">
        <span class="task-title">${esc(t.title)}</span>
        ${meta.length ? `<span class="task-meta">${meta.join('')}</span>` : ''}
      </button>
      ${side}
    </div>`;
  }

  // Ô thời gian bên phải mỗi việc có giờ: đồng hồ cát nhỏ + đếm ngược / quá giờ / kết quả đúng giờ.
  function timeChip(t, now) {
    const w = C.taskWindow(t);
    const st = C.taskState(t, now);
    if (st === 'done') {
      if (C.doneOnTime(t)) return `<span class="tchip ok">${ICON.check}Đúng giờ</span>`;
      if (Number.isFinite(t.doneAt)) return `<span class="tchip late-done">Trễ ${C.fmtShortDur(Math.max(1, Math.ceil((t.doneAt - w.b) / 60000)))}</span>`;
      return '';
    }
    if (st === 'current') {
      return `<span class="tchip cur" title="Thời gian còn lại">${hourglass(C.elapsedFrac(w.a, w.b, now), { a: w.a, b: w.b, running: true, cls: 'mini' })}<b data-live="remain" data-b="${w.b}">${fmtCountdown(w.b - now)}</b></span>`;
    }
    if (st === 'over') {
      return `<span class="tchip over" title="Đã quá giờ">${hourglass(1, { cls: 'mini' })}<b data-live="over" data-b="${w.b}">+${fmtCountdown(now - w.b)}</b></span>`;
    }
    return `<span class="tchip up" title="Còn bao lâu nữa bắt đầu">${hourglass(0, { cls: 'mini' })}<b data-live="until" data-a="${w.a}">${fmtCountdown(w.a - now)}</b></span>`;
  }

  /* ---------- Khung "Bây giờ" trên trang Hôm nay ---------- */
  // Số phiên tập trung trong ngày: xong đủ giờ / bỏ dở.
  function focusDay(date) {
    const list = state.focusSessions.filter((x) => x.date === date);
    return { n: list.length, done: list.filter((x) => x.status === 'done').length, quit: list.filter((x) => x.status === 'quit').length };
  }
  const heroBtn = (action, label, icon, primary, id) =>
    `<button class="btn ${primary ? 'primary' : ''}" type="button" data-action="${action}"${id ? ` data-id="${id}"` : ''}>${icon || ''}${label}</button>`;

  // Khung tập trung: nền tối, màu nhấn đổi theo thời gian còn lại (vàng → cam → đỏ ở 5 phút cuối),
  // dải ô phút cháy dần, ghi rõ giờ kết thúc, số phiên xong / bỏ dở trong ngày.
  function focusHeroHTML(f, pk, now) {
    const t0 = todayStr();
    const ph = C.focusPhase(f, now);
    const paused = ph === 'paused';
    const t = f.taskId ? findTask(f.taskId) : null;
    const day = focusDay(t0);
    const goal = state.settings.focusGoal;
    const mins = state.focusLog[t0] || 0;
    const frac = focusFrac(now);
    const since = f.pausedAt || now;
    const sub = paused
      ? `đã dừng <span data-live="since" data-a="${since}">${fmtCountdown(now - since)}</span> · lần dừng thứ ${f.pauses || 1}`
      : `kết thúc lúc ${fmtClock(f.endsAt)}${f.pauses ? ` · đã dừng ${f.pauses} lần` : ''}`;
    const actions = (paused ? heroBtn('focus-resume', 'Tiếp tục', ICON.play, true) : heroBtn('focus-pause', 'Tạm dừng', ICON.pause))
      + heroBtn('focus-stop', 'Bỏ dở', ICON.stop) + heroBtn('open-desk', 'Phóng to', ICON.expand);
    const nx = pk.upcoming.find((x) => x.id !== f.taskId);
    const next = nx ? `<div class="hero-foot"><span class="hero-next"><b>${nx.start}</b>${esc(nx.title)}<em data-live="until" data-a="${C.taskWindow(nx).a}">${fmtCountdown(C.taskWindow(nx).a - now)}</em></span></div>` : '';
    return `<section class="hero h-fx ph-${ph}" data-phase="focus" data-ph="${ph}">
      <div class="fx-top"><span class="fx-phase"><i></i><span data-phase-label>${PHASE_LABEL[ph]}</span></span><span class="fx-sess">Phiên ${day.n + 1} hôm nay</span></div>
      <div class="hero-title">${esc(f.title)}${t ? ` <span class="ptag">${PRIO[C.prioOf(t)]}</span>` : ''}</div>
      <div class="hero-main">${hourglass(frac, { focus: true, running: !paused, cls: 'big' })}
        <div class="hero-time"><b class="hero-count" data-live="focus">${fmtCountdown(C.focusRemaining(f, now))}</b><small>${sub}</small></div></div>
      ${segsHTML(f, frac)}
      <div class="fx-stats"><span>✓ ${day.done} phiên xong</span><span>✕ ${day.quit} bỏ dở</span><span>${goal ? `${C.fmtShortDur(mins)} / ${C.fmtShortDur(goal)}` : C.fmtShortDur(mins)} hôm nay</span></div>
      <div class="hero-actions">${actions}</div>
      ${next}
    </section>`;
  }

  function heroHTML(now) {
    const t0 = todayStr();
    const list = tasksOn(t0);
    const pk = C.heroPick(list, now);
    const s = state.settings;
    const f = state.focus;
    const btn = heroBtn;
    const tag = (t) => `<span class="ptag">${PRIO[C.prioOf(t)]}</span>`;
    let cls = 'hero', label = '', title = '', hg = '', count = '', bar = '', actions = '', t = null;

    if (f && f.mode === 'work') return focusHeroHTML(f, pk, now);
    if (f) {
      const paused = f.pausedRemainMs != null;
      const rem = C.focusRemaining(f, now);
      t = f.taskId ? findTask(f.taskId) : null;
      cls += ' h-break';
      label = `☕ Đang nghỉ${paused ? ' · tạm dừng' : ''}`;
      title = f.title;
      hg = hourglass(focusFrac(now), { focus: true, running: !paused, cls: 'big' });
      count = `<b class="hero-count" data-live="focus">${fmtCountdown(rem)}</b><small>nghỉ ${f.durationMin} phút rồi vào phiên tiếp</small>`;
      bar = `<div class="hero-bar"><i data-bar="focus" style="width:${(focusFrac(now) * 100).toFixed(2)}%"></i></div>`;
      actions = (paused ? btn('focus-resume', 'Tiếp tục', ICON.play, true) : btn('focus-pause', 'Tạm dừng', ICON.pause))
        + btn('focus-stop', 'Kết thúc nghỉ', ICON.stop) + btn('open-desk', 'Phóng to', ICON.expand);
    } else if (pk.kind === 'current' || pk.kind === 'over' || pk.kind === 'upcoming') {
      t = pk.task;
      const w = C.taskWindow(t);
      const range = `${t.start}–${fromMin(taskEnd(t))}`;
      title = t.title;
      if (pk.kind === 'current') {
        cls += ` h-p${C.prioOf(t)}`;
        label = `Đang làm · ${range}`;
        hg = hourglass(C.elapsedFrac(w.a, w.b, now), { a: w.a, b: w.b, running: true, cls: 'big' });
        count = `<b class="hero-count" data-live="remain" data-b="${w.b}">${fmtCountdown(w.b - now)}</b><small>còn lại · hết giờ lúc ${fromMin(taskEnd(t))}</small>`;
        bar = `<div class="hero-bar"><i data-bar="range" data-a="${w.a}" data-b="${w.b}" style="width:${(C.elapsedFrac(w.a, w.b, now) * 100).toFixed(2)}%"></i></div>`;
        actions = btn('hero-done', 'Xong', ICON.check, true, t.id) + btn('desk-focus', `Tập trung ${s.focusWork}p`, ICON.focus, false, t.id);
      } else if (pk.kind === 'over') {
        cls += ' h-over';
        label = `Quá giờ · ${range}`;
        hg = hourglass(1, { cls: 'big' });
        count = `<b class="hero-count" data-live="over" data-b="${w.b}">+${fmtCountdown(now - w.b)}</b><small>đã trễ so với giờ kết thúc</small>`;
        actions = btn('hero-done', 'Xong', ICON.check, true, t.id) + btn('hero-shift', 'Dời sang mai', ICON.arrowRight, false, t.id);
      } else {
        cls += ' h-next';
        label = `Tiếp theo · ${range}`;
        hg = hourglass(0, { cls: 'big' });
        count = `<b class="hero-count" data-live="until" data-a="${w.a}">${fmtCountdown(w.a - now)}</b><small>nữa là bắt đầu</small>`;
        actions = btn('desk-focus', 'Bắt đầu ngay', ICON.play, true, t.id);
      }
    } else {
      const left = list.filter((x) => !x.done).length;
      const mo = msAt(t0, toMin(s.morning)), ev = msAt(t0, toMin(s.evening));
      cls += ' h-idle';
      title = left ? `Còn ${left} việc chưa xong` : list.length ? 'Đã xong hết việc 🎉' : 'Chưa có việc nào';
      if (now < ev) {
        label = 'Thời gian còn lại của ngày';
        hg = hourglass(C.elapsedFrac(mo, ev, now), { a: mo, b: ev, running: now >= mo, cls: 'big' });
        count = `<b class="hero-count" data-live="remain" data-b="${ev}">${fmtCountdown(ev - now)}</b><small>đến ${s.evening} tổng kết ngày</small>`;
        bar = `<div class="hero-bar"><i data-bar="range" data-a="${mo}" data-b="${ev}" style="width:${(C.elapsedFrac(mo, ev, now) * 100).toFixed(2)}%"></i></div>`;
        actions = btn('desk-focus', `Tập trung ${s.focusWork} phút`, ICON.focus, !left);
      } else {
        label = 'Hết ngày làm việc';
        hg = hourglass(1, { cls: 'big' });
        count = `<b class="hero-count small">Tổng kết</b><small>Đánh dấu việc đã xong và ghi vài dòng</small>`;
        actions = `<button class="btn primary" type="button" data-action="goto-review" data-date="${t0}">${ICON.review}Tổng kết ngày</button>`;
      }
    }

    const foot = [];
    if (pk.over.length && !(pk.kind === 'over' && !f && pk.over.length === 1)) {
      const n = pk.kind === 'over' && !f ? pk.over.length - 1 : pk.over.length;
      foot.push(`<span class="hero-warn">${ICON.alert}${n} việc ${pk.kind === 'over' && !f ? 'khác ' : ''}đã quá giờ mà chưa xong</span>`);
    }
    // Thói quen vừa đến giờ (trong 2 tiếng) mà hôm nay chưa làm. Quá 2 tiếng thì chỉ còn ghi "đã lỡ" ở dải thói quen.
    const nMin = nowMin();
    const dueHabits = sortHabits(state.habits).filter((hb) => C.habitStatus(hb, habitDone(hb.id, t0), nMin) === 'due');
    if (dueHabits.length) {
      const names = dueHabits.slice(0, 2).map((hb) => `<span class="emo">${esc(hb.icon)}</span> ${esc(hb.name)}`).join(', ');
      foot.push(`<span class="hero-warn hero-habit">${ICON.clock}<span>Đến giờ thói quen: ${names}${dueHabits.length > 2 ? ` +${dueHabits.length - 2}` : ''}</span></span>`);
    }
    const shown = f ? f.taskId : t && t.id;
    const nx = pk.upcoming.find((x) => x.id !== shown);
    if (nx) {
      const w = C.taskWindow(nx);
      foot.push(`<span class="hero-next"><b>${nx.start}</b>${esc(nx.title)}<em data-live="until" data-a="${w.a}">${fmtCountdown(w.a - now)}</em></span>`);
    }
    // Bản 1.6.3: khung "Tiếp theo" gọn hơn, nút "Bắt đầu ngay" nằm cùng hàng với giờ đếm ngược.
    const inline = !f && pk.kind === 'upcoming';
    const acts = actions ? `<div class="hero-actions">${actions}</div>` : '';
    return `<section class="${cls}">
      <div class="hero-label"><span>${label}</span>${t ? tag(t) : ''}</div>
      <div class="hero-title">${esc(title)}</div>
      <div class="hero-main">${hg}<div class="hero-time">${count}${bar}</div>${inline ? acts : ''}</div>
      ${inline ? '' : acts}
      ${foot.length ? `<div class="hero-foot">${foot.join('')}</div>` : ''}
    </section>`;
  }

  // Bốn ô chỉ số: hoàn thành, đúng giờ (kỷ luật), tập trung, thói quen.
  function statsHTML(date, list, now) {
    const done = list.filter((t) => t.done).length;
    const d = C.discipline(list, now);
    const ratio = d.due ? d.onTime / d.due : null;
    const dc = ratio == null ? '' : ratio >= 0.8 ? 'good' : ratio >= 0.5 ? 'mid' : 'bad';
    const hDone = state.habits.filter((h) => habitDone(h.id, date)).length;
    const focus = state.focusLog[date] || 0;
    const goal = state.settings.focusGoal;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const bar = (p) => `<span class="sbar"><i style="width:${p}%"></i></span>`;
    const nH = state.habits.length;
    return `<div class="stats">
      <div class="stat s-done"><b>${done}/${list.length}</b><small>Hoàn thành</small>${bar(pct(done, list.length))}</div>
      <div class="stat s-time ${dc}"><b>${d.due ? `${d.onTime}/${d.due}` : '–'}</b><small>Đúng giờ</small>${bar(pct(d.onTime, d.due))}</div>
      <div class="stat s-focus"><b>${C.fmtShortDur(focus)}</b><small>${goal && focus >= goal ? 'Đạt mục tiêu' : 'Tập trung'}</small>${goal ? bar(Math.min(100, pct(focus, goal))) : ''}</div>
      <div class="stat s-habit"><b>${nH ? `${hDone}/${nH}` : '–'}</b><small>Thói quen</small>${bar(pct(hDone, nH))}</div>
    </div>`;
  }

  // Dải thói quen trong ngày: bấm để đánh dấu.
  // Có giờ: cam "đến giờ" trong 2 tiếng sau giờ đặt, đỏ "đã lỡ" khi quá 2 tiếng (vẫn bấm đánh dấu được).
  function habitStripHTML(date) {
    if (!state.habits.length) return '';
    const isToday = date === todayStr(), n = nowMin();
    const hs = sortHabits(state.habits);
    const doneN = hs.filter((h) => habitDone(h.id, date)).length;
    return `<div class="section-title"><span>Thói quen</span><span>${doneN}/${hs.length}</span></div>
      <div class="hstrip">${hs.map((h) => {
        const done = habitDone(h.id, date);
        const st = isToday ? C.habitStatus(h, done, n) : done ? 'done' : 'anytime';
        const ex = h.kind === 'exercise';
        const sub = done ? (ex ? `Đã tập${workoutShort(h.id, date)}` : 'Đã làm ✓') : !h.time ? (ex ? 'Bấm để ghi buổi tập' : 'Trong ngày')
          : st === 'due' ? `${h.time} · đến giờ` : st === 'missed' ? `${h.time} · đã lỡ` : h.time;
        const label = ex ? `Ghi buổi tập ${esc(h.name)}` : `${done ? 'Bỏ đánh dấu' : 'Đánh dấu đã làm'} ${esc(h.name)}`;
        return `<button class="hchip ${done ? 'on' : ''} ${st === 'due' || st === 'missed' ? st : ''}" type="button" data-action="${ex ? 'workout-open' : 'habit-toggle'}" data-id="${h.id}" data-date="${date}" aria-label="${label}">
          <span class="hi">${esc(h.icon)}</span><span class="ht"><span class="hn">${esc(h.name)}</span><small>${sub}</small></span>
        </button>`;
      }).join('')}</div>`;
  }

  function installCard() {
    const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    if (standalone || demo || localStorage.getItem('homnay-hide-install')) return '';
    return `<div class="notice">
      <div class="n-icon">${ICON.share}</div>
      <div class="txt"><b>Cài lên màn hình chính</b>Mở trang này bằng Safari, bấm nút Chia sẻ rồi chọn “Thêm vào MH chính”.</div>
      <button class="icon-btn sm" type="button" data-action="dismiss-install" aria-label="Ẩn">${ICON.close}</button>
    </div>`;
  }

  function backupCard() {
    if (state.tasks.length + state.habits.length < 3) return '';
    const last = state.settings.lastBackup || state.createdAt;
    if (Date.now() - last < 14 * 864e5) return '';
    return `<div class="notice warm">
      <div class="n-icon">${ICON.shield}</div>
      <div class="txt"><b>Đã lâu chưa sao lưu</b>Xuất file sao lưu để giữ an toàn dữ liệu.</div>
      <button class="btn sm" type="button" data-action="backup-export">Sao lưu</button>
    </div>`;
  }

  function timelineHTML(timed, date, now) {
    const t0 = todayStr(), isToday = date === t0, isPast = date < t0, n = nowMin();
    let out = '';
    let nowPlaced = !isToday;
    let prevEnd = null;
    const nowLine = `<div class="tl-now"><span class="t">${fromMin(n)}</span><i></i></div>`;
    for (const t of timed) {
      const s = toMin(t.start), e = taskEnd(t);
      if (!nowPlaced && s > n) { out += nowLine; nowPlaced = true; }
      if (prevEnd != null && !isPast) {
        const gapStart = isToday ? Math.max(prevEnd, Math.ceil(n / 5) * 5) : prevEnd;
        if (s - gapStart >= 30) {
          out += `<button class="tl-gap" type="button" data-action="add-at" data-start="${fromMin(gapStart)}"><span class="t"></span><span class="g">${ICON.plus}Trống ${esc(fmtDur(s - gapStart))} — bấm để thêm việc</span></button>`;
        }
      }
      let st = '';
      if (isPast) st = 'past';
      else if (isToday) st = e <= n ? 'past' : s <= n ? 'current' : '';
      const late = st === 'past' && !t.done;
      out += `<div class="tl ${st} ${late ? 'late' : ''}">
        <div class="tl-time"><b>${t.start}</b><small>${fromMin(e)}</small></div>
        <div class="tl-card p${C.prioOf(t)}">${taskRow(t, { noRange: true, late, live: isToday, now })}</div>
      </div>`;
      prevEnd = Math.max(prevEnd == null ? 0 : prevEnd, e);
    }
    if (!nowPlaced) out += nowLine;
    return `<div class="timeline">${out}</div>`;
  }

  function renderToday() {
    const date = ui.date, t0 = todayStr();
    const isToday = date === t0, isPast = date < t0;
    const now = Date.now();
    const list = tasksOn(date);
    const total = list.length;
    const rel = relLabel(date);

    let h = pageHead({ eyebrow: rel || String(parseDate(date).getFullYear()), title: fmtLong(date), prev: 'day-prev', next: 'day-next', titleAction: isToday ? null : 'day-today', desk: true, clock: isToday });
    if (isToday) h += heroHTML(now);
    h += statsHTML(date, list, now);

    if (isToday) {
      h += installCard();
      const overdue = state.tasks.filter((t) => t.date < t0 && !t.done && !t.repeatId);
      if (overdue.length && localStorage.getItem('homnay-hide-overdue') !== t0) {
        h += `<div class="notice warm"><div class="n-icon">${ICON.clock}</div>
          <div class="txt"><b>${overdue.length} việc chưa xong từ trước</b>Chuyển sang hôm nay để làm tiếp?</div>
          <button class="btn sm" type="button" data-action="move-overdue">Chuyển</button>
          <button class="icon-btn sm" type="button" data-action="dismiss-overdue" aria-label="Ẩn đến mai">${ICON.close}</button></div>`;
      }
      if (nowMin() >= toMin(state.settings.evening) && !(state.reviews[t0] && (state.reviews[t0].note || state.reviews[t0].mood))) {
        h += `<div class="notice"><div class="n-icon">${ICON.moon}</div>
          <div class="txt"><b>Đến giờ tổng kết ngày</b>Đánh dấu việc đã xong và ghi vài dòng.</div>
          <button class="btn sm" type="button" data-action="goto-review" data-date="${t0}">Mở</button></div>`;
      }
      h += backupCard();
    }

    const byTime = state.settings.todayView === 'time';
    h += `<div class="today-tools">
        <div class="seg" role="group" aria-label="Cách sắp xếp">
          <button type="button" class="${byTime ? '' : 'on'}" data-action="today-view" data-view="priority">Ưu tiên</button>
          <button type="button" class="${byTime ? 'on' : ''}" data-action="today-view" data-view="time">Theo giờ</button>
        </div>
        <span class="tools-note">${total ? `${list.filter((t) => !t.done).length} việc còn lại` : ''}</span>
      </div>
      <form class="quick" data-form="quick-add" autocomplete="off">
        <button class="qprio p${ui.quickPrio}" type="button" data-action="quick-prio" aria-label="Mức ưu tiên của việc thêm nhanh: ${PRIO[ui.quickPrio]}">${PRIO[ui.quickPrio]}</button>
        <input id="quick-input" type="text" maxlength="200" placeholder="Thêm nhanh một việc…" enterkeyhint="done" aria-label="Thêm nhanh một việc">
        ${micBtn('quick-input', 'Nói tên việc cần thêm')}
        <button class="qadd" type="submit" aria-label="Thêm">${ICON.plus}</button>
      </form>
      ${isPast ? '' : `<button class="plan-cta" type="button" data-action="open-planner">${ICON.sparkle}<span><b>Trợ lý lập kế hoạch</b>Nói cả ngày một lần, app tự tách việc và xếp giờ</span>${ICON.right}</button>`}`;

    if (!total) {
      const msg = isToday
        ? '<div class="big">☀️</div><b>Một ngày mới, một trang mới</b>Gõ hoặc nói vào ô “Thêm nhanh”, bấm nút +, hoặc mở <b class="inl">Trợ lý lập kế hoạch</b> và nói cả ngày một lần.<br>Mẹo: chọn mức ưu tiên cho từng việc, việc Gấp sẽ luôn nằm trên cùng.'
        : isPast
          ? '<div class="big">🗂️</div><b>Không có việc nào</b>Ngày này chưa có kế hoạch.'
          : '<div class="big">🗓️</div><b>Chưa có kế hoạch</b>Lên kế hoạch sớm để ngày đó nhẹ nhàng hơn.';
      return `${h}<div class="empty">${msg}</div>${habitStripHTML(date)}`;
    }

    h += byTime ? timeViewHTML(list, date, now, isToday) : priorityViewHTML(list, now, isToday);

    if (isPast) {
      const movable = list.filter((t) => !t.done && !t.repeatId).length;
      if (movable) h += `<button class="btn block" type="button" data-action="move-undone" data-date="${date}">${ICON.arrowRight} Chuyển ${movable} việc chưa xong sang hôm nay</button>`;
    }
    h += habitStripHTML(date);
    return h;
  }

  // Sắp theo mức ưu tiên: Gấp → Quan trọng → Bình thường → Để sau; việc đã xong gom xuống cuối.
  function priorityViewHTML(list, now, live) {
    const undone = C.sortForToday(list.filter((t) => !t.done), now);
    const done = list.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    let h = '';
    for (const p of [1, 2, 3, 4]) {
      const g = undone.filter((t) => C.prioOf(t) === p);
      if (!g.length) continue;
      const warn = p === 1 && g.length > 3 ? '<span class="over">quá nhiều việc gấp</span>' : `<span>${g.length}</span>`;
      h += `<div class="section-title prio-title p${p}"><span><i class="pdot"></i>${PRIO[p]}</span>${warn}</div>
        <div class="list">${g.map((t) => taskRow(t, { live, now, hidePrio: true })).join('')}</div>`;
    }
    if (!undone.length) h += '<div class="all-done">🎉 Đã xong hết việc trong ngày</div>';
    if (done.length) {
      h += `<button class="section-title fold" type="button" data-action="toggle-done"><span>Đã xong · ${done.length}</span><span>${ui.showDone ? 'Ẩn bớt' : 'Xem'}</span></button>`;
      if (ui.showDone) h += `<div class="list">${done.map((t) => taskRow(t, { live, now })).join('')}</div>`;
    }
    return h;
  }

  // Sắp theo giờ: dòng thời gian (có vạch "bây giờ" và khoảng trống) + việc không có giờ.
  function timeViewHTML(list, date, now, live) {
    const timed = list.filter((t) => t.start).sort(byStart);
    const untimed = C.sortForToday(list.filter((t) => !t.start), now);
    let h = '';
    if (timed.length) h += `<div class="section-title"><span>Lịch trình</span><span>${timed.filter((t) => t.done).length}/${timed.length}</span></div>${timelineHTML(timed, date, now)}`;
    if (untimed.length) {
      h += `<div class="section-title"><span>Không có giờ</span><span>${untimed.filter((t) => t.done).length}/${untimed.length}</span></div>
        <div class="list">${untimed.map((t) => taskRow(t, { live, now })).join('')}</div>`;
    }
    return h;
  }

  function renderWeek() {
    const ws = ui.weekOf, t0 = todayStr(), cur = weekStart(t0);
    const we = addDays(ws, 6);
    const eyebrow = ws === cur ? 'Tuần này' : ws === addDays(cur, 7) ? 'Tuần sau' : ws === addDays(cur, -7) ? 'Tuần trước' : 'Tuần';
    let total = 0, done = 0, body = '';
    const now = Date.now();
    for (let i = 0; i < 7; i++) {
      const day = addDays(ws, i);
      // Việc chưa xong lên đầu (theo mức ưu tiên như trang Hôm nay), việc đã xong xuống cuối.
      const list = C.sortForDay(tasksOn(day), now);
      const d = list.filter((t) => t.done).length;
      total += list.length; done += d;
      const pct = list.length ? Math.round((d / list.length) * 100) : 0;
      const rel = relLabel(day);
      const dd = parseDate(day);
      body += `<section class="day ${day === t0 ? 'is-today' : ''} ${day < t0 ? 'is-past' : ''}">
        <div class="day-head">
          <button class="day-label" type="button" data-action="goto-day" data-date="${day}" aria-label="${esc(fmtLong(day))}"><span class="dow">${DAY_SHORT[dd.getDay()]}</span><span class="dnum">${dd.getDate()}</span></button>
          <button class="day-info" type="button" data-action="goto-day" data-date="${day}">
            <span class="t">${esc(rel || DAY_NAMES[dd.getDay()])} <small>· ${list.length ? `${d}/${list.length} việc` : 'Trống'}</small></span>
            ${list.length ? `<span class="bar"><i style="width:${pct}%"></i></span>` : ''}
          </button>
          <button class="icon-btn sm" type="button" data-action="add-on" data-date="${day}" aria-label="Thêm việc vào ${esc(fmtLong(day))}">${ICON.plus}</button>
        </div>
        ${list.length ? `<div class="day-tasks">${list.map((t) => taskRow(t)).join('')}</div>` : ''}
      </section>`;
    }
    const lead = `<p class="lead">${total ? `Đã xong ${done}/${total} việc trong tuần` : 'Tuần này chưa có việc nào'}</p>`;
    return pageHead({ eyebrow, title: `${fmtShort(ws)} – ${fmtShort(we)}`, prev: 'week-prev', next: 'week-next', titleAction: ws === cur ? null : 'week-today', extra: lead }) + body;
  }

  const HABIT_ICONS = ['💧', '📖', '🏃', '💪', '🏋️', '🧘', '🤖', '📰', '📈', '💻', '🎧', '😴', '🥗', '🚶', '✍️', '🎯', '🧹', '💊', '🌿', '🧠', '☀️', '🙏', '📵', '💰', '🍎', '🚴', '🏊', '📝', '🎸', '❤️'];
  // Bộ thói quen của bạn (giờ đổi được trong từng thói quen). Cột thứ 4: loại "exercise" = ghi được buổi tập.
  const MY_HABITS = [
    ['🏃', 'Tập thể dục buổi sáng', '06:00', 'exercise'],
    ['💪', 'Tập thể dục buổi chiều', '16:00', 'exercise'],
    ['📖', 'Đọc sách', null, ''],
    ['🤖', 'Học tập & làm việc về AI', null, ''],
    ['📰', 'Đọc bản tin AI & Tài chính', null, ''],
  ];
  const missingMyHabits = () => MY_HABITS.filter(([, n]) => !state.habits.some((h) => h.name.toLowerCase() === n.toLowerCase()));
  function addMyHabits() {
    const add = missingMyHabits();
    add.forEach(([icon, name, time, kind], i) => state.habits.push({ id: uid(), name, icon, time, kind, createdAt: Date.now() + i }));
    commit();
    render();
    if (add.length) toast(`Đã thêm ${add.length} thói quen`);
  }
  const sortHabits = (list) => list.slice().sort((a, b) => (a.time ? toMin(a.time) : 9999) - (b.time ? toMin(b.time) : 9999) || a.createdAt - b.createdAt);

  /* ---------- Tập luyện: hiển thị ---------- */
  const WTYPE = { run: ['🏃', 'Chạy bộ'], ride: ['🚴', 'Đạp xe'], strength: ['💪', 'Sức mạnh'], other: ['⚡', 'Khác'] };
  const INTENSITY = { vig: 'Mạnh', mod: 'Vừa', light: 'Nhẹ', unknown: 'Chưa rõ' };
  const fmtInt = (v) => Math.round(v).toLocaleString('vi-VN');
  const workoutsOf = (habitId, date) => state.workouts.filter((w) => w.date === date && (habitId == null || w.habitId === habitId)).sort((a, b) => a.createdAt - b.createdAt);
  // Dòng ngắn cho dải thói quen: " · 5,2 km" hoặc " · 40p".
  function workoutShort(habitId, date) {
    const list = workoutsOf(habitId, date);
    if (!list.length) return ' ✓';
    const km = list.reduce((a, w) => a + (w.km || 0), 0);
    return km ? ` · ${C.fmtNum(km)} km` : ` · ${list.reduce((a, w) => a + w.minutes, 0)}p`;
  }
  // Một dòng mô tả buổi tập: "🏃 Chạy bộ 5,2 km · 31 phút · 5:58/km".
  function workoutLine(w) {
    const m = C.workoutMetrics(w, state.settings.weightKg);
    const [icon, name] = WTYPE[w.type];
    const bits = [`${w.km ? `${C.fmtNum(w.km)} km · ` : ''}${w.minutes} phút`];
    if (w.type === 'run' && m.pace) bits.push(`${C.fmtPace(m.pace)}/km`);
    if (w.type === 'ride' && m.speed) bits.push(`${C.fmtNum(m.speed)} km/h`);
    return { icon, name, text: bits.join(' · '), m };
  }
  function workoutBadgeText(w) {
    const b = C.workoutBadges(w, state.workouts);
    const out = [];
    if (b.includes('dist')) out.push(w.type === 'run' ? 'Chạy xa nhất' : 'Đạp xa nhất');
    if (b.includes('speed')) out.push(w.type === 'run' ? 'Pace nhanh nhất' : 'Tốc độ cao nhất');
    return out;
  }
  function workoutRowHTML(w, o = {}) {
    const l = workoutLine(w);
    const badges = workoutBadgeText(w);
    return `<button class="wk-row" type="button" data-action="workout-edit" data-id="${w.id}"${o.back ? ` data-back="${esc(o.back)}"` : ''}>
      <span class="wk-ico">${l.icon}</span>
      <span class="wk-txt"><b>${esc(l.name)}${o.date ? ` · <small>${esc(relLabel(w.date) || fmtShort(w.date))}</small>` : ''}</b><span>${esc(l.text)}</span>
        ${badges.length ? `<span class="wk-badge">🏅 ${esc(badges.join(' · '))}</span>` : ''}</span>
      <span class="wk-int i-${l.m.intensity}">${INTENSITY[l.m.intensity]}</span>
    </button>`;
  }
  const hasExercise = () => state.habits.some((h) => h.kind === 'exercise') || state.workouts.length > 0;
  const signed = (v, unit, digits) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${digits ? C.fmtNum(Math.abs(v), digits) : fmtInt(Math.abs(v))}${unit}`;

  // Thẻ "Tập luyện tuần này" ở đầu tab Thói quen.
  function workoutWeekCard() {
    const t0 = todayStr(), ws = weekStart(t0);
    const s = state.settings;
    const wk = C.workoutWeek(state.workouts, ws, s.weightKg);
    const dayIdx = (dow(t0) + 6) % 7; // T2 = 0 … CN = 6
    // So cùng kỳ: tuần trước cũng chỉ tính từ T2 tới thứ tương ứng với hôm nay.
    const pv = C.workoutWeek(state.workouts, addDays(ws, -7), s.weightKg, dayIdx + 1);
    const period = dayIdx === 6 ? 'tuần trước' : dayIdx === 0 ? 'T2 tuần trước' : `T2–${DAY_SHORT[dow(t0)]} tuần trước`;
    const goal = s.weeklyGoal;
    const pct = Math.min(100, Math.round((wk.whoMin / goal) * 100));
    const left = Math.max(0, goal - wk.whoMin);
    const daysLeft = 6 - dayIdx; // số ngày còn lại sau hôm nay trong tuần (T2–CN)
    let status;
    if (wk.whoMin >= 300) status = 'Đã vượt 300 phút — mức WHO cho thêm lợi ích sức khoẻ';
    else if (wk.whoMin >= goal) status = `Đạt mục tiêu ${goal} phút tuần này 🎉`;
    else status = `Còn ${left} phút${daysLeft ? ` trong ${daysLeft + 1} ngày (kể cả hôm nay)` : ' — hôm nay là ngày cuối tuần'}`;
    const maxDay = Math.max(30, ...wk.perDay);
    // Cột mỗi ngày: mạnh (cam, dưới cùng) → vừa (xanh) → sức mạnh (tím) → nhẹ/chưa rõ (xám).
    let hasRest = false;
    const chart = wk.perDay.map((m, i) => {
      const d = addDays(ws, i);
      const rest = Math.max(0, m - wk.vigDay[i] - wk.modDay[i] - wk.strDay[i]);
      if (rest) hasRest = true;
      const seg = (v, cls) => (v ? `<i class="${cls}" style="height:${((v / m) * 100).toFixed(1)}%"></i>` : '');
      return `<div class="wkc ${d === t0 ? 'today' : ''} ${d > t0 ? 'future' : ''}">
        <span class="v">${m ? m : ''}</span>
        <span class="bw"><span class="b" style="height:${m ? Math.max(6, (m / maxDay) * 100) : 0}%">${seg(rest, 's-rest')}${seg(wk.strDay[i], 's-str')}${seg(wk.modDay[i], 's-mod')}${seg(wk.vigDay[i], 's-vig')}</span></span>
        <small>${DAY_SHORT[parseDate(d).getDay()]}</small></div>`;
    }).join('');
    const extra = [];
    if (s.weightKg && wk.sessions) extra.push(`≈ ${fmtInt(wk.kcal)} kcal${wk.kcalAll ? '' : ' (buổi không có MET chưa tính)'}`);
    if (wk.load) extra.push(`Tải tập ${fmtInt(wk.load)}${pv.load ? ` (${period}: ${fmtInt(pv.load)})` : ''}`);
    const cmp = pv.sessions
      ? `So với ${period}: ${signed(wk.whoMin - pv.whoMin, ' phút')} sức bền · chạy ${signed(wk.runKm - pv.runKm, ' km', 1)} · đạp ${signed(wk.rideKm - pv.rideKm, ' km', 1)}`
      : `${period.charAt(0).toUpperCase()}${period.slice(1)} chưa có buổi tập nào để so sánh`;
    const br = C.workoutBests(state.workouts, 'run'), bd = C.workoutBests(state.workouts, 'ride');
    const bests = [];
    if (br.far) bests.push(`chạy xa nhất ${C.fmtNum(br.far.km)} km`);
    if (br.fast) bests.push(`pace tốt nhất ${C.fmtPace(br.fast.minutes / br.fast.km)}/km`);
    if (bd.far) bests.push(`đạp xa nhất ${C.fmtNum(bd.far.km)} km`);
    if (bd.fast) bests.push(`nhanh nhất ${C.fmtNum(bd.fast.km / (bd.fast.minutes / 60))} km/h`);
    return `<section class="card wk-card">
      <div class="wk-top">${ring(pct, `${pct}%`)}
        <div class="wk-head"><div class="wk-big"><b>${fmtInt(wk.whoMin)}</b> / ${goal} phút</div>
          <div class="wk-sub">Sức bền tuần này (WHO) · 1 phút mạnh = 2 phút vừa</div>
          <div class="wk-status ${wk.whoMin >= goal ? 'ok' : ''}">${esc(status)}</div></div>
      </div>
      <div class="wk-grid">
        <div><b>${C.fmtNum(wk.runKm)}<small> km</small></b><span>🏃 Chạy</span><span>${wk.runMin} phút</span></div>
        <div><b>${C.fmtNum(wk.rideKm)}<small> km</small></b><span>🚴 Đạp xe</span><span>${wk.rideMin} phút</span></div>
        <div><b>${wk.strengthDays}<small>/2</small></b><span>💪 Sức mạnh</span><span>ngày</span></div>
        <div><b>${wk.sessions}</b><span>Buổi tập</span><span>${wk.activeDays} ngày</span></div>
      </div>
      <div class="wk-chart">${chart}</div>
      <div class="wk-legend"><span><i class="s-vig"></i>Mạnh</span><span><i class="s-mod"></i>Vừa</span><span><i class="s-str"></i>Sức mạnh</span>${hasRest ? '<span><i class="s-rest"></i>Nhẹ / chưa rõ</span>' : ''}<span>số trên cột = phút</span></div>
      ${extra.length ? `<div class="wk-line">${esc(extra.join(' · '))}</div>` : ''}
      <div class="wk-line">${esc(cmp)}</div>
      ${bests.length ? `<div class="wk-line">🏅 Kỷ lục: ${esc(bests.join(' · '))}</div>` : ''}
      <div class="wk-actions">
        <button class="btn primary" type="button" data-action="workout-new">${ICON.plus} Ghi buổi tập</button>
        <button class="btn" type="button" data-action="month-open" data-value="now">Theo tháng</button>
        <button class="btn" type="button" data-action="workout-history">Lịch sử</button>
      </div>
    </section>`;
  }

  function renderHabits() {
    const t0 = todayStr();
    const habits = sortHabits(state.habits);
    const doneToday = habits.filter((h) => habitDone(h.id, t0)).length;
    const lead = `<p class="lead">${habits.length ? `Hôm nay đã làm ${doneToday}/${habits.length} thói quen` : 'Thói quen nhỏ, lặp lại mỗi ngày'}</p>`;
    let h = pageHead({ eyebrow: 'Mỗi ngày một chút', title: 'Thói quen', extra: lead });
    if (hasExercise()) h += `<div class="section-title"><span>Tập luyện tuần này</span><span>${esc(fmtShort(weekStart(t0)))} – ${esc(fmtShort(addDays(weekStart(t0), 6)))}</span></div>${workoutWeekCard()}`;
    const missing = missingMyHabits();
    const suggestChips = missing.map(([i, n, tm, k]) => `<button class="chip" type="button" data-action="habit-suggest" data-icon="${esc(i)}" data-name="${esc(n)}" data-time="${tm || ''}" data-kind="${k || ''}">${esc(i)} ${esc(n)}${tm ? ` · ${tm}` : ''}</button>`).join('');
    if (!habits.length) {
      h += `<div class="empty"><div class="big">🌱</div><b>Chưa có thói quen nào</b>Thêm bộ thói quen của bạn chỉ với một lần bấm, hoặc bấm nút + để tự tạo.</div>
        <button class="btn block primary" type="button" data-action="habit-add-mine">${ICON.plus} Thêm ${missing.length} thói quen của tôi</button>
        <div class="suggest">${suggestChips}</div>`;
      return h;
    }
    const days = Array.from({ length: 7 }, (_, i) => addDays(t0, i - 6));
    if (hasExercise()) h += `<div class="section-title"><span>Thói quen</span><span>${doneToday}/${habits.length}</span></div>`;
    for (const hb of habits) {
      const done = habitDone(hb.id, t0);
      const ex = hb.kind === 'exercise';
      const act = ex ? 'workout-open' : 'habit-toggle';
      const streak = C.habitStreak(state.habitLog, hb.id, t0);
      const st = C.habitStatus(hb, done, nowMin());
      const when = st === 'due' ? ' · đến giờ' : st === 'missed' ? ' · đã lỡ' : '';
      const meta = `${hb.time ? `⏰ ${hb.time}${when} · ` : ''}${streak ? `🔥 ${streak} ngày liên tiếp` : 'Bắt đầu chuỗi ngày mới hôm nay'}`;
      const todays = ex ? workoutsOf(hb.id, t0) : [];
      const exLine = ex
        ? `<div class="habit-ex">${todays.length ? todays.map((w) => workoutRowHTML(w)).join('') : `<button class="wk-empty" type="button" data-action="workout-open" data-id="${hb.id}" data-date="${t0}">${ICON.plus} ${done ? 'Đã đánh dấu — bấm để ghi số liệu buổi tập' : 'Ghi buổi tập hôm nay (chạy, đạp xe…)'}</button>`}</div>`
        : '';
      h += `<div class="habit ${done ? 'done' : ''} ${ex ? 'is-ex' : ''}">
        <div class="habit-top">
          <button class="habit-check" type="button" data-action="${act}" data-id="${hb.id}" data-date="${t0}" aria-label="${ex ? `Ghi buổi tập ${esc(hb.name)}` : `${done ? 'Bỏ đánh dấu' : 'Đánh dấu đã làm'} ${esc(hb.name)}`}">${esc(hb.icon)}${done ? `<span class="badge">${ICON.check}</span>` : ''}</button>
          <button class="habit-main" type="button" data-action="habit-edit" data-id="${hb.id}"><span class="habit-name">${esc(hb.name)}</span><span class="habit-meta">${meta}</span></button>
        </div>
        ${exLine}
        <div class="habit-week">${days.map((d) => {
          const on = habitDone(hb.id, d);
          return `<button class="dot ${on ? 'on' : ''} ${d === t0 ? 'today' : ''}" type="button" data-action="${act}" data-id="${hb.id}" data-date="${d}" aria-label="${esc(fmtLong(d))}${on ? ': đã làm' : ''}">${DAY_SHORT[parseDate(d).getDay()]}</button>`;
        }).join('')}</div>
      </div>`;
    }
    h += `<button class="add-line" type="button" data-action="habit-new">${ICON.plus} Thêm thói quen</button>`;
    if (missing.length) {
      h += `<div class="section-title"><span>Bộ thói quen của bạn — còn thiếu</span>${missing.length > 1 ? `<button class="text-btn sm" type="button" data-action="habit-add-mine">Thêm tất cả</button>` : ''}</div>
        <div class="suggest left">${suggestChips}</div>`;
    }
    return h;
  }

  const MOODS = [[1, '😫', 'Mệt mỏi'], [2, '😕', 'Chưa ổn'], [3, '😐', 'Bình thường'], [4, '🙂', 'Tốt'], [5, '😄', 'Tuyệt vời']];

  function renderReview() {
    const date = ui.reviewDate, t0 = todayStr();
    const list = sortDay(tasksOn(date));
    const done = list.filter((t) => t.done).length;
    const pct = list.length ? Math.round((done / list.length) * 100) : 0;
    const undone = list.filter((t) => !t.done);
    const movable = undone.filter((t) => !t.repeatId);
    const habitsDone = state.habits.filter((hb) => habitDone(hb.id, date)).length;
    const rv = state.reviews[date] || { note: '', mood: null };
    const rel = relLabel(date);
    let msg = 'Chưa có việc nào cho ngày này';
    if (list.length) {
      if (pct === 100) msg = 'Tuyệt vời! Xong hết rồi 🎉';
      else if (pct >= 70) msg = 'Một ngày hiệu quả 👏';
      else if (pct >= 40) msg = 'Ổn rồi, mai làm tiếp 💪';
      else msg = 'Mỗi bước nhỏ đều đáng giá 🌱';
    }
    const parts = [`Hoàn thành ${done}/${list.length} việc`];
    const disc = C.discipline(list, Date.now());
    if (disc.due) parts.push(`Đúng giờ ${disc.onTime}/${disc.due}`);
    if (state.habits.length) parts.push(`Thói quen ${habitsDone}/${state.habits.length}`);
    const goal = state.settings.focusGoal;
    const fd = focusDay(date);
    if (state.focusLog[date] || goal || fd.n) {
      parts.push(`Tập trung ${fmtDur(state.focusLog[date] || 0)}${goal ? ` / mục tiêu ${fmtDur(goal)}` : ''}${fd.n ? ` (${fd.done} phiên xong${fd.quit ? `, ${fd.quit} bỏ dở` : ''})` : ''}`);
    }
    const wks = workoutsOf(null, date);
    if (wks.length) {
      const km = (type) => wks.filter((w) => w.type === type).reduce((a, w) => a + (w.km || 0), 0);
      const bits = [];
      if (km('run')) bits.push(`chạy ${C.fmtNum(km('run'))} km`);
      if (km('ride')) bits.push(`đạp xe ${C.fmtNum(km('ride'))} km`);
      bits.push(`${wks.reduce((a, w) => a + w.minutes, 0)} phút`);
      parts.push(`Tập luyện: ${bits.join(', ')}`);
    }

    let h = pageHead({ eyebrow: `Tổng kết · ${rel || parseDate(date).getFullYear()}`, title: fmtLong(date), prev: 'review-prev', next: 'review-next', titleAction: date === t0 ? null : 'review-today' });
    h += `<section class="card review-sum">${ring(pct, list.length ? `${pct}%` : '–')}
      <div class="summary-text"><div class="greet">${esc(msg)}</div><div class="sub">${parts.join(' · ')}</div></div>
    </section>`;

    if (wks.length) {
      h += `<div class="section-title"><span>Buổi tập</span><span>${wks.length}</span></div>
        <div class="wk-list">${wks.map((w) => workoutRowHTML(w)).join('')}</div>`;
    }

    if (undone.length) {
      const target = date < t0 ? 'hôm nay' : 'ngày hôm sau';
      h += `<div class="section-title"><span>Chưa xong</span><span>${undone.length}</span></div>
        <div class="list">${undone.map((t) => taskRow(t)).join('')}</div>
        ${movable.length ? `<button class="btn block" type="button" data-action="move-undone" data-date="${date}">${ICON.arrowRight} Chuyển ${movable.length} việc sang ${target}</button>` : ''}`;
    }

    h += `<div class="section-title"><span>Hôm nay bạn thấy thế nào?</span></div>
      <div class="mood">${MOODS.map(([v, e, l]) => `<button type="button" class="${rv.mood === v ? 'on' : ''}" data-action="mood" data-mood="${v}"><span>${e}</span>${l}</button>`).join('')}</div>
      <div class="section-title"><span>Ghi chú cuối ngày</span></div>
      ${vfield(`<textarea id="review-note" class="input review-note" data-input="review-note" maxlength="5000" placeholder="Điều gì làm tốt? Điều gì cần cải thiện? Ngày mai ưu tiên việc gì?">${esc(rv.note)}</textarea>`, 'review-note', true)}`;

    const days = Array.from({ length: 7 }, (_, i) => addDays(date, i - 6));
    h += `<div class="section-title"><span>7 ngày gần nhất</span></div><div class="card"><div class="chart">${days.map((d) => {
      const l = tasksOn(d);
      const p = l.length ? Math.round((l.filter((t) => t.done).length / l.length) * 100) : 0;
      return `<button class="col ${d === date ? 'sel' : ''} ${l.length ? '' : 'none'}" type="button" data-action="goto-review" data-date="${d}" aria-label="${esc(fmtLong(d))}: ${l.length ? `${p}%` : 'không có việc'}">
        <span class="v">${l.length ? `${p}%` : ''}</span><span class="bw"><span class="b" style="height:${l.length ? Math.max(p, 4) : 3}%"></span></span><small>${DAY_SHORT[parseDate(d).getDay()]}</small>
      </button>`;
    }).join('')}</div></div>`;
    return h;
  }

  /* ================= Bảng trượt (sheet) ================= */
  let lockY = 0;
  let sheetTimer = null;
  let confirmResolve = null;
  let choiceOptions = [];

  function lockScroll() {
    if (document.body.classList.contains('locked')) return;
    lockY = window.scrollY;
    document.body.style.top = `-${lockY}px`;
    document.body.classList.add('locked');
  }
  function unlockScroll() {
    if (!document.body.classList.contains('locked')) return;
    document.body.classList.remove('locked');
    document.body.style.top = '';
    window.scrollTo(0, lockY);
  }
  function openSheet(html) {
    const root = $('#sheet-root');
    Voice.stop('switch');
    Voice.hideHint();
    planAbort(); // đang chờ AI lập kế hoạch mà mở bảng khác: huỷ cuộc gọi
    clearTimeout(sheetTimer);
    root.innerHTML = `<div class="sheet-backdrop" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    root.hidden = false;
    lockScroll();
    void root.offsetWidth; // vẽ trạng thái ban đầu trước để có hiệu ứng trượt lên
    root.classList.add('open');
  }
  function closeSheet(immediate) {
    const root = $('#sheet-root');
    if (root.hidden) return;
    Voice.stop('close');
    Voice.hideHint();
    planAbort();
    if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(null); }
    const ae = document.activeElement;
    if (ae && ae.blur) ae.blur();
    root.classList.remove('open');
    const finish = () => { root.hidden = true; root.innerHTML = ''; unlockScroll(); };
    clearTimeout(sheetTimer);
    if (immediate) finish(); else sheetTimer = setTimeout(finish, 240);
  }
  const sheetOpen = () => !$('#sheet-root').hidden;

  // Hộp chọn nhiều phương án; trả về value của phương án được chọn, hoặc null nếu huỷ.
  function choiceBox(msg, options) {
    if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(null); }
    return new Promise((resolve) => {
      choiceOptions = options;
      openSheet(`<div class="confirm"><p>${esc(msg)}</p>
        ${options.map((o, i) => `<button class="btn block ${o.style === 'danger' ? 'danger-fill' : o.style === 'primary' ? 'primary' : ''}" type="button" data-action="choice" data-i="${i}">${esc(o.label)}</button>`).join('')}
        <button class="btn block" type="button" data-action="confirm-cancel">Huỷ</button></div>`);
      confirmResolve = resolve;
    });
  }
  const confirmBox = (msg, okLabel, danger) =>
    choiceBox(msg, [{ label: okLabel || 'Đồng ý', value: true, style: danger ? 'danger' : 'primary' }]).then((v) => v === true);
  function resolveConfirm(value) {
    const r = confirmResolve;
    confirmResolve = null;
    closeSheet(true);
    if (r) r(value);
  }

  /* ---------- Thêm / sửa việc ---------- */
  const DURATIONS = [[15, '15 phút'], [30, '30 phút'], [45, '45 phút'], [60, '1 giờ'], [90, '1,5 giờ'], [120, '2 giờ']];
  const REMINDS = [[null, 'Không'], [0, 'Đúng giờ'], [5, '5 phút'], [10, '10 phút'], [15, '15 phút'], [30, '30 phút']];
  const REPEAT_PRESETS = [['none', 'Không'], ['daily', 'Hằng ngày'], ['weekdays', 'T2–T6'], ['weekend', 'Cuối tuần'], ['weekly', 'Hằng tuần'], ['custom', 'Chọn thứ']];
  const chipVal = (v) => (v == null ? 'none' : String(v));
  const parseChip = (s) => (s === 'none' ? null : Number(s));

  function nextSlot(date) {
    if (date !== todayStr()) return '09:00';
    const m = Math.ceil((nowMin() + 1) / 30) * 30;
    return m >= 1440 ? '23:30' : fromMin(m);
  }

  function openTaskSheet(task, preset, keepDraft) {
    const p = preset || {};
    const isNew = !task;
    const series = task && task.repeatId ? findRepeat(task.repeatId) : null;
    if (keepDraft) draft = keepDraft;
    else if (task) {
      draft = {
        id: task.id, title: task.title, date: task.date, start: task.start, duration: task.duration,
        remind: task.remind, priority: C.prioOf(task), note: task.note,
        days: series ? series.days.slice() : [],
        repeatMode: series ? C.presetOf(series.days, task.origDate || task.date) : 'none',
      };
    } else {
      draft = {
        id: null, title: '', date: p.date || ui.date, start: p.start || null, duration: 30,
        remind: p.start ? state.settings.remindDefault : null, priority: p.priority || 3, note: '', days: [], repeatMode: 'none',
      };
    }
    const t0 = todayStr();
    const shiftLabel = !isNew && task.date < t0 ? 'Chuyển sang hôm nay' : 'Dời sang ngày hôm sau';
    const seriesInfo = series
      ? `<div class="series-info">${ICON.repeat}Thuộc chuỗi lặp lại · ${esc(C.repeatLabel(series.days))}${series.endDate ? ` · đến ${fmtShort(series.endDate)}` : ''}</div>`
      : '';
    openSheet(`
      <div class="sheet-head">
        <button class="text-btn" type="button" data-action="close-sheet">Huỷ</button>
        <h2>${isNew ? 'Việc mới' : 'Sửa việc'}</h2>
        <button class="text-btn strong" type="button" data-action="save-task">Lưu</button>
      </div>
      <div class="sheet-body">
        ${vfield(`<input id="f-title" class="input big" type="text" data-field="title" placeholder="Bạn sẽ làm gì?" maxlength="200" autocomplete="off" enterkeyhint="done" value="${esc(draft.title)}">`, 'f-title')}
        ${isNew ? `<button class="plan-link" type="button" data-action="open-planner">${ICON.sparkle}<span>Nói cả ngày một lần, app tự tách việc và xếp giờ</span></button>` : ''}
        <div class="label">Mức ưu tiên</div>
        <div class="chips prio-chips">${[1, 2, 3, 4].map((v) => `<button class="chip pchip p${v} ${draft.priority === v ? 'on' : ''}" type="button" data-action="chip" data-group="priority" data-value="${v}">${PRIO[v]}</button>`).join('')}</div>
        <div class="field-row"><label for="f-date">Ngày</label><input id="f-date" class="input" type="date" data-field="date" value="${draft.date}"></div>
        <div class="field-row"><label for="f-start">Giờ bắt đầu</label>
          <div class="time-wrap">
            <button id="btn-set-start" class="chip" type="button" data-action="set-start">${ICON.clock}Chọn giờ</button>
            <input id="f-start" class="input" type="time" data-field="start" value="${draft.start || ''}">
            <button id="btn-clear-start" class="icon-btn sm" type="button" data-action="clear-start" aria-label="Bỏ giờ">${ICON.close}</button>
          </div>
        </div>
        <div id="timed-fields">
          <div class="label">Thời lượng</div>
          <div class="chips">${DURATIONS.map(([v, l]) => `<button class="chip ${draft.duration === v ? 'on' : ''}" type="button" data-action="chip" data-group="duration" data-value="${v}">${l}</button>`).join('')}</div>
          <div class="label">Nhắc trước</div>
          <div class="chips">${REMINDS.map(([v, l]) => `<button class="chip ${draft.remind === v ? 'on' : ''}" type="button" data-action="chip" data-group="remind" data-value="${chipVal(v)}">${l}</button>`).join('')}</div>
          <p class="set-note" id="remind-note" aria-live="polite"></p>
        </div>
        <div class="label">Lặp lại</div>
        <div class="chips">${REPEAT_PRESETS.map(([k, l]) => `<button class="chip ${draft.repeatMode === k ? 'on' : ''}" type="button" data-action="repeat-preset" data-value="${k}">${l}</button>`).join('')}</div>
        <div class="chips day-picks" id="repeat-days" ${draft.repeatMode === 'custom' ? '' : 'hidden'}>${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="chip wday ${draft.days.includes(d) ? 'on' : ''}" type="button" data-action="repeat-day" data-value="${d}">${DAY_SHORT[d]}</button>`).join('')}</div>
        ${seriesInfo}
        ${vfield(`<textarea id="f-note" class="input" data-field="note" rows="3" maxlength="2000" placeholder="Ghi chú (không bắt buộc)">${esc(draft.note)}</textarea>`, 'f-note', true)}
        ${isNew ? '' : `<div class="sheet-actions">
          <button class="btn block" type="button" data-action="focus-task">${ICON.focus} Bắt đầu tập trung ${state.settings.focusWork} phút</button>
          ${state.settings.shortcutsEnabled ? `<button class="btn block" type="button" data-action="task-shortcut">${ICON.bolt} Tạo Lời nhắc iPhone (Phím tắt)</button>
            ${task.shortcutAt ? `<p class="set-note">Đã gửi sang Phím tắt lúc ${fmtDateTime(task.shortcutAt)}</p>` : ''}` : ''}
          <button class="btn block" type="button" data-action="task-ics">${ICON.calendarPlus} Thêm vào Lịch iPhone${series ? ' (cả chuỗi lặp)' : ''}</button>
          <button class="btn block" type="button" data-action="task-shift">${ICON.arrowRight} ${shiftLabel}</button>
          <button class="btn block danger" type="button" data-action="task-delete">${ICON.trash} Xoá việc</button>
        </div>`}
      </div>`);
    updateTimedFields();
    if (isNew && !keepDraft) $('#f-title').focus();
  }

  function updateTimedFields() {
    if (!draft) return;
    const has = !!draft.start;
    const inp = $('#f-start');
    if (!inp) return;
    inp.hidden = !has;
    if (has && inp.value !== draft.start) inp.value = draft.start;
    $('#btn-set-start').hidden = has;
    $('#btn-clear-start').hidden = !has;
    $('#timed-fields').classList.toggle('is-disabled', !has);
    $$('.chip[data-group="remind"]').forEach((c) => c.classList.toggle('on', parseChip(c.dataset.value) === draft.remind));
    $$('.chip[data-group="duration"]').forEach((c) => c.classList.toggle('on', Number(c.dataset.value) === draft.duration));
    updateRemindNote();
  }
  // Dòng ghi rõ chuông sẽ kêu lúc nào (bản 1.6.2).
  function updateRemindNote() {
    const el = $('#remind-note');
    if (!el || !draft) return;
    if (!draft.start) { el.textContent = ''; return; }
    if (draft.remind == null) { el.textContent = 'Việc này không kêu chuông.'; return; }
    const s = toMin(draft.start), parts = [];
    if (draft.remind > 0) parts.push(`${fromMin(s - draft.remind)} (trước ${draft.remind} phút)`);
    parts.push(`${draft.start} (bắt đầu)`);
    if (state.settings.endAlert) parts.push(`${fromMin(s + (Number(draft.duration) || 30))} (hết giờ, nếu chưa xong)`);
    el.textContent = `Chuông kêu lúc ${parts.join(' · ')} — khi app đang mở.`;
  }

  function setRepeatPreset(k) {
    if (!draft) return;
    draft.repeatMode = k;
    if (k === 'none') draft.days = [];
    else if (k === 'daily') draft.days = [0, 1, 2, 3, 4, 5, 6];
    else if (k === 'weekdays') draft.days = [1, 2, 3, 4, 5];
    else if (k === 'weekend') draft.days = [0, 6];
    else if (k === 'weekly') draft.days = [dow(draft.date)];
    else if (k === 'custom' && !draft.days.length) draft.days = [dow(draft.date)];
    updateRepeatUI();
  }
  function toggleRepeatDay(d) {
    if (!draft) return;
    const s = new Set(draft.days);
    if (s.has(d)) s.delete(d); else s.add(d);
    draft.days = normDays(Array.from(s));
    updateRepeatUI();
  }
  function updateRepeatUI() {
    $$('[data-action="repeat-preset"]').forEach((c) => c.classList.toggle('on', c.dataset.value === draft.repeatMode));
    const row = $('#repeat-days');
    if (row) row.hidden = draft.repeatMode !== 'custom';
    $$('[data-action="repeat-day"]').forEach((c) => c.classList.toggle('on', draft.days.includes(Number(c.dataset.value))));
  }

  async function saveTask() {
    const d = draft;
    if (!d) return;
    const title = (d.title || '').trim();
    if (!title) { toast('Hãy nhập tên việc'); const f = $('#f-title'); if (f) f.focus(); return; }
    const data = {
      title: title.slice(0, 200),
      date: RE_DATE.test(d.date || '') ? d.date : ui.date,
      start: RE_TIME.test(d.start || '') ? d.start : null,
      duration: d.duration || 30,
      priority: C.prioOf(d),
      note: (d.note || '').trim().slice(0, 2000),
    };
    data.remind = data.start ? d.remind : null;
    const days = d.repeatMode === 'none' ? [] : normDays(d.days);
    const fields = { title: data.title, start: data.start, duration: data.duration, remind: data.remind, priority: data.priority, note: data.note };
    let msg = '';

    if (!d.id) {
      if (days.length) {
        state.repeats.push(Object.assign({ id: uid(), days, startDate: data.date, endDate: null, skips: [], createdAt: Date.now() }, fields));
        ensureRange(data.date, data.date);
        msg = `Đã tạo việc lặp lại: ${C.repeatLabel(days)}`;
      } else {
        state.tasks.push(Object.assign({ id: uid(), done: false, doneAt: null, createdAt: Date.now(), repeatId: null, origDate: null, focusMin: 0, shortcutAt: null }, data));
        if (ui.tab === 'today' && data.date !== ui.date) msg = `Đã thêm vào ${relLabel(data.date) || fmtLong(data.date)}`;
      }
    } else {
      const task = findTask(d.id);
      if (!task) { draft = null; closeSheet(); return; }
      const series = task.repeatId ? findRepeat(task.repeatId) : null;
      if (!series) {
        Object.assign(task, data);
        if (days.length) {
          const r = Object.assign({ id: uid(), days, startDate: task.date, endDate: null, skips: [], createdAt: Date.now() }, fields);
          state.repeats.push(r);
          if (days.includes(dow(task.date))) { task.repeatId = r.id; task.origDate = task.date; }
          msg = `Đã chuyển thành việc lặp lại: ${C.repeatLabel(days)}`;
        }
      } else if (!days.length) {
        Object.assign(task, data);
        C.endSeries(state, series.id, addDays(task.origDate || task.date, 1));
        msg = 'Đã dừng lặp lại từ ngày hôm sau';
      } else {
        const changed = Object.keys(fields).some((k) => fields[k] !== task[k]);
        let scope = C.sameDays(days, series.days) ? 'one' : 'all';
        if (scope === 'one' && changed) {
          scope = await choiceBox('Áp dụng thay đổi cho', [
            { label: 'Chỉ ngày này', value: 'one', style: 'primary' },
            { label: 'Ngày này và các ngày sau', value: 'all' },
          ]);
          if (!scope) { openTaskSheet(task, null, d); return; }
        }
        Object.assign(task, data);
        if (scope === 'all') {
          C.splitSeries(state, series.id, task.origDate || task.date, Object.assign({ days }, fields));
          msg = 'Đã cập nhật chuỗi lặp lại từ ngày này';
        }
      }
    }
    commit();
    draft = null;
    render();
    closeSheet();
    if (data.priority === 1 && tasksOn(data.date).filter((t) => !t.done && C.prioOf(t) === 1).length > 3) toast('Mẹo: hơn 3 việc Gấp một ngày thì khó làm hết — cân nhắc hạ bớt mức');
    else if (msg) toast(msg);
  }

  let renderTimer = null;
  function toggleTask(id) {
    const t = findTask(id);
    if (!t) return;
    t.done = !t.done;
    t.doneAt = t.done ? Date.now() : null;
    commit();
    $$('.task').filter((r) => r.dataset.id === id).forEach((r) => r.classList.toggle('done', t.done));
    if (t.done) playTick();
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => { if (!sheetOpen()) render(); }, 380);
  }

  function shiftTask(id) {
    const t = findTask(id);
    if (!t) return;
    const t0 = todayStr();
    t.date = t.date < t0 ? t0 : addDays(t.date, 1);
    commit();
    draft = null;
    render();
    closeSheet();
    toast(`Đã chuyển sang ${relLabel(t.date) || fmtLong(t.date)}`);
  }

  async function deleteTask(id) {
    const t = findTask(id);
    if (!t) return;
    const series = t.repeatId ? findRepeat(t.repeatId) : null;
    if (series) {
      const choice = await choiceBox(`Xoá việc lặp lại “${t.title}”?`, [
        { label: 'Chỉ xoá ngày này', value: 'one', style: 'danger' },
        { label: 'Xoá ngày này và các ngày sau', value: 'all', style: 'danger' },
      ]);
      if (!choice) return;
      draft = null;
      if (choice === 'one') {
        C.skipInstance(state, t);
        commit();
        render();
        toast('Đã xoá việc của ngày này', 'Hoàn tác', () => {
          series.skips = series.skips.filter((x) => x !== t.origDate);
          state.tasks.push(t);
          commit();
          render();
        });
      } else {
        C.endSeries(state, series.id, t.origDate || t.date);
        state.tasks = state.tasks.filter((x) => x !== t);
        commit();
        render();
        toast('Đã dừng và xoá chuỗi lặp lại từ ngày này');
      }
      return;
    }
    const ok = await confirmBox(`Xoá việc “${t.title}”?`, 'Xoá', true);
    if (!ok) return;
    state.tasks = state.tasks.filter((x) => x !== t);
    commit();
    draft = null;
    render();
    toast('Đã xoá việc', 'Hoàn tác', () => { state.tasks.push(t); commit(); render(); });
  }

  function moveTasks(list, target) {
    list.forEach((t) => { t.date = target; });
    commit();
    render();
    toast(`Đã chuyển ${list.length} việc sang ${relLabel(target) || fmtLong(target)}`);
  }
  function moveOverdue() {
    const t0 = todayStr();
    moveTasks(state.tasks.filter((t) => t.date < t0 && !t.done && !t.repeatId), t0);
  }
  function moveUndone(date) {
    const t0 = todayStr();
    const target = date < t0 ? t0 : addDays(date, 1);
    moveTasks(tasksOn(date).filter((t) => !t.done && !t.repeatId), target);
  }

  // Việc kèm những thay đổi đang sửa dở trong bảng (chưa bấm Lưu).
  function taskWithDraft(saved) {
    const t = Object.assign({}, saved);
    if (draft && draft.id === saved.id) {
      if ((draft.title || '').trim()) t.title = draft.title.trim();
      if (RE_DATE.test(draft.date || '')) t.date = draft.date;
      t.start = RE_TIME.test(draft.start || '') ? draft.start : null;
      t.duration = draft.duration || 30;
      t.remind = t.start ? draft.remind : null;
      t.note = (draft.note || '').trim();
    }
    return t;
  }

  /* ---------- Thói quen ---------- */
  function openHabitSheet(hb) {
    draft = hb ? { id: hb.id, name: hb.name, icon: hb.icon, time: hb.time, isEx: hb.kind === 'exercise' } : { id: null, name: '', icon: HABIT_ICONS[0], time: null, isEx: false };
    openSheet(`
      <div class="sheet-head">
        <button class="text-btn" type="button" data-action="close-sheet">Huỷ</button>
        <h2>${hb ? 'Sửa thói quen' : 'Thói quen mới'}</h2>
        <button class="text-btn strong" type="button" data-action="save-habit">Lưu</button>
      </div>
      <div class="sheet-body">
        ${vfield(`<input id="f-habit" class="input big" type="text" data-field="name" placeholder="Ví dụ: Đọc sách 20 phút" maxlength="60" autocomplete="off" enterkeyhint="done" value="${esc(draft.name)}">`, 'f-habit')}
        <div class="field-row"><label for="f-htime">Giờ thực hiện</label>
          <div class="time-wrap">
            <input id="f-htime" class="input" type="time" data-field="time" value="${draft.time || ''}">
            <button class="icon-btn sm" type="button" data-action="habit-clear-time" aria-label="Bỏ giờ">${ICON.close}</button>
          </div>
        </div>
        <p class="set-note">Không bắt buộc. Có giờ thì app nhắc lúc đó (khi app đang mở); trong 2 tiếng sau giờ đặt, thói quen hiện "đến giờ" (cam), quá 2 tiếng chưa làm thì hiện "đã lỡ" (viền đỏ).</p>
        <div class="set-group"><label class="set-row"><div><div class="t">Thói quen tập thể dục</div><div class="d">Bấm vào sẽ mở bảng ghi buổi tập: chạy bộ, đạp xe, sức mạnh</div></div>
          <input class="switch" type="checkbox" data-field="isEx" ${draft.isEx ? 'checked' : ''}></label></div>
        <div class="label">Biểu tượng</div>
        <div class="emoji-grid">${HABIT_ICONS.map((i) => `<button class="emoji ${i === draft.icon ? 'on' : ''}" type="button" data-action="habit-icon" data-icon="${i}">${i}</button>`).join('')}</div>
        ${hb ? `<div class="sheet-actions">
          <button class="btn block" type="button" data-action="habit-ics">${ICON.calendarPlus} Nhắc hằng ngày qua Lịch iPhone</button>
          <button class="btn block danger" type="button" data-action="habit-delete">${ICON.trash} Xoá thói quen</button>
        </div>` : ''}
      </div>`);
    if (!hb) $('#f-habit').focus();
  }

  function saveHabit() {
    if (!draft) return;
    const name = (draft.name || '').trim().slice(0, 60);
    if (!name) { toast('Hãy nhập tên thói quen'); const f = $('#f-habit'); if (f) f.focus(); return; }
    const time = RE_TIME.test(draft.time || '') ? draft.time : null;
    const kind = draft.isEx ? 'exercise' : '';
    if (draft.id) {
      const hb = findHabit(draft.id);
      if (hb) { hb.name = name; hb.icon = draft.icon; hb.time = time; hb.kind = kind; }
    } else {
      state.habits.push({ id: uid(), name, icon: draft.icon, time, kind, createdAt: Date.now() });
    }
    commit();
    draft = null;
    render();
    closeSheet();
  }

  // File Lịch lặp hằng ngày cho thói quen có giờ — để iOS nhắc kể cả khi app đang tắt.
  function exportHabitICS(id) {
    const hb = findHabit(id);
    if (!hb) return;
    const time = draft && draft.id === id ? (RE_TIME.test(draft.time || '') ? draft.time : null) : hb.time;
    if (!time) { toast('Hãy đặt giờ thực hiện trước'); return; }
    const name = draft && draft.id === id && (draft.name || '').trim() ? draft.name.trim() : hb.name;
    const ics = C.buildICS([{
      uid: `habit-${hb.id}`, title: `${hb.icon} ${name}`, note: 'Thói quen hằng ngày — đánh dấu đã làm trong app Hôm Nay.',
      date: todayStr(), start: time, duration: 30, trigger: '-PT0M', rrule: 'FREQ=DAILY',
    }]);
    deliverFile(`thoi-quen-${C.slugify(name)}.ics`, ics, 'text/calendar');
  }

  async function deleteHabit(id) {
    const hb = findHabit(id);
    if (!hb) return;
    const nW = state.workouts.filter((w) => w.habitId === id).length;
    const ok = await confirmBox(`Xoá thói quen “${hb.name}” và toàn bộ lịch sử của nó${nW ? ` (kể cả ${nW} buổi tập đã ghi)` : ''}?`, 'Xoá', true);
    if (!ok) return;
    state.habits = state.habits.filter((x) => x.id !== id);
    state.workouts = state.workouts.filter((w) => w.habitId !== id);
    for (const d of Object.keys(state.habitLog)) {
      state.habitLog[d] = state.habitLog[d].filter((x) => x !== id);
      if (!state.habitLog[d].length) delete state.habitLog[d];
    }
    commit();
    draft = null;
    render();
    toast('Đã xoá thói quen');
  }

  function toggleHabit(id, date) {
    if (!findHabit(id) || !RE_DATE.test(date || '')) return;
    if (date > todayStr()) { toast('Chưa tới ngày này'); return; }
    const arr = state.habitLog[date] || (state.habitLog[date] = []);
    const i = arr.indexOf(id);
    if (i >= 0) arr.splice(i, 1); else { arr.push(id); playTick(); }
    if (!arr.length) delete state.habitLog[date];
    commit();
    render();
  }

  /* ---------- Ghi buổi tập ---------- */
  // Mở từ thói quen tập thể dục (habitId + ngày), từ thẻ tuần (không có habitId) hoặc để sửa một buổi đã ghi (wid).
  // back: mở từ trang "Theo tháng" thì Lưu / Huỷ / Xoá xong quay lại trang đó (xem sheetBack).
  function openWorkoutSheet(habitId, date, wid, back) {
    const t0 = todayStr();
    const w = wid ? state.workouts.find((x) => x.id === wid) : null;
    if (wid && !w) return;
    if (w) { habitId = w.habitId; date = w.date; }
    date = RE_DATE.test(date || '') ? date : t0;
    if (date > t0) { toast('Chưa tới ngày này'); return; }
    const exHabits = sortHabits(state.habits).filter((x) => x.kind === 'exercise');
    let hb = habitId ? findHabit(habitId) : null;
    if (!hb && !w) hb = exHabits.find((x) => !habitDone(x.id, date)) || exHabits[0] || null;
    const last = state.workouts.filter((x) => !hb || x.habitId === hb.id).sort((a, b) => b.createdAt - a.createdAt)[0];
    draft = {
      kind: 'workout', id: w ? w.id : null, habitId: hb ? hb.id : null, date,
      type: w ? w.type : last ? last.type : 'run',
      minutes: w ? String(w.minutes) : '', km: w && w.km ? C.fmtNum(w.km, 2) : '',
      rpe: w ? w.rpe : null, note: w ? w.note : '',
      back: validBack(back),
    };
    const existing = !w && draft.habitId ? workoutsOf(draft.habitId, date) : [];
    const done = draft.habitId && habitDone(draft.habitId, date);
    const chip = (group, value, label, on) => `<button class="chip ${on ? 'on' : ''}" type="button" data-action="chip" data-group="${group}" data-value="${esc(value)}">${esc(label)}</button>`;
    const rel = relLabel(date);
    openSheet(`
      <div class="sheet-head">
        <button class="text-btn" type="button" data-action="close-sheet">Huỷ</button>
        <h2>${w ? 'Sửa buổi tập' : 'Ghi buổi tập'}</h2>
        <button class="text-btn strong" type="button" data-action="save-workout">Lưu</button>
      </div>
      <div class="sheet-body">
        <div class="wk-date">${esc(rel ? `${rel} · ` : '')}${esc(fmtLong(date))}</div>
        ${existing.length ? `<div class="label">Đã ghi trong ngày</div><div class="wk-list">${existing.map((x) => workoutRowHTML(x, { back: draft.back })).join('')}</div><div class="label">Thêm một buổi nữa</div>` : ''}
        ${exHabits.length ? `<div class="label">Thuộc thói quen</div><div class="chips">${exHabits.map((x) => chip('w-habit', x.id, `${x.icon} ${x.name}`, draft.habitId === x.id)).join('')}${chip('w-habit', 'none', 'Không gắn', !draft.habitId)}</div>` : ''}
        <div class="label">Loại</div>
        <div class="chips">${Object.entries(WTYPE).map(([k, [i, n]]) => chip('w-type', k, `${i} ${n}`, draft.type === k)).join('')}</div>
        <div class="field-row wf"><label for="w-min">Thời gian (phút)</label><input id="w-min" class="input" type="number" inputmode="numeric" min="1" max="600" step="1" data-wfield="minutes" placeholder="ví dụ 35" value="${esc(draft.minutes)}"></div>
        <div class="field-row wf" id="w-km-row" ${draft.type === 'strength' ? 'hidden' : ''}><label for="w-km">Quãng đường (km)</label><input id="w-km" class="input" type="text" inputmode="decimal" maxlength="7" data-wfield="km" placeholder="ví dụ 5,2" value="${esc(draft.km)}"></div>
        <div class="label">Mức gắng sức cả buổi: 1 rất nhẹ … 10 tối đa</div>
        <div class="chips rpe-chips">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => chip('w-rpe', v, String(v), draft.rpe === v)).join('')}</div>
        <p class="set-note">Chấm một lần sau khi tập xong, cho cả buổi. Theo WHO, trên thang 0–10 mức 5–6 là vận động vừa, 7–8 là vận động mạnh.</p>
        ${vfield(`<input id="w-note" class="input" type="text" maxlength="200" data-wfield="note" placeholder="Ghi chú (tuỳ chọn): cung đường, cảm giác…" value="${esc(draft.note)}">`, 'w-note')}
        <div class="label">App tính được</div>
        <div class="wk-preview" id="wk-preview">${workoutPreviewHTML()}</div>
        <div class="sheet-actions">
          ${w ? `<button class="btn block danger" type="button" data-action="workout-delete">${ICON.trash} Xoá buổi tập này</button>` : ''}
          ${!w && draft.habitId && !done ? `<button class="btn block" type="button" data-action="workout-markonly">${ICON.check} Chỉ đánh dấu đã tập (không ghi số liệu)</button>` : ''}
          ${!w && draft.habitId && done && !existing.length ? `<button class="btn block" type="button" data-action="workout-unmark">Bỏ đánh dấu ngày này</button>` : ''}
        </div>
      </div>`);
  }
  // Đọc số từ ô nhập: chấp nhận cả dấu phẩy lẫn dấu chấm thập phân.
  const readNum = (v) => { const n = parseFloat(String(v == null ? '' : v).trim().replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
  function workoutFromDraft() {
    const d = draft;
    const min = Math.round(readNum(d.minutes));
    const km = readNum(d.km);
    return {
      type: d.type, rpe: d.rpe,
      minutes: min >= 1 && min <= 600 ? min : 0,
      km: d.type !== 'strength' && km > 0 && km <= 500 ? Math.round(km * 100) / 100 : null,
    };
  }
  function workoutPreviewHTML() {
    const w = workoutFromDraft();
    if (!w.minutes) return '<p class="wk-hint">Nhập số phút để xem tốc độ, cường độ, phút tính vào mục tiêu tuần, calo và tải tập.</p>';
    const s = state.settings;
    const m = C.workoutMetrics(w, s.weightKg);
    const aerobic = w.type === 'run' || w.type === 'ride';
    const rows = [];
    if (w.type === 'run' && m.pace) rows.push(['Pace', `${C.fmtPace(m.pace)} phút/km · ${C.fmtNum(m.speed)} km/h`]);
    if (w.type === 'ride' && m.speed) rows.push(['Tốc độ', `${C.fmtNum(m.speed)} km/h`]);
    if (m.met != null) rows.push(['MET', `${C.fmtNum(m.met)} (mục ${m.code}, Compendium 2024)${m.outside ? ' · tốc độ ngoài bảng, lấy mục gần nhất' : ''}`]);
    else if (aerobic) rows.push(['MET', 'Nhập quãng đường để tính']);
    let why = '';
    if (m.met != null) why = m.met >= 6 ? ' (MET ≥ 6)' : m.met >= 3 ? ' (MET 3–5,9)' : ' (MET < 3)';
    else if (aerobic) why = w.rpe >= 7 ? ` (gắng sức ${w.rpe})` : ' (tối thiểu: chạy bộ, đạp xe đều ≥ 3 MET)';
    else if (w.rpe != null) why = ` (gắng sức ${w.rpe})`;
    rows.push(['Cường độ', `${INTENSITY[m.intensity]}${why}`]);
    if (w.type === 'strength') rows.push(['Mục tiêu tuần', 'Tính 1 ngày sức mạnh (WHO: ≥ 2 ngày/tuần)']);
    else rows.push(['Mục tiêu tuần', m.whoMin ? `+${m.whoMin} phút${m.intensity === 'vig' ? ` (${w.minutes} phút mạnh × 2)` : ''}` : 'Không tính — chọn mức gắng sức (≥ 5)']);
    let kcal;
    if (m.kcal != null) kcal = `≈ ${fmtInt(m.kcal)} kcal (MET × ${s.weightKg} kg × giờ; chỉ là ước tính)`;
    else if (!aerobic) kcal = 'Chưa có số MET cho loại này';
    else if (!s.weightKg) kcal = 'Nhập cân nặng ở Cài đặt → Tập luyện';
    else kcal = 'Cần quãng đường để tính';
    rows.push(['Calo', kcal]);
    rows.push(['Tải tập', m.load != null ? `${fmtInt(m.load)} (gắng sức ${w.rpe} × ${w.minutes} phút)` : 'Chọn mức gắng sức để tính']);
    return `<dl>${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  }
  function updateWorkoutPreview() {
    const el = $('#wk-preview');
    if (el && draft && draft.kind === 'workout') el.innerHTML = workoutPreviewHTML();
  }
  function saveWorkout() {
    if (!draft || draft.kind !== 'workout') return;
    const o = workoutFromDraft();
    if (!o.minutes) { toast('Hãy nhập số phút (1–600)'); const f = $('#w-min'); if (f) f.focus(); return; }
    if (draft.type !== 'strength' && String(draft.km || '').trim() && o.km == null) { toast('Quãng đường không hợp lệ (0–500 km)'); return; }
    const habitId = draft.habitId && findHabit(draft.habitId) ? draft.habitId : null;
    const data = { date: draft.date, habitId, type: draft.type, minutes: o.minutes, km: o.km, rpe: draft.rpe, note: String(draft.note || '').trim().slice(0, 200) };
    let w = draft.id ? state.workouts.find((x) => x.id === draft.id) : null;
    if (w) Object.assign(w, data);
    else { w = Object.assign({ id: uid(), createdAt: Date.now() }, data); state.workouts.push(w); }
    if (habitId) {
      const arr = state.habitLog[data.date] || (state.habitLog[data.date] = []);
      if (!arr.includes(habitId)) arr.push(habitId);
    }
    commit();
    playTick();
    const badges = workoutBadgeText(w);
    const back = draft.back;
    draft = null;
    if (back) sheetBack(back); else closeSheet();
    render();
    toast(badges.length ? `🏅 Kỷ lục mới: ${badges.join(', ')}!` : 'Đã lưu buổi tập');
  }
  async function deleteWorkout() {
    const w = draft && draft.kind === 'workout' && state.workouts.find((x) => x.id === draft.id);
    if (!w) return;
    const back = draft.back;
    const ok = await confirmBox('Xoá buổi tập này? Dấu "đã tập" của thói quen trong ngày vẫn giữ nguyên.', 'Xoá', true);
    if (!ok) { if (back) { draft = null; sheetBack(back); } return; }
    state.workouts = state.workouts.filter((x) => x !== w);
    commit();
    draft = null;
    render();
    if (back) sheetBack(back);
    toast('Đã xoá buổi tập');
  }
  function workoutMark(on) {
    if (!draft || draft.kind !== 'workout' || !draft.habitId) return;
    const { habitId, date, back } = draft;
    draft = null;
    closeSheet(true);
    if (habitDone(habitId, date) !== on) toggleHabit(habitId, date);
    if (back) sheetBack(back);
  }
  function openWorkoutHistory() {
    const list = state.workouts.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 60);
    draft = null;
    openSheet(`
      <div class="sheet-head"><span></span><h2>Lịch sử tập</h2><button class="text-btn strong" type="button" data-action="close-sheet">Xong</button></div>
      <div class="sheet-body">
        ${list.length ? `<div class="wk-list">${list.map((w) => workoutRowHTML(w, { date: true })).join('')}</div>` : '<div class="empty"><b>Chưa có buổi tập nào</b>Bấm "Ghi buổi tập" để bắt đầu.</div>'}
        <p class="set-note">Hiện tối đa 60 buổi gần nhất. Bấm vào một buổi để sửa hoặc xoá.</p>
      </div>`);
  }

  /* ---------- Tập luyện: xem theo tháng ---------- */
  // Bảng ghi buổi tập mở từ trang tháng nhớ chỗ quay về: 'month' = trang tháng, 'mday:YYYY-MM-DD' = một ngày.
  function validBack(b) {
    if (b === 'month') return b;
    if (typeof b === 'string' && b.startsWith('mday:') && RE_DATE.test(b.slice(5))) return b;
    return null;
  }
  function sheetBack(b) {
    if (b === 'month') openMonthView();
    else if (validBack(b)) openMonthDay(b.slice(5));
  }
  const TREND = {
    who: { label: 'Phút sức bền', unit: ' phút', get: (w) => w.whoMin, fmt: (v) => fmtInt(v) },
    run: { label: 'Km chạy', unit: ' km', get: (w) => w.runKm, fmt: (v) => C.fmtNum(v) },
    ride: { label: 'Km đạp xe', unit: ' km', get: (w) => w.rideKm, fmt: (v) => C.fmtNum(v) },
    load: { label: 'Tải tập', unit: '', get: (w) => w.load, fmt: (v) => fmtInt(v) },
  };
  const monthName = (ms) => { const d = parseDate(ms); return `tháng ${d.getMonth() + 1}/${d.getFullYear()}`; };
  const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const avgOf = (arr) => (arr.length ? arr.reduce((a, v) => a + v, 0) / arr.length : 0);

  // 12 tuần tính tới tuần chứa ngày cuối của tháng đang xem (tháng này: tới tuần hiện tại).
  function trendBodyHTML() {
    const t0 = todayStr(), s = state.settings;
    const ms = ui.month;
    const last = ms === C.monthStart(t0) ? t0 : addDays(C.addMonths(ms, 1), -1);
    const tr = C.workoutTrend(state.workouts, weekStart(last), 12, s.weightKg, t0);
    const key = TREND[ui.trend] ? ui.trend : 'who';
    const T = TREND[key];
    const goal = key === 'who' ? s.weeklyGoal : 0;
    const max = Math.max(goal, ...tr.map(T.get)) || 1;
    const curWs = weekStart(t0);
    let star = false;
    const rows = tr.slice().reverse().map((w) => {
      const v = T.get(w);
      const miss = key === 'load' && !w.loadAll;
      if (miss) star = true;
      const inMonth = w.ws.slice(0, 7) === ms.slice(0, 7);
      const name = w.ws === curWs ? 'Tuần này' : fmtShort(w.ws);
      return `<div class="mv-tr ${inMonth ? 'in' : ''} ${w.partial ? 'now' : ''}">
        <span class="w">${esc(name)}</span>
        <span class="tk"><i class="f m-${key}" style="width:${((v / max) * 100).toFixed(1)}%"></i>${goal ? `<i class="g" style="left:${((goal / max) * 100).toFixed(1)}%"></i>` : ''}</span>
        <span class="v">${v ? esc(T.fmt(v)) : '–'}${miss ? '*' : ''}</span></div>`;
    }).join('');
    // So 4 tuần đã xong gần nhất với 4 tuần trước đó; tuần đang dở không tính.
    const full = tr.filter((w) => !w.partial && !w.future).map(T.get);
    const a = full.slice(-4), b = full.slice(-8, -4);
    let note;
    if (a.length === 4 && b.length === 4) {
      const ra = avgOf(a), rb = avgOf(b);
      note = `Trung bình 4 tuần đã xong gần nhất: ${T.fmt(ra)}${T.unit}/tuần · 4 tuần trước đó: ${T.fmt(rb)}${T.unit}/tuần (${key === 'run' || key === 'ride' ? signed(ra - rb, T.unit, 1) : signed(Math.round(ra - rb), T.unit)})`;
    } else note = `Trung bình các tuần đã xong: ${T.fmt(avgOf(full))}${T.unit}/tuần`;
    const legend = goal ? `<div class="wk-legend"><span><i class="mv-goal"></i>Mục tiêu ${goal} phút/tuần</span><span>Đậm = tuần thuộc ${esc(monthName(ms))}</span></div>`
      : `<div class="wk-legend"><span>Đậm = tuần thuộc ${esc(monthName(ms))}</span></div>`;
    return `<div class="mv-rows">${rows}</div>${legend}
      <div class="wk-line">${esc(note)}</div>
      ${star ? '<div class="wk-line">* Tuần có buổi chưa chấm mức gắng sức nên tải tập tính thiếu.</div>' : ''}`;
  }

  function openMonthView() {
    const t0 = todayStr(), s = state.settings;
    const cur = C.monthStart(t0);
    if (!RE_DATE.test(ui.month || '') || ui.month > cur) ui.month = cur;
    const ms = ui.month;
    const m = C.workoutMonth(state.workouts, ms, s.weightKg, t0, s.weeklyGoal);
    const tot = m.total;
    const isCur = ms === cur;
    draft = null;
    // Lịch tháng: hàng T2 → CN, mỗi ô một thanh màu theo cường độ (như biểu đồ tuần).
    const first = (parseDate(ms).getDay() + 6) % 7;
    let cells = '<span class="mvd pad" aria-hidden="true"></span>'.repeat(first);
    let hasRest = false;
    for (let i = 0; i < m.days; i++) {
      const d = addDays(ms, i);
      const min = tot.perDay[i];
      if (d > t0) { cells += `<span class="mvd future"><span class="n">${i + 1}</span></span>`; continue; }
      const rest = Math.max(0, min - tot.vigDay[i] - tot.modDay[i] - tot.strDay[i]);
      if (rest) hasRest = true;
      const seg = (v, cls) => (v ? `<i class="${cls}" style="width:${((v / min) * 100).toFixed(1)}%"></i>` : '');
      const n = workoutsOf(null, d).length;
      cells += `<button class="mvd ${d === t0 ? 'today' : ''} ${min ? 'has' : ''}" type="button" data-action="month-day" data-date="${d}" aria-label="${esc(`${fmtLong(d)}: ${n ? `${n} buổi, ${min} phút` : 'chưa ghi buổi tập'}`)}">
        <span class="n">${i + 1}</span>${min ? `<span class="m">${min}p</span><span class="hb">${seg(tot.vigDay[i], 's-vig')}${seg(tot.modDay[i], 's-mod')}${seg(tot.strDay[i], 's-str')}${seg(rest, 's-rest')}</span>` : ''}</button>`;
    }
    const dows = [1, 2, 3, 4, 5, 6, 0].map((i) => `<span>${DAY_SHORT[i]}</span>`).join('');
    // Mục tiêu tuần: chỉ xét tuần đã xong; tuần đang diễn ra báo riêng.
    const done = m.weeks.filter((w) => w.done);
    const curW = m.weeks.find((w) => w.current);
    const goalBits = [];
    if (done.length) {
      goalBits.push(`Tuần đủ ${m.goal} phút: ${done.filter((w) => w.reached).length}/${done.length}`);
      goalBits.push(`tuần đủ 2 ngày sức mạnh: ${done.filter((w) => w.strengthDays >= 2).length}/${done.length}`);
    } else goalBits.push('Chưa có tuần nào của tháng này kết thúc');
    if (curW) goalBits.push(`tuần này đang ở ${fmtInt(curW.whoMin)}/${m.goal} phút`);
    const extra = [];
    if (s.weightKg && tot.sessions) extra.push(`≈ ${fmtInt(tot.kcal)} kcal${tot.kcalAll ? '' : ' (buổi không có MET chưa tính)'}`);
    if (tot.load) extra.push(`Tải tập ${fmtInt(tot.load)}${tot.loadAll ? '' : ' (có buổi chưa chấm mức gắng sức)'}`);
    let cmp = '';
    if (m.cmp) {
      const pm = monthName(C.addMonths(ms, -1));
      const c = m.cmp.cur, p = m.cmp.prev;
      const period = m.elapsed < m.days ? `ngày 1–${m.cmp.prevDays} ${pm}` : pm;
      cmp = p.sessions
        ? `So với ${period}: ${signed(c.whoMin - p.whoMin, ' phút')} sức bền · chạy ${signed(c.runKm - p.runKm, ' km', 1)} · đạp ${signed(c.rideKm - p.rideKm, ' km', 1)}`
        : `${capFirst(pm)} chưa có buổi tập nào để so sánh`;
    }
    const chip = (k) => `<button class="chip ${(TREND[ui.trend] ? ui.trend : 'who') === k ? 'on' : ''}" type="button" data-action="chip" data-group="trend-metric" data-value="${k}">${esc(TREND[k].label)}</button>`;
    openSheet(`
      <div class="sheet-head"><span></span><h2>Theo tháng</h2><button class="text-btn strong" type="button" data-action="close-sheet">Xong</button></div>
      <div class="sheet-body">
        <div class="mv-nav">
          <button class="icon-btn" type="button" data-action="month-prev" aria-label="Tháng trước">${ICON.left}</button>
          ${isCur ? `<div class="mv-title"><b>${esc(capFirst(monthName(ms)))}</b><span>Đang diễn ra · đã qua ${m.elapsed}/${m.days} ngày</span></div>`
            : `<button class="mv-title" type="button" data-action="month-today"><b>${esc(capFirst(monthName(ms)))}</b><span>Cả tháng · bấm để về tháng này</span></button>`}
          <button class="icon-btn" type="button" data-action="month-next" aria-label="Tháng sau" ${isCur ? 'disabled' : ''}>${ICON.right}</button>
        </div>
        <section class="card wk-card">
          <div class="wk-big"><b>${fmtInt(tot.whoMin)}</b> phút sức bền</div>
          <div class="wk-sub">Cách tính của WHO · 1 phút mạnh = 2 phút vừa</div>
          <div class="wk-grid">
            <div><b>${C.fmtNum(tot.runKm)}<small> km</small></b><span>🏃 Chạy</span><span>${tot.runMin} phút</span></div>
            <div><b>${C.fmtNum(tot.rideKm)}<small> km</small></b><span>🚴 Đạp xe</span><span>${tot.rideMin} phút</span></div>
            <div><b>${tot.strengthDays}</b><span>💪 Sức mạnh</span><span>ngày</span></div>
            <div><b>${tot.sessions}</b><span>Buổi tập</span><span>${tot.activeDays} ngày</span></div>
          </div>
          <div class="wk-line">${esc(capFirst(goalBits.join(' · ')))}</div>
          ${extra.length ? `<div class="wk-line">${esc(extra.join(' · '))}</div>` : ''}
          ${cmp ? `<div class="wk-line">${esc(cmp)}</div>` : ''}
        </section>
        <div class="label">Lịch tập · bấm một ngày để xem hoặc ghi thêm</div>
        <section class="card mv-cal">
          <div class="mv-dow">${dows}</div>
          <div class="mv-grid">${cells}</div>
          <div class="wk-legend"><span><i class="s-vig"></i>Mạnh</span><span><i class="s-mod"></i>Vừa</span><span><i class="s-str"></i>Sức mạnh</span>${hasRest ? '<span><i class="s-rest"></i>Nhẹ / chưa rõ</span>' : ''}<span>số = phút tập</span></div>
        </section>
        <div class="label">12 tuần gần nhất</div>
        <section class="card mv-trend">
          <div class="chips">${Object.keys(TREND).map(chip).join('')}</div>
          <div id="mv-trend">${trendBodyHTML()}</div>
        </section>
        <p class="set-note">Chỉ dùng số liệu bạn đã ghi trong app. Phút sức bền theo WHO (2020): mục tiêu 150–300 phút vừa mỗi tuần, 1 phút mạnh tính bằng 2 phút vừa, thêm ít nhất 2 ngày tập sức mạnh. Tải tập = mức gắng sức × số phút (cách tính session-RPE của Foster). Tuần tính từ thứ Hai; một tuần thuộc về tháng chứa thứ Hai của nó.</p>
      </div>`);
  }

  // Các buổi tập của một ngày, mở từ lịch tháng.
  function openMonthDay(date) {
    if (!RE_DATE.test(date || '')) return;
    const t0 = todayStr();
    if (date > t0) { toast('Chưa tới ngày này'); return; }
    ui.month = C.monthStart(date);
    const list = workoutsOf(null, date);
    const d = parseDate(date);
    const back = `mday:${date}`;
    const day = C.workoutRange(state.workouts, date, 1, state.settings.weightKg);
    draft = null;
    openSheet(`
      <div class="sheet-head"><button class="text-btn" type="button" data-action="month-open">‹ Tháng ${d.getMonth() + 1}</button><h2>${esc(`${DAY_SHORT[d.getDay()]} ${fmtShort(date)}`)}</h2><button class="text-btn strong" type="button" data-action="close-sheet">Xong</button></div>
      <div class="sheet-body">
        <div class="wk-date">${esc(relLabel(date) ? `${relLabel(date)} · ` : '')}${esc(fmtLong(date))}</div>
        ${list.length ? `<div class="wk-line mv-day-sum">${list.length} buổi · ${day.minutes} phút · ${fmtInt(day.whoMin)} phút sức bền (WHO)</div>
          <div class="wk-list">${list.map((w) => workoutRowHTML(w, { back })).join('')}</div>`
          : '<div class="empty"><b>Chưa ghi buổi tập nào</b>Bấm nút dưới để ghi cho ngày này.</div>'}
        <button class="btn block primary" type="button" data-action="workout-new-on" data-date="${date}" data-back="${back}">${ICON.plus} Ghi buổi tập ngày này</button>
      </div>`);
  }

  /* ---------- Tổng kết ---------- */
  function reviewOf(date) {
    return state.reviews[date] || (state.reviews[date] = { note: '', mood: null });
  }
  function setMood(m) {
    const r = reviewOf(ui.reviewDate);
    r.mood = r.mood === m ? null : m;
    commit();
    $$('.mood button').forEach((b) => b.classList.toggle('on', Number(b.dataset.mood) === r.mood));
  }

  /* ================= Hẹn giờ tập trung (Pomodoro) ================= */
  function startFocus(taskId, mode) {
    const t = taskId ? findTask(taskId) : null;
    const min = mode === 'break' ? state.settings.focusBreak : state.settings.focusWork;
    const now = Date.now();
    // Đang có phiên làm việc mà bắt đầu phiên khác: phiên cũ ghi là bỏ dở (phút đã làm vẫn được cộng).
    if (state.focus) {
      if (state.focus.mode === 'work' && C.focusOutcome(state.focus, now).minutes >= 1) endFocus(state.focus, 'quit', now);
      else state.focus = null;
    }
    state.focus = {
      taskId: t ? t.id : null,
      title: mode === 'break' ? 'Nghỉ ngơi' : t ? t.title : 'Tập trung',
      mode: mode === 'break' ? 'break' : 'work',
      durationMin: min, startedAt: now, endsAt: now + min * 60000, pausedRemainMs: null,
      pausedAt: null, pauses: 0, pausedTotalMs: 0,
    };
    commit();
    refreshFocusViews();
  }
  // Vẽ lại những nơi đang hiện hẹn giờ: chế độ để bàn, khung "Bây giờ", ô thu nhỏ.
  function refreshFocusViews() {
    if (deskOpen) renderDesk();
    if (canRerender()) render();
    updateFocusPill();
  }
  function pauseFocus() {
    const f = state.focus;
    if (!f || f.pausedRemainMs != null) return;
    const now = Date.now();
    f.pausedRemainMs = Math.max(0, f.endsAt - now);
    f.pausedAt = now;
    f.pauses = (f.pauses || 0) + 1;
    commit();
    refreshFocusViews();
  }
  function resumeFocus() {
    const f = state.focus;
    if (!f || f.pausedRemainMs == null) return;
    const now = Date.now();
    if (Number.isFinite(f.pausedAt)) f.pausedTotalMs = (f.pausedTotalMs || 0) + Math.max(0, now - f.pausedAt);
    f.endsAt = now + f.pausedRemainMs;
    f.pausedRemainMs = null;
    f.pausedAt = null;
    commit();
    refreshFocusViews();
  }
  // Kết thúc phiên: cộng phút vào đúng ngày phiên dừng, ghi phiên "xong" hoặc "bỏ dở" (chỉ với phiên làm việc).
  function endFocus(f, status, now) {
    const out = C.focusOutcome(f, now);
    if (f.mode === 'work') {
      if (out.minutes >= 1) {
        state.focusLog[out.date] = Math.min(1440, (state.focusLog[out.date] || 0) + out.minutes);
        const t = f.taskId && findTask(f.taskId);
        if (t) t.focusMin = (t.focusMin || 0) + out.minutes;
      }
      state.focusSessions.push({
        date: out.date, start: f.startedAt, end: out.endMs, planned: f.durationMin, minutes: out.minutes,
        status, pauses: f.pauses || 0, title: f.title, taskId: f.taskId,
      });
      if (state.focusSessions.length > 3000) state.focusSessions.splice(0, state.focusSessions.length - 3000);
    }
    state.focus = null;
    commit();
    return out;
  }
  // Nút "Bỏ dở": hỏi lại trước khi bỏ — kỷ luật là làm hết phiên.
  async function stopFocus() {
    const f = state.focus;
    if (!f) return;
    if (f.mode === 'work') {
      const out = C.focusOutcome(f, Date.now());
      if (out.minutes >= 1) {
        const ok = await confirmBox(`Bỏ dở phiên này? ${out.minutes} phút đã làm vẫn được cộng, nhưng phiên sẽ được ghi là bỏ dở.`, 'Bỏ dở phiên', true);
        if (!ok || state.focus !== f) return;
        endFocus(f, 'quit', Date.now());
      } else {
        state.focus = null;
        commit();
        toast('Đã huỷ phiên (chưa đủ 1 phút nên không ghi)');
      }
    } else {
      state.focus = null;
      commit();
    }
    refreshFocusViews();
  }
  function checkFocusEnd() {
    const f = state.focus;
    if (!f || f.pausedRemainMs != null || Date.now() < f.endsAt) return;
    const out = endFocus(f, 'done', Date.now());
    queueBanner({ kind: 'focus', mode: f.mode, taskId: f.taskId, title: f.title, minutes: f.durationMin, endedAt: f.endsAt, date: out.date });
    refreshFocusViews();
  }
  function updateFocusPill() {
    const pill = $('#focus-pill');
    const f = state.focus;
    const heroShown = ui.tab === 'today' && ui.date === todayStr();
    if (!f || deskOpen || heroShown) { pill.hidden = true; return; }
    pill.hidden = false;
    pill.className = `focus-pill ph-${C.focusPhase(f, Date.now())}`;
    $('#pill-icon').textContent = f.mode === 'work' ? '🍅' : '☕';
    $('#pill-time').textContent = fmtCountdown(C.focusRemaining(f, Date.now()));
    $('#pill-title').textContent = (f.pausedRemainMs != null ? 'Tạm dừng · ' : '') + f.title;
  }

  /* ================= Chế độ để bàn ================= */
  let deskOpen = false;
  let deskAutoOpened = false;
  let lastDeskMinute = -1;
  // Dịch cả khối nội dung vài điểm ảnh mỗi phút để hạn chế hình tĩnh trên màn OLED.
  const SHIFT = [[0, 0], [5, 3], [-4, 5], [3, -4], [-5, -3], [4, 4], [-3, -5], [0, 5]];

  function openDesk(auto) {
    if (deskOpen) { renderDesk(); return; }
    deskOpen = true;
    deskAutoOpened = !!auto;
    if (sheetOpen()) { draft = null; closeSheet(true); }
    $('#desk').hidden = false;
    document.body.classList.add('desk-on');
    renderDesk();
    ensureTicker();
    updateFocusPill();
    applyWakeLock();
  }
  function closeDesk() {
    if (!deskOpen) return;
    deskOpen = false;
    deskAutoOpened = false;
    const el = $('#desk');
    el.hidden = true;
    el.innerHTML = '';
    document.body.classList.remove('desk-on');
    ensureTicker();
    applyWakeLock();
    render();
  }

  function renderDesk() {
    if (!deskOpen) return;
    const t0 = todayStr();
    ensureRange(t0, t0);
    const now = Date.now(), n = nowMin();
    const list = tasksOn(t0);
    const done = list.filter((t) => t.done).length;
    const pct = list.length ? Math.round((done / list.length) * 100) : 0;
    const habitsDone = state.habits.filter((h) => habitDone(h.id, t0)).length;
    const pk = C.heroPick(list, now);
    const upcoming = pk.upcoming;
    const f = state.focus;
    const s = state.settings;
    const night = s.deskDim && C.inTimeRange(n, s.dimFrom, s.dimTo);
    const card = (cls, label, title, hg, count, bar, actions) => `<div class="desk-card ${cls}">
        <div class="desk-label">${label}</div>
        <div class="desk-title">${esc(title)}</div>
        <div class="desk-main">${hg}<div class="desk-time-box">${count}${bar}</div></div>
        ${actions ? `<div class="desk-actions">${actions}</div>` : ''}
      </div>`;

    let main;
    if (f && f.mode === 'work') {
      const ph = C.focusPhase(f, now);
      const paused = ph === 'paused';
      const day = focusDay(t0);
      main = `<div class="desk-card fx ph-${ph}" data-phase="focus" data-ph="${ph}">
        <div class="desk-label"><span data-phase-label>${PHASE_LABEL[ph]}</span> · Phiên ${day.n + 1} hôm nay</div>
        <div class="desk-title">${esc(f.title)}</div>
        <div class="desk-main">${hourglass(focusFrac(now), { focus: true, running: !paused, cls: 'big' })}
          <div class="desk-time-box"><div class="desk-count big" data-live="focus">${fmtCountdown(C.focusRemaining(f, now))}</div>
          <div class="desk-sub">${paused ? `đã dừng <span data-live="since" data-a="${f.pausedAt || now}">${fmtCountdown(now - (f.pausedAt || now))}</span>` : `kết thúc lúc ${fmtClock(f.endsAt)}`}</div></div></div>
        ${segsHTML(f, focusFrac(now))}
        <div class="desk-actions">${paused
          ? `<button class="btn primary" type="button" data-action="focus-resume">${ICON.play} Tiếp tục</button>`
          : `<button class="btn" type="button" data-action="focus-pause">${ICON.pause} Tạm dừng</button>`}
          <button class="btn" type="button" data-action="focus-stop">${ICON.stop} Bỏ dở</button></div>
      </div>`;
    } else if (f) {
      const paused = f.pausedRemainMs != null;
      main = card(`focus ${f.mode}`, `Đang nghỉ${paused ? ' · Tạm dừng' : ''}`, f.title,
        hourglass(focusFrac(now), { focus: true, running: !paused, cls: 'big' }),
        `<div class="desk-count big" data-live="focus">${fmtCountdown(C.focusRemaining(f, now))}</div>`,
        `<div class="desk-bar"><i data-bar="focus"></i></div>`,
        `${paused
          ? `<button class="btn primary" type="button" data-action="focus-resume">${ICON.play} Tiếp tục</button>`
          : `<button class="btn" type="button" data-action="focus-pause">${ICON.pause} Tạm dừng</button>`}
          <button class="btn" type="button" data-action="focus-stop">${ICON.stop} Dừng</button>`);
    } else if (pk.kind === 'current') {
      const t = pk.task, w = C.taskWindow(t);
      main = card(`p${C.prioOf(t)}`, `Đang làm · ${t.start}–${fromMin(taskEnd(t))} · ${PRIO[C.prioOf(t)]}`, t.title,
        hourglass(C.elapsedFrac(w.a, w.b, now), { a: w.a, b: w.b, running: true, cls: 'big' }),
        `<div class="desk-count big" data-live="remain" data-b="${w.b}">${fmtCountdown(w.b - now)}</div>`,
        `<div class="desk-bar"><i data-bar="range" data-a="${w.a}" data-b="${w.b}"></i></div>`,
        `<button class="btn" type="button" data-action="desk-focus" data-id="${t.id}">${ICON.focus} Tập trung</button>
          <button class="btn primary" type="button" data-action="desk-done" data-id="${t.id}">${ICON.check} Xong</button>`);
    } else if (pk.kind === 'over') {
      const t = pk.task, w = C.taskWindow(t);
      main = card('over', `Quá giờ · ${t.start}–${fromMin(taskEnd(t))}`, t.title, hourglass(1, { cls: 'big' }),
        `<div class="desk-count big" data-live="over" data-b="${w.b}">+${fmtCountdown(now - w.b)}</div>`, '',
        `<button class="btn primary" type="button" data-action="desk-done" data-id="${t.id}">${ICON.check} Xong</button>`);
    } else if (pk.kind === 'upcoming') {
      const t = pk.task, w = C.taskWindow(t);
      main = card(`p${C.prioOf(t)}`, `Tiếp theo · ${t.start} · ${PRIO[C.prioOf(t)]}`, t.title, hourglass(0, { cls: 'big' }),
        `<div class="desk-count" data-live="until" data-a="${w.a}">${fmtCountdown(w.a - now)}</div><div class="desk-sub">nữa là bắt đầu</div>`, '', '');
    } else {
      const left = list.filter((t) => !t.done).length;
      const text = left ? `Còn ${left} việc chưa xong` : list.length ? 'Đã xong hết việc 🎉' : 'Chưa có việc nào';
      const mo = msAt(t0, toMin(s.morning)), ev = msAt(t0, toMin(s.evening));
      main = card('', 'Hôm nay', text,
        hourglass(C.elapsedFrac(mo, ev, now), { a: mo, b: ev, running: now >= mo && now < ev, cls: 'big' }),
        now < ev ? `<div class="desk-count" data-live="remain" data-b="${ev}">${fmtCountdown(ev - now)}</div><div class="desk-sub">đến ${s.evening} tổng kết</div>` : '', '',
        `<button class="btn" type="button" data-action="desk-focus">${ICON.focus} Tập trung ${s.focusWork} phút</button>`);
    }
    if (pk.over.length && !(pk.kind === 'over' && !f && pk.over.length === 1)) {
      const k = pk.kind === 'over' && !f ? pk.over.length - 1 : pk.over.length;
      main += `<div class="desk-warn">${ICON.alert}${k} việc ${pk.kind === 'over' && !f ? 'khác ' : ''}đã quá giờ mà chưa xong</div>`;
    }
    const shownId = f ? f.taskId : pk.task && pk.task.id;
    const later = upcoming.filter((x) => x.id !== shownId).slice(0, 3);
    const stats = [`${done}/${list.length} việc`];
    if (state.habits.length) stats.push(`Thói quen ${habitsDone}/${state.habits.length}`);
    if (state.focusLog[t0] || s.focusGoal) stats.push(`Tập trung ${fmtDur(state.focusLog[t0] || 0)}${s.focusGoal ? ` / ${fmtDur(s.focusGoal)}` : ''}`);
    const [dx, dy] = SHIFT[Math.floor(now / 60000) % SHIFT.length];

    const el = $('#desk');
    el.classList.toggle('night', night);
    el.classList.toggle('soft', night && s.deskNight === 'soft');
    el.innerHTML = `<div class="desk-inner" style="transform:translate(${dx}px,${dy}px)">
        <section class="desk-left">
          <div class="desk-time" data-live="clock">${fmtClock(now)}</div>
          <div class="desk-date">${esc(fmtLong(t0))}</div>
          <div class="desk-stats">${ring(pct, '')}<span>${stats.join(' · ')}</span></div>
        </section>
        <section class="desk-right">${main}${later.length ? `<div class="desk-later"><div class="desk-label">Sau đó</div>${later.map((t) => `<div class="desk-row"><b>${t.start}</b><span>${esc(t.title)}</span></div>`).join('')}</div>` : ''}</section>
      </div>
      <button class="desk-close" type="button" data-action="close-desk" aria-label="Thoát chế độ để bàn">${ICON.close}</button>`;
    lastDeskMinute = Math.floor(now / 60000);
    updateLive(el);
    computeBoundary();
  }

  // Tự bật chế độ để bàn khi xoay ngang điện thoại (chỉ trên máy cảm ứng màn nhỏ).
  const landscapeMQ = window.matchMedia('(orientation: landscape) and (max-height: 520px)');
  function onOrientation() {
    if (!state.settings.deskAuto || !(navigator.maxTouchPoints > 0)) return;
    if (landscapeMQ.matches) {
      if (!deskOpen && !sheetOpen()) openDesk(true);
    } else if (deskOpen && deskAutoOpened) {
      closeDesk();
    }
  }
  if (landscapeMQ.addEventListener) landscapeMQ.addEventListener('change', onOrientation);
  else if (landscapeMQ.addListener) landscapeMQ.addListener(onOrientation);

  // Đồng hồ 1 giây: đếm ngược, đồng hồ cát, hẹn giờ tập trung. Tạm nghỉ khi app chạy nền.
  let ticker = null;
  function ensureTicker() {
    if (!ticker) ticker = setInterval(tick1s, 1000);
  }
  function tick1s() {
    if (document.visibilityState === 'hidden') return;
    checkFocusEnd();
    updateFocusPill();
    const now = Date.now();
    const crossed = now >= liveBoundary;
    if (deskOpen) {
      if (crossed || Math.floor(now / 60000) !== lastDeskMinute) renderDesk();
      else updateLive($('#desk'));
    }
    if (crossed && canRerender()) render();
    else updateLive(view);
  }

  /* ================= Cài đặt ================= */
  function openSettings(focus) {
    const s = state.settings;
    const chips = (group, list, current) =>
      list.map(([v, l]) => `<button class="chip ${current === v ? 'on' : ''}" type="button" data-action="chip" data-group="${group}" data-value="${chipVal(v)}">${l}</button>`).join('');
    openSheet(`
      <div class="sheet-head"><span></span><h2>Cài đặt</h2><button class="text-btn strong" type="button" data-action="close-sheet">Xong</button></div>
      <div class="sheet-body">
        <div class="set-title" id="set-ai">Trợ lý AI (Gemini)</div>
        <div class="set-group">
          <label class="set-row"><div><div class="t">Dùng AI khi có mạng</div><div class="d">Micro ghi âm ngay trong app, Gemini chép thành chữ; Trợ lý lập kế hoạch nhờ Gemini đề xuất theo ngữ cảnh</div></div>
            <input class="switch" type="checkbox" data-setting="aiOn" ${s.aiOn !== false ? 'checked' : ''}></label>
          <div class="set-row col"><div><div class="t">Khoá API Gemini</div><div class="d" id="ai-key-status">${esc(aiKeyStatus())}</div></div>
            <div class="ai-key"><input id="ai-key" class="input sm" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="300" placeholder="${AI.hasKey() ? 'Dán khoá mới để thay' : 'Dán khoá vào đây'}" aria-label="Khoá API Gemini"><button class="btn sm" type="button" data-action="ai-key-save">Lưu</button></div></div>
          <button class="set-row link" type="button" data-action="ai-key-test">${ICON.check} Kiểm tra khoá</button>
          <div class="set-row col"><div><div class="t">Mô hình cho Trợ lý lập kế hoạch</div><div class="d">Chép lời giọng nói luôn dùng ${esc(C.AI_MODEL_LABELS[C.AI_STT_MODEL])} (giá thấp nhất)</div></div>
            <div class="chips">${chips('ai-model', C.AI_MODELS.map((m) => [m, esc(C.AI_MODEL_LABELS[m])]), s.aiModel)}</div></div>
          <a class="set-row link" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">${ICON.arrowRight} Lấy khoá ở Google AI Studio</a>
          ${AI.hasKey() ? AI_CLEAR_BTN() : ''}
        </div>
        <p class="set-note">Khoá chỉ lưu trên máy này: không nằm trong file sao lưu, không có trên GitHub. App chỉ gửi tới Google khi bạn chạm micro (gửi đoạn ghi âm) hoặc bấm “AI đề xuất” (gửi chữ trong ô, các việc và thói quen có giờ của ngày đó), và đặt store = false để Google không lưu cuộc gọi cho việc truy xuất lại. Theo điều khoản Gemini API: dự án đã bật thanh toán thì Google không dùng nội dung để cải thiện sản phẩm; dùng phần miễn phí thì có. Google tính tiền theo token (xem bảng giá trong Google AI Studio); 1 phút ghi âm ≈ 1.920 token. <span id="ai-usage">${esc(aiUsageText())}</span> Mất mạng hoặc tắt AI: micro dùng đọc chính tả của bàn phím, Trợ lý xếp bằng quy tắc trên máy.</p>

        <div class="set-title">Nhắc việc trong app</div>
        <div class="set-group">
          <label class="set-row"><div><div class="t">Âm thanh khi nhắc</div><div class="d">Chỉ kêu khi app đang mở trên màn hình</div></div>
            <input class="switch" type="checkbox" data-setting="sound" ${s.sound ? 'checked' : ''}></label>
          <label class="set-row"><div><div class="t">Báo khi hết giờ</div><div class="d">Kêu lúc hết khung giờ nếu việc chưa đánh dấu xong</div></div>
            <input class="switch" type="checkbox" data-setting="endAlert" ${s.endAlert ? 'checked' : ''}></label>
          <div class="set-row col"><div class="t">Mặc định nhắc trước</div><div class="chips">${chips('remind-default', REMINDS, s.remindDefault)}</div></div>
        </div>
        <p class="set-note">Mỗi việc có giờ kêu chuông: trước giờ bắt đầu (theo số phút đã chọn), đúng giờ bắt đầu và lúc hết giờ. Chọn "Không" ở một việc thì việc đó không kêu.</p>

        <div class="set-title">Nhắc qua Phím tắt (Lời nhắc iPhone)</div>
        <div class="set-group">
          <label class="set-row"><div><div class="t">Dùng Phím tắt</div><div class="d">Tạo Lời nhắc thật, iOS báo kể cả khi app đang tắt</div></div>
            <input class="switch" type="checkbox" data-setting="shortcutsEnabled" ${s.shortcutsEnabled ? 'checked' : ''}></label>
          <div class="set-row"><div class="t nowrap">Tên phím tắt</div><input class="input sm" type="text" data-setting="shortcutName" maxlength="60" value="${esc(s.shortcutName)}"></div>
          <button class="set-row link" type="button" data-action="shortcut-guide">${ICON.bolt} Cách tạo phím tắt (làm 1 lần)</button>
          <button class="set-row link" type="button" data-action="shortcut-test">${ICON.bell} Thử tạo lời nhắc (báo sau 2 phút)</button>
        </div>

        <div class="set-title">Nhắc hằng ngày qua Lịch iPhone</div>
        <div class="set-group">
          <div class="set-row"><div class="t">Lên kế hoạch buổi sáng</div><input class="input sm" type="time" data-setting="morning" value="${s.morning}"></div>
          <div class="set-row"><div class="t">Tổng kết buổi tối</div><input class="input sm" type="time" data-setting="evening" value="${s.evening}"></div>
          <button class="set-row link" type="button" data-action="routine-ics">${ICON.calendarPlus} Thêm 2 lời nhắc này vào Lịch iPhone</button>
        </div>

        <div class="set-title">Tập trung (Pomodoro)</div>
        <div class="set-group">
          <div class="set-row col"><div class="t">Thời gian tập trung</div><div class="chips">${chips('focus-work', [[15, '15 phút'], [25, '25 phút'], [45, '45 phút'], [50, '50 phút']], s.focusWork)}</div></div>
          <div class="set-row col"><div class="t">Thời gian nghỉ</div><div class="chips">${chips('focus-break', [[5, '5 phút'], [10, '10 phút'], [15, '15 phút']], s.focusBreak)}</div></div>
          <div class="set-row col"><div><div class="t">Mục tiêu mỗi ngày</div><div class="d">Ô Tập trung trên trang Hôm nay hiện thanh tiến độ</div></div><div class="chips">${chips('focus-goal', [[0, 'Không đặt'], [60, '1 giờ'], [90, '1,5 giờ'], [120, '2 giờ'], [180, '3 giờ'], [240, '4 giờ']], s.focusGoal)}</div></div>
        </div>

        <div class="set-title">Tập luyện</div>
        <div class="set-group">
          <div class="set-row"><div><div class="t">Cân nặng (kg)</div><div class="d">Chỉ dùng để ước tính calo; để trống nếu không cần</div></div>
            <input class="input sm num" type="text" inputmode="decimal" maxlength="5" data-num="weightKg" placeholder="kg" value="${s.weightKg || ''}"></div>
          <div class="set-row col"><div><div class="t">Mục tiêu sức bền mỗi tuần</div><div class="d">Phút vừa + phút mạnh × 2</div></div><div class="chips">${chips('weekly-goal', [[150, '150 phút (tối thiểu)'], [300, '300 phút (thêm lợi ích)']], s.weeklyGoal)}</div></div>
        </div>
        <p class="set-note">Theo hướng dẫn của WHO (2020) cho người lớn: mỗi tuần 150–300 phút vận động vừa, hoặc 75–150 phút vận động mạnh, hoặc kết hợp tương đương; thêm bài tập sức mạnh ít nhất 2 ngày/tuần. Cường độ và calo tính theo MET trong 2024 Adult Compendium of Physical Activities; calo chỉ là ước tính.</p>

        <div class="set-title">Chế độ để bàn</div>
        <div class="set-group">
          <button class="set-row link" type="button" data-action="open-desk">${ICON.desk} Mở chế độ để bàn</button>
          <label class="set-row"><div><div class="t">Tự bật khi xoay ngang</div><div class="d">Xoay dọc lại để thoát</div></div>
            <input class="switch" type="checkbox" data-setting="deskAuto" ${s.deskAuto ? 'checked' : ''}></label>
          <label class="set-row"><div><div class="t">Làm tối ban đêm</div><div class="d">Chữ màu ấm, mờ hơn trong khung giờ bên dưới</div></div>
            <input class="switch" type="checkbox" data-setting="deskDim" ${s.deskDim ? 'checked' : ''}></label>
          <div class="set-row col"><div><div class="t">Độ tối ban đêm</div><div class="d">"Sáng hơn" dễ đọc từ xa nhưng sáng màn hình hơn</div></div><div class="chips">${chips('desk-night', [['dim', 'Rất tối'], ['soft', 'Sáng hơn']], s.deskNight)}</div></div>
          <div class="set-row"><div class="t">Từ</div><input class="input sm" type="time" data-setting="dimFrom" value="${s.dimFrom}"></div>
          <div class="set-row"><div class="t">Đến</div><input class="input sm" type="time" data-setting="dimTo" value="${s.dimTo}"></div>
        </div>
        <p class="set-note">Màn hình XS Max là OLED. Apple khuyên không để hình tĩnh ở độ sáng tối đa trong thời gian dài; nên giảm độ sáng hoặc bật Độ sáng tự động khi để máy trên bàn.</p>

        <div class="set-title">Màn hình</div>
        <div class="set-group">
          <label class="set-row"><div><div class="t">Giữ màn hình luôn sáng</div><div class="d" id="wake-status">Khi app đang mở — chế độ để bàn luôn giữ sáng</div></div>
            <input class="switch" type="checkbox" data-setting="wakeLock" ${s.wakeLock ? 'checked' : ''}></label>
          <label class="set-row"><div><div class="t">Giảm chuyển động</div><div class="d">Tắt dòng cát chảy và nhấp nháy khi quá giờ; đồng hồ vẫn chạy</div></div>
            <input class="switch" type="checkbox" data-setting="calm" ${s.calm ? 'checked' : ''}></label>
          <label class="set-row"><div><div class="t">Tự ẩn thanh tab</div><div class="d">Thanh Hôm nay · Tuần · Thói quen · Tổng kết chỉ hiện khi cuộn hoặc chạm màn hình, để yên 3 giây thì ẩn</div></div>
            <input class="switch" type="checkbox" data-setting="autoHideNav" ${s.autoHideNav !== false ? 'checked' : ''}></label>
        </div>

        <div class="set-title">Xem thử</div>
        <div class="set-group">
          ${demo
            ? `<button class="set-row link" type="button" data-action="demo-exit">${ICON.close} Thoát dữ liệu mẫu, về dữ liệu của bạn</button>`
            : `<button class="set-row link" type="button" data-action="demo-enter">${ICON.bolt} Xem thử với dữ liệu mẫu</button>`}
        </div>
        <p class="set-note">Dữ liệu mẫu điền sẵn việc, thói quen, buổi chạy/đạp xe, phiên tập trung và tổng kết của 2 tuần (riêng buổi tập: khoảng 3 tháng, để xem trang "Theo tháng") để bạn xem từng mục hoạt động thế nào. Chỉ nằm trong bộ nhớ tạm: không ghi đè, không xoá dữ liệu thật; bấm Thoát (hoặc tắt hẳn app rồi mở lại) là trở về dữ liệu của bạn.${AI.hasKey() ? ' Trợ lý AI vẫn dùng khoá Gemini thật của bạn (vẫn tính tiền).' : ''}</p>

        <div class="set-title">Dữ liệu</div>
        <div class="set-group">
          <div class="set-row"><div><div class="t">Lưu trữ trên máy</div><div class="d" id="persist-status">Đang kiểm tra…</div></div></div>
          <button class="set-row link" type="button" data-action="backup-export">${ICON.download} Xuất file sao lưu</button>
          <button class="set-row link" type="button" data-action="backup-import">${ICON.upload} Khôi phục từ file sao lưu</button>
        </div>
        <p class="set-note">Lần sao lưu gần nhất: ${s.lastBackup ? fmtDateTime(s.lastBackup) : 'chưa có'}. Nên sao lưu mỗi tuần và cất file vào app Tệp hoặc gửi sang máy tính.</p>

        <div class="set-title">Vùng nguy hiểm</div>
        <div class="set-group"><button class="set-row link danger" type="button" data-action="wipe">${ICON.trash} Xoá toàn bộ dữ liệu</button></div>

        <p class="set-note center">Hôm Nay ${APP_VERSION} · Dữ liệu nằm trên máy này; chỉ gửi tới Gemini khi bạn dùng Trợ lý AI.</p>
      </div>`);
    refreshSettingsStatus();
    if (focus === 'ai') {
      const el = $('#set-ai');
      if (el) el.scrollIntoView({ block: 'start' });
    }
  }

  /* ---------- Trợ lý AI: khoá API ---------- */
  const AI_CLEAR_BTN = () => `<button class="set-row link danger" type="button" data-action="ai-key-clear">${ICON.trash} Xoá khoá khỏi máy này</button>`;
  // Số lần gọi và token của tháng này (đếm trên máy, theo con số Google trả về trong mỗi lần gọi).
  function aiUsageText() {
    const d = new Date();
    const u = state.settings.aiUsage;
    const use = u && u.month === `${d.getFullYear()}-${pad(d.getMonth() + 1)}` ? u : null;
    return `Tháng này app đã gọi ${use ? `${use.calls} lần, ${use.tokens.toLocaleString('vi-VN')} token` : '0 lần'}.`;
  }
  function aiKeyStatus() {
    if (!AI.hasKey()) return 'Chưa có khoá — micro dùng đọc chính tả của bàn phím, Trợ lý xếp bằng quy tắc trên máy.';
    return `Đã lưu khoá …${AI.keyTail()} trên máy này${state.settings.aiOn === false ? ' (đang tắt AI)' : ''}.`;
  }
  function setAiStatus(text, cls) {
    const el = $('#ai-key-status');
    if (!el) return;
    el.textContent = text;
    el.className = `d${cls ? ` ${cls}` : ''}`;
  }
  async function aiKeySave() {
    const inp = $('#ai-key');
    const v = inp ? inp.value.replace(/\s+/g, '') : '';
    if (!v) { toast('Chưa dán khoá vào ô.'); if (inp) inp.focus(); return; }
    if (v.length < 20) { toast('Khoá có vẻ quá ngắn — hãy dán đủ khoá từ Google AI Studio.'); return; }
    try { await AI.setKey(v); } catch (e) { toast('Không lưu được khoá trên máy.'); return; }
    if (inp) {
      inp.value = ''; inp.blur(); inp.placeholder = 'Dán khoá mới để thay';
      const grp = inp.closest('.set-group');
      if (grp && !grp.querySelector('[data-action="ai-key-clear"]')) grp.insertAdjacentHTML('beforeend', AI_CLEAR_BTN());
    }
    setAiStatus(aiKeyStatus());
    toast('Đã lưu khoá. Đang kiểm tra…');
    aiKeyTest();
  }
  let aiTesting = false;
  async function aiKeyTest() {
    if (!AI.hasKey()) { toast('Chưa có khoá để kiểm tra.'); return; }
    if (aiTesting) return;
    aiTesting = true;
    setAiStatus(`Đang kiểm tra khoá với ${C.AI_MODEL_LABELS[state.settings.aiModel]}…`);
    try {
      await AI.ping();
      setAiStatus(`Khoá …${AI.keyTail()} dùng được ✓ (${C.AI_MODEL_LABELS[state.settings.aiModel]} đã trả lời)`, 'ok');
      toast('Khoá Gemini dùng được ✓');
    } catch (e) {
      // Đang đứng ngay trong Cài đặt › Trợ lý AI nên bỏ câu "… trong Cài đặt › Trợ lý AI".
      const msg = ((e && e.ai && e.ai.msg) || String((e && e.message) || e))
        .replace(' Kiểm tra lại khoá trong Cài đặt › Trợ lý AI.', ' Dán lại khoá ở ô bên dưới.')
        .replace(' trong Cài đặt › Trợ lý AI.', ' bên dưới.');
      setAiStatus(`Khoá …${AI.keyTail()}: ${msg}`, 'bad');
      toast(msg, null, null, 8000);
    } finally {
      aiTesting = false;
    }
  }
  async function aiKeyClear() {
    const ok = await confirmBox('Xoá khoá API Gemini khỏi máy này? Micro sẽ quay về đọc chính tả của bàn phím, Trợ lý xếp bằng quy tắc trên máy.', 'Xoá khoá', true);
    if (!ok) { openSettings('ai'); return; }
    try { await AI.setKey(''); } catch (e) { /* vẫn mở lại cài đặt */ }
    openSettings('ai');
    toast('Đã xoá khoá khỏi máy');
  }

  async function refreshSettingsStatus() {
    const ps = $('#persist-status');
    if (ps) {
      let text = 'Không kiểm tra được — hãy sao lưu thường xuyên';
      try {
        if (navigator.storage && navigator.storage.persisted) {
          text = (await navigator.storage.persisted())
            ? 'iOS đã cho phép lưu lâu dài ✓'
            : 'Chưa được cấp quyền lưu lâu dài — hãy sao lưu thường xuyên';
        }
      } catch (e) { /* giữ nội dung mặc định */ }
      if (Store.fallback) text += ' (đang dùng bộ nhớ dự phòng)';
      ps.textContent = text;
    }
    updateWakeStatus(await applyWakeLock());
  }

  /* ---------- Phím tắt ---------- */
  function openShortcutGuide() {
    const name = state.settings.shortcutName;
    openSheet(`
      <div class="sheet-head"><button class="text-btn" type="button" data-action="open-settings">Cài đặt</button><h2>Tạo phím tắt</h2><button class="text-btn strong" type="button" data-action="close-sheet">Xong</button></div>
      <div class="sheet-body guide">
        <p>Làm một lần. Sau đó, khi bạn bấm “Tạo Lời nhắc iPhone” trong một việc, app Hôm Nay gửi tên việc và giờ báo sang phím tắt này; phím tắt tạo một Lời nhắc thật nên iOS báo kể cả khi app Hôm Nay đang tắt.</p>
        <ol class="steps">
          <li>Mở app <b>Phím tắt</b> (Shortcuts), bấm <b>+</b>. Đặt tên phím tắt đúng là <code>${esc(name)}</code>.</li>
          <li>Thêm hành động <b>Get Dictionary from Input</b> <i>(tạm dịch: Lấy từ điển từ đầu vào)</i>. Đầu vào của hành động chọn <b>Shortcut Input</b> <i>(đầu vào phím tắt)</i>.</li>
          <li>Thêm <b>Get Dictionary Value</b> <i>(lấy giá trị từ điển)</i>: lấy giá trị của khoá <code>title</code> trong từ điển ở bước 2.</li>
          <li>Thêm một <b>Get Dictionary Value</b> nữa: khoá <code>due</code>, cũng trong từ điển ở bước 2.</li>
          <li>Thêm <b>Get Dates from Input</b> <i>(lấy ngày từ đầu vào)</i>, đầu vào là kết quả bước 4.</li>
          <li>Thêm <b>Add New Reminder</b> <i>(thêm lời nhắc mới)</i>: nội dung là kết quả bước 3; mở phần tuỳ chọn, bật nhắc và đặt thời điểm nhắc là kết quả bước 5.</li>
          <li>Lưu phím tắt, quay lại đây và bấm nút thử bên dưới. Lần đầu chạy, iOS có thể hỏi quyền truy cập Lời nhắc — hãy cho phép.</li>
        </ol>
        <p class="set-note">Tên tiếng Anh là tên gốc của Apple; phần tiếng Việt trong ngoặc chỉ là tạm dịch, có thể khác chữ trên máy bạn. Nếu ô tìm hành động không ra kết quả với tên tiếng Anh, hãy thử các từ “từ điển”, “ngày”, “lời nhắc”. Nếu lời nhắc được tạo nhưng không có giờ báo, kiểm tra lại bước 5 và 6.</p>
        <button class="btn block primary" type="button" data-action="shortcut-test">${ICON.bolt} Thử tạo lời nhắc (báo sau 2 phút)</button>
      </div>`);
  }
  function openShortcutURL(url) {
    window.location.href = url;
  }
  function sendTaskToShortcuts(id) {
    const saved = findTask(id);
    if (!saved) return;
    const t = taskWithDraft(saved);
    saved.shortcutAt = Date.now();
    flush();
    openShortcutURL(C.shortcutURL(state.settings.shortcutName, C.reminderPayload(t)));
  }
  function testShortcut() {
    const d = new Date(Date.now() + 2 * 60000);
    openShortcutURL(C.shortcutURL(state.settings.shortcutName, {
      title: 'Thử nhắc từ Hôm Nay',
      due: `${C.isoDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`,
      notes: 'Nếu lời nhắc này báo sau khoảng 2 phút thì Phím tắt đã chạy đúng.',
    }));
  }

  /* ================= Giảm chuyển động ================= */
  // Tắt dòng cát chảy và nhấp nháy khi quá giờ (chỉ là CSS; đồng hồ đếm vẫn chạy).
  function applyCalm() {
    document.body.classList.toggle('calm', !!(state && state.settings.calm));
  }

  /* ================= Giữ màn hình sáng ================= */
  let wakeLock = null;
  async function applyWakeLock() {
    if (!('wakeLock' in navigator)) return 'unsupported';
    try {
      if ((state.settings.wakeLock || deskOpen) && document.visibilityState === 'visible') {
        if (!wakeLock) {
          wakeLock = await navigator.wakeLock.request('screen');
          wakeLock.addEventListener('release', () => { wakeLock = null; });
        }
        return 'on';
      }
      if (wakeLock) { await wakeLock.release(); wakeLock = null; }
      return 'off';
    } catch (e) {
      wakeLock = null;
      return 'error';
    }
  }
  function updateWakeStatus(status) {
    const el = $('#wake-status');
    if (!el) return;
    const manual = 'Cài đặt iPhone → Màn hình & Độ sáng → Tự động khoá → Không bao giờ';
    el.textContent = {
      on: 'Đang bật — màn hình không tự tắt khi app đang mở',
      off: 'Khi app đang mở — chế độ để bàn luôn giữ sáng',
      unsupported: `Máy không hỗ trợ. Có thể chỉnh trong ${manual}`,
      error: `Chưa bật được. Có thể chỉnh trong ${manual}`,
    }[status] || '';
  }

  /* ================= Âm thanh ================= */
  let actx = null;
  function unlockAudio() {
    try {
      if (!actx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        actx = new AC();
      }
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { /* bỏ qua */ }
  }
  function tone(freq, start, dur, vol) {
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(actx.destination);
    o.start(start);
    o.stop(start + dur + 0.05);
  }
  const soundReady = () => state.settings.sound && actx && actx.state === 'running';
  // Bản 1.6.3: chuông to hơn 5 dB (biên độ × 10^(5/20) ≈ 1,78). Theo bảng mức âm thường dùng: 3 dB vừa nghe ra,
  // 5 dB nghe rõ là to hơn, 10 dB nghe to gấp đôi. Đo bằng OfflineAudioContext: to hơn 4,7 dB, đỉnh sóng ≤ 0,43 (< 1 nên không bị rè).
  const CHIME_BOOST = 1.78;
  // kind: 'soft' = nhắc trước (kêu 1 hồi), 'end' = hết giờ (chuỗi đi xuống, 2 hồi), còn lại = đến giờ (2 hồi đi lên).
  function playChime(kind) {
    if (!soundReady()) return;
    const t = actx.currentTime + 0.03;
    const notes = kind === 'end' ? [1760, 1318.5, 880] : [880, 1318.5, 1760];
    const vols = (kind === 'end' ? [0.16, 0.2, 0.22] : [0.22, 0.2, 0.16]).map((v) => v * CHIME_BOOST);
    (kind === 'soft' ? [0] : [0, 1.2]).forEach((off) => {
      tone(notes[0], t + off, 0.5, vols[0]);
      tone(notes[1], t + off + 0.16, 0.6, vols[1]);
      tone(notes[2], t + off + 0.32, 0.8, vols[2]);
    });
  }
  function playTick() {
    if (!soundReady()) return;
    const t = actx.currentTime + 0.01;
    tone(1250, t, 0.12, 0.07);
    tone(1870, t + 0.06, 0.16, 0.05);
  }

  /* ================= Thông báo khi app đang mở ================= */
  // Bản 1.6.2: mỗi việc có giờ kêu tối đa 3 lần — nhắc trước, đúng giờ bắt đầu, hết giờ (xem C.taskAlerts).
  // Mốc đã kêu được lưu (key kèm thời điểm) để mở lại app không kêu lại; mốc cũ hơn 2 ngày tự xoá.
  const FIRED_KEY = 'homnay-fired';
  const ALERT_GRACE = 10 * 60000; // mở app trễ tối đa 10 phút sau mốc vẫn được báo
  const fired = (() => {
    try {
      const o = JSON.parse(localStorage.getItem(FIRED_KEY) || '{}');
      if (o && o.v === 2 && o.keys && typeof o.keys === 'object') return new Map(Object.entries(o.keys).filter(([, at]) => Number.isFinite(at)));
    } catch (e) { /* bỏ qua */ }
    return new Map();
  })();
  function markFired(key, at) {
    fired.set(key, at);
    const old = Date.now() - 2 * 864e5;
    for (const [k, v] of fired) if (v < old) fired.delete(k);
    try { localStorage.setItem(FIRED_KEY, JSON.stringify({ v: 2, keys: Object.fromEntries(fired) })); } catch (e) { /* bỏ qua */ }
  }
  const snoozed = new Map();
  const bannerQueue = [];
  let bannerItem = null;
  let alertTimer = null;

  function checkReminders() {
    const t0 = todayStr(), ms = Date.now(), y = addDays(t0, -1);
    ensureRange(t0, t0);
    let next = Infinity;
    for (const t of state.tasks) {
      // Việc của hôm qua vẫn xét để báo hết giờ cho việc vắt qua nửa đêm.
      if (t.date !== t0 && t.date !== y) continue;
      const alerts = C.taskAlerts(t, state.settings.endAlert);
      if (!alerts.length) continue;
      const { due, skip } = C.alertDue(alerts, ms, fired, ALERT_GRACE);
      for (const x of skip) markFired(x.key, x.at);
      // Tới mốc mới thì bỏ "5 phút nữa" đang chờ của việc này, để một mốc không kêu hai lần.
      if (due) { markFired(due.key, due.at); snoozed.delete(t.id); queueBanner({ kind: 'task', id: t.id }); }
      for (const x of alerts) if (x.at > ms && x.at < next) next = x.at;
    }
    // Thói quen có giờ: nhắc đúng giờ nếu hôm nay chưa làm.
    for (const hb of state.habits) {
      if (!hb.time || habitDone(hb.id, t0)) continue;
      const at = msAt(t0, toMin(hb.time));
      const key = `h|${hb.id}|${at}`;
      if (ms >= at && ms - at <= ALERT_GRACE && !fired.has(key)) { markFired(key, at); queueBanner({ kind: 'habit', id: hb.id }); }
      if (at > ms && at < next) next = at;
    }
    for (const [key, when] of Array.from(snoozed)) {
      if (ms < when) { if (when < next) next = when; continue; }
      snoozed.delete(key);
      if (key.startsWith('h:')) {
        const hb = findHabit(key.slice(2));
        if (hb && !habitDone(hb.id, t0)) queueBanner({ kind: 'habit', id: hb.id });
      } else {
        const t = findTask(key);
        if (t && !t.done) queueBanner({ kind: 'task', id: key });
      }
    }
    // Hẹn giờ đúng giây cho mốc kế tiếp; vòng kiểm tra 15 giây/lần chỉ còn là dự phòng.
    clearTimeout(alertTimer);
    alertTimer = next - ms < 20000 ? setTimeout(checkReminders, Math.max(0, next - ms) + 150) : null;
  }
  function queueBanner(item) {
    const same = (x) => x && (x.kind === 'task' || x.kind === 'habit') && x.kind === item.kind && x.id === item.id;
    // Cùng một việc sang mốc mới (vd. đang hiện "sắp bắt đầu" thì tới giờ bắt đầu): cập nhật nội dung và kêu lại.
    if (same(bannerItem)) { bannerItem = item; showBanner(); return; }
    if (bannerQueue.some(same)) return;
    bannerQueue.push(item);
    if (!bannerItem) nextBanner();
  }
  function nextBanner() {
    bannerItem = bannerQueue.shift() || null;
    showBanner();
  }
  // quiet = chỉ cập nhật chữ (vd. "còn 10 phút" → "còn 9 phút"), không kêu lại.
  let bannerHtml = '';
  function showBanner(quiet) {
    const b = $('#banner');
    if (!bannerItem) { b.classList.remove('show'); bannerHtml = ''; return; }
    let icon = ICON.bell, title = '', sub = '', actions = '', chime = '';
    if (bannerItem.kind === 'task') {
      const t = findTask(bannerItem.id);
      if (!t || t.done || !t.start) { nextBanner(); return; }
      const w = C.taskWindow(t), now = Date.now();
      const end = fromMin(taskEnd(t));
      title = t.title;
      if (now < w.a) {
        // Nhắc trước giờ bắt đầu.
        chime = 'soft';
        sub = `Sắp bắt đầu lúc ${t.start} · còn ${fmtDur(Math.ceil((w.a - now) / 60000))}`;
        actions = `<button class="btn" type="button" data-action="banner-snooze">5 phút nữa</button>
          <button class="btn" type="button" data-action="banner-close">Đóng</button>
          <button class="btn primary" type="button" data-action="banner-done">Xong</button>`;
      } else if (now < w.b) {
        // Đến giờ bắt đầu (hoặc mở app khi việc đang diễn ra).
        const late = Math.floor((now - w.a) / 60000);
        sub = late < 1 ? `Đến giờ bắt đầu · ${t.start}–${end}` : `Đã bắt đầu ${fmtDur(late)} trước · hết giờ lúc ${end}`;
        actions = `<button class="btn" type="button" data-action="banner-snooze">5 phút nữa</button>
          <button class="btn" type="button" data-action="banner-close">Đóng</button>
          <button class="btn primary" type="button" data-action="banner-focus">Tập trung ${state.settings.focusWork}p</button>`;
      } else {
        // Hết khung giờ mà chưa đánh dấu xong.
        icon = ICON.alert;
        chime = 'end';
        sub = `Hết giờ lúc ${end} · chưa đánh dấu xong`;
        actions = `<button class="btn" type="button" data-action="banner-extend">Thêm 15 phút</button>
          <button class="btn" type="button" data-action="banner-close">Đóng</button>
          <button class="btn primary" type="button" data-action="banner-done">Xong</button>`;
      }
    } else if (bannerItem.kind === 'habit') {
      const hb = findHabit(bannerItem.id);
      if (!hb || habitDone(hb.id, todayStr())) { nextBanner(); return; }
      const streak = C.habitStreak(state.habitLog, hb.id, todayStr());
      icon = `<span class="banner-emoji">${esc(hb.icon)}</span>`;
      title = hb.name;
      sub = `Thói quen lúc ${hb.time}${streak ? ` · giữ chuỗi 🔥 ${streak} ngày` : ' · bắt đầu chuỗi ngày mới'}`;
      actions = `<button class="btn" type="button" data-action="banner-snooze">5 phút nữa</button>
        <button class="btn" type="button" data-action="banner-close">Đóng</button>
        <button class="btn primary" type="button" data-action="banner-habit-done">Đã làm</button>`;
    } else {
      const late = Date.now() - bannerItem.endedAt > 2 * 60000 ? ` · kết thúc lúc ${fmtClock(bannerItem.endedAt)}` : '';
      icon = ICON.focus;
      if (bannerItem.mode === 'work') {
        const fd = focusDay(bannerItem.date || todayStr());
        title = `Xong phiên ${fd.n} hôm nay 🎉`;
        sub = `${fmtDur(bannerItem.minutes)} cho “${bannerItem.title}” · ${fd.done} phiên xong${fd.quit ? `, ${fd.quit} bỏ dở` : ''}${late}`;
        actions = `<button class="btn" type="button" data-action="focus-break">Nghỉ ${state.settings.focusBreak} phút</button>
          <button class="btn" type="button" data-action="banner-close">Đóng</button>
          <button class="btn primary" type="button" data-action="focus-again">Làm tiếp</button>`;
      } else {
        title = 'Hết giờ nghỉ';
        sub = `Sẵn sàng cho phiên tập trung tiếp theo${late}`;
        actions = `<button class="btn" type="button" data-action="banner-close">Đóng</button>
          <button class="btn primary" type="button" data-action="focus-again">Tập trung ${state.settings.focusWork} phút</button>`;
      }
    }
    const html = `<div class="banner-top"><div class="banner-icon">${icon}</div>
        <div class="banner-text"><b>${esc(title)}</b><span>${esc(sub)}</span></div></div>
      <div class="banner-actions ${actions.split('<button').length - 1 === 2 ? 'two' : ''}">${actions}</div>`;
    if (quiet && html === bannerHtml) return;
    bannerHtml = html;
    b.innerHTML = html;
    b.classList.add('show');
    if (!quiet) playChime(chime);
  }

  /* ================= File: Lịch iPhone và sao lưu ================= */
  async function deliverFile(name, text, type) {
    const blob = new Blob([text], { type });
    let file = null;
    try { file = new File([blob], name, { type }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (err) {
        if (err && err.name === 'AbortError') return 'cancel';
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'downloaded';
  }

  function exportTaskICS(id) {
    const saved = findTask(id);
    if (!saved) return;
    const t = taskWithDraft(saved);
    const series = saved.repeatId ? findRepeat(saved.repeatId) : null;
    const days = draft && draft.id === id ? (draft.repeatMode === 'none' ? [] : normDays(draft.days)) : series ? series.days : [];
    const rrule = days.length ? C.rruleFor(days, series ? series.endDate : null, !!t.start) : null;
    // Việc không có giờ: nhắc lúc 8 giờ sáng của ngày đó.
    // Bản 1.6.2: việc có nhắc trước thì Lịch báo 2 lần, trước giờ và đúng giờ bắt đầu (giống chuông trong app).
    const triggers = !t.start ? ['PT8H'] : t.remind > 0 ? [`-PT${t.remind}M`, '-PT0M'] : ['-PT0M'];
    const ics = C.buildICS([{
      uid: series ? series.id : t.id, title: t.title, note: t.note,
      date: rrule && saved.origDate ? saved.origDate : t.date,
      start: t.start, duration: t.duration || 30, triggers, rrule,
    }]);
    deliverFile(`${C.slugify(t.title)}.ics`, ics, 'text/calendar');
  }

  function exportRoutineICS() {
    const s = state.settings, d = todayStr();
    const ics = C.buildICS([
      { uid: 'homnay-sang', title: 'Lên kế hoạch cho hôm nay ☀️', note: 'Mở app Hôm Nay và chọn 3 việc quan trọng nhất.', date: d, start: s.morning, duration: 10, trigger: '-PT0M', rrule: 'FREQ=DAILY' },
      { uid: 'homnay-toi', title: 'Tổng kết ngày 🌙', note: 'Mở app Hôm Nay, đánh dấu việc đã xong và ghi vài dòng.', date: d, start: s.evening, duration: 10, trigger: '-PT0M', rrule: 'FREQ=DAILY' },
    ]);
    deliverFile('hom-nay-nhac-hang-ngay.ics', ics, 'text/calendar');
  }

  // Đang xem dữ liệu mẫu thì khoá các chức năng đụng tới dữ liệu thật.
  function blockedInDemo() {
    if (!demo) return false;
    toast('Đang xem dữ liệu mẫu — thoát ra để dùng chức năng này');
    return true;
  }

  async function exportBackup() {
    if (blockedInDemo()) return;
    const data = JSON.stringify({ app: 'homnay', version: APP_VERSION, exportedAt: new Date().toISOString(), state }, null, 2);
    const result = await deliverFile(`hom-nay-sao-luu-${todayStr()}.json`, data, 'application/json');
    if (result === 'cancel') return;
    state.settings.lastBackup = Date.now();
    commit();
    if (sheetOpen()) openSettings(); else render();
    toast('Đã tạo file sao lưu');
  }

  async function importBackup(file) {
    if (blockedInDemo()) return;
    try {
      const obj = JSON.parse(await file.text());
      const raw = obj && obj.app === 'homnay' ? obj.state : obj;
      if (!raw || !Array.isArray(raw.tasks)) throw new Error('bad-file');
      const clean = C.sanitizeState(raw);
      const ok = await confirmBox(`Khôi phục ${clean.tasks.length} việc, ${clean.repeats.length} chuỗi lặp lại và ${clean.habits.length} thói quen từ file? Dữ liệu hiện có trên máy sẽ bị thay thế.`, 'Khôi phục', true);
      if (!ok) return;
      state = clean;
      await flush();
      ensureTicker();
      render();
      toast('Đã khôi phục dữ liệu');
    } catch (e) {
      toast('File sao lưu không hợp lệ');
    }
  }

  async function wipeAll() {
    if (blockedInDemo()) return;
    const ok = await confirmBox('Xoá toàn bộ việc, thói quen, ghi chú và khoá AI trên máy này? Không thể hoàn tác. Nên xuất file sao lưu trước.', 'Xoá hết', true);
    if (!ok) return;
    try { await AI.setKey(''); } catch (e) { /* vẫn xoá dữ liệu */ }
    state = C.defaultState();
    await flush();
    ensureTicker();
    render();
    toast('Đã xoá toàn bộ dữ liệu');
  }

  /* ================= Thông báo nhỏ ================= */
  let toastTimer = null;
  function toast(msg, actionLabel, actionFn, ms) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${actionLabel ? `<button type="button" id="toast-act">${esc(actionLabel)}</button>` : ''}`;
    el.classList.add('show');
    if (actionLabel) {
      $('#toast-act').onclick = () => { el.classList.remove('show'); actionFn(); };
    }
    clearTimeout(toastTimer);
    const dur = ms === undefined ? 2800 : ms;
    if (dur) toastTimer = setTimeout(() => el.classList.remove('show'), dur);
  }

  /* ================= Trợ lý AI Gemini (1.8.0) ================= */
  // Gọi Gemini API bằng khoá API của chính bạn (dán trong Cài đặt › Trợ lý AI). Khoá chỉ lưu trên máy này,
  // không vào file sao lưu, không có trên GitHub. Chỉ gửi đi khi bạn chạm micro (đoạn ghi âm) hoặc bấm
  // "AI đề xuất" (chữ trong ô, các việc và thói quen có giờ của ngày đang lập kế hoạch).
  const AI = (() => {
    let key = '';
    const online = () => navigator.onLine !== false;
    const configured = () => !!key && state.settings.aiOn !== false;
    const fail = (o) => Object.assign(new Error(o.msg), { ai: o });
    const CANCEL = { kind: 'cancel', retry: false, msg: 'Đã huỷ.' };
    async function load() {
      try { key = String((await Store.getKey()) || '').trim(); } catch (e) { key = ''; }
    }
    async function setKey(v) {
      key = String(v || '').replace(/\s+/g, '');
      await Store.setKey(key);
    }
    function noteUsage(u) {
      const d = new Date();
      const month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
      if (demo) demoAiUsage.push([month, u]);
      state.settings.aiUsage = C.aiAddUsage(state.settings.aiUsage, month, u);
      commit();
      const el = $('#ai-usage');
      if (el) el.textContent = aiUsageText();
    }
    // Một lần gọi, có hạn giờ; outer = tín hiệu huỷ từ người dùng.
    async function once(body, ms, outer) {
      const ctrl = new AbortController();
      let timedOut = false;
      const tm = setTimeout(() => { timedOut = true; ctrl.abort(); }, ms);
      const onOuter = () => ctrl.abort();
      if (outer) { if (outer.aborted) ctrl.abort(); else outer.addEventListener('abort', onOuter); }
      const why = () => {
        if (outer && outer.aborted) return fail(CANCEL);
        if (timedOut) return fail({ kind: 'timeout', retry: false, msg: 'Google phản hồi quá lâu. Thử lại sau ít phút.' });
        return null;
      };
      try {
        let res;
        try {
          res = await fetch(C.AI_URL, {
            method: 'POST',
            // Chỉ 2 dòng này. Không gửi "Api-Revision": máy chủ Google không cho trình duyệt gửi dòng đó (bị chặn
            // ngay từ bước hỏi trước), và từ 26/5/2026 khuôn kết quả mới ("steps") đã là mặc định nên không cần nữa.
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify(body),
            signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
          });
        } catch (e) {
          throw why() || fail(online()
            ? { kind: 'net', retry: true, msg: 'Không kết nối được tới Google. Kiểm tra mạng rồi thử lại.' }
            : { kind: 'offline', retry: false, msg: 'Đang không có mạng.' });
        }
        let data = null;
        try { data = await res.json(); } catch (e) { const w = why(); if (w) throw w; data = null; }
        if (!res.ok) throw fail(C.aiError(res.status, data));
        // Google đã trả lời (kể cả câu trả lời bị chặn / bị cắt): ghi số token Google báo vào bộ đếm.
        if (data) noteUsage(data.usage || data.usageMetadata);
        const bad = C.aiOutcome(data);
        if (bad) throw fail(bad);
        return data;
      } finally {
        clearTimeout(tm);
        if (outer) outer.removeEventListener('abort', onOuter);
      }
    }
    // Gọi; lỗi tạm thời (mạng chập chờn, máy chủ bận, gọi dồn) thì tự thử lại 1 lần sau 1,5 giây.
    async function call(body, ms, signal) {
      if (!key) throw fail({ kind: 'nokey', retry: false, msg: 'Chưa có khoá API Gemini. Dán khoá trong Cài đặt › Trợ lý AI.' });
      if (!online()) throw fail({ kind: 'offline', retry: false, msg: 'Đang không có mạng.' });
      try {
        return await once(body, ms, signal);
      } catch (e) {
        if (!(e.ai && e.ai.retry) || (signal && signal.aborted)) throw e;
        await new Promise((r) => setTimeout(r, 1500));
        if (signal && signal.aborted) throw fail(CANCEL);
        return once(body, ms, signal);
      }
    }
    async function transcribe(b64, context, signal) {
      const data = await call(C.aiTranscribeBody(b64, context), 30000, signal);
      return C.aiSttText(C.aiText(data));
    }
    async function plan(ctx, signal) {
      const data = await call(C.aiPlanBody(ctx, state.settings.aiModel), 60000, signal);
      const obj = C.aiJSON(C.aiText(data));
      if (!obj || typeof obj !== 'object') {
        throw fail({
          kind: 'bad', retry: false,
          msg: data && data.status === 'incomplete' ? 'Câu trả lời của AI bị cắt ngang. Thử lại, hoặc nói ngắn gọn hơn.' : 'AI trả lời không đúng khuôn. Thử lại nhé.',
        });
      }
      return C.aiPlanItems(obj);
    }
    async function ping() {
      const data = await call(C.aiPingBody(state.settings.aiModel), 20000);
      return C.aiText(data);
    }
    return { load, setKey, configured, online, hasKey: () => !!key, keyTail: () => key.slice(-4), transcribe, plan, ping };
  })();

  /* ================= Nhập bằng giọng nói (1.7.0, thêm ghi âm trong app ở 1.8.0) ================= */
  // Chạm nút micro cạnh ô chữ. App tự chọn 1 trong 3 cách:
  //  • 'ai' (1.8.0) — đã có khoá Gemini, đang có mạng: app tự ghi âm (getUserMedia + Web Audio), tự dừng khi
  //    bạn nói xong (im khoảng 1,8 giây) hoặc khi chạm lại micro, rồi gửi đoạn ghi âm (WAV 16 kHz) cho Gemini
  //    chép thành chữ tiếng Việt có dấu câu. Không mở được micro → chuyển sang phím micro của bàn phím.
  //  • 'keyboard' — app mở từ màn hình chính (standalone), hoặc trình duyệt không có nhận dạng giọng nói:
  //    WebKit chưa cho Web Speech API chạy trong web app thêm vào màn hình chính (WebKit bug 225298), nên app
  //    đặt con trỏ vào ô chữ, mở bàn phím và chỉ phím micro của bàn phím iPhone (Đọc chính tả, có tiếng Việt).
  //  • 'speech' — mở bằng trình duyệt có SpeechRecognition: nghe tiếng Việt (vi-VN), chữ hiện dần vào ô.
  //    Canh giờ để không bao giờ treo: không có phản hồi → dừng, chuyển sang phím micro của bàn phím;
  //    đã có chữ mà im 2,5 giây → tự chốt (Safari có khi không bao giờ báo "xong"); tối đa 30 giây;
  //    đã gọi dừng mà trình duyệt không báo kết thúc trong 1,5 giây → app tự kết thúc.
  const Voice = (() => {
    const getSR = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;
    const FIRST_WAIT = 10000; // chờ trình duyệt bắt đầu nghe (có thể đang hỏi quyền micro)
    const IDLE_WAIT = 8000;   // đã bắt đầu mà chưa nghe được chữ nào
    const SILENCE = 2500;     // đã có chữ, im lặng → chốt
    const MAX_MS = 30000;
    const END_WAIT = 1500;
    const REC_MAX = 60000;    // ghi âm trong app: tối đa 60 giây mỗi lần
    const OPEN_WAIT = 20000;  // chờ mở micro (iPhone có thể đang hỏi quyền)
    const QUIET = new Set(['close', 'hidden', 'detached', 'switch', 'cancel']);
    let broken = false; // nhận dạng của trình duyệt đã lỗi trong lần mở app này → dùng phím micro của bàn phím
    let micBlocked = false; // ghi âm trong app không dùng được trong lần mở app này → dùng phím micro của bàn phím
    let s = null;       // phiên đang nghe
    let hintTimer = 0;
    let kbTarget = null; // ô chữ đang được chỉ phím micro của bàn phím

    const isStandalone = () => navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)
      && !!(window.AudioContext || window.webkitAudioContext) && window.isSecureContext !== false;
    const mode = () => {
      if (AI.configured() && AI.online() && canRecord() && !micBlocked) return 'ai';
      return getSR() && !broken && !isStandalone() ? 'speech' : 'keyboard';
    };
    // Tên ô đang nhập, gửi kèm cho Gemini để chép lời sát ngữ cảnh hơn.
    const FIELD_LABELS = {
      'quick-input': 'tên một việc cần làm', 'f-title': 'tên việc cần làm', 'f-note': 'ghi chú của việc',
      'f-habit': 'tên thói quen', 'w-note': 'ghi chú buổi tập', 'review-note': 'ghi chú tổng kết ngày',
      'plan-text': 'các việc muốn làm trong ngày và mong muốn sắp xếp',
    };

    /* --- Bong bóng hướng dẫn / trạng thái, nằm ngay trên bàn phím --- */
    function hint(html, cls) {
      const el = $('#voice-hint');
      if (!el) return;
      clearTimeout(hintTimer);
      el.className = `voice-hint show ${cls || ''}`;
      el.innerHTML = `<div class="vh-txt">${html}</div><button class="vh-x" type="button" data-action="voice-hint-close" aria-label="Đóng">${ICON.close}</button>`;
    }
    function hideHint(delay) {
      clearTimeout(hintTimer);
      const el = $('#voice-hint');
      if (!el) return;
      const go = () => { el.classList.remove('show'); };
      if (delay) hintTimer = setTimeout(go, delay); else go();
    }
    // Cách 1: phím micro của bàn phím iPhone.
    function keyboard(t, why) {
      if (!t || !t.isConnected) return;
      kbTarget = t;
      t.focus();
      const n = t.value.length;
      try { t.setSelectionRange(n, n); } catch (e) { /* ô không hỗ trợ chọn chữ */ }
      hint(`<b>${why === 'offline' ? 'Đang không có mạng — dùng phím micro 🎤 trên bàn phím' : 'Chạm phím micro 🎤 trên bàn phím rồi nói'}</b>
        <span>Phím micro ở góc dưới bên phải bàn phím. Không thấy phím: vào Cài đặt › Cài đặt chung › Bàn phím, bật Đọc chính tả.
        Muốn nhận tiếng Việt thì để bàn phím ở Tiếng Việt (chuyển bằng phím quả địa cầu).</span>`, 'kb');
      const first = t.value;
      const onIn = () => { if (t.value !== first) { hideHint(1500); t.removeEventListener('input', onIn); } };
      t.addEventListener('input', onIn);
      const onOut = () => {
        t.removeEventListener('blur', onOut);
        t.removeEventListener('input', onIn);
        setTimeout(() => { if (document.activeElement !== t) hideHint(); }, 150);
      };
      t.addEventListener('blur', onOut);
      hintTimer = setTimeout(() => hideHint(), 20000);
    }

    // on: false | true (đang nghe) | 'busy' (đang chờ Gemini chép lời)
    function setBtn(me, on) {
      const b = me.btn && me.btn.isConnected ? me.btn : $(`.mic[data-target="${me.target.id}"]`);
      if (!b) return;
      b.classList.toggle('rec', on === true);
      b.classList.toggle('busy', on === 'busy');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      // Giữ lại tên gốc của nút (vd. "Nói tên việc cần thêm") để trả lại khi dừng.
      if (!b.dataset.label) b.dataset.label = b.getAttribute('aria-label') || 'Nhập bằng giọng nói';
      b.setAttribute('aria-label', on === 'busy' ? 'Huỷ chuyển giọng nói thành chữ' : on ? 'Dừng nghe' : b.dataset.label);
    }
    function sessionBase(t) {
      const base = t.value.replace(/\s+$/, '');
      const comma = t.dataset.join === 'comma';
      return { base, sep: base ? (comma && !/[,.;:!?]$/.test(base) ? ', ' : ' ') : '' };
    }
    function idle(me, ms) {
      clearTimeout(me.t.idle);
      // Đã có chữ → chốt; trình duyệt đã bắt đầu nghe mà không có chữ → "không nghe thấy";
      // trình duyệt chưa hề bắt đầu → coi là treo, lần sau dùng phím micro của bàn phím.
      me.t.idle = setTimeout(() => { if (s === me) stop(me.got ? 'silence' : me.started ? 'nospeech' : 'stall'); }, ms);
    }
    function write(me, text) {
      const t = me.target;
      const max = t.maxLength > 0 ? t.maxLength : 5000;
      const v = (me.base + (text ? me.sep : '') + text).slice(0, max);
      if (t.value !== v) {
        t.value = v;
        t.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    // Cách 2: nhận dạng giọng nói của trình duyệt.
    function start(t, btn) {
      if (!t || !t.isConnected || t.disabled) return;
      if (s) {
        const same = s.target === t;
        stop(same ? 'user' : 'switch');
        if (same) return;
      }
      const m = mode();
      if (m === 'ai') { startAi(t, btn); return; }
      if (m === 'keyboard') { keyboard(t, AI.configured() && !AI.online() ? 'offline' : null); return; }
      let rec;
      try { rec = new (getSR())(); } catch (e) { broken = true; keyboard(t); return; }
      const me = Object.assign({ rec, target: t, btn, started: false, got: false, err: null, reason: null, t: {} }, sessionBase(t));
      s = me;
      rec.lang = 'vi-VN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      const alive = () => s === me;
      rec.onstart = rec.onaudiostart = rec.onsoundstart = rec.onspeechstart = () => {
        if (!alive()) return;
        me.started = true;
        if (!me.got) idle(me, IDLE_WAIT);
      };
      rec.onresult = (e) => {
        if (!alive()) return;
        if (!t.isConnected) { stop('detached'); return; }
        const list = [];
        for (let i = 0; i < e.results.length; i++) { const r = e.results[i]; if (r && r[0]) list.push(r[0].transcript); }
        const text = C.mergeTranscripts(list);
        if (text) { me.got = true; write(me, text); }
        idle(me, me.got ? SILENCE : IDLE_WAIT);
      };
      rec.onerror = (e) => { if (alive() && !me.err) me.err = (e && e.error) || 'unknown'; };
      rec.onend = () => { if (alive()) finish(); };
      setBtn(me, true);
      hint('<b>🎙️ Đang nghe… nói tiếng Việt</b><span>Nói xong thì im lặng một chút, hoặc chạm lại nút micro.</span>', 'rec');
      idle(me, FIRST_WAIT);
      me.t.max = setTimeout(() => { if (alive()) stop('max'); }, MAX_MS);
      try { rec.start(); } catch (e) { me.err = 'start-failed'; finish(); }
    }

    // Dừng phiên đang nghe. user/silence/max: dừng êm, chờ chữ cuối; còn lại: huỷ ngay.
    function stop(reason) {
      const me = s;
      if (!me) return;
      if (me.kind === 'ai') { stopAi(me, reason); return; }
      if (!me.reason) me.reason = reason;
      const soft = reason === 'user' || reason === 'silence' || reason === 'max';
      try { if (soft) me.rec.stop(); else me.rec.abort(); } catch (e) { /* đã dừng */ }
      if (soft) {
        clearTimeout(me.t.idle);
        clearTimeout(me.t.end);
        me.t.end = setTimeout(() => { if (s === me) finish(); }, END_WAIT);
      } else finish();
    }

    function finish() {
      const me = s;
      if (!me) return;
      s = null;
      Object.values(me.t).forEach(clearTimeout);
      const r = me.rec;
      r.onstart = r.onaudiostart = r.onsoundstart = r.onspeechstart = r.onresult = r.onerror = r.onend = null;
      setBtn(me, false);
      hideHint();
      report(me);
    }

    // Báo kết quả bằng tiếng Việt. Mã lỗi theo chuẩn Web Speech API (SpeechRecognitionErrorEvent.error).
    function report(me) {
      if (QUIET.has(me.reason)) return; // đóng bảng, rời app, đổi sang ô khác: không cần báo
      // 'aborted' do chính app huỷ (canh giờ, dừng) thì không phải lỗi.
      const err = me.err === 'aborted' && me.reason ? null : me.err;
      const offer = (msg) => toast(msg, me.target.isConnected ? 'Dùng bàn phím' : null, () => keyboard(me.target), 9000);
      const toKeyboard = (msg) => { broken = true; offer(msg); };
      switch (err) {
        case 'not-allowed':
        case 'service-not-allowed':
          return toKeyboard('Trình duyệt chưa cho phép dùng micro / nhận dạng giọng nói. Bạn vẫn dùng được phím micro trên bàn phím.');
        case 'language-not-supported':
          return toKeyboard('Trình duyệt này chưa nhận dạng được tiếng Việt. Hãy dùng phím micro trên bàn phím.');
        case 'start-failed':
          return toKeyboard('Không bật được nhận dạng giọng nói của trình duyệt. Hãy dùng phím micro trên bàn phím.');
        case 'audio-capture':
          return offer('Không mở được micro — có thể app khác đang dùng micro. Thử lại sau.');
        case 'network':
          return offer('Lỗi mạng khi nhận dạng giọng nói. Kiểm tra mạng rồi thử lại.');
        case 'no-speech':
          if (me.reason === 'user' && !me.got) return undefined;
          return toast('Không nghe thấy tiếng nói. Chạm micro và nói lại.');
        case 'aborted':
          return toast(me.got ? 'Nghe bị ngắt giữa chừng — kiểm tra lại chữ trong ô.' : 'Đã dừng nghe.');
        case null:
        case undefined:
          break;
        default:
          return offer(me.got ? `Nghe bị ngắt (${err}) — kiểm tra lại chữ trong ô.` : `Không nhận được giọng nói (${err}). Thử lại nhé.`);
      }
      if (me.reason === 'stall' && !me.got) return toKeyboard('Micro của trình duyệt không phản hồi. Hãy dùng phím micro trên bàn phím.');
      if (!me.got && me.reason !== 'user') return toast('Không nghe thấy tiếng nói. Chạm micro và nói lại.');
      if (me.reason === 'max') toast('Đã nghe đủ 30 giây. Chạm micro để nói tiếp.');
      return undefined;
    }

    /* --- Cách 3 (1.8.0): app tự ghi âm, Gemini chép lời --- */
    // Các bước của một phiên: 'open' (đang mở micro / chờ bạn cho phép) → 'rec' (đang ghi) → 'ai' (chờ Gemini).
    async function startAi(t, btn) {
      const AC = window.AudioContext || window.webkitAudioContext;
      let ctx;
      // Tạo và "đánh thức" AudioContext ngay trong lần chạm (iOS chỉ cho phát/thu âm thanh khi người dùng chạm).
      try {
        ctx = new AC();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch (e) { micBlocked = true; keyboard(t); return; }
      const me = Object.assign({
        kind: 'ai', target: t, btn, phase: 'open', reason: null, err: null, aiErr: null, t: {}, ctx,
        chunks: [], loud: [], vad: C.makeVad(), dur: 0, level: 0, got: false,
        label: FIELD_LABELS[t.id] || t.getAttribute('placeholder') || '',
      }, sessionBase(t));
      s = me;
      setBtn(me, true);
      hint('<b>Đang mở micro…</b><span>Nếu iPhone hỏi quyền dùng micro, hãy chọn Cho phép.</span>', 'rec');
      me.t.open = setTimeout(() => { if (s === me && me.phase === 'open') { me.err = 'open-timeout'; endAi(me); } }, OPEN_WAIT);
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (e) {
        if (s !== me) return;
        me.err = (e && e.name) || 'mic-error';
        endAi(me);
        return;
      }
      // Đã huỷ trong lúc chờ quyền, hoặc bạn đã rời app: tắt micro ngay.
      if (s !== me || document.visibilityState === 'hidden') {
        stream.getTracks().forEach((k) => k.stop());
        if (s === me) { me.reason = 'hidden'; endAi(me); }
        return;
      }
      clearTimeout(me.t.open);
      me.stream = stream;
      try {
        me.rate = ctx.sampleRate;
        me.src = ctx.createMediaStreamSource(stream);
        me.node = ctx.createScriptProcessor(4096, 1, 1);
        me.node.onaudioprocess = (ev) => onAudio(me, ev);
        me.src.connect(me.node);
        me.node.connect(ctx.destination); // Safari chỉ chạy onaudioprocess khi nút được nối ra loa (phát ra im lặng)
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch (e) {
        me.err = 'graph';
        endAi(me);
        return;
      }
      me.phase = 'rec';
      stream.getAudioTracks().forEach((tr) => {
        tr.onended = () => {
          if (s !== me || me.phase !== 'rec') return;
          if (me.vad.heard) stop('user'); else { me.err = 'track-ended'; endAi(me); }
        };
      });
      recHint(me);
      me.t.ui = setInterval(() => recHint(me), 250);
      me.t.max = setTimeout(() => { if (s === me && me.phase === 'rec') stop('max'); }, REC_MAX);
      // Micro đã mở mà 3 giây không có chút âm thanh nào chảy vào: coi là micro hỏng trong lần mở app này.
      me.t.watch = setTimeout(() => { if (s === me && me.phase === 'rec' && !me.chunks.length) { me.err = 'no-audio'; endAi(me); } }, 3000);
    }
    function onAudio(me, ev) {
      if (s !== me || me.phase !== 'rec') return;
      const d = new Float32Array(ev.inputBuffer.getChannelData(0));
      me.chunks.push(d);
      const ms = (d.length / me.rate) * 1000;
      me.dur += ms / 1000;
      me.level = C.rmsOf(d);
      const what = me.vad.push(me.level, ms);
      me.loud.push(me.vad.loud);
      if (what === 'end') stop('silence');
      else if (what === 'nospeech') stop('nospeech');
    }
    function recHint(me) {
      if (s !== me || me.phase !== 'rec') return;
      const el = $('#voice-hint');
      if (!el) return;
      if (!el.classList.contains('rec-ai')) {
        hint(`<b>🎙️ Đang nghe <span class="vh-time">0:00</span></b>
          <span>Nói tiếng Việt. Nói xong im lặng khoảng 2 giây là app tự dừng, hoặc chạm lại nút micro. Chạm × để huỷ.</span>
          <i class="vh-level" aria-hidden="true"><i></i></i>`, 'rec rec-ai');
      }
      const sec = Math.floor(me.dur);
      const tm = el.querySelector('.vh-time');
      if (tm) tm.textContent = `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
      const bar = el.querySelector('.vh-level > i');
      if (bar) bar.style.width = `${Math.round(Math.sqrt(Math.min(1, me.level / 0.25)) * 100)}%`;
    }
    function closeMic(me) {
      try { if (me.node) { me.node.onaudioprocess = null; me.node.disconnect(); } } catch (e) { /* đã ngắt */ }
      try { if (me.src) me.src.disconnect(); } catch (e) { /* đã ngắt */ }
      if (me.stream) me.stream.getTracks().forEach((k) => { k.onended = null; try { k.stop(); } catch (e) { /* đã tắt */ } });
      if (me.ctx && me.ctx.state !== 'closed') { try { me.ctx.close().catch(() => {}); } catch (e) { /* đã đóng */ } }
      me.node = null; me.src = null; me.stream = null; me.ctx = null;
    }
    // Ghép các đoạn đã ghi, cắt bớt im lặng ở đầu và cuối (chừa 0,5 giây trước và 0,6 giây sau tiếng nói),
    // hạ về 16 kHz, khuếch đại nếu nói nhỏ, đóng gói WAV rồi mã hoá base64 để gửi.
    function buildAudio(me) {
      let a = 0, b = me.chunks.length - 1;
      const first = me.loud.indexOf(true), last = me.loud.lastIndexOf(true);
      if (first >= 0 && me.chunks.length) {
        const per = me.chunks[0].length / me.rate;
        a = Math.max(0, first - Math.ceil(0.5 / per));
        b = Math.min(me.chunks.length - 1, last + Math.ceil(0.6 / per));
      }
      const parts = me.chunks.slice(a, b + 1);
      const all = new Float32Array(parts.reduce((x, c) => x + c.length, 0));
      let o = 0;
      for (const c of parts) { all.set(c, o); o += c.length; }
      me.chunks = [];
      // Máy thu ở tần số thấp hơn 16 kHz thì giữ nguyên tần số đó (ghi đúng vào đầu file WAV).
      const outRate = me.rate > C.AI_STT_RATE ? C.AI_STT_RATE : Math.round(me.rate);
      const wav = C.encodeWav(C.normalizeAudio(C.downsample(all, me.rate, outRate)), outRate);
      return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
        fr.onerror = () => reject(fr.error || new Error('read'));
        fr.readAsDataURL(new Blob([wav], { type: 'audio/wav' }));
      });
    }
    async function transcribeAi(me) {
      me.phase = 'ai';
      clearInterval(me.t.ui);
      clearTimeout(me.t.max);
      clearTimeout(me.t.watch);
      closeMic(me);
      if (!me.audio) {
        if (me.dur < 0.5) { me.err = 'short'; endAi(me); return; }
        if (!me.vad.heard && me.vad.peak < 0.004) { me.err = 'silent'; endAi(me); return; }
        try { me.audio = await buildAudio(me); } catch (e) { me.err = 'encode'; }
        if (s !== me) return;
        if (!me.audio) { me.err = me.err || 'encode'; endAi(me); return; }
      }
      setBtn(me, 'busy');
      hint('<b>✨ Đang chuyển giọng nói thành chữ…</b><span>Gemini đang chép lời. Chạm × để huỷ.</span>', 'rec busy');
      me.ctrl = new AbortController();
      try {
        const text = await AI.transcribe(me.audio, me.label, me.ctrl.signal);
        if (s !== me) return;
        if (!me.target.isConnected) { me.reason = 'detached'; endAi(me); return; }
        if (!text) { me.err = 'empty'; endAi(me); return; }
        Object.assign(me, sessionBase(me.target)); // bạn có thể đã gõ thêm trong lúc chờ
        write(me, text);
        me.got = true;
        endAi(me);
        if (me.target.id === 'plan-text') planAfterVoice();
      } catch (e) {
        if (s !== me) return;
        me.aiErr = e.ai || { kind: 'bad', msg: String((e && e.message) || e) };
        endAi(me);
      }
    }
    function stopAi(me, reason) {
      if (!me.reason) me.reason = reason;
      if (me.phase === 'open') {
        if (reason === 'hidden') return; // bảng hỏi quyền micro của iOS có thể che app; chờ kết quả
        endAi(me);
      } else if (me.phase === 'rec') {
        if (reason === 'user' || reason === 'silence' || reason === 'max' || reason === 'nospeech') transcribeAi(me);
        else endAi(me);
      } else if (me.phase === 'ai') {
        if (reason === 'hidden') { me.reason = null; return; } // rời app một lúc: vẫn chờ kết quả
        if (me.ctrl) me.ctrl.abort();
        endAi(me);
      }
    }
    function endAi(me) {
      if (s === me) s = null;
      clearTimeout(me.t.open);
      clearTimeout(me.t.max);
      clearTimeout(me.t.watch);
      clearInterval(me.t.ui);
      closeMic(me);
      setBtn(me, false);
      hideHint();
      reportAi(me);
    }
    function retryAi(old) {
      if (s) stop('switch');
      // Trang có thể đã vẽ lại từ lúc báo lỗi: tìm lại ô cùng tên.
      const tgt = old.target.isConnected ? old.target : (old.target.id && document.getElementById(old.target.id)) || null;
      if (!tgt || tgt.tagName !== old.target.tagName || !old.audio) return;
      const me = Object.assign({}, old, { target: tgt, btn: null, phase: 'ai', reason: null, err: null, aiErr: null, t: {}, ctrl: null, got: false }, sessionBase(tgt));
      s = me;
      transcribeAi(me);
    }
    function reportAi(me) {
      if (QUIET.has(me.reason)) return undefined; // huỷ, đóng bảng, rời app, đổi sang ô khác: không cần báo
      const tgt = me.target;
      const kb = (msg) => toast(msg, tgt.isConnected ? 'Dùng bàn phím' : null, () => keyboard(tgt), 9000);
      const toKb = (msg) => { micBlocked = true; kb(msg); };
      switch (me.err) {
        case null:
        case undefined:
          break;
        case 'NotAllowedError':
        case 'SecurityError':
          return toKb('App chưa được phép dùng micro. Lần sau iPhone hỏi quyền micro, hãy chọn Cho phép. Tạm thời dùng phím micro trên bàn phím.');
        case 'NotFoundError':
        case 'OverconstrainedError':
          return toKb('Không tìm thấy micro. Dùng phím micro trên bàn phím.');
        case 'NotReadableError':
        case 'AbortError':
          return kb('Micro đang bận (có thể đang gọi điện hoặc app khác đang dùng micro). Thử lại sau.');
        case 'open-timeout':
          return kb('Chờ quá lâu mà chưa mở được micro.');
        case 'graph':
        case 'no-audio':
          return toKb('Micro không đưa được âm thanh vào app. Dùng phím micro trên bàn phím; nếu lần sau vẫn bị, hãy tắt hẳn app rồi mở lại.');
        case 'track-ended':
          return kb('Micro bị ngắt giữa chừng (có thể do cuộc gọi hoặc app khác).');
        case 'short':
          return toast('Ghi âm quá ngắn. Chạm micro, nói, rồi để app tự dừng hoặc chạm lại để dừng.');
        case 'silent':
          return toast('Không nghe thấy tiếng nói. Kiểm tra micro rồi chạm micro nói lại.');
        case 'empty':
          return toast('Không nghe rõ lời nói. Chạm micro và nói lại, rõ hơn một chút.');
        case 'encode':
          return kb('Không xử lý được đoạn ghi âm.');
        default:
          return kb(`Không ghi âm được (${me.err}).`);
      }
      if (me.aiErr) {
        const k = me.aiErr.kind;
        if (k === 'cancel') return undefined;
        if (k === 'key' || k === 'perm' || k === 'billing' || k === 'model' || k === 'nokey') {
          return toast(me.aiErr.msg, 'Cài đặt', () => openSettings('ai'), 12000);
        }
        if (k === 'blocked' || k === 'quota') return kb(me.aiErr.msg);
        if (me.audio && tgt.isConnected) return toast(me.aiErr.msg, 'Thử lại', () => retryAi(me), 12000);
        return kb(me.aiErr.msg);
      }
      if (me.reason === 'max' && me.got) toast('Đã ghi đủ 60 giây và chuyển thành chữ. Chạm micro để nói tiếp.');
      return undefined;
    }

    return {
      start,
      stop,
      mode,
      hideHint,
      active: () => !!s,
      // Ô đang nhận lời nói bị vẽ lại / đóng mất → dừng nghe.
      check() {
        if (s && !s.target.isConnected) {
          // Đang chờ Gemini chép lời mà trang được vẽ lại: chuyển sang ô mới cùng tên để chữ không bị mất.
          const again = s.kind === 'ai' && s.phase === 'ai' && s.target.id ? document.getElementById(s.target.id) : null;
          if (again && again.tagName === s.target.tagName) { s.target = again; s.btn = null; setBtn(s, 'busy'); } else stop('detached');
        }
        if (kbTarget && !kbTarget.isConnected) { kbTarget = null; hideHint(); }
      },
      _debug: () => (s ? { kind: s.kind || 'speech', phase: s.phase, reason: s.reason, got: s.got, err: s.err, target: s.target.id, dur: s.dur, heard: s.vad ? s.vad.heard : undefined } : null),
    };
  })();

  /* ================= Trợ lý lập kế hoạch (1.7.0) ================= */
  // Nói (hoặc gõ) các việc trong ngày → core.js tách từng việc, đọc giờ, thời lượng, mức ưu tiên, buổi →
  // xếp việc chưa có giờ vào chỗ trống (né các việc đã có trong ngày) → xem trước → "Tạo N việc".
  // Xem trước tức thì bằng quy tắc chạy trên máy (không gửi gì). Từ 1.8.0: bấm "AI đề xuất" (hoặc nói bằng
  // micro khi đã có khoá Gemini) → Gemini lập kế hoạch theo ngữ cảnh: tách việc, gợi ý thêm việc khi bạn nhờ,
  // xếp giờ né các việc đã có. Kết quả của AI vẫn được app soát lại: trùng giờ, giờ đã qua đều được ghi chú.
  const PLAN_EXAMPLE = '8 giờ họp nhóm 1 tiếng sau đó viết báo cáo 2 tiếng 11 giờ 30 ăn trưa chiều 3 giờ gọi điện cho khách hàng 5 giờ chạy bộ 45 phút tối đọc sách 30 phút';
  let plan = null; // { date, dayManual, text, items, skip:Set, flip:Set, ai: null | { status, text, date, items, advice, err, ctrl } }
  let planTimer = 0;
  // Kết quả AI chỉ dùng khi khớp đúng chữ và ngày đang chọn (sửa chữ / đổi ngày thì quay về xem trước bằng quy tắc).
  const planAiFresh = () => !!(plan && plan.ai && plan.ai.text === plan.text && plan.ai.date === plan.date);
  function planAbort() {
    if (plan && plan.ai && plan.ai.ctrl) plan.ai.ctrl.abort();
  }

  function planDays() {
    const t0 = todayStr(), t1 = addDays(t0, 1);
    const days = [[t0, 'Hôm nay'], [t1, 'Ngày mai']];
    if (ui.date > t1) days.push([ui.date, fmtShort(ui.date)]);
    return days;
  }
  function openPlanner() {
    const t0 = todayStr();
    draft = null;
    planAbort();
    plan = { date: ui.date >= t0 ? ui.date : t0, dayManual: false, text: '', items: [], skip: new Set(), flip: new Set(), ai: null };
    const ai = AI.configured();
    openSheet(`
      <div class="sheet-head">
        <button class="text-btn" type="button" data-action="close-sheet">Huỷ</button>
        <h2>Trợ lý lập kế hoạch</h2>
        <span></span>
      </div>
      <div class="sheet-body">
        <p class="plan-intro">${ai
          ? 'Nói hoặc gõ việc muốn làm và mong muốn của bạn, ví dụ “mai ôn thi toán và chạy bộ, sắp xếp giúp tôi”. Bấm <b>AI đề xuất</b> để Gemini lập kế hoạch theo ngữ cảnh; nói bằng micro thì AI tự lập luôn.'
          : 'Nói hoặc gõ các việc muốn làm. App tự tách từng việc, đọc giờ, thời lượng, mức Gấp / Quan trọng, rồi xếp việc chưa có giờ vào chỗ trống trong ngày.'}</p>
        <div class="chips" id="plan-days" role="group" aria-label="Lập kế hoạch cho ngày"></div>
        ${vfield(`<textarea id="plan-text" class="input" data-input="plan-text" data-join="comma" rows="4" maxlength="4000" placeholder="Ví dụ: 8 giờ họp nhóm 1 tiếng, sau đó viết báo cáo 2 tiếng, chiều 3 giờ gọi điện cho khách hàng, tối chạy bộ 45 phút"></textarea>`, 'plan-text', true)}
        <div class="plan-tools">
          <button class="text-btn sm" type="button" data-action="plan-example">Điền câu ví dụ</button>
          <span class="plan-count" id="plan-count"></span>
          ${ai ? `<button class="btn sm ai-btn" type="button" id="plan-ai" data-action="plan-ai" disabled>${ICON.sparkle} AI đề xuất</button>` : ''}
        </div>
        <div id="plan-out" class="plan-out" aria-live="polite"></div>
        <button class="btn block primary" type="button" id="plan-create" data-action="plan-create" disabled>Tạo việc</button>
        <p class="set-note">${ai
          ? 'Xem trước ngay bên trên là app tự xếp bằng quy tắc trên máy, không gửi gì. Khi bạn bấm “AI đề xuất” hoặc nói bằng micro, chữ trong ô cùng các việc và thói quen có giờ của ngày này được gửi tới Gemini (Google) bằng khoá của bạn. Việc AI tự thêm có nhãn “AI gợi ý thêm”; app vẫn soát lại trùng giờ và giờ đã qua. Tạo xong vẫn sửa từng việc như bình thường.'
          : 'Chạy ngay trên máy bằng quy tắc đọc câu tiếng Việt, không gửi chữ của bạn đi đâu. Thời lượng ghi “ước tính” là app tự đoán vì bạn không nói; giờ ghi “đoán” thì chạm vào để đổi sáng ↔ chiều. Muốn AI đề xuất theo ngữ cảnh: dán khoá Gemini trong Cài đặt › Trợ lý AI.'}</p>
      </div>`);
    planRefresh();
  }
  function planSetDay(d) {
    if (!plan || !RE_DATE.test(d || '')) return;
    plan.date = d;
    plan.dayManual = true;
    planRefresh();
  }
  function planCompute() {
    const t0 = todayStr();
    let parsed = C.parsePlan(plan.text, { nowMin: plan.date === t0 ? nowMin() : null });
    // Nói "ngày mai", "sáng mai"... mà chưa tự chọn ngày → chuyển sang ngày mai.
    if (parsed.date === 'tomorrow' && !plan.dayManual && plan.date === t0) {
      plan.date = addDays(t0, 1);
      parsed = C.parsePlan(plan.text, { nowMin: null });
    }
    const date = plan.date;
    ensureRange(date, date);
    const busy = tasksOn(date).filter((t) => t.start).map((t) => ({ s: toMin(t.start), e: Math.min(1440, toMin(t.start) + (t.duration || 30)), title: t.title }));
    // Có kết quả AI khớp chữ và ngày → dùng danh sách của AI (vẫn soát trùng giờ / giờ đã qua như bên dưới).
    const useAi = planAiFresh() && plan.ai.status === 'done';
    if (useAi) parsed = { items: plan.ai.items.map((it) => Object.assign({}, it, { notes: [] })), date: null };
    // Khoá nhận diện từng việc (tên + lần xuất hiện) để "bỏ" / "đổi sáng-chiều" vẫn giữ khi nói thêm chữ.
    const seen = {};
    parsed.items.forEach((it) => {
      const k = it.title.toLocaleLowerCase('vi');
      seen[k] = (seen[k] || 0) + 1;
      it.key = `${useAi ? 'ai:' : ''}${k}#${seen[k]}`;
    });
    const items = parsed.items
      .filter((it) => !plan.skip.has(it.key))
      .map((it) => {
        if (it.start != null && it.timeGuess && plan.flip.has(it.key)) return Object.assign({}, it, { start: (it.start + 720) % 1440 });
        return it;
      });
    plan.items = C.schedulePlan(items, {
      nowMin: date === t0 ? nowMin() : null,
      dayStart: toMin(state.settings.morning),
      dayEnd: toMin(state.settings.evening),
      busy,
    });
    plan.hidden = parsed.items.length - items.length;
  }
  function planRowHTML(it, i) {
    const time = it.start == null ? '<span class="pr-time none">—</span>'
      : it.timeGuess
        ? `<button class="pr-time guess" type="button" data-action="plan-flip" data-i="${i}" aria-label="${fromMin(it.start)}, giờ đoán — chạm để đổi sáng hay chiều">${fromMin(it.start)}<small>đoán ⇅</small></button>`
        : `<span class="pr-time">${fromMin(it.start)}</span>`;
    const tags = [
      `<span>${esc(fmtDur(it.duration))}${it.durGuess ? ' <i class="tag">ước tính</i>' : ''}</span>`,
      it.start == null ? '' : it.auto ? '<i class="tag auto">tự xếp</i>' : it.ai ? '<i class="tag ai">AI xếp giờ</i>' : '<i class="tag said">giờ bạn nói</i>',
      it.suggested ? '<i class="tag ai">AI gợi ý thêm</i>' : '',
      it.priority !== 3 ? `<i class="tag pri p${it.priority}">${esc(PRIO[it.priority])}</i>` : '',
    ].join('');
    return `<div class="plan-row${it.notes.length ? ' warn' : ''}${it.suggested ? ' sug' : ''}">
      ${time}
      <div class="pr-main"><div class="pr-title">${esc(it.title)}</div><div class="pr-meta">${tags}</div>
        ${it.reason ? `<div class="pr-why">${esc(it.reason)}</div>` : ''}
        ${it.notes.length ? `<div class="pr-note">${ICON.alert}<span>${esc(it.notes.join(' · '))}</span></div>` : ''}</div>
      <button class="icon-btn sm" type="button" data-action="plan-remove" data-i="${i}" aria-label="Bỏ “${esc(it.title)}”">${ICON.close}</button>
    </div>`;
  }
  function planRefresh() {
    clearTimeout(planTimer);
    if (!plan || !$('#plan-out')) return;
    planCompute();
    $('#plan-days').innerHTML = planDays().map(([d, l]) => `<button class="chip ${plan.date === d ? 'on' : ''}" type="button" data-action="plan-day" data-value="${d}" aria-pressed="${plan.date === d}">${esc(l)}</button>`).join('');
    const n = plan.items.length;
    const out = $('#plan-out');
    const job = planAiFresh() ? plan.ai : null;
    const rows = plan.items.map((it) => planRowHTML(it, plan.items.indexOf(it))).join('');
    let head = '';
    if (job && job.status === 'done') {
      head = `<div class="plan-ai-head">${ICON.sparkle}<div><b>Gemini đề xuất</b>${job.advice ? `<span>${esc(job.advice)}</span>` : ''}</div>
        <button class="text-btn sm wide" type="button" data-action="plan-ai-undo">Bỏ, dùng cách xếp trên máy</button></div>`;
    } else if (job && job.status === 'error') {
      head = `<div class="plan-ai-head err">${ICON.alert}<div><b>AI chưa lập được kế hoạch</b><span>${esc(job.err.msg)}</span></div>
        <button class="text-btn sm" type="button" data-action="plan-ai">Thử lại</button></div>
        <div class="plan-sub">Tạm xếp bằng quy tắc trên máy:</div>`;
    } else if (plan.ai && plan.ai.status === 'done' && !job && plan.text.trim()) {
      head = '<div class="plan-sub">Bạn đã sửa chữ hoặc đổi ngày — đang xem cách xếp trên máy. Bấm “AI đề xuất” để AI lập lại.</div>';
    }
    if (job && job.status === 'loading') {
      out.innerHTML = `<div class="plan-ai-head loading"><span class="spin" aria-hidden="true"></span><div><b>Gemini đang lập kế hoạch…</b><span>Thường mất vài giây.</span></div>
        <button class="text-btn sm" type="button" data-action="plan-ai-cancel">Huỷ</button></div>`;
    } else if (!plan.text.trim()) out.innerHTML = '<div class="plan-empty">Các việc app nhận ra sẽ hiện ở đây.</div>';
    else if (!n) {
      const empty = job && job.status === 'done'
        ? (plan.hidden ? 'Bạn đã bỏ hết các việc AI đề xuất.' : 'AI không đề xuất việc nào cho yêu cầu này.')
        : plan.hidden ? 'Bạn đã bỏ hết các việc.' : 'Chưa nhận ra việc nào. Thử nói rõ hơn, ví dụ: “9 giờ họp nhóm, sau đó viết báo cáo 2 tiếng”.';
      out.innerHTML = `${head}<div class="plan-empty">${empty}</div>`;
    } else out.innerHTML = head + rows;
    const unsched = plan.items.filter((it) => it.start == null).length;
    $('#plan-count').textContent = n && !(job && job.status === 'loading') ? `${n} việc${unsched ? ` · ${unsched} chưa có giờ` : ''}${plan.hidden ? ` · đã bỏ ${plan.hidden}` : ''}` : '';
    const aiBtn = $('#plan-ai');
    if (aiBtn) aiBtn.disabled = !plan.text.trim() || !!(job && job.status === 'loading');
    const btn = $('#plan-create');
    const loading = !!(job && job.status === 'loading');
    btn.disabled = !n || loading;
    const lab = planDays().find(([d]) => d === plan.date);
    btn.textContent = n && !loading ? `Tạo ${n} việc cho ${lab ? lab[1].toLocaleLowerCase('vi') : fmtShort(plan.date)}` : 'Tạo việc';
  }
  function planInput(v) {
    if (!plan) return;
    plan.text = v.slice(0, 4000);
    clearTimeout(planTimer);
    planTimer = setTimeout(planRefresh, 180);
  }
  function planRemove(i) {
    const it = plan && plan.items[i];
    if (!it) return;
    plan.skip.add(it.key);
    planRefresh();
  }
  function planFlip(i) {
    const it = plan && plan.items[i];
    if (!it || !it.timeGuess) return;
    if (plan.flip.has(it.key)) plan.flip.delete(it.key); else plan.flip.add(it.key);
    planRefresh();
  }
  function planExample() {
    const ta = $('#plan-text');
    if (!ta) return;
    ta.value = PLAN_EXAMPLE;
    plan.text = PLAN_EXAMPLE;
    planRefresh();
  }
  // 1.8.0: nhờ Gemini lập kế hoạch theo ngữ cảnh.
  async function planAi() {
    if (!plan || !$('#plan-out')) return;
    if (!AI.configured()) {
      toast('Chưa bật Trợ lý AI. Dán khoá Gemini trong Cài đặt › Trợ lý AI.', 'Cài đặt', () => openSettings('ai'), 9000);
      return;
    }
    clearTimeout(planTimer);
    const ta = $('#plan-text');
    if (ta) plan.text = ta.value.slice(0, 4000);
    if (!plan.text.trim()) { toast('Nói hoặc gõ việc muốn làm trước đã.'); return; }
    planAbort();
    planCompute(); // nói "mai…" thì tự chuyển sang ngày mai trước khi hỏi AI
    const date = plan.date, text = plan.text, t0 = todayStr();
    const job = { status: 'loading', text, date, items: [], advice: '', err: null, ctrl: new AbortController() };
    plan.ai = job;
    planRefresh();
    const ctx = C.aiPlanContext({
      date, isToday: date === t0, nowMin: nowMin(),
      dayStart: state.settings.morning, dayEnd: state.settings.evening,
      tasks: sortDay(tasksOn(date)), habits: state.habits, text,
    });
    try {
      const r = await AI.plan(ctx, job.ctrl.signal);
      if (!plan || plan.ai !== job) return;
      Object.assign(job, { status: 'done', items: r.items, advice: r.advice, ctrl: null });
    } catch (e) {
      if (!plan || plan.ai !== job) return;
      const err = e.ai || { kind: 'bad', msg: String((e && e.message) || e) };
      if (err.kind === 'cancel') plan.ai = null;
      else Object.assign(job, { status: 'error', err, ctrl: null });
    }
    planRefresh();
  }
  function planAfterVoice() {
    if (plan && AI.configured() && $('#plan-out') && plan.text.trim()) planAi();
  }
  function planCreate() {
    if (!plan) return;
    planCompute();
    const items = plan.items;
    if (!items.length) return;
    const date = plan.date;
    const now = Date.now();
    const ids = [];
    items.forEach((it, k) => {
      const start = it.start != null ? fromMin(it.start) : null;
      const id = uid();
      ids.push(id);
      state.tasks.push({
        id, title: it.title.slice(0, 200), date, start,
        duration: Math.max(5, Math.min(720, Math.round(it.duration) || 30)),
        remind: start ? state.settings.remindDefault : null,
        priority: [1, 2, 3, 4].includes(it.priority) ? it.priority : 3,
        note: '', done: false, doneAt: null, createdAt: now + k, repeatId: null, origDate: null, focusMin: 0, shortcutAt: null,
      });
    });
    commit();
    const lab = relLabel(date) || fmtShort(date);
    plan = null;
    closeSheet(true);
    ui.tab = 'today';
    ui.date = date;
    render();
    window.scrollTo(0, 0);
    toast(`Đã tạo ${ids.length} việc cho ${lab.toLocaleLowerCase('vi')}`, 'Hoàn tác', () => {
      const set = new Set(ids);
      state.tasks = state.tasks.filter((t) => !set.has(t.id));
      commit();
      render();
      toast('Đã bỏ các việc vừa tạo');
    }, 7000);
  }

  /* ================= Điều hướng ================= */
  function setTab(tab) {
    if (ui.tab === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    ui.tab = tab;
    render();
    window.scrollTo(0, 0);
  }

  function onFab() {
    if (ui.tab === 'habits') { openHabitSheet(null); return; }
    let date = ui.date;
    if (ui.tab === 'week') {
      const t0 = todayStr();
      date = t0 >= ui.weekOf && t0 <= addDays(ui.weekOf, 6) ? t0 : ui.weekOf;
    }
    openTaskSheet(null, { date });
  }

  /* ================= Sự kiện ================= */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    const id = el.dataset.id;
    switch (a) {
      case 'tab': setTab(el.dataset.tab); break;
      case 'day-prev': ui.date = addDays(ui.date, -1); render(); break;
      case 'day-next': ui.date = addDays(ui.date, 1); render(); break;
      case 'day-today': ui.date = todayStr(); render(); break;
      case 'week-prev': ui.weekOf = addDays(ui.weekOf, -7); render(); break;
      case 'week-next': ui.weekOf = addDays(ui.weekOf, 7); render(); break;
      case 'week-today': ui.weekOf = weekStart(todayStr()); render(); break;
      case 'review-prev': ui.reviewDate = addDays(ui.reviewDate, -1); render(); break;
      case 'review-next': ui.reviewDate = addDays(ui.reviewDate, 1); render(); break;
      case 'review-today': ui.reviewDate = todayStr(); render(); break;
      case 'goto-day': ui.date = el.dataset.date; ui.tab = 'today'; render(); window.scrollTo(0, 0); break;
      case 'goto-review': ui.reviewDate = el.dataset.date || todayStr(); ui.tab = 'review'; render(); window.scrollTo(0, 0); break;
      case 'fab': onFab(); break;
      case 'add-on': openTaskSheet(null, { date: el.dataset.date }); break;
      case 'add-at': openTaskSheet(null, { date: ui.date, start: el.dataset.start }); break;
      case 'toggle-task': toggleTask(id); break;
      case 'edit-task': { const t = findTask(id); if (t) openTaskSheet(t); break; }
      case 'close-sheet': {
        // Nút Huỷ của bảng ghi buổi tập mở từ trang tháng: quay lại trang đó. Chạm ra ngoài thì đóng hẳn.
        const back = draft && draft.back && !el.classList.contains('sheet-backdrop') ? draft.back : null;
        draft = null;
        if (back) sheetBack(back); else closeSheet();
        break;
      }
      case 'save-task': saveTask(); break;
      case 'set-start':
        if (!draft) break;
        draft.start = nextSlot(draft.date);
        if (draft.remind == null) draft.remind = state.settings.remindDefault;
        updateTimedFields();
        break;
      case 'clear-start': if (draft) { draft.start = null; updateTimedFields(); } break;
      case 'chip': {
        const group = el.dataset.group;
        const val = parseChip(el.dataset.value);
        $$(`.chip[data-group="${group}"]`).forEach((c) => c.classList.toggle('on', c === el));
        if (group === 'priority' && draft) draft.priority = val;
        else if (group === 'duration' && draft) { draft.duration = val; updateRemindNote(); }
        else if (group === 'remind' && draft) { draft.remind = val; updateRemindNote(); }
        else if (group === 'remind-default') { state.settings.remindDefault = val; commit(); }
        else if (group === 'focus-work') { state.settings.focusWork = val; commit(); }
        else if (group === 'focus-break') { state.settings.focusBreak = val; commit(); }
        else if (group === 'focus-goal') { state.settings.focusGoal = val; commit(); if (ui.tab === 'today') render(); }
        else if (group === 'desk-night') { state.settings.deskNight = el.dataset.value === 'soft' ? 'soft' : 'dim'; commit(); if (deskOpen) renderDesk(); }
        else if (group === 'weekly-goal') { state.settings.weeklyGoal = val; commit(); }
        else if (group === 'ai-model') {
          if (C.AI_MODELS.includes(el.dataset.value)) { state.settings.aiModel = el.dataset.value; commit(); }
        }
        else if (group === 'trend-metric') {
          ui.trend = TREND[el.dataset.value] ? el.dataset.value : 'who';
          const box = $('#mv-trend');
          if (box) box.innerHTML = trendBodyHTML();
        }
        else if (draft && draft.kind === 'workout') {
          if (group === 'w-habit') draft.habitId = el.dataset.value === 'none' ? null : el.dataset.value;
          else if (group === 'w-type') {
            draft.type = C.WORKOUT_TYPES.includes(el.dataset.value) ? el.dataset.value : 'other';
            const row = $('#w-km-row');
            if (row) row.hidden = draft.type === 'strength';
          } else if (group === 'w-rpe') {
            if (draft.rpe === val) { draft.rpe = null; el.classList.remove('on'); } else draft.rpe = val;
          }
          updateWorkoutPreview();
        }
        break;
      }
      case 'repeat-preset': setRepeatPreset(el.dataset.value); break;
      case 'repeat-day': toggleRepeatDay(Number(el.dataset.value)); break;
      case 'task-shift': if (draft) shiftTask(draft.id); break;
      case 'task-ics': if (draft) exportTaskICS(draft.id); break;
      case 'task-delete': if (draft) deleteTask(draft.id); break;
      case 'task-shortcut': if (draft) sendTaskToShortcuts(draft.id); break;
      case 'focus-task':
        if (draft && draft.id) {
          const tid = draft.id;
          draft = null;
          closeSheet(true);
          ui.tab = 'today';
          ui.date = todayStr();
          startFocus(tid, 'work');
          window.scrollTo(0, 0);
        }
        break;
      case 'move-overdue': moveOverdue(); break;
      case 'move-undone': moveUndone(el.dataset.date); break;
      case 'habit-toggle': toggleHabit(id, el.dataset.date); break;
      case 'habit-edit': { const hb = findHabit(id); if (hb) openHabitSheet(hb); break; }
      case 'habit-new': openHabitSheet(null); break;
      case 'workout-open': openWorkoutSheet(id, el.dataset.date); break;
      case 'workout-new': openWorkoutSheet(null, todayStr()); break;
      case 'workout-edit': openWorkoutSheet(null, null, id, el.dataset.back); break;
      case 'workout-new-on': openWorkoutSheet(null, el.dataset.date, null, el.dataset.back); break;
      case 'workout-history': openWorkoutHistory(); break;
      case 'month-open': if (el.dataset.value === 'now') ui.month = null; openMonthView(); break; // mở từ thẻ tuần: luôn về tháng này
      case 'month-prev': ui.month = C.addMonths(ui.month || C.monthStart(todayStr()), -1); openMonthView(); break;
      case 'month-next': ui.month = C.addMonths(ui.month || C.monthStart(todayStr()), 1); openMonthView(); break;
      case 'month-today': ui.month = C.monthStart(todayStr()); openMonthView(); break;
      case 'month-day': openMonthDay(el.dataset.date); break;
      case 'save-workout': saveWorkout(); break;
      case 'workout-delete': deleteWorkout(); break;
      case 'workout-markonly': workoutMark(true); break;
      case 'workout-unmark': workoutMark(false); break;
      case 'demo-enter': enterDemo(); break;
      case 'demo-exit': exitDemo(); break;
      case 'voice': Voice.start(document.getElementById(el.dataset.target), el); break;
      case 'voice-hint-close': if (Voice.active()) Voice.stop('cancel'); Voice.hideHint(); break;
      case 'open-planner': openPlanner(); break;
      case 'plan-day': planSetDay(el.dataset.value); break;
      case 'plan-remove': planRemove(Number(el.dataset.i)); break;
      case 'plan-flip': planFlip(Number(el.dataset.i)); break;
      case 'plan-example': planExample(); break;
      case 'plan-create': planCreate(); break;
      case 'plan-ai': planAi(); break;
      case 'plan-ai-cancel': planAbort(); break;
      case 'plan-ai-undo': if (plan) { planAbort(); plan.ai = null; planRefresh(); } break;
      case 'ai-key-save': aiKeySave(); break;
      case 'ai-key-test': aiKeyTest(); break;
      case 'ai-key-clear': aiKeyClear(); break;
      case 'habit-suggest':
        state.habits.push({ id: uid(), name: el.dataset.name, icon: el.dataset.icon, time: RE_TIME.test(el.dataset.time || '') ? el.dataset.time : null, kind: el.dataset.kind === 'exercise' ? 'exercise' : '', createdAt: Date.now() });
        commit();
        render();
        toast('Đã thêm thói quen');
        break;
      case 'habit-icon':
        if (draft) draft.icon = el.dataset.icon;
        $$('.emoji').forEach((b) => b.classList.toggle('on', b === el));
        break;
      case 'save-habit': saveHabit(); break;
      case 'habit-delete': if (draft) deleteHabit(draft.id); break;
      case 'mood': setMood(Number(el.dataset.mood)); break;
      case 'open-settings': openSettings(); break;
      case 'routine-ics': exportRoutineICS(); break;
      case 'backup-export': exportBackup(); break;
      case 'backup-import': if (!blockedInDemo()) $('#import-file').click(); break;
      case 'wipe': wipeAll(); break;
      case 'shortcut-guide': openShortcutGuide(); break;
      case 'shortcut-test': testShortcut(); break;
      case 'choice': resolveConfirm(choiceOptions[Number(el.dataset.i)].value); break;
      case 'confirm-cancel': resolveConfirm(null); break;
      case 'dismiss-install': localStorage.setItem('homnay-hide-install', '1'); render(); break;
      case 'dismiss-overdue': localStorage.setItem('homnay-hide-overdue', todayStr()); render(); break;
      case 'open-desk': draft = null; openDesk(false); break;
      case 'close-desk': closeDesk(); break;
      case 'desk-focus': startFocus(id || null, 'work'); break;
      case 'desk-done':
      case 'hero-done': {
        const t = findTask(id);
        if (t && !t.done) { t.done = true; t.doneAt = Date.now(); commit(); playTick(); }
        if (deskOpen) renderDesk();
        if (canRerender()) render();
        break;
      }
      case 'hero-shift': shiftTask(id); break;
      case 'today-view':
        state.settings.todayView = el.dataset.view === 'time' ? 'time' : 'priority';
        commit();
        render();
        break;
      case 'quick-prio': {
        ui.quickPrio = ui.quickPrio >= 4 ? 1 : ui.quickPrio + 1;
        el.className = `qprio p${ui.quickPrio}`;
        el.textContent = PRIO[ui.quickPrio];
        el.setAttribute('aria-label', `Mức ưu tiên của việc thêm nhanh: ${PRIO[ui.quickPrio]}`);
        break;
      }
      case 'toggle-done': ui.showDone = !ui.showDone; render(); break;
      case 'habit-clear-time': {
        if (draft) draft.time = null;
        const inp = $('#f-htime');
        if (inp) inp.value = '';
        break;
      }
      case 'habit-ics': if (draft && draft.id) exportHabitICS(draft.id); break;
      case 'habit-add-mine': addMyHabits(); break;
      case 'banner-habit-done': {
        const hb = bannerItem && bannerItem.kind === 'habit' && findHabit(bannerItem.id);
        nextBanner();
        if (hb && hb.kind === 'exercise') openWorkoutSheet(hb.id, todayStr());
        else if (hb && !habitDone(hb.id, todayStr())) toggleHabit(hb.id, todayStr());
        break;
      }
      case 'focus-pause': pauseFocus(); break;
      case 'focus-resume': resumeFocus(); break;
      case 'focus-stop': stopFocus(); break;
      case 'focus-break': { const b = bannerItem; nextBanner(); startFocus(b && b.taskId, 'break'); break; }
      case 'focus-again': { const b = bannerItem; nextBanner(); startFocus(b && b.taskId, 'work'); break; }
      case 'banner-done': {
        const t = bannerItem && bannerItem.kind === 'task' && findTask(bannerItem.id);
        if (t && !t.done) { t.done = true; t.doneAt = Date.now(); commit(); playTick(); }
        nextBanner();
        if (deskOpen) renderDesk();
        if (!sheetOpen()) render();
        break;
      }
      case 'banner-focus': {
        const t = bannerItem && bannerItem.kind === 'task' && findTask(bannerItem.id);
        nextBanner();
        if (t && !t.done) startFocus(t.id, 'work');
        break;
      }
      case 'banner-extend': {
        // Hết giờ mà chưa xong: kéo dài khung giờ thêm 15 phút (chuông hết giờ sẽ kêu lại ở mốc mới).
        const t = bannerItem && bannerItem.kind === 'task' && findTask(bannerItem.id);
        if (t && !t.done && t.start) {
          t.duration = Math.min(720, (t.duration || 30) + 15);
          commit();
          playTick();
          toast(`Đã thêm 15 phút · hết giờ lúc ${fromMin(taskEnd(t))}`);
        }
        nextBanner();
        if (deskOpen) renderDesk();
        if (!sheetOpen()) render();
        checkReminders();
        break;
      }
      case 'banner-snooze':
        if (bannerItem && bannerItem.kind === 'task') snoozed.set(bannerItem.id, Date.now() + 5 * 60000);
        if (bannerItem && bannerItem.kind === 'habit') snoozed.set(`h:${bannerItem.id}`, Date.now() + 5 * 60000);
        nextBanner();
        break;
      case 'banner-close': nextBanner(); break;
      default: break;
    }
  });

  function onField(e) {
    const t = e.target;
    if (t.dataset.wfield && draft && draft.kind === 'workout') {
      draft[t.dataset.wfield] = t.value;
      updateWorkoutPreview();
      return;
    }
    if (t.dataset.num) {
      const k = t.dataset.num;
      if (k === 'weightKg') {
        const v = readNum(t.value);
        state.settings.weightKg = v >= 20 && v <= 300 ? Math.round(v) : 0;
        commit();
      }
      return;
    }
    if (t.dataset.field && draft) {
      const f = t.dataset.field;
      if (t.type === 'checkbox') draft[f] = t.checked;
      else if (f === 'start') {
        draft.start = RE_TIME.test(t.value) ? t.value : null;
        if (draft.start && draft.remind == null) draft.remind = state.settings.remindDefault;
        if (!draft.start) updateTimedFields();
        else { $('#timed-fields').classList.remove('is-disabled'); updateRemindNote(); }
      } else {
        draft[f] = t.value;
        if (f === 'date' && draft.repeatMode === 'weekly' && RE_DATE.test(t.value)) { draft.days = [dow(t.value)]; updateRepeatUI(); }
      }
      return;
    }
    if (t.dataset.input === 'plan-text') { planInput(t.value); return; }
    if (t.dataset.input === 'review-note') {
      reviewOf(ui.reviewDate).note = t.value.slice(0, 5000);
      commit();
      return;
    }
    if (t.dataset.setting) {
      const k = t.dataset.setting;
      if (t.type === 'checkbox') state.settings[k] = t.checked;
      else if (t.type === 'text') state.settings[k] = t.value.trim().slice(0, 60) || 'Hôm Nay Nhắc';
      else if (RE_TIME.test(t.value)) state.settings[k] = t.value;
      commit();
      if (k === 'wakeLock') applyWakeLock().then(updateWakeStatus);
      if (k === 'calm') applyCalm();
      if (k === 'autoHideNav') showNav();
      if (k === 'aiOn') setAiStatus(aiKeyStatus());
      if (deskOpen && (k === 'deskDim' || k === 'dimFrom' || k === 'dimTo')) renderDesk();
    }
  }
  document.addEventListener('input', onField);
  document.addEventListener('change', (e) => {
    onField(e);
    if (e.target.id === 'f-start' && draft) updateTimedFields();
  });

  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.dataset.form !== 'quick-add') return;
    const input = $('#quick-input');
    const title = input.value.trim().slice(0, 200);
    if (!title) return;
    state.tasks.push({ id: uid(), title, date: ui.date, start: null, duration: 30, remind: null, priority: ui.quickPrio, note: '', done: false, doneAt: null, createdAt: Date.now(), repeatId: null, origDate: null, focusMin: 0, shortcutAt: null });
    input.value = ''; // xoá trước khi vẽ lại (render giữ chữ đang dở trong ô này)
    commit();
    render();
    const again = $('#quick-input');
    if (again) again.focus();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (sheetOpen()) { draft = null; closeSheet(); return; }
      if (deskOpen) { closeDesk(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      if (e.target.id === 'f-title') { e.preventDefault(); saveTask(); }
      else if (e.target.id === 'f-habit') { e.preventDefault(); saveHabit(); }
      else if (e.target.id === 'ai-key') { e.preventDefault(); aiKeySave(); }
      else if (e.target.dataset && e.target.dataset.wfield) { e.preventDefault(); saveWorkout(); }
    }
  });

  $('#import-file').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) importBackup(f);
  });

  ['touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, unlockAudio, { passive: true }));
  document.addEventListener('touchstart', () => {}, { passive: true }); // bật hiệu ứng :active trên iOS
  // Chạm bong bóng hướng dẫn giọng nói không làm ô chữ mất con trỏ (bàn phím không bị đóng).
  ['pointerdown', 'mousedown'].forEach((ev) => $('#voice-hint').addEventListener(ev, (e) => e.preventDefault()));

  // Giữ bảng trượt nằm trên bàn phím iOS.
  function updateViewportVars() {
    const vv = window.visualViewport;
    if (!vv) return;
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    const st = document.documentElement.style;
    st.setProperty('--kb', `${Math.round(kb)}px`);
    st.setProperty('--vvh', `${Math.round(vv.height)}px`);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateViewportVars);
    window.visualViewport.addEventListener('scroll', updateViewportVars);
    updateViewportVars();
  }

  function canRerender() {
    const ae = document.activeElement;
    return !sheetOpen() && !Voice.active() && !(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA'));
  }

  let lastMinute = -1;
  setInterval(() => {
    checkReminders();
    const m = nowMin();
    if (m !== lastMinute) {
      lastMinute = m;
      if (canRerender()) render();
      if (bannerItem) showBanner(true); // số phút trên thông báo đang hiện luôn đúng giờ
    }
  }, 15000);

  /* ================= Cập nhật app (service worker) ================= */
  let swReg = null;
  let lastSwCheck = 0;
  function registerSW() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      swReg = reg;
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', () => {
          if (w.state === 'activated' && hadController) toast('Đã có phiên bản mới', 'Tải lại', () => location.reload(), 0);
        });
      });
    }).catch(() => { /* chạy tiếp không cần chế độ ngoại tuyến */ });
  }
  function checkForUpdate() {
    if (swReg && Date.now() - lastSwCheck > 3600e3) {
      lastSwCheck = Date.now();
      swReg.update().catch(() => {});
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { Voice.stop('hidden'); flush(); return; }
    showNav(); // mở lại app: hiện thanh tab một lúc rồi mới ẩn
    syncToday();
    checkReminders();
    if (bannerItem) showBanner(true);
    checkFocusEnd();
    if (deskOpen) renderDesk();
    if (canRerender()) render();
    applyWakeLock();
    checkForUpdate();
  });
  window.addEventListener('pagehide', () => { flush(); });

  async function requestPersist() {
    try {
      if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
        await navigator.storage.persist();
      }
    } catch (e) { /* bỏ qua */ }
  }

  /* ================= Xem thử với dữ liệu mẫu ================= */
  // Dữ liệu mẫu 14 ngày, tính theo ngày giờ hiện tại để khung "Bây giờ" luôn có việc đang làm / quá giờ / sắp tới.
  function buildDemoState() {
    const s = C.defaultState();
    const t0 = todayStr(), now = Date.now();
    const base = Math.min(1260, Math.max(240, Math.floor(nowMin() / 5) * 5)); // giữ các khung giờ mẫu trong ngày
    const at = (date, min) => msAt(date, min);
    let seq = 0;
    const id = () => `demo${(++seq).toString(36)}x${Math.random().toString(36).slice(2, 7)}`;
    Object.assign(s.settings, { focusGoal: 120, weightKg: 65, weeklyGoal: 150, lastBackup: now, sound: false });

    const H = (icon, name, time, kind) => ({ id: id(), name, icon, time, kind, createdAt: now - 100 * 864e5 + seq });
    const hRun = H('🏃', 'Tập thể dục buổi sáng', '06:00', 'exercise');
    const hPm = H('💪', 'Tập thể dục buổi chiều', '16:00', 'exercise');
    const hRead = H('📖', 'Đọc sách', null, '');
    const hAI = H('🤖', 'Học tập & làm việc về AI', null, '');
    const hNews = H('📰', 'Đọc bản tin AI & Tài chính', null, '');
    s.habits = [hRun, hPm, hRead, hAI, hNews];

    // Buổi tập 14 ngày gần nhất: [số ngày trước, thói quen, loại, phút, km, gắng sức, ghi chú]
    const W = [
      [13, hRun, 'run', 32, 5.0, 5, 'Chạy nhẹ quanh hồ'], [13, hPm, 'strength', 40, null, 6, 'Hít đất, squat, plank'],
      [12, hPm, 'ride', 55, 21.5, 5, ''], [11, hRun, 'run', 30, 4.8, 5, ''],
      [10, hPm, 'ride', 70, 28.0, 6, 'Đạp đường ven sông'], [9, hRun, 'run', 45, 7.5, 7, 'Chạy tempo'],
      [8, hPm, 'strength', 35, null, 6, ''], [7, hRun, 'run', 62, 10.2, 7, 'Chạy dài cuối tuần'],
      [6, hRun, 'run', 31, 5.1, 5, ''], [6, hPm, 'ride', 50, 20.0, 5, ''],
      [5, hPm, 'strength', 40, null, 7, ''], [4, hRun, 'run', 40, 6.8, 6, ''],
      [3, hPm, 'ride', 95, 41.0, 7, 'Đạp dài, có dốc'], [2, hRun, 'run', 28, 5.0, 8, 'Chạy biến tốc 6×400 m'],
      [2, hPm, 'ride', 40, 9.0, 5, 'Đạp xe dạo cùng gia đình'],
      [1, hPm, 'strength', 45, null, 7, 'Tạ đơn + core'], [1, hRun, 'run', 35, 6.0, 6, ''],
      [0, hRun, 'run', 28, 5.2, 7, 'Chạy nhanh hơn mọi khi'],
    ];
    // 11 khối 7 ngày trước đó (ngày 14 → 90 trước hôm nay) cho trang "Theo tháng": khối lượng tăng dần về gần đây,
    // có một tuần ốm (2 buổi) và hai tuần bận để biểu đồ 12 tuần có lên có xuống, có tuần không đạt mục tiêu.
    // Mọi buổi cũ đều chậm hơn và ngắn hơn các buổi 14 ngày gần nhất để huy hiệu kỷ lục ở trên vẫn đúng.
    const OLD = [[0.95, 6], [0.9, 5], [0.9, 6], [0.85, 5], [0.6, 1], [0.85, 5], [0.8, 4], [0.8, 5], [0.7, 2], [0.75, 4], [0.7, 3]];
    const PLAN = [ // [ngày trong khối, thói quen, loại, phút, gắng sức, ghi chú] — lấy n buổi đầu của danh sách
      [1, hRun, 'run', 55, 6, 'Chạy dài'], [5, hPm, 'ride', 60, 5, ''], [3, hRun, 'run', 40, 7, 'Chạy tempo'],
      [4, hPm, 'strength', 35, 6, ''], [6, hRun, 'run', 30, 5, ''], [2, hPm, 'strength', 30, 6, ''],
    ];
    OLD.forEach(([scale, n], k) => {
      const pace = 6.1 + k * 0.06; // phút/km: càng xa càng chậm
      const speed = 22 - k * 0.3; // km/h
      PLAN.slice(0, n).forEach(([d, hb, type, min0, rpe, note]) => {
        const minutes = Math.round(min0 * scale);
        const km = type === 'run' ? Math.round((minutes / pace) * 10) / 10 : type === 'ride' ? Math.round((minutes / 60) * speed * 10) / 10 : null;
        W.push([14 + 7 * k + d, hb, type, minutes, km, rpe, note]);
      });
    });
    W.sort((a, b) => b[0] - a[0]);
    W.forEach(([ago, hb, type, minutes, km, rpe, note], i) => {
      const date = addDays(t0, -ago);
      s.workouts.push({ id: id(), date, habitId: hb.id, type, minutes, km, rpe, note, createdAt: at(date, hb === hRun ? 380 : 990) + i });
    });
    // Đánh dấu thói quen: có buổi tập thì đã tập; đọc sách/AI/bản tin thì có vài ngày bỏ lỡ cho chuỗi ngày trông thật.
    const miss = { [hRead.id]: [9, 4], [hAI.id]: [11, 6, 2], [hNews.id]: [12] };
    for (let ago = 90; ago >= 0; ago--) {
      const date = addDays(t0, -ago);
      const arr = [];
      for (const hb of [hRun, hPm]) if (s.workouts.some((w) => w.date === date && w.habitId === hb.id)) arr.push(hb.id);
      if (ago >= 14) [hRead, hAI, hNews].forEach((hb, j) => { if ((ago + 2 * j) % 5) arr.push(hb.id); });
      else if (ago > 0) for (const hb of [hRead, hAI, hNews]) if (!(miss[hb.id] || []).includes(ago)) arr.push(hb.id);
      if (ago === 0) arr.push(hNews.id);
      if (arr.length) s.habitLog[date] = arr;
    }

    // Việc hôm nay: đang làm, quá giờ, sắp tới, đã xong đúng giờ / trễ, không có giờ.
    const T = (o) => Object.assign({ id: id(), date: t0, start: null, duration: 30, remind: null, priority: 3, note: '', done: false, doneAt: null, createdAt: now - 864e5 + seq, repeatId: null, origDate: null, focusMin: 0, shortcutAt: null }, o);
    const curStart = base - 20, overStart = base - 105, nextStart = base + 45;
    s.tasks.push(
      T({ title: 'Viết báo cáo tuần cho sếp', start: fromMin(curStart), duration: 60, priority: 1, remind: 5, note: 'Số liệu lấy từ bảng tính tuần này', focusMin: 25 }),
      T({ title: 'Gọi lại cho khách hàng A', start: fromMin(overStart), duration: 30, priority: 2, remind: 10 }),
      T({ title: 'Họp nhóm dự án AI', start: fromMin(nextStart), duration: 45, priority: 2, remind: 10 }),
      T({ title: 'Đọc 20 trang sách', start: fromMin(base + 150 > 1380 ? 1380 : base + 150), duration: 30, priority: 3 }),
      T({ title: 'Trả lời email buổi sáng', start: fromMin(base - 200), duration: 30, priority: 3, done: true, doneAt: at(t0, base - 185) }),
      T({ title: 'Nộp hoá đơn điện', start: fromMin(base - 160), duration: 15, priority: 2, done: true, doneAt: at(t0, base - 130) }),
      T({ title: 'Mua quà sinh nhật mẹ', priority: 1 }),
      T({ title: 'Xem lại danh mục đầu tư', priority: 3 }),
      T({ title: 'Dọn dẹp ảnh trong máy', priority: 4 }),
    );
    // Một chuỗi việc lặp lại mỗi ngày (app tự tạo việc cho từng ngày).
    s.repeats.push({ id: id(), title: 'Lên kế hoạch ngày mai', start: '21:00', duration: 15, remind: 5, priority: 3, note: '', days: [0, 1, 2, 3, 4, 5, 6], startDate: addDays(t0, -13), endDate: null, skips: [], createdAt: now - 14 * 864e5 });
    // Việc các ngày trước (để biểu đồ tổng kết có số liệu) và vài việc tuần sau.
    const past = [[1, 5, 4], [2, 6, 6], [3, 4, 2], [4, 5, 5], [5, 3, 3], [6, 6, 5]];
    for (const [ago, n, d] of past) {
      const date = addDays(t0, -ago);
      for (let i = 0; i < n; i++) {
        const st = 480 + i * 75;
        s.tasks.push(T({ date, title: ['Làm báo cáo', 'Họp khách hàng', 'Học khoá AI', 'Đọc tài liệu', 'Gửi email', 'Lên kế hoạch'][i % 6], start: fromMin(st), duration: 45, priority: 1 + (i % 4), done: i < d, doneAt: i < d ? at(date, st + (i % 3 === 2 ? 60 : 30)) : null }));
      }
    }
    s.tasks.push(T({ date: addDays(t0, 1), title: 'Khám sức khoẻ định kỳ', start: '08:00', duration: 90, priority: 2 }));
    s.tasks.push(T({ date: addDays(t0, 2), title: 'Đi đạp xe nhóm 50 km', start: '05:30', duration: 150, priority: 3 }));

    // Phiên tập trung: hôm nay 2 phiên xong + 1 bỏ dở; các ngày trước 2–5 phiên.
    const F = (date, startMin, minutes, status, pauses, title) => {
      const start = at(date, startMin);
      s.focusSessions.push({ date, start, end: start + minutes * 60000, planned: 25, minutes, status, pauses, title, taskId: null });
      s.focusLog[date] = (s.focusLog[date] || 0) + minutes;
    };
    for (let ago = 6; ago >= 1; ago--) {
      const date = addDays(t0, -ago);
      const n = [3, 5, 2, 4, 4, 3][ago - 1];
      for (let i = 0; i < n; i++) F(date, 540 + i * 35, i === 1 && ago % 3 === 0 ? 14 : 25, i === 1 && ago % 3 === 0 ? 'quit' : 'done', i % 2, 'Làm báo cáo');
    }
    F(t0, Math.max(0, base - 150), 25, 'done', 0, 'Trả lời email buổi sáng');
    F(t0, Math.max(0, base - 110), 12, 'quit', 2, 'Gọi lại cho khách hàng A');
    F(t0, Math.max(0, base - 45), 25, 'done', 1, 'Viết báo cáo tuần cho sếp');

    // Tổng kết các ngày trước.
    const R = [[1, 4, 'Xong báo cáo sớm. Mai cần gọi khách hàng A trước 10 giờ.'], [2, 5, 'Chạy 5 km pace tốt nhất từ trước tới nay.'], [3, 3, 'Đạp xe dài nên hơi mệt, làm việc chậm.'], [4, 4, ''], [5, 2, 'Ngủ muộn, bỏ lỡ học AI.']];
    for (const [ago, mood, note] of R) s.reviews[addDays(t0, -ago)] = { mood, note };
    return s;
  }

  async function enterDemo() {
    if (demo) return;
    await flush(); // lưu dữ liệu thật trước khi chuyển
    clearTimeout(saveTimer);
    saveTimer = null;
    demo = true;
    if (deskOpen) closeDesk();
    bannerQueue.length = 0;
    if (bannerItem) nextBanner();
    snoozed.clear();
    const real = state.settings;
    state = C.sanitizeState(buildDemoState());
    // Trợ lý AI vẫn dùng khoá thật khi xem thử: giữ đúng lựa chọn bật/tắt AI, mô hình và bộ đếm lượt gọi của bạn.
    state.settings.aiOn = real.aiOn;
    state.settings.aiModel = real.aiModel;
    state.settings.aiUsage = real.aiUsage ? Object.assign({}, real.aiUsage) : null;
    demoAiUsage.length = 0;
    ui.tab = 'today';
    ui.date = todayStr();
    ui.weekOf = weekStart(ui.date);
    ui.reviewDate = ui.date;
    draft = null;
    closeSheet(true);
    render();
    window.scrollTo(0, 0);
    toast('Đang xem dữ liệu mẫu — mọi thay đổi không được lưu');
  }
  async function exitDemo() {
    if (!demo) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    let raw = null;
    try { raw = await Store.get(); } catch (e) { raw = null; }
    state = C.sanitizeState(raw);
    demo = false; // đổi lại sau khi đã nạp dữ liệu thật, để không lỡ ghi dữ liệu mẫu xuống máy
    if (demoAiUsage.length) {
      demoAiUsage.forEach(([m, u]) => { state.settings.aiUsage = C.aiAddUsage(state.settings.aiUsage, m, u); });
      demoAiUsage.length = 0;
      commit();
    }
    if (deskOpen) closeDesk();
    bannerQueue.length = 0;
    if (bannerItem) nextBanner();
    snoozed.clear();
    draft = null;
    closeSheet(true);
    ui.date = todayStr();
    ui.reviewDate = ui.date;
    ui.weekOf = weekStart(ui.date);
    checkFocusEnd();
    render();
    window.scrollTo(0, 0);
    toast('Đã trở về dữ liệu của bạn');
  }

  /* ================= Khởi động ================= */
  async function init() {
    renderTabbar();
    let raw = null;
    try { raw = await Store.get(); } catch (e) { raw = null; }
    state = C.sanitizeState(raw);
    loaded = true;
    await AI.load();
    if (!raw) {
      // Lần mở đầu tiên: tạo sẵn bộ thói quen của bạn.
      MY_HABITS.forEach(([icon, name, time, kind], i) => state.habits.push({ id: uid(), name, icon, time, kind, createdAt: Date.now() + i }));
      await flush();
    }
    render();
    showNav();
    checkReminders();
    checkFocusEnd();
    ensureTicker();
    updateFocusPill();
    onOrientation();
    requestPersist();
    applyWakeLock();
    registerSW();
  }
  init().catch((e) => {
    loaded = false; // không ghi gì nữa khi khởi động hỏng
    halted = true;
    showRecovery('init', String((e && e.message) || e));
    registerSW();
  });
})();
