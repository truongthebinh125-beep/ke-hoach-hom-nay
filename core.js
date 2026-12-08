/*
 * Hôm Nay — phần lõi: ngày giờ, việc lặp lại, file Lịch, Phím tắt, kiểm tra dữ liệu.
 * Không đụng tới giao diện nên dùng chung được cho app và bộ kiểm thử (tests/).
 */
(function (root) {
  'use strict';

  // Phải giống APP_VERSION trong app.js và VERSION trong sw.js (xem sw.js).
  const CORE_VERSION = '1.6.3';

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

  /* ---------- Dữ liệu mặc định và kiểm tra dữ liệu ---------- */
  function defaultSettings() {
    return {
      sound: true, remindDefault: 5, endAlert: true, morning: '07:00', evening: '21:00', wakeLock: false, lastBackup: null,
      shortcutsEnabled: false, shortcutName: 'Hôm Nay Nhắc',
      focusWork: 25, focusBreak: 5, focusGoal: 0,
      deskAuto: true, deskDim: true, deskNight: 'dim', dimFrom: '22:00', dimTo: '06:00',
      todayView: 'priority', calm: false,
      weightKg: 0, weeklyGoal: 150,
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
    st.weightKg = int(rs.weightKg, 0, 300, 0); // 0 = chưa nhập → không ước tính calo
    st.weeklyGoal = int(rs.weeklyGoal, 30, 1000, 150);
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
  };
})(typeof window !== 'undefined' ? window : globalThis);
