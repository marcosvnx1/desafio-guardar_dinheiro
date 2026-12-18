/* ==========================================================
   app.js — interface e lógica do Desafio dos 200 Dias
   ========================================================== */
import {
  DEFAULT_DAYS, MIN_DAYS, MAX_DAYS, goalTotal, clampDays,
  load, save, newTable, exportJSON, importJSON,
} from './storage.js';
import * as notif from './notifications.js';

/* ---------- Utilidades ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const sum = (list) => list.reduce((a, b) => a + b, 0);

let state = load();
const activeTable = () => state.tables.find((t) => t.id === state.activeId);

const els = {
  grid: $('#grid'),
  tableName: $('#table-name'),
  fill: $('#progress-fill'),
  progress: $('#progress'),
  percent: $('#stat-percent'),
  days: $('#stat-days'),
  money: $('#stat-money'),
  goal: $('#stat-goal'),
  toast: $('#toast'),
  dlgTables: $('#dlg-tables'),
  tablesList: $('#tables-list'),
  dlgSettings: $('#dlg-settings'),
  remEnabled: $('#reminder-enabled'),
  remTime: $('#reminder-time'),
  remStatus: $('#reminder-status'),
};

/* ---------- Feedback (toast) ---------- */
let toastTimer;
function toast(msg, ms = 2600) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

let warnedSave = false;
function persist() {
  if (!save(state) && !warnedSave) {
    warnedSave = true;
    toast('Não foi possível salvar neste navegador (modo privado ou sem espaço).', 5000);
  }
}

/* ---------- Diálogo genérico (pergunta / confirmação) ---------- */
function ask({ title, message = '', input = false, value = '', confirm = 'OK', danger = false }) {
  const dlg = $('#dlg-ask');
  const field = $('#ask-input');
  const ok = $('#ask-ok');

  $('#ask-title').textContent = title;
  $('#ask-message').textContent = message;
  field.hidden = !input;
  field.required = input;
  field.value = value;
  ok.textContent = confirm;
  ok.classList.toggle('btn--danger', danger);

  dlg.returnValue = '';
  dlg.showModal();
  if (input) { field.focus(); field.select(); }

  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      if (dlg.returnValue !== 'ok') return resolve(null);
      resolve(input ? field.value.trim() : true);
    }, { once: true });
  });
}

/* ---------- Grade de números (1 até N, N definido por tabela) ---------- */
let cells = []; // cells[n] = botão do número n

function buildGrid(days) {
  cells = new Array(days + 1);
  const frag = document.createDocumentFragment();
  for (let n = 1; n <= days; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell';
    b.dataset.n = n;
    b.textContent = n;
    cells[n] = b;
    frag.appendChild(b);
  }
  els.grid.replaceChildren(frag);
  els.grid.dataset.digits = String(String(days).length); // números de 4 dígitos usam fonte menor
  els.grid.setAttribute('aria-label', `Números de 1 a ${days}`);
}

function paintCell(n, done) {
  const c = cells[n];
  c.classList.toggle('done', done);
  c.setAttribute('aria-pressed', String(done));
  c.setAttribute('aria-label', `${brl.format(n)} — ${done ? 'guardado' : 'pendente'}`);
}

function renderCells() {
  const t = activeTable();
  if (cells.length !== t.days + 1) buildGrid(t.days); // tabela com outra quantidade de números
  const paid = new Set(t.paid);
  els.grid.classList.add('no-anim'); // evita "estampar" várias moedas de uma vez ao trocar de tabela
  for (let n = 1; n <= t.days; n++) paintCell(n, paid.has(n));
  requestAnimationFrame(() => requestAnimationFrame(() => els.grid.classList.remove('no-anim')));
}

