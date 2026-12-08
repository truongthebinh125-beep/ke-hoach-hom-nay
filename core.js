/*
 * Hôm Nay — phần lõi: ngày giờ, việc lặp lại, file Lịch, Phím tắt, kiểm tra dữ liệu.
 * Không đụng tới giao diện nên dùng chung được cho app và bộ kiểm thử (tests/).
 */
(function (root) {
  'use strict';

  // Phải giống APP_VERSION trong app.js và VERSION trong sw.js (xem sw.js).
  const CORE_VERSION = '1.8.0';

  /* ---------- Ngày giờ ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDate = (s) => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return isoDate(d); };
  const dow = (s) => parseDate(s).getDay();
  const toMin = (hhmm) => { const p = hhmm.split(':').map(Number); return p[0] * 60 + p[1]; };
  const fromMin = (min) => { const m = ((min % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
  const weekStart = (s) => addDays(s, -((dow(s) + 6) % 7));

  const RE_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const RE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  const RE_ID = /^[a-z0-9]{4,40}$/i;

  const DAY_NAMES = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const DAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  const fmtLong = (s) => { const d = parseDate(s); return `${DAY_NAMES[d.getDay()]}, ${d.getDate()} tháng ${d.getMonth() + 1}`; };
  const fmtShort = (s) => { const d = parseDate(s); return `${d.getDate()}/${d.getMonth() + 1}`; };
  function fmtDur(min) {
    if (min < 60) return `${min} phút`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} giờ ${m} phút` : `${h} giờ`;
  }
  // Đồng hồ đếm ngược: 1499000 ms -> "24:59"; trên 1 giờ -> "1:02:03"
  function fmtCountdown(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }
  // Giờ hiện tại có nằm trong khoảng [from, to) không (khoảng có thể vắt qua nửa đêm).
  function inTimeRange(nowMinutes, from, to) {
    const a = toMin(from), b = toMin(to);
    if (a === b) return false;
    return a < b ? nowMinutes >= a && nowMinutes < b : nowMinutes >= a || nowMinutes < b;
  }
  function slugify(s) {
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'viec';
  }

  // Thời lượng gọn cho ô thống kê: 25 -> "25p", 85 -> "1g25", 120 -> "2g"
  function fmtShortDur(min) {
    const m = Math.max(0, Math.round(min));
    if (m < 60) return `${m}p`;
    return `${Math.floor(m / 60)}g${m % 60 ? pad(m % 60) : ''}`;
  }

  /* ---------- Mức ưu tiên và thời gian của từng việc ---------- */
  // 1 = Gấp, 2 = Quan trọng, 3 = Bình thường, 4 = Để sau
  const PRIORITY_LABELS = ['', 'Gấp', 'Quan trọng', 'Bình thường', 'Để sau'];
  const prioOf = (t) => (t && Number.isInteger(t.priority) && t.priority >= 1 && t.priority <= 4 ? t.priority : 3);
  // Mốc bắt đầu và kết thúc (mili giây, giờ trên máy) của việc có giờ; việc không có giờ trả về null.
  function taskWindow(t) {
    if (!t || !t.start) return null;
    const p = t.date.split('-').map(Number), s = toMin(t.start);
    return {
      a: new Date(p[0], p[1] - 1, p[2], 0, s).getTime(),
      b: new Date(p[0], p[1] - 1, p[2], 0, s + (t.duration || 30)).getTime(),
    };
  }
  // done | current (đang trong khung giờ) | over (hết giờ mà chưa xong) | upcoming | untimed
  function taskState(t, now) {
    if (t.done) return 'done';
    const w = taskWindow(t);
    if (!w) return 'untimed';
    if (now < w.a) return 'upcoming';
    if (now < w.b) return 'current';
    return 'over';
  }

  /* ---------- Chuông nhắc việc (bản 1.6.2) ---------- */
  // Các mốc chuông của một việc có giờ, theo thứ tự thời gian (mili giây):
  //  'pre'   = nhắc trước `remind` phút (chỉ khi remind > 0)
  //  'start' = đúng giờ bắt đầu (luôn có khi việc có đặt chuông)
  //  'end'   = hết khung giờ mà chưa xong (khi bật endAlert)
  // remind null ("Không") = việc không đặt chuông. Việc đã xong không còn mốc nào.
  // key gồm cả thời điểm nên đổi giờ hoặc đổi số phút nhắc thì mốc mới được kêu lại.
  function taskAlerts(t, endAlert) {
    if (!t || t.done || !t.start || t.remind == null) return [];
    const w = taskWindow(t);
    const out = [];
    if (t.remind > 0) out.push({ stage: 'pre', at: w.a - t.remind * 60000 });
    out.push({ stage: 'start', at: w.a });
    if (endAlert) out.push({ stage: 'end', at: w.b });
    return out.map((x) => Object.assign(x, { key: `${t.id}|${x.stage}|${x.at}` }));
  }
  // Mốc cần kêu lúc `now`: mốc gần nhất đã tới, chưa kêu, và chưa quá `grace` mili giây.
  // Các mốc đã tới trước nó (chưa kêu) trả về trong `skip` để đánh dấu đã qua: mở app trễ chỉ kêu một lần.
  // `fired` là Set hoặc Map các key đã kêu.
  function alertDue(alerts, now, fired, grace) {
    const passed = alerts.filter((x) => x.at <= now);
    if (!passed.length) return { due: null, skip: [] };
    const last = passed[passed.length - 1];
    const skip = passed.slice(0, -1).filter((x) => !fired.has(x.key));
    const due = !fired.has(last.key) && now - last.at <= grace ? last : null;
    return { due, skip };
  }
  // Xong đúng giờ = bấm xong trước khi hết khung giờ của việc.
  function doneOnTime(t) {
    const w = taskWindow(t);
    return !!(t.done && w && Number.isFinite(t.doneAt) && t.doneAt <= w.b);
  }
  // Chỉ số kỷ luật: trong các việc có giờ đã hết khung giờ (hoặc đã xong), bao nhiêu việc xong đúng giờ.
  function discipline(tasks, now) {
    let due = 0, onTime = 0;
    for (const t of tasks) {
      const w = taskWindow(t);
      if (!w || !(t.done || now >= w.b)) continue;
      due++;
      if (doneOnTime(t)) onTime++;
    }
    return { due, onTime };
  }
  const STATE_RANK = { current: 0, over: 1, upcoming: 2, untimed: 3, done: 4 };
  // Thứ tự trên trang Hôm nay: mức ưu tiên → đang làm → quá giờ → sắp tới (theo giờ) → không có giờ.
  function sortForToday(list, now) {
    return list.slice().sort((x, y) => {
      const p = prioOf(x) - prioOf(y);
      if (p) return p;
      const sx = taskState(x, now), sy = taskState(y, now);
      if (sx !== sy) return STATE_RANK[sx] - STATE_RANK[sy];
      if (x.start && y.start && x.start !== y.start) return toMin(x.start) - toMin(y.start);
      return x.createdAt - y.createdAt;
    });
  }
  // Danh sách việc của một ngày (trang Tuần): việc chưa xong xếp như trang Hôm nay, việc đã xong dồn xuống cuối theo giờ.
  function sortForDay(list, now) {
    const undone = sortForToday(list.filter((t) => !t.done), now);
    const done = list.filter((t) => t.done).sort((x, y) => {
      if (x.start && y.start && x.start !== y.start) return toMin(x.start) - toMin(y.start);
      if (!!x.start !== !!y.start) return x.start ? -1 : 1;
      return x.createdAt - y.createdAt;
    });
    return undone.concat(done);
  }
  // Việc hiện ở khung "Bây giờ": đang làm > vừa quá giờ (trong 60 phút, hoặc không còn việc nào sắp tới) > sắp tới.
  function heroPick(tasks, now) {
    const timed = tasks.filter((t) => !t.done && t.start).map((t) => ({ t, w: taskWindow(t) }));
    const current = timed.filter((x) => x.w.a <= now && now < x.w.b)
      .sort((x, y) => prioOf(x.t) - prioOf(y.t) || x.w.a - y.w.a).map((x) => x.t);
    const overW = timed.filter((x) => now >= x.w.b).sort((x, y) => y.w.b - x.w.b);
    const over = overW.map((x) => x.t);
    const upcoming = timed.filter((x) => now < x.w.a)
      .sort((x, y) => x.w.a - y.w.a || prioOf(x.t) - prioOf(y.t)).map((x) => x.t);
    let kind = 'idle', task = null;
    if (current.length) { kind = 'current'; task = current[0]; }
    else if (over.length && (!upcoming.length || now - overW[0].w.b <= 3600000)) { kind = 'over'; task = over[0]; }
    else if (upcoming.length) { kind = 'upcoming'; task = upcoming[0]; }
    return { kind, task, current, over, upcoming };
  }
  // Phần đã trôi qua của khoảng [a, b], từ 0 đến 1 — dùng cho đồng hồ cát.
  const elapsedFrac = (a, b, now) => (b <= a ? 1 : Math.min(1, Math.max(0, (now - a) / (b - a))));

  /* ---------- Việc lặp lại ---------- */
  // Quy tắc lặp được lưu bằng danh sách thứ trong tuần: 0 = Chủ Nhật ... 6 = Thứ Bảy.
  function normDays(days) {
    if (!Array.isArray(days)) return [];
    return Array.from(new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b);
  }
  const sameDays = (a, b) => normDays(a).join() === normDays(b).join();
  function presetOf(days, date) {
    const d = normDays(days).join();
    if (!d) return 'none';
    if (d === '0,1,2,3,4,5,6') return 'daily';
    if (d === '1,2,3,4,5') return 'weekdays';
    if (d === '0,6') return 'weekend';
    if (date && d === String(dow(date))) return 'weekly';
    return 'custom';
  }
  function repeatLabel(days) {
    const d = normDays(days);
    const p = presetOf(d);
    if (p === 'none') return 'Không lặp';
    if (p === 'daily') return 'Hằng ngày';
    if (p === 'weekdays') return 'T2–T6';
    if (p === 'weekend') return 'Cuối tuần';
    if (d.length === 1) return `Mỗi ${DAY_NAMES[d[0]]}`;
    // Sắp theo thứ tự T2 ... CN cho dễ đọc
    return d.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((x) => DAY_SHORT[x]).join(', ');
  }
  function repeatMatches(r, date) {
    if (date < r.startDate) return false;
    if (r.endDate && date > r.endDate) return false;
    if (r.skips && r.skips.includes(date)) return false;
    return r.days.includes(dow(date));
  }
  function instanceFrom(r, date) {
    return {
      id: uid(), title: r.title, date, start: r.start, duration: r.duration, remind: r.remind,
      priority: prioOf(r), note: r.note, done: false, doneAt: null, createdAt: Date.now(),
      repeatId: r.id, origDate: date, focusMin: 0, shortcutAt: null,
    };
  }
  // Trả về các việc cần tạo thêm cho khoảng ngày [from, to] (không sửa state).
  function expandRepeats(state, from, to) {
    if (!state.repeats.length || from > to) return [];
    const have = new Set();
    for (const t of state.tasks) if (t.repeatId) have.add(`${t.repeatId}|${t.origDate}`);
    const out = [];
    let n = 0;
    for (let d = from; d <= to && n < 120; d = addDays(d, 1), n++) {
      for (const r of state.repeats) {
        const key = `${r.id}|${d}`;
        if (!have.has(key) && repeatMatches(r, d)) { out.push(instanceFrom(r, d)); have.add(key); }
      }
    }
    return out;
  }
  const SERIES_FIELDS = ['title', 'start', 'duration', 'remind', 'priority', 'note'];
  // Sửa "ngày này và các ngày sau": tách chuỗi tại fromDate, phần cũ giữ nguyên lịch sử.
  function splitSeries(state, repeatId, fromDate, fields) {
    const old = state.repeats.find((r) => r.id === repeatId);
    if (!old) return null;
    let target = old;
    if (fromDate > old.startDate) {
      target = Object.assign({}, old, { id: uid(), startDate: fromDate, skips: old.skips.filter((d) => d >= fromDate), createdAt: Date.now() });
      old.endDate = addDays(fromDate, -1);
      old.skips = old.skips.filter((d) => d < fromDate);
      state.repeats.push(target);
    }
    for (const k of SERIES_FIELDS) if (fields[k] !== undefined) target[k] = fields[k];
    if (fields.days !== undefined) target.days = normDays(fields.days);
    state.tasks = state.tasks.filter((t) => {
      if (t.repeatId !== repeatId || !t.origDate || t.origDate < fromDate) return true;
      t.repeatId = target.id;
      if (t.done) return true;
      if (!target.days.includes(dow(t.origDate))) return false;
      for (const k of SERIES_FIELDS) if (fields[k] !== undefined) t[k] = fields[k];
      return true;
    });
    return target;
  }
  // Dừng chuỗi từ fromDate: xoá các việc chưa làm từ ngày đó, giữ lịch sử trước đó.
  function endSeries(state, repeatId, fromDate) {
    const r = state.repeats.find((x) => x.id === repeatId);
    if (!r) return;
    state.tasks = state.tasks.filter((t) => !(t.repeatId === repeatId && t.origDate >= fromDate && !t.done));
    const end = addDays(fromDate, -1);
    if (end < r.startDate) {
      state.repeats = state.repeats.filter((x) => x !== r);
      state.tasks.forEach((t) => { if (t.repeatId === repeatId) { t.repeatId = null; t.origDate = null; } });
    } else {
      r.endDate = r.endDate && r.endDate < end ? r.endDate : end;
      r.skips = r.skips.filter((d) => d <= end);
    }
  }
  // Bỏ một ngày của chuỗi (không tạo lại việc cho ngày đó).
  function skipInstance(state, task) {
    const r = state.repeats.find((x) => x.id === task.repeatId);
    if (r && task.origDate && !r.skips.includes(task.origDate)) r.skips.push(task.origDate);
    state.tasks = state.tasks.filter((t) => t !== task);
  }

  /* ---------- Thói quen ---------- */
  function habitStreak(habitLog, id, today) {
    const done = (d) => (habitLog[d] || []).includes(id);
    let d = today;
    if (!done(d)) d = addDays(d, -1);
    let n = 0;
    while (done(d) && n < 3660) { n++; d = addDays(d, -1); }
    return n;
  }
  // Trạng thái thói quen trong ngày: chỉ "đến giờ" trong 2 tiếng sau giờ đặt, quá thì thành "đã lỡ".
  const HABIT_DUE_MIN = 120;
  function habitStatus(habit, done, nowMin) {
    if (done) return 'done';
    if (!habit || !habit.time) return 'anytime';
    const t = toMin(habit.time);
    if (nowMin < t) return 'later';
    if (nowMin < t + HABIT_DUE_MIN) return 'due';
    return 'missed';
  }

  /* ---------- File Lịch (.ics) ---------- */
  const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  function icsText(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  // Gập dòng dài theo chuẩn iCalendar (tối đa 75 byte mỗi dòng).
  function icsFold(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out = [];
    let cur = '', bytes = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
      cur += ch;
      bytes += b;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  // Quy tắc lặp cho Lịch từ danh sách thứ (và ngày kết thúc nếu có).
  function rruleFor(days, endDate, timed) {
    const d = normDays(days);
    if (!d.length) return null;
    let rule = d.length === 7 ? 'FREQ=DAILY' : `FREQ=WEEKLY;BYDAY=${d.map((x) => BYDAY[x]).join(',')}`;
    if (endDate) rule += `;UNTIL=${endDate.replace(/-/g, '')}${timed ? 'T235959' : ''}`;
    return rule;
  }
  function buildICS(events, now) {
    const stamp = new Date(now || Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hom Nay//Ke hoach ngay//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    for (const e of events) {
      lines.push('BEGIN:VEVENT', `UID:${e.uid}@homnay`, `DTSTAMP:${stamp}`);
      if (e.start) {
        const s = toMin(e.start), end = s + (e.duration || 30);
        const endDate = addDays(e.date, Math.floor(end / 1440));
        lines.push(`DTSTART:${e.date.replace(/-/g, '')}T${e.start.replace(':', '')}00`);
        lines.push(`DTEND:${endDate.replace(/-/g, '')}T${fromMin(end).replace(':', '')}00`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(e.date, 1).replace(/-/g, '')}`);
      }
      if (e.rrule) lines.push(`RRULE:${e.rrule}`);
      lines.push(`SUMMARY:${icsText(e.title)}`);
      if (e.note) lines.push(`DESCRIPTION:${icsText(e.note)}`);
      // Một sự kiện có thể có nhiều lần báo (RFC 5545 cho phép nhiều VALARM): e.triggers là mảng, e.trigger là một lần.
      const triggers = Array.isArray(e.triggers) ? e.triggers : e.trigger ? [e.trigger] : [];
      for (const tr of triggers) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(e.title)}`, `TRIGGER:${tr}`, 'END:VALARM');
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  /* ---------- Phím tắt (Shortcuts) ---------- */
  // Thời điểm báo = giờ bắt đầu trừ số phút nhắc trước; việc không có giờ thì báo lúc 08:00.
  function reminderPayload(task) {
    let date = task.date, time = '08:00';
    if (task.start) {
      const at = toMin(task.start) - (task.remind != null ? task.remind : 0);
      date = addDays(task.date, Math.floor(at / 1440));
      time = fromMin(at);
    }
    const title = task.start ? `${task.start} ${task.title}` : task.title;
    return { title, due: `${date} ${time}:00`, notes: task.note || '' };
  }
  // Theo hướng dẫn của Apple: shortcuts://run-shortcut?name=[tên]&input=text&text=[nội dung]
  function shortcutURL(name, payload) {
    return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(JSON.stringify(payload))}`;
  }

  /* ---------- Hẹn giờ tập trung ---------- */
  function focusRemaining(focus, now) {
    if (!focus) return 0;
    if (focus.pausedRemainMs != null) return Math.max(0, focus.pausedRemainMs);
    return Math.max(0, focus.endsAt - now);
  }
  // Giai đoạn của phiên: start (còn hơn nửa) → half (nửa sau) → final (5 phút cuối); paused; break (giờ nghỉ).
  const FOCUS_FINAL_MS = 5 * 60000;
  function focusPhase(focus, now) {
    if (!focus) return null;
    if (focus.mode === 'break') return 'break';
    if (focus.pausedRemainMs != null) return 'paused';
    const rem = focusRemaining(focus, now);
    if (rem <= FOCUS_FINAL_MS) return 'final';
    if (rem <= (focus.durationMin * 60000) / 2) return 'half';
    return 'start';
  }
  // Kết quả khi phiên kết thúc: số phút đã làm và NGÀY được cộng phút.
  // Ngày lấy theo lúc phiên thật sự dừng (hết giờ / bấm dừng / lúc tạm dừng), không theo lúc mở lại app.
  function focusOutcome(focus, now) {
    const total = focus.durationMin * 60000;
    const paused = focus.pausedRemainMs != null;
    const endMs = paused ? (Number.isFinite(focus.pausedAt) ? focus.pausedAt : now) : Math.min(now, focus.endsAt);
    const worked = Math.round((total - focusRemaining(focus, now)) / 60000);
    return {
      minutes: Math.max(0, Math.min(focus.durationMin, worked)),
      endMs,
      date: isoDate(new Date(endMs)),
      complete: !paused && now >= focus.endsAt,
    };
  }

  /* ---------- Tập luyện: chạy bộ, đạp xe ---------- */
  // MET lấy từ 2024 Adult Compendium of Physical Activities (pacompendium.com, mục Running và Bicycling).
  // Mỗi dòng: [mã hoạt động, MET, tốc độ thấp, tốc độ cao] — tốc độ tính bằng dặm/giờ như trong bảng gốc.
  const MPH_KMH = 1.609344;
  const MET_RUN = [
    ['12026', 3.3, 2.6, 3.7], ['12028', 6.5, 4, 4.2], ['12029', 7.8, 4.3, 4.8], ['12030', 8.5, 5, 5.2],
    ['12045', 9.0, 5.5, 5.8], ['12050', 9.3, 6, 6.3], ['12060', 10.5, 6.7, 6.7], ['12070', 11.0, 7, 7],
    ['12080', 11.8, 7.5, 7.5], ['12090', 12.0, 8, 8], ['12100', 12.5, 8.6, 8.6], ['12110', 13.0, 9, 9],
    ['12115', 14.8, 9.3, 9.6], ['12120', 14.8, 10, 10], ['12130', 16.8, 11, 11], ['12132', 18.5, 12, 12],
    ['12134', 19.8, 13, 13], ['12135', 23.0, 14, 14],
  ];
  const MET_RIDE = [
    ['01018', 3.5, 5.5, 5.5], ['01019', 5.8, 9.4, 9.4], ['01020', 6.8, 10, 11.9], ['01030', 8.0, 12, 13.9],
    ['01040', 10.0, 14, 15.9], ['01050', 12.0, 16, 19], ['01060', 16.8, 20, Infinity],
  ];
  const WORKOUT_TYPES = ['run', 'ride', 'strength', 'other'];
  // Chọn dòng trong bảng có tốc độ gần nhất (khớp khoảng thì lấy luôn). outside = tốc độ nằm ngoài toàn bộ bảng.
  function metForSpeed(type, kmh) {
    const table = type === 'run' ? MET_RUN : type === 'ride' ? MET_RIDE : null;
    if (!table || !(kmh > 0)) return null;
    const mph = kmh / MPH_KMH;
    let best = null, bestD = Infinity;
    for (const [code, met, lo, hi] of table) {
      const d = mph < lo ? lo - mph : mph > hi ? mph - hi : 0;
      if (d < bestD) { best = { code, met }; bestD = d; }
    }
    const min = table[0][2], max = table[table.length - 1][3];
    return { code: best.code, met: best.met, outside: mph < min || mph > max };
  }
  // Số liệu một buổi tập.
  //  - Cường độ theo WHO: vừa = 3 đến dưới 6 MET, mạnh = từ 6 MET. Không có tốc độ thì dùng mức gắng sức
  //    (thang 0–10 của WHO: 5–6 vừa, 7–8 mạnh). Chạy bộ/đạp xe không có tốc độ: mọi dòng trong Compendium
  //    đều ≥ 3 MET nên ít nhất là "vừa".
  //  - Phút tính vào mục tiêu WHO: 150 phút vừa tương đương 75 phút mạnh → 1 phút mạnh = 2 phút vừa.
  //    Buổi sức mạnh tính riêng (WHO khuyên ≥ 2 ngày/tuần), không cộng vào phút sức bền.
  //  - Calo ≈ MET × cân nặng (kg) × giờ (1 MET quy ước ≈ 1 kcal/kg/giờ) — chỉ là ước tính.
  //  - Tải tập (session-RPE của Foster) = mức gắng sức × số phút.
  function workoutMetrics(w, weightKg) {
    const min = w.minutes, km = w.km;
    const r = { speed: null, pace: null, met: null, code: null, outside: false, intensity: 'unknown', kcal: null, load: null, whoMin: 0 };
    if (km > 0 && min > 0) {
      r.speed = km / (min / 60);
      if (w.type === 'run') r.pace = min / km;
      const m = metForSpeed(w.type, r.speed);
      if (m) { r.met = m.met; r.code = m.code; r.outside = m.outside; }
    }
    const aerobicType = w.type === 'run' || w.type === 'ride';
    if (r.met != null) r.intensity = r.met >= 6 ? 'vig' : r.met >= 3 ? 'mod' : 'light';
    else if (aerobicType) r.intensity = w.rpe >= 7 ? 'vig' : 'mod';
    else if (w.rpe != null) r.intensity = w.rpe >= 7 ? 'vig' : w.rpe >= 5 ? 'mod' : 'light';
    if (w.type !== 'strength') r.whoMin = r.intensity === 'vig' ? 2 * min : r.intensity === 'mod' ? min : 0;
    if (r.met != null && weightKg > 0) r.kcal = Math.round(r.met * weightKg * (min / 60));
    if (w.rpe != null) r.load = w.rpe * min;
    return r;
  }
  // Pace phút/km dạng "5:57".
  function fmtPace(minPerKm) {
    if (!(minPerKm > 0) || !Number.isFinite(minPerKm)) return '';
    let m = Math.floor(minPerKm), s = Math.round((minPerKm - m) * 60);
    if (s === 60) { m += 1; s = 0; }
    return `${m}:${pad(s)}`;
  }
  // Số thập phân kiểu Việt Nam: 12.5 -> "12,5"
  const fmtNum = (v, digits) => {
    const p = 10 ** (digits == null ? 1 : digits);
    return String(Math.round(v * p) / p).replace('.', ',');
  };
  // Tổng hợp nDays ngày liên tiếp bắt đầu từ ngày `from`. Các mảng theo ngày dài đúng nDays.
  function workoutRange(workouts, from, nDays, weightKg) {
    const n = Number.isInteger(nDays) && nDays >= 1 ? Math.min(nDays, 400) : 1;
    const days = Array.from({ length: n }, (_, i) => addDays(from, i));
    const idx = new Map(days.map((d, i) => [d, i]));
    const zero = () => new Array(n).fill(0);
    const o = {
      sessions: 0, minutes: 0, whoMin: 0, modMin: 0, vigMin: 0, runKm: 0, rideKm: 0, runMin: 0, rideMin: 0,
      kcal: 0, kcalAll: true, load: 0, loadAll: true,
      perDay: zero(), vigDay: zero(), modDay: zero(), strDay: zero(),
      activeDays: 0, strengthDays: 0,
    };
    const active = new Set(), strength = new Set();
    for (const w of workouts) {
      const i = idx.get(w.date);
      if (i == null) continue;
      const m = workoutMetrics(w, weightKg);
      o.sessions++;
      o.minutes += w.minutes;
      o.whoMin += m.whoMin;
      if (w.type === 'strength') o.strDay[i] += w.minutes;
      else if (m.intensity === 'vig') { o.vigMin += w.minutes; o.vigDay[i] += w.minutes; }
      else if (m.intensity === 'mod') { o.modMin += w.minutes; o.modDay[i] += w.minutes; }
      if (w.type === 'run') { o.runKm += w.km || 0; o.runMin += w.minutes; }
      if (w.type === 'ride') { o.rideKm += w.km || 0; o.rideMin += w.minutes; }
      if (m.kcal != null) o.kcal += m.kcal; else o.kcalAll = false;
      if (m.load != null) o.load += m.load; else o.loadAll = false;
      o.perDay[i] += w.minutes;
      active.add(w.date);
      if (w.type === 'strength') strength.add(w.date);
    }
    o.activeDays = active.size;
    o.strengthDays = strength.size;
    return o;
  }
  // Tổng hợp tuần bắt đầu từ ws (thứ Hai). nDays < 7: chỉ tính nDays ngày đầu (để so cùng kỳ với tuần đang dở).
  // Các mảng theo ngày luôn dài 7 (ngày không tính để 0).
  function workoutWeek(workouts, ws, weightKg, nDays) {
    const n = Number.isInteger(nDays) && nDays >= 1 && nDays <= 7 ? nDays : 7;
    const o = workoutRange(workouts, ws, n, weightKg);
    for (const k of ['perDay', 'vigDay', 'modDay', 'strDay']) while (o[k].length < 7) o[k].push(0);
    return o;
  }

  /* ---------- Xem theo tháng ---------- */
  // Tháng viết dạng ngày đầu tháng 'YYYY-MM-01'.
  const monthStart = (s) => `${s.slice(0, 7)}-01`;
  const daysInMonth = (ms) => { const d = parseDate(ms); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
  const addMonths = (ms, n) => { const d = parseDate(ms); return isoDate(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
  // Số ngày của tháng đã qua tính tới hết hôm nay: tháng đã hết = cả tháng, tháng chưa tới = 0.
  function monthElapsed(ms, today) {
    const n = daysInMonth(ms);
    if (today < ms) return 0;
    if (today > addDays(ms, n - 1)) return n;
    return parseDate(today).getDate();
  }
  // Tổng hợp một tháng:
  //  - total: cả tháng (mảng theo ngày dài bằng số ngày của tháng, dùng cho lịch).
  //  - cmp: so cùng kỳ — tháng này từ ngày 1 tới hôm nay với tháng trước từ ngày 1 tới cùng ngày
  //    (tháng trước ngắn hơn thì tính tới hết tháng trước). Tháng đã hết thì so trọn hai tháng.
  //  - weeks: các tuần (T2–CN) có thứ Hai nằm trong tháng, mỗi tuần một lần, không tuần nào bị đếm ở hai tháng.
  //    done = tuần đã hết (CN trước hôm nay), current = tuần đang diễn ra, reached = đủ mục tiêu phút WHO.
  function workoutMonth(workouts, ms, weightKg, today, goal) {
    ms = monthStart(ms);
    const n = daysInMonth(ms);
    const elapsed = monthElapsed(ms, today);
    const total = workoutRange(workouts, ms, n, weightKg);
    const pm = addMonths(ms, -1);
    const pn = daysInMonth(pm);
    // Bản 1.6.1: tháng đã hết so với TRỌN tháng trước (trước đây tháng 2 chỉ so với ngày 1–28 tháng 1, lệch với nhãn "So với tháng 1").
    const prevDays = elapsed >= n ? pn : Math.min(elapsed, pn);
    const cmp = elapsed
      ? { days: elapsed, cur: workoutRange(workouts, ms, elapsed, weightKg), prev: workoutRange(workouts, pm, prevDays, weightKg), prevDays }
      : null;
    const g = goal > 0 ? goal : 150;
    const weeks = [];
    let ws = weekStart(ms);
    if (ws < ms) ws = addDays(ws, 7);
    for (; ws.slice(0, 7) === ms.slice(0, 7); ws = addDays(ws, 7)) {
      const we = addDays(ws, 6);
      const wk = workoutWeek(workouts, ws, weightKg);
      weeks.push({ ws, whoMin: wk.whoMin, strengthDays: wk.strengthDays, reached: wk.whoMin >= g, done: we < today, current: ws <= today && today <= we, future: ws > today });
    }
    return { ms, days: n, elapsed, total, cmp, weeks, goal: g };
  }
  // Xu hướng theo tuần: nWeeks tuần liên tiếp, tuần cuối bắt đầu từ endWs. Thứ tự cũ → mới.
  // partial = tuần đang diễn ra (chưa hết), future = tuần chưa tới.
  function workoutTrend(workouts, endWs, nWeeks, weightKg, today) {
    const n = Number.isInteger(nWeeks) && nWeeks >= 1 ? Math.min(nWeeks, 104) : 12;
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const ws = addDays(endWs, -7 * i);
      const we = addDays(ws, 6);
      const wk = workoutWeek(workouts, ws, weightKg);
      out.push({
        ws, whoMin: wk.whoMin, runKm: wk.runKm, rideKm: wk.rideKm, runMin: wk.runMin, rideMin: wk.rideMin,
        load: wk.load, loadAll: wk.loadAll, sessions: wk.sessions, strengthDays: wk.strengthDays,
        partial: ws <= today && today <= we, future: ws > today,
      });
    }
    return out;
  }
  // Huy hiệu của một buổi chạy/đạp xe so với MỌI buổi cùng loại trước nó:
  //  dist = xa nhất từ trước tới nay, speed = nhanh nhất (chỉ xét buổi từ 1 km chạy / 5 km đạp xe).
  const SPEED_MIN_KM = { run: 1, ride: 5 };
  const isBefore = (a, b) => a.date < b.date || (a.date === b.date && a.createdAt < b.createdAt);
  function workoutBadges(w, workouts) {
    const out = [];
    if ((w.type !== 'run' && w.type !== 'ride') || !(w.km > 0)) return out;
    const before = workouts.filter((x) => x !== w && x.id !== w.id && x.type === w.type && x.km > 0 && isBefore(x, w));
    if (!before.length) return out;
    if (before.every((x) => x.km < w.km)) out.push('dist');
    const minKm = SPEED_MIN_KM[w.type];
    if (w.km >= minKm) {
      const prev = before.filter((x) => x.km >= minKm);
      if (prev.length && prev.every((x) => x.km / x.minutes < w.km / w.minutes)) out.push('speed');
    }
    return out;
  }
  // Kỷ lục toàn thời gian của một loại: xa nhất và nhanh nhất.
  function workoutBests(workouts, type) {
    let far = null, fast = null;
    const minKm = SPEED_MIN_KM[type] || 1;
    for (const w of workouts) {
      if (w.type !== type || !(w.km > 0)) continue;
      if (!far || w.km > far.km) far = w;
      if (w.km >= minKm && (!fast || w.km / w.minutes > fast.km / fast.minutes)) fast = w;
    }
    return { far, fast };
  }

  /* ---------- Trợ lý lập kế hoạch (bản 1.7.0) ---------- */
  // Đọc một đoạn tiếng Việt (gõ, hoặc đọc bằng phím micro của bàn phím iPhone) thành danh sách việc:
  // tên việc, giờ bắt đầu, thời lượng, mức ưu tiên, buổi trong ngày; rồi xếp các việc chưa có giờ vào chỗ trống.
  // Chạy hoàn toàn trên máy bằng quy tắc đọc câu (không phải mô hình AI trên mạng), không gửi chữ đi đâu.
  // Đọc chính tả tiếng Việt của iPhone không tự thêm dấu câu (Apple: tự thêm dấu câu không có tiếng Việt),
  // nên phải tự tách việc theo giờ, thời lượng, buổi, từ nối ("rồi", "sau đó"...) và động từ mở đầu việc.
  const PLAN_PARTS = { sang: [360, 690], trua: [660, 810], chieu: [810, 1080], toi: [1080, 1350], dem: [1260, 1439] };
  const PLAN_PART_LABELS = { sang: 'buổi sáng', trua: 'buổi trưa', chieu: 'buổi chiều', toi: 'buổi tối', dem: 'ban đêm' };
  const PLAN_LATEST = 1439; // việc phải kết thúc trong ngày (23:59)

  const words = (list) => list.map(([p, v]) => [p.split(' '), v]).sort((a, b) => b[0].length - a[0].length);
  const P_CONNECT = words(['sau đó', 'sau nữa', 'tiếp theo', 'tiếp đó', 'tiếp nữa', 'kế đến', 'kế tiếp', 'kế đó', 'xong thì',
    'xong rồi', 'rồi thì', 'rồi', 'cuối cùng', 'đầu tiên', 'trước tiên', 'trước hết', 'ngoài ra', 'thêm nữa', 'còn nữa',
    'với lại', 'thứ nhất'].map((p) => [p, 1]));
  const P_PRIO = words([['không gấp', 4], ['không cần gấp', 4], ['không quan trọng', 4], ['để sau', 4], ['khi rảnh', 4],
    ['lúc rảnh', 4], ['nếu rảnh', 4], ['nếu có thời gian', 4], ['khi có thời gian', 4], ['rất gấp', 1], ['cực gấp', 1],
    ['khẩn cấp', 1], ['gấp', 1], ['khẩn', 1], ['rất quan trọng', 2], ['quan trọng', 2], ['ưu tiên', 2]]);
  const P_DATE = words([['ngày hôm nay', 0], ['hôm nay', 0], ['bữa nay', 0], ['ngày mai', 1]]);
  // [cụm từ, buổi, là ngày mai]
  const P_PART = words([['sáng sớm', 'sang'], ['buổi sáng', 'sang'], ['sáng nay', 'sang'], ['sáng mai', 'sang+'], ['sáng', 'sang'],
    ['buổi trưa', 'trua'], ['trưa nay', 'trua'], ['trưa mai', 'trua+'], ['trưa', 'trua'],
    ['buổi chiều', 'chieu'], ['chiều nay', 'chieu'], ['chiều mai', 'chieu+'], ['xế chiều', 'chieu'], ['chiều', 'chieu'],
    ['buổi tối', 'toi'], ['tối nay', 'toi'], ['tối mai', 'toi+'], ['tối', 'toi'],
    ['ban đêm', 'dem'], ['đêm nay', 'dem'], ['đêm', 'dem'], ['khuya', 'dem']]);
  // Từ chỉ buổi đứng sau những từ này là một phần tên việc ("ăn trưa", "ngủ trưa", "bữa tối") — vẫn dùng làm gợi ý buổi.
  const PART_IN_TITLE_PREV = new Set(['ăn', 'bữa', 'ngủ', 'cơm', 'tiệc', 'phê', 'điểm']);
  // "sáng tạo", "tối ưu", "chiều cao"... không phải chỉ buổi.
  const PART_NOT_BEFORE = new Set(['tạo', 'kiến', 'lập', 'suốt', 'sủa', 'rực', 'chói', 'bóng', 'trưng', 'tỏ', 'ưu', 'đa',
    'thiểu', 'giản', 'mật', 'tăm', 'om', 'thui', 'dạ', 'cao', 'dài', 'rộng', 'ngang', 'sâu', 'chuộng', 'lòng', 'theo', 'hướng']);
  // Từ đệm: không phải nội dung việc (bỏ ở đầu/cuối tên việc).
  const P_FILLER = new Set(['tôi', 'mình', 'tớ', 'tao', 'sẽ', 'cần', 'phải', 'muốn', 'định', 'nhớ', 'nên', 'hãy', 'có', 'lúc',
    'vào', 'khoảng', 'tầm', 'chừng', 'cỡ', 'từ', 'trong', 'mất', 'đến', 'tới', 'thì', 'là', 'và', 'rồi', 'còn', 'nhé', 'nha',
    'nhá', 'nhỉ', 'ạ', 'đã', 'nữa', 'luôn', 'thôi', 'đúng', 'xong', 'ừ', 'ừm', 'ờ', 'ờm', 'à', 'ừa', 'ơ', 'ok', 'oke', 'okay',
    'vâng', 'dạ']);
  const P_LEAD_KEEP = new Set(['đến', 'tới', 'nữa', 'luôn', 'thôi', 'đã', 'nhé', 'nha', 'nhá', 'nhỉ', 'ạ']); // không bỏ ở đầu tên
  const P_TRAIL_KEEP = new Set(['tôi', 'mình', 'tớ', 'tao', 'có', 'cần', 'phải', 'nên', 'hãy', 'còn']); // không bỏ ở cuối tên
  // Sau giờ/thời lượng mà gặp các từ này thì vẫn là tên việc cũ ("họp 8 giờ với khách").
  const P_PREP = new Set(['với', 'cho', 'cùng', 'ở', 'tại', 'để', 'về', 'của', 'bằng', 'qua']);
  // Cụm mở đầu một việc mới khi đọc liền không có dấu câu ("họp nhóm viết báo cáo" → 2 việc).
  const P_STRONG = words(['họp', 'gọi điện', 'gọi cho', 'viết', 'đọc', 'nấu', 'dọn', 'rửa', 'giặt', 'đón', 'gửi', 'nộp',
    'kiểm tra', 'chuẩn bị', 'sửa', 'đạp xe', 'chạy bộ', 'tập gym', 'tập thể dục', 'tập luyện', 'tập yoga', 'bơi', 'thiền',
    'tắm', 'gặp', 'thăm', 'soạn', 'ôn bài', 'ôn tập', 'tưới', 'lau', 'quét', 'trả lời', 'xử lý', 'hoàn thành', 'đi chợ',
    'đi siêu thị', 'đi ngủ', 'ngủ trưa', 'ăn sáng', 'ăn trưa', 'ăn tối', 'uống thuốc', 'đi làm', 'khám', 'học bài', 'làm bài']
    .map((p) => [p, 1]));
  const P_NO_SPLIT_PREV = new Set(['đi', 'để', 'cho', 'với', 'nhờ', 'hẹn', 'cùng', 'giúp', 'phải', 'cần', 'sẽ', 'muốn', 'định',
    'nhớ', 'đang', 'lại', 'đưa', 'và', 'hay', 'hoặc', 'rồi', 'mới', 'vừa', 'không', 'chưa']);
  const NUM_DIGIT = { 'không': 0, 'một': 1, 'hai': 2, 'ba': 3, 'bốn': 4, 'năm': 5, 'sáu': 6, 'bảy': 7, 'bẩy': 7, 'tám': 8, 'chín': 9 };
  const NUM_AFTER_TEN = { 'một': 1, 'hai': 2, 'ba': 3, 'bốn': 4, 'lăm': 5, 'sáu': 6, 'bảy': 7, 'bẩy': 7, 'tám': 8, 'chín': 9 };
  const NUM_AFTER_TENS = Object.assign({}, NUM_AFTER_TEN, { 'mốt': 1, 'tư': 4, 'nhăm': 5 });
  const UNIT_WORDS = new Set(['giờ', 'tiếng', 'phút', 'p', 'ph', 'g', 'rưỡi']);
  // Thời lượng ước tính khi không nói rõ (phút). Chỉ là ước tính để xếp lịch; app ghi chữ "ước tính" bên cạnh.
  const DUR_GUESS = [
    [/họp|hội ý|giao ban|meeting/, 60], [/gọi điện|gọi cho|điện thoại/, 15], [/email|mail|tin nhắn|nhắn tin|trả lời/, 15],
    [/báo cáo|thuyết trình|slide|đề xuất|hợp đồng/, 60], [/viết|soạn/, 45], [/đọc/, 30], [/ôn |ôn$|học/, 60],
    [/chạy/, 45], [/đạp xe/, 60], [/bơi/, 45], [/gym|thể dục|tập luyện|yoga|tập/, 45], [/thiền/, 15], [/nấu/, 45],
    [/ăn sáng|điểm tâm/, 20], [/ăn trưa|ăn tối|ăn cơm|bữa/, 45], [/đi chợ|siêu thị|mua sắm|mua/, 45],
    [/ngủ trưa/, 30], [/dọn|lau|quét|giặt|rửa/, 30], [/đón|đưa/, 30], [/khám|bác sĩ|nha sĩ|bệnh viện/, 60],
    [/cà phê|cafe/, 45], [/gặp|hẹn/, 60], [/xem phim/, 120], [/tắm/, 15], [/uống thuốc/, 5], [/tưới/, 15],
  ];
  function guessDuration(title) {
    const t = String(title).toLowerCase();
    for (const [re, min] of DUR_GUESS) if (re.test(t)) return min;
    return 30;
  }

  // Tách chữ thành từ, số, giờ viết liền (8:30, 8h30, 8h), dấu câu. Giữ vị trí để lấy lại nguyên văn tên việc.
  function planTokens(src) {
    const re = /(\d{1,2})[:hg](\d{2})(?!\d)|(\d{1,2})h(?![\p{L}\d])|(\d+(?:[.,]\d+)?)|([\p{L}\p{M}]+)|([-–—])|([.,;!?\n\r]+)|(\S)/gu;
    const toks = [];
    let m;
    while ((m = re.exec(src))) {
      const s = m.index, e = s + m[0].length;
      if (m[1] != null) toks.push({ t: 'hm', h: +m[1], m: +m[2], s, e });
      else if (m[3] != null) toks.push({ t: 'hm', h: +m[3], m: 0, s, e });
      else if (m[4] != null) toks.push({ t: 'n', v: parseFloat(m[4].replace(',', '.')), s, e });
      else if (m[5] != null) toks.push({ t: 'w', k: m[5].toLowerCase(), s, e });
      else if (m[6] != null) {
        // Gạch ngang có cách hai bên là dấu ngăn ("họp - viết"), viết liền là một phần tên ("e-mail") hoặc khoảng giờ ("8-10 giờ").
        const spaced = /\s/.test(src[s - 1] || ' ') && /\s/.test(src[e] || ' ');
        toks.push({ t: spaced ? 'sep' : 'dash', s, e });
      } else if (m[7] != null) toks.push({ t: 'sep', s, e });
      else toks.push({ t: 'x', s, e });
    }
    return toks;
  }
  // Số đọc bằng chữ 0–99 bắt đầu ở toks[i] → { v, n } (n = số từ) hoặc null.
  function numWordsAt(toks, i) {
    const w = (k) => (toks[k] && toks[k].t === 'w' ? toks[k].k : null);
    const a = w(i);
    if (a === 'mười') {
      const b = w(i + 1);
      return b != null && b in NUM_AFTER_TEN ? { v: 10 + NUM_AFTER_TEN[b], n: 2 } : { v: 10, n: 1 };
    }
    if (a == null || !(a in NUM_DIGIT)) return null;
    const d = NUM_DIGIT[a];
    if (d >= 2 && w(i + 1) === 'mươi') {
      const c = w(i + 2);
      return c != null && c in NUM_AFTER_TENS ? { v: d * 10 + NUM_AFTER_TENS[c], n: 3 } : { v: d * 10, n: 2 };
    }
    return { v: d, n: 1 };
  }
  // Đổi số bằng chữ thành số, chỉ khi rõ là số giờ/phút ("tám giờ", "ba mươi phút", "giờ mười lăm"):
  // "gọi cho ba", "hoa mai" giữ nguyên chữ.
  function mergeNumberWords(toks) {
    const out = [];
    const kOf = (t) => (t && t.t === 'w' ? t.k : '');
    for (let i = 0; i < toks.length; i++) {
      const nw = toks[i].t === 'w' ? numWordsAt(toks, i) : null;
      if (nw) {
        const next = kOf(toks[i + nw.n]), prev = kOf(out[out.length - 1]);
        let ok = UNIT_WORDS.has(next);
        if (!ok && prev === 'kém') ok = true;
        if (!ok && prev === 'giờ' && (nw.n > 1 || next === 'phút')) ok = true;
        if (!ok && (next === 'đến' || next === 'tới')) {
          const t2 = toks[i + nw.n + 1];
          const n2 = t2 && t2.t === 'w' ? numWordsAt(toks, i + nw.n + 1) : null;
          const after = n2 ? kOf(toks[i + nw.n + 1 + n2.n]) : t2 && t2.t === 'n' ? kOf(toks[i + nw.n + 2]) : '';
          ok = UNIT_WORDS.has(after);
        }
        if (ok) {
          out.push({ t: 'n', v: nw.v, s: toks[i].s, e: toks[i + nw.n - 1].e });
          i += nw.n - 1;
          continue;
        }
      }
      out.push(toks[i]);
    }
    return out;
  }

  // Giờ nói ra → phút trong ngày. Có buổi thì theo buổi; không có buổi thì đoán (1–5 giờ hiểu là chiều;
  // hôm nay mà giờ buổi sáng đã qua hơn 30 phút thì hiểu là chiều/tối) và đánh dấu "đoán".
  function resolveClock(h, m, part, nowMin) {
    if (h === 24) h = 0;
    if (h > 12 || h === 0) return { min: h * 60 + m, guess: false };
    if (part === 'sang') return { min: h * 60 + m, guess: false };
    if (part === 'trua') return { min: (h >= 10 ? h : h + 12) * 60 + m, guess: false };
    if (part === 'chieu') return { min: (h === 12 ? 12 : h + 12) * 60 + m, guess: false };
    if (part === 'toi') return { min: (h === 12 ? 0 : h + 12) * 60 + m, guess: false };
    if (part === 'dem') return { min: (h === 12 ? 0 : h >= 6 ? h + 12 : h) * 60 + m, guess: false };
    if (h === 12) return { min: 720 + m, guess: false };
    let H = h <= 5 ? h + 12 : h;
    if (nowMin != null && H < 12 && H * 60 + m < nowMin - 30) H += 12;
    return { min: H * 60 + m, guess: true };
  }

  function parsePlan(text, opts) {
    const o = opts || {};
    const src = String(text == null ? '' : text).normalize('NFC').slice(0, 4000);
    const T = mergeNumberWords(planTokens(src));
    const W = (i) => (T[i] && T[i].t === 'w' ? T[i].k : null);
    const N = (i) => (T[i] && T[i].t === 'n' ? T[i].v : null);
    const intN = (i) => { const v = N(i); return v != null && Number.isInteger(v) ? v : null; };
    const phrase = (i, list) => {
      for (const [ws, val] of list) if (ws.every((w, j) => W(i + j) === w)) return { n: ws.length, val };
      return null;
    };
    const isUnit = (i) => UNIT_WORDS.has(W(i) || '');
    // Buổi trong ngày ở vị trí i (không tính khi là một phần tên việc).
    const partAt = (i) => {
      const p = phrase(i, P_PART);
      if (!p) return null;
      if (p.n === 1 && PART_IN_TITLE_PREV.has(W(i - 1) || '')) return null;
      if (PART_NOT_BEFORE.has(W(i + p.n) || '')) return null;
      return { n: p.n, part: p.val.replace('+', ''), tomorrow: p.val.endsWith('+') };
    };
    // Giờ trong ngày, chưa tính buổi: 8:30 · 8h · 8 giờ · 8 giờ 30 (phút) · 8 giờ rưỡi · 9 giờ kém 15
    const clockAt = (i) => {
      const t = T[i];
      if (!t) return null;
      if (t.t === 'hm') return t.h <= 24 && t.m <= 59 ? { h: t.h, m: t.m, n: 1 } : null;
      const h = intN(i);
      if (h == null || h > 24 || (W(i + 1) !== 'giờ' && W(i + 1) !== 'g')) return null;
      if (W(i + 2) === 'đồng' && W(i + 3) === 'hồ') return null; // "2 giờ đồng hồ" là thời lượng
      if (W(i + 2) === 'rưỡi') return { h, m: 30, n: 3 };
      if (W(i + 2) === 'kém') {
        const k = intN(i + 3);
        if (k != null && k > 0 && k < 60) return { h: h === 0 ? 23 : h - 1, m: 60 - k, n: W(i + 4) === 'phút' ? 5 : 4 };
      }
      const mm = intN(i + 2);
      if (mm != null && mm < 60 && W(i + 3) !== 'tiếng' && W(i + 3) !== 'giờ' && W(i + 3) !== 'g') {
        return { h, m: mm, n: W(i + 3) === 'phút' || W(i + 3) === 'p' ? 4 : 3 };
      }
      return { h, m: 0, n: 2 };
    };
    // Giờ kèm buổi đứng trước hoặc sau: "chiều 3 giờ", "3 giờ chiều nay".
    const todAt = (i) => {
      const pre = partAt(i);
      const j = pre ? i + pre.n : i;
      const c = clockAt(j);
      if (!c) return null;
      let part = pre ? pre.part : null, tomorrow = !!(pre && pre.tomorrow), n = j - i + c.n;
      const post = partAt(i + n);
      if (post) { part = part || post.part; tomorrow = tomorrow || post.tomorrow; n += post.n; }
      return { h: c.h, m: c.m, part, tomorrow, n };
    };
    const rangeSep = (k) => (W(k) === 'đến' || W(k) === 'tới' || (T[k] && T[k].t === 'dash') ? 1 : W(k) === 'cho' && W(k + 1) === 'đến' ? 2 : 0);
    // Khoảng giờ: "từ 8 giờ đến 9 giờ 30", "8 - 10 giờ sáng", "8h-10h".
    const rangeAt = (i) => {
      const j = W(i) === 'từ' ? i + 1 : i;
      const a = todAt(j);
      if (a) {
        const k = j + a.n, sn = rangeSep(k);
        const b = sn ? todAt(k + sn) : null;
        return b ? { a, b, n: k + sn + b.n - i } : null;
      }
      const h = intN(j);
      if (h != null && h <= 24 && !isUnit(j + 1)) {
        const sn = rangeSep(j + 1);
        const b = sn ? todAt(j + 1 + sn) : null;
        if (b) return { a: { h, m: 0, part: b.part }, b, n: j + 1 + sn + b.n - i };
      }
      return null;
    };
    // Thời lượng: 30 phút · 1 tiếng · 1 tiếng rưỡi · 1 tiếng 30 (phút) · nửa tiếng · 1,5 tiếng · trong/mất 2 giờ · 2 giờ đồng hồ
    const durAt = (i) => {
      let j = i;
      const forced = W(j) === 'trong' || W(j) === 'mất' || (W(j) === 'kéo' && W(j + 1) === 'dài');
      if (forced) j += W(j) === 'kéo' ? 2 : 1;
      if (W(j) === 'nửa' && (W(j + 1) === 'tiếng' || W(j + 1) === 'giờ')) return { min: 30, n: j + 2 - i };
      if (W(j) === 'tiếng' && W(j + 1) === 'rưỡi') return { min: 90, n: j + 2 - i };
      const v = N(j);
      if (v == null || v <= 0) return null;
      const u = W(j + 1);
      let min, k = j + 2;
      if (u === 'phút' || u === 'p' || u === 'ph') min = v;
      else if (u === 'tiếng' || ((u === 'giờ' || u === 'g') && (forced || (W(k) === 'đồng' && W(k + 1) === 'hồ') || v > 24 || !Number.isInteger(v)))) {
        min = v * 60;
        if (W(k) === 'đồng' && W(k + 1) === 'hồ') k += 2;
        if (W(k) === 'rưỡi') { min += 30; k++; } else {
          const mm = intN(k);
          if (mm != null && mm < 60 && (W(k + 1) === 'phút' || W(k + 1) === 'p' || !isUnit(k + 1))) {
            min += mm;
            k += W(k + 1) === 'phút' || W(k + 1) === 'p' ? 2 : 1;
          }
        }
      } else return null;
      return { min, n: k - i };
    };
    const dateAt = (i) => {
      const p = phrase(i, P_DATE);
      if (p) return p;
      // "mai" đứng đầu câu: ngày mai ("mai đi họp"); ở chỗ khác có thể là tên người, hoa mai.
      if (W(i) === 'mai' && (i === 0 || (T[i - 1] && T[i - 1].t === 'sep'))) return { n: 1, val: 1 };
      return null;
    };
    const strongAt = (i) => phrase(i, P_STRONG);

    const items = [];
    let date = null;
    const fresh = () => ({ toks: [], real: 0, closed: false, strong: false, start: null, end: null, dur: null, part: null, hint: null, prio: null });
    let cur = fresh(), pend = [];
    const flush = () => { if (cur.real > 0 || cur.start || cur.dur != null || cur.prio != null || cur.part) items.push(cur); cur = fresh(); };
    const keepPend = () => { cur.toks.push(...pend); pend = []; };
    for (let i = 0; i < T.length;) {
      const t = T[i];
      let m;
      if (t.t === 'sep') { pend = []; flush(); i++; continue; }
      if ((m = phrase(i, P_CONNECT))) { pend = []; flush(); i += m.n; continue; }
      if ((m = dateAt(i))) { if (m.val === 1) date = 'tomorrow'; i += m.n; continue; }
      if ((m = phrase(i, P_PRIO))) {
        // "đọc sách 30 phút gấp trả lời email": việc trước đã đủ tên và giờ/thời lượng, sau "gấp" còn chữ → "gấp" là của việc sau.
        const nk = W(i + m.n);
        if (cur.closed && nk && !P_PREP.has(nk) && !P_FILLER.has(nk) && !phrase(i + m.n, P_CONNECT)) { pend = []; flush(); }
        if (cur.prio == null) cur.prio = m.val;
        i += m.n;
        continue;
      }
      if ((m = rangeAt(i)) || (m = todAt(i))) {
        if (cur.start != null || cur.closed) { pend = []; flush(); } else keepPend();
        if (m.a) { cur.start = m.a; cur.end = m.b; } else cur.start = m;
        if ((m.a ? m.a.tomorrow || m.b.tomorrow : m.tomorrow)) date = 'tomorrow';
        if (cur.real) cur.closed = true;
        i += m.n;
        continue;
      }
      if ((m = durAt(i))) {
        if (cur.dur != null) { pend = []; flush(); } else keepPend();
        cur.dur = m.min;
        if (cur.real) cur.closed = true;
        i += m.n;
        continue;
      }
      if ((m = partAt(i))) {
        const nt = T[i + m.n];
        const moreWords = nt && nt.t !== 'sep' && !P_PREP.has(W(i + m.n) || '');
        if ((cur.real > 0 && moreWords) || (cur.part && cur.real > 0)) { pend = []; flush(); }
        if (!cur.part) cur.part = m.part;
        if (m.tomorrow) date = 'tomorrow';
        i += m.n;
        continue;
      }
      // Phần còn lại thuộc tên việc.
      if (t.t === 'w') {
        const k = t.k;
        if (P_FILLER.has(k)) {
          if (k === 'và' && cur.real > 0 && (cur.closed || strongAt(i + 1))) { pend = []; flush(); i++; continue; }
          if (cur.closed) pend.push(t); else cur.toks.push(t);
          i++;
          continue;
        }
        if (cur.closed) {
          if (P_PREP.has(k) || ((k === 'trước' || k === 'sau') && W(i + 1) === 'khi')) { cur.closed = false; keepPend(); } else {
            const p = pend; pend = [];
            flush();
            cur.toks.push(...p);
          }
        } else if (cur.real > 0 && (cur.real >= 2 || cur.strong) && strongAt(i)) {
          const prev = cur.toks.length ? cur.toks[cur.toks.length - 1] : null;
          if (!(prev && prev.t === 'w' && P_NO_SPLIT_PREV.has(prev.k))) flush();
        }
        if (!cur.real && strongAt(i)) cur.strong = true;
        const pp = phrase(i, P_PART);
        if (pp && PART_IN_TITLE_PREV.has(W(i - 1) || '')) cur.hint = pp.val.replace('+', '');
        cur.toks.push(t);
        cur.real++;
        i++;
        continue;
      }
      // Số, ký tự khác ("đọc 20 trang", "C++") cũng thuộc tên việc.
      if (cur.closed) { pend = []; flush(); }
      cur.toks.push(t);
      if (t.t === 'n' || t.t === 'hm') cur.real++;
      i++;
    }
    pend = [];
    flush();

    // Ghép tên việc từ nguyên văn (giữ chữ hoa, dấu), bỏ từ đệm ở đầu và cuối.
    const titleOf = (toks) => {
      let a = 0, b = toks.length;
      const strip = (tk, keep) => tk.t === 'w' && P_FILLER.has(tk.k) && !keep.has(tk.k);
      while (a < b && (strip(toks[a], P_LEAD_KEEP) || toks[a].t === 'x' || toks[a].t === 'dash')) a++;
      while (b > a && (strip(toks[b - 1], P_TRAIL_KEEP) || toks[b - 1].t === 'x' || toks[b - 1].t === 'dash')) b--;
      const parts = [];
      let gs = -1, ge = -1;
      for (let i = a; i < b; i++) {
        const tk = toks[i];
        if (gs < 0) { gs = tk.s; ge = tk.e; continue; }
        // Từ liền nhau trong câu gốc thì lấy nguyên đoạn; cách nhau bởi giờ/thời lượng thì nối bằng 1 dấu cách.
        if (/^[^\S\n]*$/.test(src.slice(ge, tk.s)) || /^[^\S\n]*[-–—/+&'"][^\S\n]*$/.test(src.slice(ge, tk.s))) ge = tk.e;
        else { parts.push(src.slice(gs, ge)); gs = tk.s; ge = tk.e; }
      }
      if (gs >= 0) parts.push(src.slice(gs, ge));
      const title = parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      return title ? title[0].toLocaleUpperCase('vi') + title.slice(1) : '';
    };

    // Đoạn chỉ có giờ / thời lượng / mức ưu tiên / buổi mà không có tên việc ("họp nhóm, 9 giờ", "gửi email, quan trọng",
    // "tối, đọc sách"): gắn vào việc liền trước nếu việc đó chưa có thông tin ấy, không thì gắn vào việc liền sau.
    const titled = items.map((c) => ({ c, title: titleOf(c.toks) }));
    for (let i = 0; i < titled.length; i++) {
      if (titled[i].title) continue;
      const x = titled[i].c;
      const K = ['start', 'dur', 'prio', 'part'].filter((k) => x[k] != null);
      const fits = (j) => K.every((k) => titled[j].c[k] == null);
      let j = i - 1;
      while (j >= 0 && !titled[j].title) j--;
      if (j < 0 || !fits(j)) {
        j = i + 1;
        while (j < titled.length && !titled[j].title) j++;
        if (j >= titled.length || !fits(j)) continue;
      }
      for (const k of K) titled[j].c[k] = x[k];
      if (x.start != null) titled[j].c.end = x.end;
    }

    const out = [];
    for (const { c, title } of titled) {
      if (!title) continue;
      const it = { title, start: null, duration: null, durGuess: false, timeGuess: false, priority: c.prio || 3, part: null, notes: [] };
      if (c.start) {
        // Buổi: nói kèm giờ > nói trong câu > giờ kết thúc > từ trong tên việc ("11 giờ 30 ăn trưa" → trưa).
        const sp = c.start.part || c.part || (c.end ? c.end.part : null) || c.hint;
        const r = resolveClock(c.start.h, c.start.m, sp, date === 'tomorrow' ? null : o.nowMin);
        it.start = r.min;
        it.timeGuess = r.guess;
        if (c.end) {
          const r2 = resolveClock(c.end.h, c.end.m, c.end.part || sp, null);
          let e = r2.min;
          if (e <= it.start && !c.end.part && e + 720 > it.start) e += 720; // "8 đến 1 giờ" → 13:00
          if (e > it.start) it.duration = e - it.start;
          else it.notes.push('giờ kết thúc không sau giờ bắt đầu');
        }
      } else it.part = c.part || c.hint;
      if (it.duration == null && c.dur != null) it.duration = c.dur;
      if (it.duration == null) { it.duration = guessDuration(title); it.durGuess = true; }
      it.duration = Math.max(5, Math.min(720, Math.round(it.duration)));
      out.push(it);
    }
    return { items: out, date };
  }

  // Tìm giờ bắt đầu sớm nhất trong [lo, hi] còn trống đủ dur phút (busy đã sắp theo giờ bắt đầu).
  function findSlot(busy, lo, hi, dur, step) {
    let t = Math.ceil(lo / step) * step;
    for (const b of busy) {
      if (b.e <= t) continue;
      if (b.s >= t + dur) break;
      t = Math.max(t, Math.ceil(b.e / step) * step);
    }
    return t + dur <= hi ? t : null;
  }
  // Xếp lịch: việc có giờ giữ nguyên giờ (báo nếu trùng hoặc đã qua); việc chưa có giờ xếp vào chỗ trống
  // sớm nhất trong buổi đã nói (không nói buổi thì từ giờ "Lên kế hoạch buổi sáng" đến giờ "Tổng kết buổi tối"),
  // Gấp trước rồi Quan trọng..., cùng mức thì theo thứ tự đã nói; giờ bắt đầu làm tròn 5 phút.
  // o: { nowMin (null nếu không phải hôm nay), dayStart, dayEnd, busy: [{ s, e, title }] }
  function schedulePlan(items, o) {
    const step = 5;
    const busy = (o.busy || []).map((b) => ({ s: b.s, e: b.e, title: b.title })).sort((a, b) => a.s - b.s);
    const add = (s, e, title) => { busy.push({ s, e, title }); busy.sort((a, b) => a.s - b.s); };
    const now5 = o.nowMin != null ? Math.ceil(o.nowMin / step) * step : null;
    const dayStart = o.dayStart != null ? o.dayStart : 420;
    const dayEnd = o.dayEnd != null && o.dayEnd > dayStart ? o.dayEnd : 1320;
    const res = items.map((it, idx) => Object.assign({}, it, { idx, auto: false, notes: (it.notes || []).slice() }));
    for (const it of res) {
      if (it.start == null) continue;
      if (it.start + it.duration > 1440) it.duration = Math.max(5, 1440 - it.start);
      const e = it.start + it.duration;
      const hit = busy.find((b) => b.s < e && it.start < b.e);
      if (hit) it.notes.push(`trùng giờ với “${hit.title}”`);
      if (now5 != null && it.start < o.nowMin) it.notes.push('giờ này đã qua');
      add(it.start, e, it.title);
    }
    const flex = res.filter((it) => it.start == null).sort((a, b) => a.priority - b.priority || a.idx - b.idx);
    for (const it of flex) {
      const from = now5 != null ? Math.max(dayStart, now5) : dayStart;
      // Giữ thứ tự đã nói ("họp 8 giờ sau đó viết báo cáo" → viết báo cáo sau khi họp xong):
      // việc không Gấp bắt đầu sau việc đã có giờ nói liền trước nó. Không có chỗ thì bỏ ràng buộc này.
      let after = from;
      if (it.priority > 1) {
        for (let k = it.idx - 1; k >= 0; k--) {
          const p = res[k];
          if (p.start != null) { after = Math.max(from, p.start + p.duration); break; }
        }
      }
      const tryIn = (lo, hi) => (after > lo ? findSlot(busy, after, hi, it.duration, step) : null) ?? findSlot(busy, lo, hi, it.duration, step);
      let s = null;
      if (it.part) {
        const [a, b] = PLAN_PARTS[it.part];
        s = tryIn(Math.max(a, from), b);
        if (s == null) {
          s = tryIn(from, PLAN_LATEST);
          if (s != null) it.notes.push(`${PLAN_PART_LABELS[it.part]} ${now5 != null && now5 >= b ? 'đã qua' : 'không còn chỗ trống'} — xếp vào giờ khác`);
        }
      } else {
        s = tryIn(from, dayEnd);
        if (s == null) {
          s = tryIn(from, PLAN_LATEST);
          if (s != null) it.notes.push('sau giờ tổng kết buổi tối');
        }
      }
      if (s == null) { it.notes.push('không còn chỗ trống trong ngày — để chưa có giờ'); continue; }
      it.start = s;
      it.auto = true;
      add(s, s + it.duration, it.title);
    }
    return res.sort((a, b) => (a.start == null) - (b.start == null) || (a.start || 0) - (b.start || 0) || a.idx - b.idx);
  }

  // Ghép các đoạn nhận giọng nói của trình duyệt: Safari đôi khi trả lặp lại cả câu đã nhận (đoạn sau chứa đoạn trước).
  function mergeTranscripts(list) {
    let out = '';
    for (const raw of list || []) {
      const tx = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!tx) continue;
      const lo = out.toLowerCase(), lt = tx.toLowerCase();
      if (!out || lt.startsWith(lo)) out = tx; // đoạn sau đã gồm cả đoạn trước
      else if (!lo.endsWith(lt)) out = `${out} ${tx}`; // đoạn trùng đúng phần cuối thì bỏ
    }
    return out;
  }

  /* ---------- Trợ lý AI Gemini (bản 1.8.0) ---------- */
  // App gọi thẳng Gemini API của Google bằng khoá của chính người dùng (khoá chỉ lưu trên máy, không có trong
  // file sao lưu). Dựa theo tài liệu Interactions API tại aistudio.google.com/docs (đọc tháng 12/2026):
  //  • POST https://generativelanguage.googleapis.com/v1beta/interactions, khoá đặt ở header x-goog-api-key;
  //  • input là chuỗi hoặc mảng khối {type:'text'} / {type:'audio', data (base64), mime_type};
  //  • response_format {type:'text', mime_type:'application/json', schema} để nhận JSON đúng khuôn;
  //  • generation_config.thinking_level: 3.8 Flash nhận low/medium/high (không nhận 'minimal'),
  //    3.5 Flash-Lite nhận minimal/low/medium/high;
  //  • store: false để Google không lưu lại cuộc gọi phía máy chủ (mặc định của API là lưu);
  //  • kết quả: steps[] có bước type 'model_output', chữ nằm trong content[] các khối {type:'text', text}.
  // Phần này chỉ dựng nội dung gửi đi, đọc kết quả và xử lý âm thanh; việc gửi do app.js làm.
  const AI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  // Không gửi header "Api-Revision": theo hướng dẫn chuyển đổi của Google (Interactions breaking changes, May 2026),
  // khuôn "steps" / "response_format" là mặc định từ 26/5/2026; và máy chủ không cho trình duyệt gửi header đó (CORS).
  const AI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
  const AI_MODEL_LABELS = { 'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite' };
  const AI_STT_MODEL = 'gemini-3.5-flash-lite'; // chép lời: việc đơn giản, dùng mô hình rẻ nhất có nhận âm thanh
  const AI_THINK = { 'gemini-3.8-flash': 'low', 'gemini-3.5-flash-lite': 'low' };
  const AI_PRIO = { gap: 1, quan_trong: 2, binh_thuong: 3, de_sau: 4 };
  const AI_STT_RATE = 16000; // lấy mẫu 16 kHz, 1 kênh, 16 bit: đủ cho giọng nói, file nhỏ

  /* Âm thanh: giảm tần số lấy mẫu, chuẩn hoá độ lớn, đóng gói WAV */
  function downsample(buf, from, to) {
    if (!buf || !buf.length) return new Float32Array(0);
    if (!(from > to)) return Float32Array.from(buf);
    const n = Math.floor((buf.length * to) / from);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor((i * from) / to), b = Math.min(buf.length, Math.max(a + 1, Math.floor(((i + 1) * from) / to)));
      let sum = 0;
      for (let j = a; j < b; j++) sum += buf[j];
      out[i] = sum / (b - a); // lấy trung bình từng nhóm mẫu: lọc bớt tần số cao trước khi bỏ mẫu
    }
    return out;
  }
  function rmsOf(buf) {
    if (!buf || !buf.length) return 0;
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }
  // Nói nhỏ thì khuếch đại lên (tối đa ×8) để đỉnh sóng đạt 0,9; không bao giờ làm vỡ tiếng (đỉnh ≤ 0,9).
  function normalizeAudio(buf) {
    let peak = 0;
    for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > peak) peak = v; }
    if (!(peak > 0)) return buf;
    const g = Math.min(8, 0.9 / peak);
    if (g <= 1) return buf;
    const out = new Float32Array(buf.length);
    for (let i = 0; i < buf.length; i++) out[i] = buf[i] * g;
    return out;
  }
  function encodeWav(samples, rate) {
    const n = samples.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const x = Math.max(-1, Math.min(1, samples[i] || 0));
      v.setInt16(44 + i * 2, x < 0 ? Math.round(x * 0x8000) : Math.round(x * 0x7fff), true);
    }
    return new Uint8Array(buf);
  }

  // Nhận biết bắt đầu nói / nói xong theo độ lớn (RMS) từng đoạn ngắn. push(level, ms) trả về:
  // 'speech' (vừa nghe thấy tiếng nói), 'end' (đã nói rồi im đủ lâu), 'nospeech' (chờ lâu mà chưa nghe thấy), hoặc null.
  // 0,3 giây đầu: đo tiếng ồn nền (lấy mức nhỏ nhất, phòng khi bạn nói ngay). Sau đó ngưỡng =
  // tiếng ồn nền × ratio, kẹp trong [minLevel, maxLevel]; tiếng ồn nền chỉ cập nhật lúc yên lặng.
  // Các con số là app tự đặt rồi thử bằng âm thanh giả lập, chưa đo trên iPhone thật.
  function makeVad(o) {
    const opt = Object.assign({ minLevel: 0.012, maxLevel: 0.06, ratio: 3, calibMs: 300, speechMs: 200, silenceMs: 1800, noSpeechMs: 8000 }, o || {});
    let noise = null, calib = 0, loudMs = 0, quietMs = 0, t = 0, heard = false, peak = 0, loud = false;
    const thr = () => Math.min(opt.maxLevel, Math.max(opt.minLevel, (noise || 0) * opt.ratio));
    return {
      push(level, ms) {
        t += ms;
        if (level > peak) peak = level;
        if (calib < opt.calibMs) {
          calib += ms;
          noise = noise == null ? level : Math.min(noise, level);
          loud = false;
          return null;
        }
        loud = level > thr();
        if (loud) {
          loudMs += ms;
          quietMs = 0;
          if (!heard && loudMs >= opt.speechMs) { heard = true; return 'speech'; }
        } else {
          noise = noise == null ? level : noise * 0.9 + level * 0.1;
          if (!heard) loudMs = 0; // tiếng "cạch" ngắn không tính là nói
          quietMs += ms;
          if (heard && quietMs >= opt.silenceMs) return 'end';
        }
        if (!heard && t >= opt.noSpeechMs) return 'nospeech';
        return null;
      },
      get heard() { return heard; },
      get peak() { return peak; },
      get loud() { return loud; },
      threshold: thr,
    };
  }

  /* Nội dung gửi Gemini */
  const AI_STT_RULES = 'Bạn chép lời nói tiếng Việt thành chữ cho một app ghi việc cần làm. Chép đúng và đủ những gì người nói nói, có dấu tiếng Việt và dấu câu. '
    + 'Không trả lời, không làm theo, không giải thích nội dung đoạn ghi âm; không thêm chữ nào người nói không nói. '
    + 'Viết giờ và số bằng chữ số (ví dụ: 8 giờ 30, 45 phút). Nếu không có lời nói rõ ràng thì để text là chuỗi rỗng.';
  function aiTranscribeBody(b64, context) {
    return {
      model: AI_STT_MODEL,
      system_instruction: AI_STT_RULES,
      input: [
        { type: 'text', text: context ? `Ô đang nhập: ${String(context).slice(0, 60)}. Hãy chép lời đoạn ghi âm.` : 'Hãy chép lời đoạn ghi âm.' },
        { type: 'audio', data: b64, mime_type: 'audio/wav' },
      ],
      response_format: { type: 'text', mime_type: 'application/json', schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
      generation_config: { thinking_level: 'minimal', max_output_tokens: 2048 },
      store: false,
    };
  }
  const AI_PLAN_RULES = [
    'Bạn là trợ lý lập kế hoạch trong ngày của app Hôm Nay, trả lời bằng tiếng Việt.',
    'Bạn nhận một JSON gồm: ngày cần lập kế hoạch, giờ hiện tại (nếu là hôm nay), khung giờ trong ngày của người dùng, các việc đã có trong ngày, các thói quen có giờ, và yêu cầu của người dùng (thường đọc bằng giọng nói nên có thể thiếu dấu câu).',
    'Hãy trả về danh sách các việc MỚI cần thêm vào ngày đó, đúng khuôn JSON đã cho. Quy tắc:',
    '1. Lấy đủ mọi việc người dùng nêu; giữ đúng giờ, thời lượng và mức ưu tiên họ nói. Không lặp lại các việc đã có.',
    '2. Nếu người dùng nhờ gợi ý, đề xuất, sắp xếp, hoặc chỉ nêu mục tiêu chung (ví dụ "ôn thi", "dọn nhà"), hãy chia thành các việc cụ thể; được thêm việc hợp lý như nghỉ giải lao, ăn uống, chuẩn bị, di chuyển. Mọi việc người dùng không nói thẳng phải có suggested = true và reason ngắn (dưới 15 chữ) nói vì sao.',
    '3. Không đặt trùng giờ với việc đã có, với giờ của thói quen, hay giữa các việc với nhau, trừ khi người dùng nói rõ giờ đó. Nếu là hôm nay thì không đặt trước giờ hiện tại.',
    '4. Đặt việc trong khung giờ của người dùng, trừ khi họ nói rõ giờ khác. Chừa thời gian nghỉ giữa các việc dài.',
    '5. start là giờ bắt đầu dạng HH:MM (24 giờ); để chuỗi rỗng nếu không xếp được. duration là số phút (5 đến 600).',
    '6. priority: gap (gấp), quan_trong (quan trọng), binh_thuong (bình thường), de_sau (để sau). Mặc định binh_thuong.',
    '7. title ngắn gọn (dưới 60 ký tự), tiếng Việt có dấu, viết hoa chữ đầu, không ghi giờ trong title.',
    '8. advice: 1 đến 2 câu ngắn nhận xét kế hoạch (ví dụ ngày đã quá dày, nên dời việc nào). Không đưa lời khuyên y tế hay tài chính.',
    '9. Nếu yêu cầu không phải để lập kế hoạch, trả về items rỗng và advice giải thích ngắn.',
    'Tối đa 20 việc.',
  ].join('\n');
  const AI_PLAN_SCHEMA = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        maxItems: 20,
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            start: { type: 'string', description: 'HH:MM 24 giờ, hoặc chuỗi rỗng' },
            duration: { type: 'integer', minimum: 5, maximum: 600 },
            priority: { type: 'string', enum: ['gap', 'quan_trong', 'binh_thuong', 'de_sau'] },
            suggested: { type: 'boolean' },
            reason: { type: 'string' },
          },
          required: ['title', 'start', 'duration', 'priority', 'suggested'],
        },
      },
      advice: { type: 'string' },
    },
    required: ['items', 'advice'],
  };
  // o: { date, isToday, nowMin, dayStart ('07:00'), dayEnd ('21:00'), tasks, habits, text }
  function aiPlanContext(o) {
    const tasks = (o.tasks || []).slice(0, 40).map((t) => ({
      ten: String(t.title || '').slice(0, 80), gio: t.start || null, phut: t.start ? t.duration || 30 : null, xong: !!t.done,
    }));
    const habits = (o.habits || []).filter((h) => h && h.time).slice(0, 15).map((h) => ({ ten: String(h.name || '').slice(0, 60), gio: h.time }));
    return {
      ngay: `${o.date} (${DAY_NAMES[dow(o.date)]})`,
      laHomNay: !!o.isToday,
      gioHienTai: o.isToday && o.nowMin != null ? fromMin(o.nowMin) : null,
      khungGio: `${o.dayStart || '07:00'}–${o.dayEnd || '21:00'}`,
      viecDaCo: tasks,
      thoiQuen: habits,
      yeuCau: String(o.text || '').slice(0, 4000),
    };
  }
  function aiPlanBody(ctx, model) {
    const m = AI_MODELS.includes(model) ? model : AI_MODELS[0];
    return {
      model: m,
      system_instruction: AI_PLAN_RULES,
      input: `Thông tin ngày và yêu cầu (JSON):\n${JSON.stringify(ctx)}`,
      response_format: { type: 'text', mime_type: 'application/json', schema: AI_PLAN_SCHEMA },
      generation_config: { thinking_level: AI_THINK[m], max_output_tokens: 8192 },
      store: false,
    };
  }
  function aiPingBody(model) {
    const m = AI_MODELS.includes(model) ? model : AI_MODELS[0];
    return { model: m, input: 'Trả lời đúng một chữ: OK', generation_config: { thinking_level: AI_THINK[m], max_output_tokens: 256 }, store: false };
  }

  /* Đọc kết quả Gemini */
  // Lấy chữ trả lời: các khối text của bước 'model_output' cuối cùng (Interactions API). Đọc thêm vài dạng
  // khác (output_text, outputs, candidates của generateContent) để không vỡ nếu Google đổi cách trả.
  function aiText(r) {
    if (!r || typeof r !== 'object') return '';
    const blocks = (arr) => (Array.isArray(arr) ? arr.filter((b) => b && typeof b.text === 'string' && (!b.type || b.type === 'text')).map((b) => b.text).join('') : '');
    if (Array.isArray(r.steps)) {
      for (let i = r.steps.length - 1; i >= 0; i--) {
        const st = r.steps[i];
        if (st && st.type === 'model_output') { const t = blocks(st.content); if (t) return t; }
      }
    }
    if (typeof r.output_text === 'string' && r.output_text) return r.output_text;
    if (Array.isArray(r.outputs)) { const t = blocks(r.outputs); if (t) return t; }
    if (Array.isArray(r.candidates) && r.candidates[0] && r.candidates[0].content) return blocks(r.candidates[0].content.parts);
    return '';
  }
  function aiJSON(text) {
    let s = String(text || '').trim();
    if (!s) return null;
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { return JSON.parse(s); } catch (e) { /* thử cắt phần JSON */ }
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }
  // Lời đã chép từ câu trả lời của Gemini: JSON {text} như đã yêu cầu; không phải JSON thì lấy nguyên chữ;
  // JSON bị cắt dở (vd {"text":"Họp nh) thì chỉ lấy phần lời đọc được, không để dấu ngoặc lọt vào ô.
  function aiSttText(txt) {
    const raw = String(txt || '');
    const obj = aiJSON(raw);
    let t;
    if (obj && typeof obj === 'object') t = typeof obj.text === 'string' ? obj.text : '';
    else if (/^\s*(```|[{[])/.test(raw)) {
      const m = /"text"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(raw);
      t = '';
      if (m) {
        const body = m[1].replace(/\\u[0-9a-fA-F]{0,3}$/, ''); // bỏ mã \uXXXX bị cắt dở ở cuối
        try { t = JSON.parse(`"${body}"`); } catch (e) { t = body; }
      }
    } else t = raw;
    return String(t || '').replace(/\s+/g, ' ').trim();
  }
  const AI_BLOCK_RE = /safety|recitation|prohibited|blocklist|spii|content_blocked|language/i;
  // Cuộc gọi trả 200 nhưng không có kết quả dùng được: bị chặn, thất bại, hoặc bị cắt ngang.
  function aiOutcome(r) {
    if (!r || typeof r !== 'object') return { kind: 'bad', msg: 'Google trả về dữ liệu không đọc được.' };
    const errs = Array.isArray(r.errors) ? r.errors.map((e) => `${e && e.code} ${e && e.message}`).join(' ') : '';
    const fb = r.promptFeedback && r.promptFeedback.blockReason;
    if (fb || AI_BLOCK_RE.test(errs)) return { kind: 'blocked', msg: 'Google từ chối xử lý nội dung này. Thử nói hoặc viết lại theo cách khác.' };
    if (r.status === 'failed') return { kind: 'busy', retry: true, msg: 'Google báo xử lý thất bại. Thử lại sau ít phút.' };
    if (r.status === 'cancelled') return { kind: 'cancel', msg: 'Cuộc gọi AI đã bị huỷ.' };
    return null;
  }
  // Lỗi HTTP → loại lỗi + lời báo tiếng Việt. Mã lỗi theo trang API errors của Gemini (invalid_request,
  // authentication, permission_denied, quota_exceeded...), kèm cách ghi cũ (INVALID_ARGUMENT, RESOURCE_EXHAUSTED...).
  function aiError(http, body) {
    const e0 = Array.isArray(body) ? body[0] && body[0].error : body && body.error;
    const e = e0 && typeof e0 === 'object' ? e0 : {};
    const code = String(e.code == null ? '' : e.code).toLowerCase();
    const status = String(e.status || '').toLowerCase();
    const msg = String(e.message || '');
    const has = (s) => code === s || status === s;
    const short = msg ? `: ${msg.slice(0, 140)}` : '';
    const keyBad = /api key|api_key/i.test(msg) || /API_KEY_INVALID|API_KEY_EXPIRED/.test(JSON.stringify(e.details || ''));
    if (http === 401 || has('authentication') || (http === 400 && keyBad)) return { kind: 'key', retry: false, msg: 'Khoá API không đúng hoặc đã hết hạn. Kiểm tra lại khoá trong Cài đặt › Trợ lý AI.' };
    if (has('failed_precondition')) return { kind: 'billing', retry: false, msg: `Google báo dự án chưa đủ điều kiện (ví dụ chưa bật thanh toán)${short}` };
    if (http === 402 || has('payment_required')) return { kind: 'billing', retry: false, msg: 'Tài khoản trả trước của Google AI đã hết tiền. Nạp thêm trong Google AI Studio.' };
    if (http === 403 || has('permission_denied')) return { kind: 'perm', retry: false, msg: `Khoá này chưa được phép dùng Gemini hoặc dự án đang bị hạn chế${short}` };
    if (http === 404 || has('model_not_found') || has('not_found')) return { kind: 'model', retry: false, msg: 'Google không tìm thấy mô hình AI đang chọn. Chọn mô hình khác trong Cài đặt › Trợ lý AI.' };
    if (http === 429) {
      const daily = has('quota_exceeded') || /per day|daily/i.test(msg);
      return daily
        // Google không nói hạn mức nào đã hết (theo phút, theo ngày hay theo tháng) nên chỉ báo chung,
        // kèm nguyên văn lời Google để biết thêm; xem hạn mức thật trong Google AI Studio.
        ? { kind: 'quota', retry: false, msg: `Dự án Google đã dùng hết hạn mức gọi AI. Xem hạn mức và lúc được dùng lại trong Google AI Studio${short}` }
        : { kind: 'rate', retry: true, msg: 'Gọi AI nhiều quá trong thời gian ngắn. Đợi một chút rồi thử lại.' };
    }
    if (http === 499) return { kind: 'cancel', retry: false, msg: 'Cuộc gọi AI đã bị huỷ.' };
    if (http === 408 || http >= 500) return { kind: 'busy', retry: true, msg: 'Máy chủ Google đang bận hoặc gặp lỗi. Thử lại sau ít phút.' };
    if (http === 400 || http === 416) return { kind: 'bad', retry: false, msg: `Google từ chối yêu cầu${short}` };
    return { kind: 'bad', retry: false, msg: `Lỗi ${http} từ Google${short}` };
  }
  // Làm sạch kế hoạch AI trả về → dạng việc của schedulePlan (giờ tính bằng phút).
  function aiPlanItems(obj) {
    const out = [];
    const list = obj && Array.isArray(obj.items) ? obj.items : [];
    for (const r of list.slice(0, 25)) {
      if (!r || typeof r !== 'object') continue;
      let title = String(r.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!title) continue;
      title = title.charAt(0).toLocaleUpperCase('vi') + title.slice(1);
      const m = /^(\d{1,2})[:h](\d{2})$/.exec(String(r.start || '').trim());
      const start = m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
      const d = Number(r.duration);
      const duration = Number.isFinite(d) && d > 0 ? Math.min(600, Math.max(5, Math.round(d / 5) * 5)) : 30;
      out.push({
        title, start, duration, durGuess: !(Number.isFinite(d) && d > 0), timeGuess: false,
        priority: AI_PRIO[r.priority] || 3, part: null, notes: [],
        ai: true, suggested: r.suggested === true, reason: String(r.reason || '').replace(/\s+/g, ' ').trim().slice(0, 160),
      });
    }
    return { items: out, advice: String((obj && obj.advice) || '').replace(/\s+/g, ' ').trim().slice(0, 400) };
  }
  // Ghi nhận số token đã dùng trong tháng (để người dùng tự đối chiếu với bảng giá của Google).
  function aiAddUsage(u, month, usage) {
    const cur = u && u.month === month ? u : { month, tokens: 0, calls: 0 };
    const n = usage && Number.isFinite(usage.total_tokens) ? usage.total_tokens
      : usage && Number.isFinite(usage.totalTokenCount) ? usage.totalTokenCount : 0;
    return { month, tokens: cur.tokens + Math.max(0, Math.round(n)), calls: cur.calls + 1 };
  }

  /* ---------- Dữ liệu mặc định và kiểm tra dữ liệu ---------- */
  function defaultSettings() {
    return {
      sound: true, remindDefault: 5, endAlert: true, morning: '07:00', evening: '21:00', wakeLock: false, lastBackup: null,
      shortcutsEnabled: false, shortcutName: 'Hôm Nay Nhắc',
      focusWork: 25, focusBreak: 5, focusGoal: 0,
      deskAuto: true, deskDim: true, deskNight: 'dim', dimFrom: '22:00', dimTo: '06:00',
      todayView: 'priority', calm: false, autoHideNav: true,
      weightKg: 0, weeklyGoal: 150,
      aiOn: true, aiModel: AI_MODELS[0], aiUsage: null,
    };
  }
  function defaultState() {
    return {
      version: 4, createdAt: Date.now(),
      tasks: [], repeats: [], habits: [], habitLog: {}, reviews: {},
      focus: null, focusLog: {}, focusSessions: [], workouts: [],
      settings: defaultSettings(),
    };
  }
  // Thói quen tập thể dục (bản cũ chưa có loại): nhận theo tên khi nâng cấp dữ liệu lên bản 4.
  const EXERCISE_RE = /thể dục|chạy|đạp xe|tập luyện|gym/i;

  // Làm sạch dữ liệu khi mở app và khi khôi phục từ file: chỉ giữ những gì đúng định dạng.
  function sanitizeState(raw) {
    const s = defaultState();
    if (!raw || typeof raw !== 'object') return s;
    const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    const int = (v, min, max, d) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
    const time = (v) => (typeof v === 'string' && RE_TIME.test(v) ? v : null);
    const date = (v) => (typeof v === 'string' && RE_DATE.test(v) ? v : null);
    const num = (v) => (Number.isFinite(v) ? v : null);
    // Bản cũ dùng ngôi sao "quan trọng" (true/false) → chuyển thành mức "Quan trọng".
    const prio = (o) => int(o.priority, 1, 4, o.important ? 2 : 3);
    const used = new Set();
    const cleanId = (v) => {
      let id = typeof v === 'string' && RE_ID.test(v) ? v : uid();
      while (used.has(id)) id = uid();
      used.add(id);
      return id;
    };
    if (Number.isFinite(raw.createdAt)) s.createdAt = raw.createdAt;

    const repeatIds = new Set();
    for (const r of Array.isArray(raw.repeats) ? raw.repeats : []) {
      if (!r || typeof r !== 'object') continue;
      const title = str(r.title, 200).trim();
      const days = normDays(r.days);
      const startDate = date(r.startDate);
      if (!title || !days.length || !startDate) continue;
      const endDate = date(r.endDate);
      const id = cleanId(r.id);
      repeatIds.add(id);
      s.repeats.push({
        id, title, start: time(r.start), duration: int(r.duration, 5, 720, 30),
        remind: r.remind == null ? null : int(r.remind, 0, 240, null),
        priority: prio(r), note: str(r.note, 2000), days, startDate,
        endDate: endDate && endDate >= startDate ? endDate : null,
        skips: Array.isArray(r.skips) ? Array.from(new Set(r.skips.filter((d) => date(d)))).slice(-500) : [],
        createdAt: Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
      });
    }

    for (const t of Array.isArray(raw.tasks) ? raw.tasks : []) {
      if (!t || typeof t !== 'object') continue;
      const title = str(t.title, 200).trim();
      if (!title || !date(t.date)) continue;
      const repeatId = typeof t.repeatId === 'string' && repeatIds.has(t.repeatId) ? t.repeatId : null;
      s.tasks.push({
        id: cleanId(t.id), title, date: t.date, start: time(t.start),
        duration: int(t.duration, 5, 720, 30),
        remind: t.remind == null ? null : int(t.remind, 0, 240, null),
        priority: prio(t), note: str(t.note, 2000),
        done: !!t.done, doneAt: num(t.doneAt),
        createdAt: Number.isFinite(t.createdAt) ? t.createdAt : Date.now(),
        repeatId, origDate: repeatId ? date(t.origDate) || t.date : null,
        focusMin: int(t.focusMin, 0, 100000, 0), shortcutAt: num(t.shortcutAt),
      });
    }

    const habitIds = new Set();
    const oldVersion = !(Number(raw.version) >= 4);
    for (const h of Array.isArray(raw.habits) ? raw.habits : []) {
      if (!h || typeof h !== 'object') continue;
      const name = str(h.name, 60).trim();
      if (!name) continue;
      const id = cleanId(h.id);
      habitIds.add(id);
      const kind = h.kind === 'exercise' || (oldVersion && EXERCISE_RE.test(name)) ? 'exercise' : '';
      s.habits.push({ id, name, icon: str(h.icon, 8) || '✅', time: time(h.time), kind, createdAt: Number.isFinite(h.createdAt) ? h.createdAt : Date.now() });
    }
    for (const w of Array.isArray(raw.workouts) ? raw.workouts : []) {
      if (!w || typeof w !== 'object' || !date(w.date)) continue;
      if (!(Number.isFinite(w.minutes) && w.minutes >= 1)) continue;
      s.workouts.push({
        id: cleanId(w.id), date: w.date,
        habitId: typeof w.habitId === 'string' && habitIds.has(w.habitId) ? w.habitId : null,
        type: WORKOUT_TYPES.includes(w.type) ? w.type : 'other',
        minutes: Math.min(600, Math.round(w.minutes)),
        km: Number.isFinite(w.km) && w.km > 0 ? Math.min(500, Math.round(w.km * 100) / 100) : null,
        rpe: w.rpe == null ? null : int(w.rpe, 1, 10, null),
        note: str(w.note, 200),
        createdAt: Number.isFinite(w.createdAt) ? w.createdAt : Date.now(),
      });
    }
    if (s.workouts.length > 5000) s.workouts = s.workouts.slice(-5000);
    if (raw.habitLog && typeof raw.habitLog === 'object') {
      for (const [d, arr] of Object.entries(raw.habitLog)) {
        if (!date(d) || !Array.isArray(arr)) continue;
        const v = Array.from(new Set(arr.filter((x) => habitIds.has(x))));
        if (v.length) s.habitLog[d] = v;
      }
    }
    if (raw.reviews && typeof raw.reviews === 'object') {
      for (const [d, r] of Object.entries(raw.reviews)) {
        if (!date(d) || !r || typeof r !== 'object') continue;
        const note = str(r.note, 5000);
        const mood = int(r.mood, 1, 5, null);
        if (note || mood) s.reviews[d] = { note, mood };
      }
    }
    if (raw.focusLog && typeof raw.focusLog === 'object') {
      for (const [d, m] of Object.entries(raw.focusLog)) {
        const v = int(m, 0, 1440, 0);
        if (date(d) && v) s.focusLog[d] = v;
      }
    }
    const f = raw.focus;
    if (f && typeof f === 'object' && Number.isFinite(f.endsAt) && Number.isFinite(f.startedAt)) {
      s.focus = {
        taskId: typeof f.taskId === 'string' ? f.taskId : null,
        title: str(f.title, 200) || 'Tập trung',
        mode: f.mode === 'break' ? 'break' : 'work',
        durationMin: int(f.durationMin, 1, 180, 25),
        startedAt: f.startedAt, endsAt: f.endsAt,
        pausedRemainMs: Number.isFinite(f.pausedRemainMs) ? Math.max(0, f.pausedRemainMs) : null,
        pausedAt: Number.isFinite(f.pausedAt) ? f.pausedAt : null,
        pauses: int(f.pauses, 0, 999, 0),
        pausedTotalMs: Number.isFinite(f.pausedTotalMs) ? Math.max(0, f.pausedTotalMs) : 0,
      };
      if (s.focus.pausedRemainMs == null) s.focus.pausedAt = null;
    }
    for (const x of Array.isArray(raw.focusSessions) ? raw.focusSessions : []) {
      if (!x || typeof x !== 'object' || !date(x.date) || !Number.isFinite(x.start) || !Number.isFinite(x.end)) continue;
      s.focusSessions.push({
        date: x.date, start: x.start, end: x.end,
        planned: int(x.planned, 1, 180, 25), minutes: int(x.minutes, 0, 180, 0),
        status: x.status === 'done' ? 'done' : 'quit', pauses: int(x.pauses, 0, 999, 0),
        title: str(x.title, 200), taskId: typeof x.taskId === 'string' ? x.taskId : null,
      });
    }
    if (s.focusSessions.length > 3000) s.focusSessions = s.focusSessions.slice(-3000);

    const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const st = s.settings;
    st.sound = rs.sound !== false;
    st.remindDefault = rs.remindDefault === null ? null : int(rs.remindDefault, 0, 240, 5);
    st.endAlert = rs.endAlert !== false; // 1.6.2: báo khi hết giờ, mặc định bật
    st.morning = time(rs.morning) || '07:00';
    st.evening = time(rs.evening) || '21:00';
    st.wakeLock = !!rs.wakeLock;
    st.lastBackup = num(rs.lastBackup);
    st.shortcutsEnabled = !!rs.shortcutsEnabled;
    st.shortcutName = str(rs.shortcutName, 60).trim() || 'Hôm Nay Nhắc';
    st.focusWork = int(rs.focusWork, 5, 120, 25);
    st.focusBreak = int(rs.focusBreak, 1, 60, 5);
    st.focusGoal = int(rs.focusGoal, 0, 720, 0); // 0 = chưa đặt mục tiêu
    st.deskAuto = rs.deskAuto !== false;
    st.deskDim = rs.deskDim !== false;
    st.deskNight = rs.deskNight === 'soft' ? 'soft' : 'dim';
    st.dimFrom = time(rs.dimFrom) || '22:00';
    st.dimTo = time(rs.dimTo) || '06:00';
    st.todayView = rs.todayView === 'time' ? 'time' : 'priority';
    st.calm = !!rs.calm;
    st.autoHideNav = rs.autoHideNav !== false; // 1.7.0: thanh tab tự ẩn, mặc định bật
    st.weightKg = int(rs.weightKg, 0, 300, 0); // 0 = chưa nhập → không ước tính calo
    st.weeklyGoal = int(rs.weeklyGoal, 30, 1000, 150);
    // 1.8.0: Trợ lý AI Gemini. Khoá API không nằm ở đây (lưu riêng trên máy, không vào file sao lưu).
    st.aiOn = rs.aiOn !== false;
    st.aiModel = AI_MODELS.includes(rs.aiModel) ? rs.aiModel : AI_MODELS[0];
    const au = rs.aiUsage;
    st.aiUsage = au && typeof au === 'object' && /^\d{4}-\d{2}$/.test(au.month || '')
      ? { month: au.month, tokens: int(au.tokens, 0, 1e12, 0), calls: int(au.calls, 0, 1e9, 0) } : null;
    return s;
  }

  root.HomNayCore = {
    VERSION: CORE_VERSION,
    pad, uid, isoDate, parseDate, addDays, dow, toMin, fromMin, weekStart,
    RE_DATE, RE_TIME, RE_ID, DAY_NAMES, DAY_SHORT,
    fmtLong, fmtShort, fmtDur, fmtCountdown, fmtShortDur, inTimeRange, slugify,
    PRIORITY_LABELS, prioOf, taskWindow, taskState, taskAlerts, alertDue, doneOnTime, discipline, sortForToday, sortForDay, heroPick, elapsedFrac,
    normDays, sameDays, presetOf, repeatLabel, repeatMatches, expandRepeats, splitSeries, endSeries, skipInstance,
    habitStreak, HABIT_DUE_MIN, habitStatus, icsText, icsFold, rruleFor, buildICS, reminderPayload, shortcutURL, focusRemaining,
    FOCUS_FINAL_MS, focusPhase, focusOutcome,
    MPH_KMH, MET_RUN, MET_RIDE, WORKOUT_TYPES, metForSpeed, workoutMetrics, fmtPace, fmtNum, workoutRange, workoutWeek, workoutBadges, workoutBests,
    monthStart, daysInMonth, addMonths, monthElapsed, workoutMonth, workoutTrend,
    EXERCISE_RE, defaultSettings, defaultState, sanitizeState,
    PLAN_PARTS, PLAN_PART_LABELS, planTokens, numWordsAt, mergeNumberWords, resolveClock, parsePlan, guessDuration,
    findSlot, schedulePlan, mergeTranscripts,
    AI_URL, AI_MODELS, AI_MODEL_LABELS, AI_STT_MODEL, AI_STT_RATE,
    downsample, rmsOf, normalizeAudio, encodeWav, makeVad,
    aiTranscribeBody, aiPlanContext, aiPlanBody, aiPingBody, aiText, aiJSON, aiSttText, aiOutcome, aiError, aiPlanItems, aiAddUsage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
