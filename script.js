// Study Bloom: tasks, exam countdown and a focus timer. Everything is saved in your browser.

const $ = (id) => document.getElementById(id);
const el = {
    musicScene: $('musicScene'),
musicToggle: $('musicToggle'),
musicStatus: $('musicStatus'),
    
    goalMinutes: $('goalMinutes'),
goalFill: $('goalFill'),
goalBar: $('goalBar'),
goalText: $('goalText'),
  card: $('timerCard'), time: $('time'), modeLabel: $('modeLabel'), ring: $('ringFg'),
  start: $('start'), reset: $('reset'), focusLen: $('focusLen'), focusTask: $('focusTask'),
  sessions: $('sessions'), minutes: $('minutes'), streak: $('streak'), status: $('status'),
  week: $('week'), weekTotal: $('weekTotal'),
  examForm: $('examForm'), examName: $('examName'), examDate: $('examDate'),
  exams: $('exams'), examsEmpty: $('examsEmpty'),
  form: $('taskForm'), text: $('taskText'), subject: $('taskSubject'), due: $('taskDue'),
  tasks: $('tasks'), empty: $('tasksEmpty'), progressText: $('progressText'),
  bar: $('bar'), barFill: $('barFill'), clearDone: $('clearDone'),
};
const mascotFace = document.querySelector('.mascot-face');
const mascotMessage = document.getElementById('mascotMessage');
let mascotCelebrating = false;
let mascotCelebrateTimeout = null;

/* ---------- Dates ---------- */

const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => keyOf(new Date());

// A date a number of days from today (noon avoids daylight-saving surprises).
function dateAt(offset) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d;
}

// Turn "2026-12-31" into a real date.
function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/* ---------- Saving and loading ---------- */

const KEY = 'studybloom-v1';

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ tasks, exams, focusLog, focusLen, focusTaskId }));
  } catch { /* storage unavailable: the app still works, it just won't remember */ }
}

const saved = load();
let tasks = Array.isArray(saved.tasks) ? saved.tasks : [];
let exams = Array.isArray(saved.exams) ? saved.exams : [];
let focusLog = saved.focusLog && typeof saved.focusLog === 'object' ? saved.focusLog : {};
// Version 1 only remembered today's numbers. Keep them.
if (!saved.focusLog && saved.stats && saved.stats.date) {
  focusLog[saved.stats.date] = {
    sessions: saved.stats.sessions || 0,
    minutes: saved.stats.minutes || 0,
  };
}
let focusLen = [15, 25, 45, 50].includes(saved.focusLen) ? saved.focusLen : 25;
let focusTaskId = typeof saved.focusTaskId === 'string' ? saved.focusTaskId : '';
let goalMinutes = [60, 90, 120, 180, 240].includes(saved.goalMinutes)
  ? saved.goalMinutes
  : 120;
/* ---------- Focus history, streak and weekly chart ---------- */

const dayStats = (key) => focusLog[key] || { sessions: 0, minutes: 0 };

function addSession(minutes) {
  const key = today();
  const entry = focusLog[key] || (focusLog[key] = { sessions: 0, minutes: 0 });
  entry.sessions += 1;
  entry.minutes += minutes;
  const cutoff = keyOf(dateAt(-90));   // forget anything older than 90 days
  Object.keys(focusLog).forEach((k) => { if (k < cutoff) delete focusLog[k]; });
}

// Days in a row with at least one focus session. Today doesn't break it until the day is over.
function streak() {
  let count = 0;
  let offset = dayStats(today()).sessions > 0 ? 0 : -1;
  while (dayStats(keyOf(dateAt(offset))).sessions > 0) {
    count += 1;
    offset -= 1;
  }
  return count;
}

function renderStats() {
  const s = dayStats(today());
  el.sessions.textContent = s.sessions;
  el.minutes.textContent = s.minutes;
  el.streak.textContent = streak();
  const focusedMinutes = s.minutes;
const percent = Math.min(100, Math.round((focusedMinutes / goalMinutes) * 100));

el.goalFill.style.width = `${percent}%`;
el.goalBar.setAttribute('aria-valuenow', String(percent));
el.goalText.textContent = `${focusedMinutes} of ${goalMinutes} minutes focused today`;
}