function renderProgress() {
  const t = activeTable();
  const total = sum(t.paid);
  const goal = goalTotal(t.days);
  const ratio = total / goal;

  els.tableName.textContent = t.name;
  els.fill.style.width = `${(ratio * 100).toFixed(2)}%`;
  els.progress.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  els.percent.textContent = pct.format(ratio);
  els.days.textContent = `${t.paid.length} / ${t.days}`;
  els.money.textContent = brl.format(total);
  els.goal.textContent = `/ ${brl.format(goal)}`;
}

function renderAll() {
  renderCells();
  renderProgress();
}

/* ---------- Marcar / desmarcar ---------- */
function toggle(n) {
  const t = activeTable();
  const idx = t.paid.indexOf(n);
  const nowDone = idx === -1;

  if (nowDone) { t.paid.push(n); t.paid.sort((a, b) => a - b); }
  else t.paid.splice(idx, 1);

  cells[n].classList.remove('highlight');
  paintCell(n, nowDone);
  renderProgress();
  persist();
  navigator.vibrate?.(nowDone ? 12 : 6);

  if (nowDone && t.paid.length === t.days) toast(`Desafio completo! ${brl.format(goalTotal(t.days))} guardados.`, 5000);
  if (state.settings.reminderEnabled) refreshReminderBody();
}

els.grid.addEventListener('click', (e) => {
  const cell = e.target.closest('.cell');
  if (cell) toggle(Number(cell.dataset.n));
});

/* ---------- Filtros ---------- */
document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    setFilter(chip.dataset.filter);
  });
});

function setFilter(filter) {
  els.grid.dataset.filter = filter;
  document.querySelectorAll('.chip').forEach((c) => {
    const on = c.dataset.filter === filter;
    c.classList.toggle('is-active', on);
    c.setAttribute('aria-pressed', String(on));
  });
}

/* ---------- Sortear número do dia ---------- */
$('#btn-draw').addEventListener('click', () => {
  const t = activeTable();
  const paid = new Set(t.paid);
  const pending = [];
  for (let n = 1; n <= t.days; n++) if (!paid.has(n)) pending.push(n);

  if (!pending.length) return toast('Todos os números já foram guardados!');

  const n = pending[Math.floor(Math.random() * pending.length)];
  if (els.grid.dataset.filter === 'done') setFilter('all');

  els.grid.querySelectorAll('.highlight').forEach((c) => c.classList.remove('highlight'));
  const cell = cells[n];
  cell.classList.add('highlight');
  cell.scrollIntoView({ block: 'center', behavior: 'smooth' });
  toast(`Hoje: guarde ${brl.format(n)}. Toque no número para marcar.`, 4500);
});

/* ---------- Múltiplas tabelas ---------- */
function renderTables() {
  els.tablesList.replaceChildren();

  for (const t of state.tables) {
    const total = sum(t.paid);
    const li = document.createElement('li');
    if (t.id === state.activeId) li.classList.add('is-active');

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'tables__main';
    main.dataset.action = 'switch';
    main.dataset.id = t.id;
    const name = document.createElement('span');
    name.className = 'tables__name';
    name.textContent = t.name; // textContent: nomes digitados nunca viram HTML
    const meta = document.createElement('span');
    meta.className = 'tables__meta';
    meta.textContent = `${t.paid.length}/${t.days} dias · ${brl.format(total)}`;
    main.append(name, meta);

    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'tables__act';
    rename.dataset.action = 'rename';
    rename.dataset.id = t.id;
    rename.textContent = 'Editar';
    rename.setAttribute('aria-label', `Renomear ${t.name}`);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'tables__act tables__act--danger';
    del.dataset.action = 'delete';
    del.dataset.id = t.id;
    del.textContent = 'Excluir';
    del.setAttribute('aria-label', `Excluir ${t.name}`);

    li.append(main, rename, del);
    els.tablesList.appendChild(li);
  }
}

