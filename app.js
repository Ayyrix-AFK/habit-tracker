(() => {
  'use strict';

  const LS_KEY = 'habit-tracker:v1';
  const COLORS = ['#4ade80', '#38bdf8', '#a78bfa', '#fbbf24', '#fb7185', '#2dd4bf'];
  const DAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (iso, delta) => { const d = parseISO(iso); d.setDate(d.getDate() + delta); return toISO(d); };
  const isoWeekday = iso => { const day = parseISO(iso).getDay(); return day === 0 ? 7 : day; };
  const uid = () => 'h_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p.habits) && p.logs && typeof p.logs === 'object') return p;
      }
    } catch {}
    const empty = { habits: [], logs: {} };
    save(empty);
    return empty;
  }

  const USE_API = ['localhost', '127.0.0.1'].includes(location.hostname);
  async function apiReq(url, method = 'GET', body = null) {
    if (!USE_API) return null;
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      console.warn('API sync:', e.message);
      return null;
    }
  }

  function save(data = db) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch {}
  }

  async function syncFromServer() {
    const remote = await apiReq('/api/state');
    if (!remote || !Array.isArray(remote.habits)) return;
    db = { habits: remote.habits, logs: remote.logs || {} };
    save();
    renderAll();
  }

  let db = load();
  let selectedDate = toISO(new Date());
  let showAllDays = false;
  let editingId = null;
  let formColor = COLORS[0];
  let formDays = [1, 2, 3, 4, 5, 6, 7];
  let confirmCb = null;

  const prevDayBtn = $('prevDayBtn');
  const nextDayBtn = $('nextDayBtn');
  const todayBtn = $('todayBtn');
  const dateInput = $('dateInput');
  const dateLabel = $('dateLabel');
  const settingsBtn = $('settingsBtn');
  const settingsPop = $('settingsPop');
  const importFile = $('importFile');
  const dayDoneVal = $('dayDoneVal');
  const dayDoneSub = $('dayDoneSub');
  const dayRing = $('dayRing');
  const dayPct = $('dayPct');
  const weekPctVal = $('weekPctVal');
  const weekPctSub = $('weekPctSub');
  const weekBar = $('weekBar');
  const bestStreakVal = $('bestStreakVal');
  const bestStreakSub = $('bestStreakSub');
  const listDateTitle = $('listDateTitle');
  const showAllToggle = $('showAllToggle');
  const habitList = $('habitList');
  const emptyHabits = $('emptyHabits');
  const heatmapGrid = $('heatmapGrid');
  const heatmapHint = $('heatmapHint');
  const heatmapLegend = $('heatmapLegend');
  const archiveCount = $('archiveCount');
  const archiveList = $('archiveList');
  const archiveEmpty = $('archiveEmpty');
  const habitDialog = $('habitDialog');
  const habitForm = $('habitForm');
  const dlgTitle = $('dlgTitle');
  const dlgSubmit = $('dlgSubmit');
  const fTitle = $('fTitle');
  const fGoal = $('fGoal');
  const fError = $('fError');
  const colorPicker = $('colorPicker');
  const daysPicker = $('daysPicker');
  const confirmDialog = $('confirmDialog');
  const confirmTitle = $('confirmTitle');
  const confirmText = $('confirmText');
  const confirmOk = $('confirmOk');
  const toastsEl = $('toasts');

  function toast(msg, action = null) {
    const el = document.createElement('div');
    el.className = 'toast';
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);
    if (action) {
      const btn = document.createElement('button');
      btn.className = 'toast-act';
      btn.type = 'button';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { action.fn(); el.remove(); });
      el.appendChild(btn);
    }
    toastsEl.appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }

  function isDone(habitId, iso) {
    return Array.isArray(db.logs[iso]) && db.logs[iso].includes(habitId);
  }

  function toggleHabitLog(habitId, iso) {
    const list = Array.isArray(db.logs[iso]) ? [...db.logs[iso]] : [];
    const idx = list.indexOf(habitId);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(habitId);
    if (list.length) db.logs[iso] = list;
    else delete db.logs[iso];
    save();
    apiReq('/api/logs/toggle', 'POST', { habitId, date: iso });
    renderAll();
  }

  function calcStreaks(habit, refDate) {
    let cur = 0;
    let d = refDate;
    for (let i = 0; i < 365; i++) {
      const scheduled = habit.daysOfWeek.includes(isoWeekday(d));
      if (scheduled) {
        if (isDone(habit.id, d)) cur++;
        else if (i === 0) { /* today not yet done doesn't break streak from yesterday */ }
        else break;
      }
      d = addDays(d, -1);
    }
    let best = cur;
    let run = 0;
    const allDates = Object.keys(db.logs).sort();
    if (allDates.length) {
      const start = allDates[0] < habit.createdAt ? allDates[0] : habit.createdAt;
      let cursor = start;
      while (cursor <= refDate) {
        if (habit.daysOfWeek.includes(isoWeekday(cursor))) {
          if (isDone(habit.id, cursor)) {
            run++;
            if (run > best) best = run;
          } else {
            run = 0;
          }
        }
        cursor = addDays(cursor, 1);
      }
    }
    return { cur, best };
  }

  function formatHumanDate(iso) {
    const today = toISO(new Date());
    if (iso === today) return 'Сегодня';
    if (iso === addDays(today, -1)) return 'Вчера';
    const d = parseISO(iso);
    return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
  }

  function renderHeader() {
    const today = toISO(new Date());
    dateInput.value = selectedDate;
    dateInput.max = today;
    dateLabel.textContent = formatHumanDate(selectedDate);
    todayBtn.classList.toggle('active', selectedDate === today);
    nextDayBtn.disabled = selectedDate >= today;
    listDateTitle.textContent = formatHumanDate(selectedDate).toLowerCase();
  }

  function renderMetrics() {
    const active = db.habits.filter(h => !h.archived);
    const wd = isoWeekday(selectedDate);
    const scheduled = active.filter(h => h.daysOfWeek.includes(wd));
    const doneToday = scheduled.filter(h => isDone(h.id, selectedDate)).length;
    const totalToday = scheduled.length;
    const pct = totalToday ? Math.round((doneToday / totalToday) * 100) : 0;

    dayDoneVal.textContent = `${doneToday} из ${totalToday}`;
    dayDoneSub.textContent = totalToday ? (doneToday === totalToday ? 'Все привычки выполнены!' : `Осталось: ${totalToday - doneToday}`) : 'На этот день ничего не запланировано';
    dayPct.textContent = `${pct}%`;
    dayRing.style.strokeDashoffset = String(125.66 * (1 - pct / 100));

    let weekDone = 0, weekTotal = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(selectedDate, -i);
      const dayHabits = active.filter(h => h.daysOfWeek.includes(isoWeekday(d)));
      weekTotal += dayHabits.length;
      weekDone += dayHabits.filter(h => isDone(h.id, d)).length;
    }
    const wPct = weekTotal ? Math.round((weekDone / weekTotal) * 100) : 0;
    weekPctVal.textContent = `${wPct}%`;
    weekPctSub.textContent = `Выполнено ${weekDone} из ${weekTotal}`;
    weekBar.style.width = `${wPct}%`;

    let topStreak = 0;
    let topHabit = null;
    for (const h of active) {
      const { cur } = calcStreaks(h, selectedDate);
      if (cur > topStreak) {
        topStreak = cur;
        topHabit = h;
      }
    }
    bestStreakVal.textContent = `${topStreak} дн.`;
    bestStreakSub.textContent = topHabit ? topHabit.title : 'Отметьте первую привычку';
  }

  function renderHabits() {
    const active = db.habits.filter(h => !h.archived);
    const wd = isoWeekday(selectedDate);
    const list = showAllDays ? active : active.filter(h => h.daysOfWeek.includes(wd));

    if (!list.length) {
      habitList.innerHTML = '';
      emptyHabits.hidden = false;
      $('emptyText').textContent = active.length ? 'На выбранный день привычки не запланированы' : 'Список привычек пуст';
      return;
    }
    emptyHabits.hidden = true;

    habitList.innerHTML = list.map(h => {
      const done = isDone(h.id, selectedDate);
      const scheduled = h.daysOfWeek.includes(wd);
      const { cur, best } = calcStreaks(h, selectedDate);
      const goal = h.goal || 21;
      let mini = '';
      for (let i = 6; i >= 0; i--) {
        const d = addDays(selectedDate, -i);
        const on = isDone(h.id, d);
        const off = !h.daysOfWeek.includes(isoWeekday(d));
        mini += `<span class="mini-day${on ? ' on' : ''}${off ? ' off-sched' : ''}" title="${d}"></span>`;
      }
      return `
        <div class="habit-row${done ? ' done' : ''}${scheduled ? '' : ' unscheduled'}" data-id="${h.id}" style="--hcolor:${h.color}">
          <div class="check-box" role="checkbox" aria-checked="${done}">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
          </div>
          <div class="habit-info">
            <div class="habit-title">${esc(h.title)}</div>
            <div class="habit-meta">
              <span class="streak-pill">🔥 ${cur} дн.</span>
              <span>Цель: ${Math.min(cur, goal)}/${goal}</span>
              <span>Рекорд: ${best}</span>
            </div>
          </div>
          <div class="mini-week" aria-hidden="true">${mini}</div>
          <div class="row-actions">
            <button class="row-btn edit" type="button" data-act="edit" title="Редактировать" aria-label="Редактировать">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            </button>
            <button class="row-btn" type="button" data-act="archive" title="В архив" aria-label="В архив">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>
            </button>
            <button class="row-btn del" type="button" data-act="delete" title="Удалить" aria-label="Удалить">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/></svg>
            </button>
          </div>
        </div>`;
    }).join('');
  }

  function renderHeatmap() {
    const active = db.habits.filter(h => !h.archived);
    const today = toISO(new Date());
    let html = '';
    for (let i = 89; i >= 0; i--) {
      const d = addDays(today, -i);
      const dayHabits = active.filter(h => h.daysOfWeek.includes(isoWeekday(d)));
      const done = dayHabits.filter(h => isDone(h.id, d)).length;
      const ratio = dayHabits.length ? done / dayHabits.length : 0;
      const lvl = ratio === 0 ? 'l0' : ratio < 0.35 ? 'l1' : ratio < 0.65 ? 'l2' : ratio < 1 ? 'l3' : 'l4';
      html += `<button class="hm-cell ${lvl}${d === selectedDate ? ' selected' : ''}" type="button" data-date="${d}" data-info="${formatHumanDate(d)} (${d}): ${done} из ${dayHabits.length}" aria-label="${d}: ${done} из ${dayHabits.length}"></button>`;
    }
    heatmapGrid.innerHTML = html;
  }

  function renderArchive() {
    const archived = db.habits.filter(h => h.archived);
    archiveCount.textContent = archived.length;
    if (!archived.length) {
      archiveList.innerHTML = '';
      archiveEmpty.hidden = false;
      return;
    }
    archiveEmpty.hidden = true;
    archiveList.innerHTML = archived.map(h => `
      <div class="archive-row" data-id="${h.id}">
        <div class="archive-left">
          <span class="dot" style="background:${h.color}"></span>
          <span>${esc(h.title)}</span>
        </div>
        <div class="row-actions">
          <button class="btn ghost" type="button" data-act="restore">Восстановить</button>
          <button class="row-btn del" type="button" data-act="delete" title="Удалить навсегда" aria-label="Удалить навсегда">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/></svg>
          </button>
        </div>
      </div>`).join('');
  }

  function renderAll() {
    renderHeader();
    renderMetrics();
    renderHabits();
    renderHeatmap();
    renderArchive();
  }

  function buildFormPickers() {
    colorPicker.innerHTML = COLORS.map(c =>
      `<button type="button" class="color-dot${c === formColor ? ' on' : ''}" data-color="${c}" style="background:${c}" aria-label="Цвет ${c}"></button>`
    ).join('');
    daysPicker.innerHTML = DAY_NAMES.map((name, idx) => {
      const day = idx + 1;
      return `<button type="button" class="day-btn${formDays.includes(day) ? ' on' : ''}" data-day="${day}">${name}</button>`;
    }).join('');
  }

  function openHabitModal(id = null) {
    editingId = id;
    const h = id ? db.habits.find(x => x.id === id) : null;
    dlgTitle.textContent = h ? 'Редактировать привычку' : 'Новая привычка';
    dlgSubmit.textContent = h ? 'Сохранить' : 'Создать';
    fTitle.value = h ? h.title : '';
    fGoal.value = h ? (h.goal || 21) : 21;
    formColor = h ? h.color : COLORS[0];
    formDays = h ? [...h.daysOfWeek] : [1, 2, 3, 4, 5, 6, 7];
    fError.hidden = true;
    buildFormPickers();
    habitDialog.showModal();
    setTimeout(() => fTitle.focus(), 50);
  }

  function askConfirm(title, text, okLabel, onOk) {
    confirmTitle.textContent = title;
    confirmText.textContent = text;
    confirmOk.textContent = okLabel;
    confirmCb = onOk;
    confirmDialog.showModal();
  }

  function deleteHabit(id) {
    const idx = db.habits.findIndex(h => h.id === id);
    if (idx < 0) return;
    const [removed] = db.habits.splice(idx, 1);
    const prevLogs = JSON.parse(JSON.stringify(db.logs));
    const removedDates = [];
    Object.keys(db.logs).forEach(d => {
      if (db.logs[d].includes(id)) removedDates.push(d);
      db.logs[d] = db.logs[d].filter(x => x !== id);
      if (!db.logs[d].length) delete db.logs[d];
    });
    save();
    apiReq('/api/habits/' + encodeURIComponent(id), 'DELETE');
    renderAll();
    toast(`Привычка «${removed.title}» удалена`, {
      label: 'Отменить',
      fn: () => {
        db.habits.splice(Math.min(idx, db.habits.length), 0, removed);
        db.logs = prevLogs;
        save();
        apiReq('/api/habits/restore', 'POST', { habit: removed, dates: removedDates });
        renderAll();
      }
    });
  }

  prevDayBtn.addEventListener('click', () => { selectedDate = addDays(selectedDate, -1); renderAll(); });
  nextDayBtn.addEventListener('click', () => {
    const today = toISO(new Date());
    if (selectedDate < today) { selectedDate = addDays(selectedDate, 1); renderAll(); }
  });
  todayBtn.addEventListener('click', () => { selectedDate = toISO(new Date()); renderAll(); });
  dateInput.addEventListener('change', () => {
    if (dateInput.value) { selectedDate = dateInput.value; renderAll(); }
  });

  showAllToggle.addEventListener('change', () => {
    showAllDays = showAllToggle.checked;
    renderHabits();
  });

  $('addHabitBtn').addEventListener('click', () => openHabitModal());
  $('emptyAddBtn').addEventListener('click', () => openHabitModal());
  $('dlgClose').addEventListener('click', () => habitDialog.close());
  $('dlgCancel').addEventListener('click', () => habitDialog.close());

  colorPicker.addEventListener('click', e => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    formColor = b.dataset.color;
    buildFormPickers();
  });
  daysPicker.addEventListener('click', e => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    const d = Number(b.dataset.day);
    if (formDays.includes(d)) formDays = formDays.filter(x => x !== d);
    else formDays = [...formDays, d].sort((a, b) => a - b);
    buildFormPickers();
  });
  $('everyDayBtn').addEventListener('click', () => {
    formDays = [1, 2, 3, 4, 5, 6, 7];
    buildFormPickers();
  });

  habitForm.addEventListener('submit', e => {
    e.preventDefault();
    const title = fTitle.value.trim();
    const goal = Math.max(1, Math.min(365, Number(fGoal.value) || 21));
    if (!title) { fError.textContent = 'Введите название привычки'; fError.hidden = false; return; }
    if (!formDays.length) { fError.textContent = 'Выберите хотя бы один день недели'; fError.hidden = false; return; }

    if (editingId) {
      const h = db.habits.find(x => x.id === editingId);
      if (h) {
        Object.assign(h, { title, color: formColor, daysOfWeek: formDays, goal });
        apiReq('/api/habits/' + encodeURIComponent(h.id), 'PUT', h);
      }
      toast('Привычка обновлена');
    } else {
      const h = { id: uid(), title, color: formColor, daysOfWeek: formDays, goal, createdAt: toISO(new Date()), archived: false };
      db.habits.push(h);
      apiReq('/api/habits', 'POST', h);
      toast('Привычка добавлена');
    }
    save();
    habitDialog.close();
    renderAll();
  });

  habitList.addEventListener('click', e => {
    const row = e.target.closest('.habit-row');
    if (!row) return;
    const id = row.dataset.id;
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) {
      const act = actBtn.dataset.act;
      if (act === 'edit') openHabitModal(id);
      else if (act === 'archive') {
        const h = db.habits.find(x => x.id === id);
        if (h) { h.archived = true; save(); apiReq('/api/habits/' + encodeURIComponent(id), 'PUT', { archived: true }); renderAll(); toast(`«${h.title}» в архиве`); }
      } else if (act === 'delete') deleteHabit(id);
      return;
    }
    toggleHabitLog(id, selectedDate);
  });

  archiveList.addEventListener('click', e => {
    const row = e.target.closest('.archive-row');
    if (!row) return;
    const id = row.dataset.id;
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'restore') {
      const h = db.habits.find(x => x.id === id);
      if (h) { h.archived = false; save(); apiReq('/api/habits/' + encodeURIComponent(id), 'PUT', { archived: false }); renderAll(); toast(`«${h.title}» восстановлена`); }
    } else if (btn.dataset.act === 'delete') {
      deleteHabit(id);
    }
  });

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', String(b === btn));
      });
      $('tabHeatmap').hidden = tab !== 'heatmap';
      $('tabArchive').hidden = tab !== 'archive';
      heatmapLegend.hidden = tab !== 'heatmap';
    });
  });

  heatmapGrid.addEventListener('mouseover', e => {
    const cell = e.target.closest('.hm-cell');
    if (cell) heatmapHint.textContent = cell.dataset.info;
  });
  heatmapGrid.addEventListener('click', e => {
    const cell = e.target.closest('.hm-cell');
    if (cell && cell.dataset.date) { selectedDate = cell.dataset.date; renderAll(); }
  });

  settingsBtn.addEventListener('click', e => {
    e.stopPropagation();
    const open = settingsPop.hidden;
    settingsPop.hidden = !open;
    settingsBtn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#settingsPop') && !e.target.closest('#settingsBtn')) {
      settingsPop.hidden = true;
      settingsBtn.setAttribute('aria-expanded', 'false');
    }
  });

  $('exportBtn').addEventListener('click', () => {
    settingsPop.hidden = true;
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pulse-habits-${toISO(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Резервная копия скачана');
  });

  $('importBtn').addEventListener('click', () => { settingsPop.hidden = true; importFile.click(); });
  importFile.addEventListener('change', async () => {
    const file = importFile.files && importFile.files[0];
    importFile.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed.habits) || !parsed.logs || typeof parsed.logs !== 'object') {
        throw new Error('Неверный формат файла');
      }
      db = parsed;
      save();
      apiReq('/api/state/replace', 'POST', db);
      renderAll();
      toast('Данные успешно импортированы');
    } catch {
      toast('Ошибка импорта: выберите корректный JSON-файл');
    }
  });

  $('resetAllBtn').addEventListener('click', () => {
    settingsPop.hidden = true;
    askConfirm('Сбросить все данные?', 'Все привычки и история выполнения будут удалены без возможности восстановления.', 'Продолжить', () => {
      askConfirm('Вы уверены?', 'Подтвердите полное удаление всех данных из этого браузера.', 'Удалить всё', () => {
        db = { habits: [], logs: {} };
        save();
        apiReq('/api/state/replace', 'POST', db);
        renderAll();
        toast('Все данные сброшены');
      });
    });
  });

  $('confirmCancel').addEventListener('click', () => confirmDialog.close());
  confirmOk.addEventListener('click', () => {
    confirmDialog.close();
    const cb = confirmCb;
    confirmCb = null;
    if (cb) cb();
  });

  renderAll();
  syncFromServer();
})();