function renderWeek() {
  const days = [];
  for (let i = -6; i <= 0; i++) {
    const d = dateAt(i);
    days.push({
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: dayStats(keyOf(d)).minutes,
      isToday: i === 0,
    });
  }
  const max = Math.max(30, ...days.map((d) => d.minutes));   // small totals don't fill the bar
  el.week.replaceChildren();

  days.forEach((d) => {
    const li = document.createElement('li');
    li.className = d.isToday ? 'day today' : 'day';
    li.setAttribute('aria-label', `${d.label}: ${d.minutes} minutes`);

    const val = document.createElement('span');
    val.className = 'bar-val';
    val.textContent = d.minutes ? d.minutes : '';

    const track = document.createElement('span');
    track.className = 'bar-track';
    const fill = document.createElement('span');
    fill.className = 'bar-fill';
    fill.style.height = `${Math.round((d.minutes / max) * 100)}%`;
    track.append(fill);

    const name = document.createElement('span');
    name.className = 'bar-day';
    name.textContent = d.label;

    li.append(val, track, name);
    el.week.append(li);
  });

  const sum = days.reduce((total, d) => total + d.minutes, 0);
  el.weekTotal.textContent = sum
    ? `${sum} minutes focused in the last 7 days.`
    : 'Finish a focus session and your week will start to fill in.';
}

/* ---------- Timer ---------- */

const MODES = {
  focus: { label: 'Time to focus', minutes: () => focusLen },
  short: { label: 'Take a breather', minutes: () => 5 },
  long:  { label: 'Long rest, you earned it', minutes: () => 15 },
};

const CIRCUMFERENCE = 2 * Math.PI * 52;

let mode = 'focus';
let remaining = MODES.focus.minutes() * 60000;
let running = false;
let endAt = 0;
let timerId = null;
let focusInRow = 0;   // focus sessions finished since the last long break

const total = () => MODES[mode].minutes() * 60000;

function fmt(ms) {
  const s = Math.ceil(ms / 1000);
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

function renderTime() {
  el.time.textContent = fmt(remaining);
  el.ring.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - remaining / total()));
  document.title = running ? `${fmt(remaining)} · ${MODES[mode].label}` : 'Study Bloom';
}

function render() {
  el.card.dataset.mode = mode;
  document.querySelectorAll('.mode').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
  );
  el.modeLabel.textContent = MODES[mode].label;
  el.start.textContent = running ? 'Pause' : remaining < total() ? 'Resume' : 'Start';
  renderStats();
  renderTime();
  renderMascot();
}
function renderMascot() {
  if (!mascotFace || !mascotMessage) return;

  if (mascotCelebrating) {
    mascotFace.textContent = '😻';
    mascotMessage.textContent = 'Amazing work!';
  } else if (mode !== 'focus') {
    mascotFace.textContent = '😴';
    mascotMessage.textContent = 'Rest up, you earned it!';
  } else if (running) {
    mascotFace.textContent = '😼';
    mascotMessage.textContent = 'You’ve got this!';
  } else {
    mascotFace.textContent = '🐱';
    mascotMessage.textContent = 'Ready to bloom?';
  }
}
function stopClock() {
  running = false;
  clearInterval(timerId);
}

function start() {
  if (running) return;
  unlockAudio();
  running = true;
  endAt = Date.now() + remaining;
  timerId = setInterval(tick, 250);
  render();
}

function pause() {
  if (!running) return;
  remaining = Math.max(0, endAt - Date.now());
  stopClock();
  render();
}

function reset() {
  stopClock();
  remaining = total();
  render();
}

function setMode(next) {
  mode = next;
  reset();
}

function tick() {
  remaining = Math.max(0, endAt - Date.now());
  if (remaining === 0) finish();
  else renderTime();
}

function finish() {
  stopClock();
  beep();
  celebrate();
  const wasFocus = mode === 'focus';
  if (wasFocus) {
  mascotCelebrating = true;
  clearTimeout(mascotCelebrateTimeout);
  mascotCelebrateTimeout = window.setTimeout(() => {
    mascotCelebrating = false;
    renderMascot();
  }, 3500);
}
  let message;
  if (wasFocus) {
    addSession(focusLen);
    const task = tasks.find((t) => t.id === focusTaskId);
    if (task) task.focusMin = (task.focusMin || 0) + focusLen;   // time spent on that task
    focusInRow += 1;
    mode = focusInRow >= 4 ? 'long' : 'short';
    message = 'Focus session complete. Time for a break.';
  } else {
    if (mode === 'long') focusInRow = 0;
    mode = 'focus';
    message = 'Break over. Ready to focus?';
  }
  save();
  remaining = total();
  render();
  renderWeek();
  renderTasks();
  el.status.textContent = message;
}