els.tablesList.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const table = state.tables.find((t) => t.id === btn.dataset.id);
  if (!table) return;

  if (btn.dataset.action === 'switch') {
    state.activeId = table.id;
    persist(); renderAll();
    els.dlgTables.close();
  }

  if (btn.dataset.action === 'rename') {
    const name = await ask({ title: 'Renomear tabela', input: true, value: table.name, confirm: 'Salvar' });
    if (!name) return;
    table.name = name.slice(0, 40);
    persist(); renderTables(); renderProgress();
  }

  if (btn.dataset.action === 'delete') {
    const ok = await ask({
      title: 'Excluir tabela?',
      message: `"${table.name}" e os ${table.paid.length} números marcados serão apagados. Não dá para desfazer (a não ser por um backup).`,
      confirm: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    state.tables = state.tables.filter((t) => t.id !== table.id);
    if (!state.tables.length) state.tables.push(newTable('Meu desafio'));
    if (!state.tables.some((t) => t.id === state.activeId)) state.activeId = state.tables[0].id;
    persist(); renderTables(); renderAll();
  }
});

/* ---------- Nova tabela: nome + quantidade de números ---------- */
const newDlg = {
  el: $('#dlg-new'),
  name: $('#new-name'),
  days: $('#new-days'),
  preview: $('#new-preview'),
  presets: document.querySelectorAll('#new-presets [data-days]'),
};