el.start.addEventListener('click', () => (running ? pause() : start()));
el.reset.addEventListener('click', reset);
document.querySelectorAll('.mode').forEach((b) =>
  b.addEventListener('click', () => setMode(b.dataset.mode))
);

el.focusLen.addEventListener('change', () => {
  focusLen = Number(el.focusLen.value);
  save();
  if (mode === 'focus' && !running) reset();
});

el.focusTask.addEventListener('change', () => {
  focusTaskId = el.focusTask.value;
  save();
  markFocusing();
});
el.focusLen.addEventListener('change', () => {
  focusLen = Number(el.focusLen.value);
  save();
  if (mode === 'focus' && !running) reset();
});

/* ---------- Sound (made with code, no sound files) ---------- */

let audioCtx = null;

function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* no sound available */ }
}

function beep() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  [[0, 784], [0.25, 784], [0.5, 988]].forEach(([offset, freq]) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.25, now + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.2);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now + offset);
    osc.stop(now + offset + 0.22);
  });
}
function playUiSound(name = 'tap') {
  try {
    unlockAudio();
    if (!audioCtx) return;

    const sounds = {
      tap:      { start: 520, end: 680, duration: 0.08, type: 'sine' },
      start:    { start: 440, end: 660, duration: 0.16, type: 'triangle' },
      pause:    { start: 540, end: 390, duration: 0.12, type: 'sine' },
      reset:    { start: 450, end: 350, duration: 0.12, type: 'sine' },
      success:  { start: 660, end: 990, duration: 0.22, type: 'sine' },
      delete:   { start: 360, end: 210, duration: 0.14, type: 'triangle' },
      mode:     { start: 580, end: 760, duration: 0.10, type: 'sine' },
    };

    const sound = sounds[name] || sounds.tap;
    const now = audioCtx.currentTime;
    const oscillator = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    oscillator.type = sound.type;
    oscillator.frequency.setValueAtTime(sound.start, now);
    oscillator.frequency.exponentialRampToValueAtTime(sound.end, now + sound.duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + sound.duration);

    oscillator.connect(gain);
    gain.connect(audioCtx.destination);
    oscillator.start(now);
    oscillator.stop(now + sound.duration);
  } catch {
    // Sound effects are optional; the app still works if audio is unavailable.
  }
}
let musicPlaying = false;
let musicOscillators = [];
let musicMaster = null;

const musicNotes = {
  ocean: [110, 164.81, 220],
  dreamy: [130.81, 164.81, 196],
  garden: [146.83, 220, 293.66],
};

function stopBackgroundMusic() {
  if (!musicPlaying) return;

  musicPlaying = false;

  const oldOscillators = [...musicOscillators];
  const oldMaster = musicMaster;
  musicOscillators = [];
  musicMaster = null;

  if (oldMaster && audioCtx) {
    oldMaster.gain.setTargetAtTime(0, audioCtx.currentTime, 0.25);
  }

  window.setTimeout(() => {
    oldOscillators.forEach((oscillator) => {
      try { oscillator.stop(); } catch {}
    });

    try { oldMaster?.disconnect(); } catch {}
  }, 1000);

  updateMusicControls();
}

function startBackgroundMusic() {
  unlockAudio();
  if (!audioCtx) return;

  stopBackgroundMusic();

  const notes = musicNotes[el.musicScene.value] || musicNotes.ocean;
  const master = audioCtx.createGain();
  const filter = audioCtx.createBiquadFilter();

  filter.type = 'lowpass';
  filter.frequency.value = 700;
  master.gain.setValueAtTime(0.0001, audioCtx.currentTime);
  master.gain.setTargetAtTime(0.045, audioCtx.currentTime, 0.8);

  filter.connect(master);
  master.connect(audioCtx.destination);

  musicOscillators = notes.map((frequency, index) => {
    const oscillator = audioCtx.createOscillator();
    const voice = audioCtx.createGain();

    oscillator.type = index === 1 ? 'triangle' : 'sine';
    oscillator.frequency.value = frequency;
    oscillator.detune.value = index === 0 ? -4 : index === 2 ? 4 : 0;
    voice.gain.value = index === 0 ? 0.34 : 0.2;

    oscillator.connect(voice);
    voice.connect(filter);
    oscillator.start();

    return oscillator;
  });

  musicMaster = master;
  musicPlaying = true;
  updateMusicControls();
}