function syncNewPreview() {
  const v = Number(newDlg.days.value);
  const valid = Number.isInteger(v) && v >= MIN_DAYS && v <= MAX_DAYS;
  newDlg.preview.textContent = valid
    ? `De ${brl.format(1)} a ${brl.format(v)}: total de ${brl.format(goalTotal(v))}.`
    : `Escolha uma quantidade entre ${MIN_DAYS} e ${MAX_DAYS}.`;
  newDlg.presets.forEach((b) => {
    const on = valid && Number(b.dataset.days) === v;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

newDlg.days.addEventListener('input', syncNewPreview);
newDlg.presets.forEach((b) => b.addEventListener('click', () => {
  newDlg.days.value = b.dataset.days;
  syncNewPreview();
}));

function askNewTable() {
  newDlg.name.value = '';
  newDlg.days.value = String(DEFAULT_DAYS);
  syncNewPreview();
  newDlg.el.returnValue = '';
  newDlg.el.showModal();
  newDlg.name.focus();

  return new Promise((resolve) => {
    newDlg.el.addEventListener('close', () => {
      if (newDlg.el.returnValue !== 'ok') return resolve(null);
      resolve({ name: newDlg.name.value.trim(), days: clampDays(newDlg.days.value) });
    }, { once: true });
  });
}

$('#btn-new-table').addEventListener('click', async () => {
  const data = await askNewTable();
  if (!data) return;
  const t = newTable(data.name, data.days);
  state.tables.push(t);
  state.activeId = t.id;
  persist(); renderAll(); els.dlgTables.close();
  toast(`Tabela "${t.name}" criada com ${t.days} números.`);
});

$('#btn-tables').addEventListener('click', () => { renderTables(); els.dlgTables.showModal(); });

/* ---------- Diálogos: fechar no X ou tocando fora ---------- */
document.querySelectorAll('dialog').forEach((dlg) => {
  dlg.addEventListener('click', (e) => { if (e.target === dlg && dlg.id !== 'dlg-ask' && dlg.id !== 'dlg-new') dlg.close(); });
});
document.querySelectorAll('[data-close]').forEach((b) =>
  b.addEventListener('click', () => b.closest('dialog').close()));

/* ---------- Configurações: lembrete ---------- */
const reminderBody = () => {
  const t = activeTable();
  return `Hora de guardar o dinheiro de hoje! Você já juntou ${brl.format(sum(t.paid))} (${t.paid.length}/${t.days} dias).`;
};

const refreshReminderBody = () => notif.applyReminderSettings(state.settings, reminderBody()).catch(() => {});

function renderReminderStatus() {
  const s = state.settings;
  let msg = '';
  if (!notif.isSupported()) msg = 'Este navegador não suporta notificações.';
  else if (notif.permissionState() === 'denied') msg = 'Notificações bloqueadas. Libere nas configurações do navegador para este site.';
  else if (s.reminderEnabled) msg = `Você será lembrado todo dia às ${s.reminderTime}. Para o aviso chegar com o app fechado, instale-o na tela inicial.`;
  els.remStatus.textContent = msg;
}

function renderSettings() {
  els.remEnabled.checked = state.settings.reminderEnabled && notif.isGranted();
  els.remTime.value = state.settings.reminderTime;
  renderReminderStatus();
}

$('#btn-settings').addEventListener('click', () => { renderSettings(); els.dlgSettings.showModal(); });

els.remEnabled.addEventListener('change', async () => {
  if (els.remEnabled.checked) {
    const granted = notif.isSupported() && (await notif.requestPermission());
    if (!granted) {
      els.remEnabled.checked = false;
      state.settings.reminderEnabled = false;
      persist(); renderReminderStatus();
      return;
    }
  }
  state.settings.reminderEnabled = els.remEnabled.checked;
  persist();
  await refreshReminderBody();
  renderReminderStatus();
});

els.remTime.addEventListener('change', async () => {
  state.settings.reminderTime = els.remTime.value || '20:00';
  state.settings.lastNotified = null; // permite avisar hoje de novo se o novo horário ainda não passou
  persist();
  await refreshReminderBody();
  renderReminderStatus();
});

$('#btn-test-notif').addEventListener('click', async () => {
  try {
    if (!notif.isSupported()) return toast('Este navegador não suporta notificações.');
    if (!(await notif.requestPermission())) { renderReminderStatus(); return toast('Permissão de notificações negada.'); }
    await notif.showReminder(reminderBody());
    toast('Notificação enviada.');
  } catch (err) {
    console.warn(err);
    toast('Não foi possível enviar. Abra o app por http://localhost ou HTTPS.', 4500);
  }
});

/* ---------- Backup JSON ---------- */
$('#btn-export').addEventListener('click', () => {
  const blob = new Blob([exportJSON(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: `desafio-200-dias-${notif.todayKey()}.json`,
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Backup exportado.');
});

$('#btn-import').addEventListener('click', () => $('#file-import').click());

$('#file-import').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const imported = importJSON(await file.text());
    const ok = await ask({
      title: 'Importar backup?',
      message: `Isso substitui os dados atuais por ${imported.tables.length} tabela(s) do arquivo.`,
      confirm: 'Importar',
      danger: true,
    });
    if (!ok) return;
    state = imported;
    persist(); renderAll(); renderSettings(); refreshReminderBody();
    toast('Backup importado com sucesso.');
  } catch (err) {
    toast(err.message || 'Não foi possível importar o arquivo.', 4500);
  }
});

/* ---------- Instalar como app ---------- */
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  $('#install-group').hidden = false;
});
$('#btn-install').addEventListener('click', async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  $('#install-group').hidden = true;
});
window.addEventListener('appinstalled', () => { $('#install-group').hidden = true; toast('App instalado!'); });

/* ---------- Sincroniza entre abas ---------- */
window.addEventListener('storage', (e) => {
  if (e.key === null || e.key.startsWith('desafio200:')) { state = load(); renderAll(); }
});

/* ---------- Service Worker ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('./sw.js');
      if (state.settings.reminderEnabled) refreshReminderBody(); // reenvia configuração ao SW
    } catch (err) {
      console.warn('Service Worker não registrado:', err);
    }
  });
}

/* ---------- Início ---------- */
renderAll();
notif.startReminderLoop({
  getSettings: () => state.settings,
  getBody: reminderBody,
  onFired: () => { state.settings.lastNotified = notif.todayKey(); persist(); refreshReminderBody(); },
});