function updateMusicControls() {
  el.musicToggle.textContent = musicPlaying ? 'Stop' : 'Play';
  el.musicToggle.setAttribute('aria-pressed', String(musicPlaying));
  el.musicStatus.textContent = musicPlaying
    ? `Playing ${el.musicScene.options[el.musicScene.selectedIndex].text.toLowerCase()}`
    : 'Music is off';
}

el.musicToggle.addEventListener('click', () => {
  if (musicPlaying) {
    stopBackgroundMusic();
  } else {
    startBackgroundMusic();
  }
});

el.musicScene.addEventListener('change', () => {
  if (musicPlaying) startBackgroundMusic();
  else updateMusicControls();
});
document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;

  if (button.id === 'start') {
    playUiSound(running ? 'pause' : 'start');
  } else if (button.id === 'reset') {
    playUiSound('reset');
  } else if (button.classList.contains('mode')) {
    playUiSound('mode');
  } else if (button.classList.contains('remove')) {
    playUiSound('delete');
  } else if (
    button.classList.contains('pick-focus') ||
    button.id === 'clearDone' ||
    button.closest('#taskForm, #examForm')
  ) {
    playUiSound('success');
  } else {
    playUiSound('tap');
  }
});

document.addEventListener('change', (event) => {
  if (event.target.matches('.task-main input[type="checkbox"]')) {
    playUiSound(event.target.checked ? 'success' : 'tap');
  }
});
function celebrate() {
  const layer = document.createElement('div');
  layer.className = 'celebration';
  layer.setAttribute('aria-hidden', 'true');

  const colors = ['#dd4383', '#176b82', '#f3bb58', '#69bfc0', '#a879cf'];

  for (let i = 0; i < 32; i += 1) {
    const piece = document.createElement('span');
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.backgroundColor = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.45}s`;
    piece.style.setProperty('--drift', `${Math.random() * 160 - 80}px`);
    layer.append(piece);
  }

  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 2200);
}

/* ---------- Exams ---------- */

function daysUntil(key) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseKey(key) - startOfToday) / 86400000);
}

function countLabel(n) {
  if (n < 0) return 'Done';
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return `${n} days`;
}

function renderExams() {
  el.exams.replaceChildren();

  const list = exams.map((e) => ({ ...e, days: daysUntil(e.date) }));
  list.sort((a, b) => (a.days < 0) - (b.days < 0) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  list.forEach((e) => {
    const li = document.createElement('li');
    li.className = e.days < 0 ? 'exam past' : 'exam';

    const info = document.createElement('div');
    info.className = 'exam-info';
    const name = document.createElement('span');
    name.className = 'exam-name';
    name.textContent = e.name;
    const date = document.createElement('span');
    date.className = 'exam-date';
    date.textContent = parseKey(e.date).toLocaleDateString(undefined, {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    });
    info.append(name, date);

    const count = document.createElement('div');
    count.className = e.days >= 0 && e.days <= 3 ? 'exam-count soon' : 'exam-count';
    count.textContent = countLabel(e.days);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete exam: ${e.name}`);
    remove.addEventListener('click', () => {
      exams = exams.filter((x) => x.id !== e.id);
      save();
      renderExams();
    });

    li.append(info, count, remove);
    el.exams.append(li);
  });

  el.examsEmpty.hidden = exams.length > 0;
}

el.examForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = el.examName.value.trim();
  if (!name || !el.examDate.value) return;
  exams.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    date: el.examDate.value,
  });
  save();
  renderExams();
  el.examForm.reset();
  el.examName.focus();
});

/* ---------- Tasks ---------- */

function dueLabel(due) {
  if (due === today()) return 'Due today';
  const text = parseKey(due).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return due < today() ? `Overdue · ${text}` : `Due ${text}`;
}

function chip(text, className) {
  const span = document.createElement('span');
  span.className = `chip ${className || ''}`.trim();
  span.textContent = text;
  return span;
}

// The drop-down in the timer card lists the tasks that aren't finished yet.
function renderFocusSelect() {
  const open = tasks.filter((t) => !t.done);
  if (!open.some((t) => t.id === focusTaskId)) focusTaskId = '';
  el.focusTask.replaceChildren(
    new Option('Nothing in particular', ''),
    ...open.map((t) => new Option(t.text, t.id))
  );
  el.focusTask.value = focusTaskId;
}

// Outline the task the timer is currently set to.
function markFocusing() {
  document.querySelectorAll('.task').forEach((li) =>
    li.classList.toggle('focusing', li.dataset.id === focusTaskId)
  );
}

function renderTasks() {
  el.tasks.replaceChildren();

  [...tasks].sort((a, b) => a.done - b.done).forEach((t) => {
    const li = document.createElement('li');
    li.className = t.done ? 'task done' : 'task';
    li.dataset.id = t.id;

    const label = document.createElement('label');
    label.className = 'task-main';

    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = t.done;
    box.addEventListener('change', () => {
      t.done = box.checked;
      save();
      renderTasks();
    });

    const body = document.createElement('span');
    body.className = 'task-body';
    const title = document.createElement('span');
    title.className = 'task-title';
    title.textContent = t.text;

    const meta = document.createElement('span');
    meta.className = 'task-meta';
    if (t.subject) {
  const colorIndex = [...t.subject.toLowerCase()].reduce(
    (total, character) => total + character.charCodeAt(0),
    0
  ) % 5;

  meta.append(chip(t.subject, `subject-color-${colorIndex}`));
}
    if (t.due) meta.append(chip(dueLabel(t.due), t.done || t.due >= today() ? 'due' : 'due overdue'));
    if (t.focusMin) meta.append(chip(`${t.focusMin} min focused`, 'time'));

    body.append(title, meta);
    label.append(box, body);
    li.append(label);

    if (!t.done) {
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'btn btn-small pick-focus';
      pick.textContent = 'Focus';
      pick.setAttribute('aria-label', `Focus on: ${t.text}`);
      pick.addEventListener('click', () => {
        focusTaskId = t.id;
        el.focusTask.value = t.id;
        save();
        markFocusing();
        el.status.textContent = `The timer is now set to: ${t.text}`;
        el.card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      li.append(pick);
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete task: ${t.text}`);
    remove.addEventListener('click', () => {
      tasks = tasks.filter((x) => x.id !== t.id);
      save();
      renderTasks();
    });
    li.append(remove);

    el.tasks.append(li);
  });

  const done = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  el.progressText.textContent = tasks.length ? `${done} of ${tasks.length} done` : 'No tasks yet';
  el.barFill.style.width = `${pct}%`;
  el.bar.setAttribute('aria-valuenow', String(pct));
  el.clearDone.disabled = done === 0;
  el.empty.hidden = tasks.length > 0;

  renderFocusSelect();
  markFocusing();
}

el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.text.value.trim();
  if (!text) return;
  tasks.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text,
    subject: el.subject.value.trim(),
    due: el.due.value,
    done: false,
  });
  save();
  renderTasks();
  el.form.reset();
  el.text.focus();
});

el.clearDone.addEventListener('click', () => {
  tasks = tasks.filter((t) => !t.done);
  save();
  renderTasks();
});

/* ---------- Start up ---------- */
el.goalMinutes.value = String(goalMinutes);

const motivationMessages = [
  "Small steps still move you forward.",
  "You don't have to do it all—just begin.",
  "A little focus today makes tomorrow easier.",
  "Progress grows one session at a time.",
  "Take a breath, pick one task, and start."
];

const dayNumber = Math.floor(Date.now() / 86400000);
document.getElementById('dailyMotivation').textContent =
  motivationMessages[dayNumber % motivationMessages.length];
el.focusLen.value = String(focusLen);
remaining = total();
render();
renderWeek();
renderExams();
renderTasks();

// If the page stays open past midnight, refresh the countdowns and the chart.
setInterval(() => { renderExams(); renderWeek(); renderStats(); }, 60000);