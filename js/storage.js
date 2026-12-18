/* ==========================================================
   storage.js — dados do app (somente localStorage, sem backend)
   ========================================================== */

export const DEFAULT_DAYS = 200;
export const MIN_DAYS = 10;
export const MAX_DAYS = 1000;

/** Soma de 1 até N. Ex.: 200 → 20.100 | 365 → 66.795 | 100 → 5.050 */
export const goalTotal = (days) => (days * (days + 1)) / 2;

/** Garante um inteiro entre MIN_DAYS e MAX_DAYS (valor inválido vira o padrão). */
export function clampDays(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(MIN_DAYS, n));
}

const KEY = 'desafio200:v1';

/*
 Formato salvo:
 {
   version: 1,
   activeId: "abc",
   tables: [{ id, name, days, createdAt, paid: [1, 5, 37, ...] }],
   settings: { reminderEnabled: false, reminderTime: "20:00", lastNotified: "2026-12-18" | null }
 }
 Obs.: tabelas antigas (sem "days") são lidas como 200 dias.
*/

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function newTable(name = 'Novo desafio', days = DEFAULT_DAYS) {
  return {
    id: uid(),
    name: String(name).trim().slice(0, 40) || 'Novo desafio',
    days: clampDays(days),
    createdAt: new Date().toISOString(),
    paid: [],
  };
}

function defaultState() {
  const t = newTable('Meu desafio');
  return {
    version: 1,
    activeId: t.id,
    tables: [t],
    settings: { reminderEnabled: false, reminderTime: '20:00', lastNotified: null },
  };
}

/** Valida/normaliza qualquer objeto (usado ao carregar e ao importar backup). */
export function sanitize(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.tables)) {
    throw new Error('Arquivo de backup inválido.');
  }

  const tables = data.tables
    .filter((t) => t && typeof t === 'object')
    .map((t) => {
      const days = clampDays(t.days ?? DEFAULT_DAYS);
      return {
        id: typeof t.id === 'string' && t.id ? t.id : uid(),
        name: String(t.name ?? 'Sem nome').trim().slice(0, 40) || 'Sem nome',
        days,
        createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
        paid: [...new Set(
          (Array.isArray(t.paid) ? t.paid : [])
            .map(Number)
            .filter((n) => Number.isInteger(n) && n >= 1 && n <= days)
        )].sort((a, b) => a - b),
      };
    });

  if (!tables.length) throw new Error('O backup não contém nenhuma tabela.');

  const s = data.settings && typeof data.settings === 'object' ? data.settings : {};
  const settings = {
    reminderEnabled: Boolean(s.reminderEnabled),
    reminderTime: /^\d{2}:\d{2}$/.test(s.reminderTime) ? s.reminderTime : '20:00',
    lastNotified: typeof s.lastNotified === 'string' ? s.lastNotified : null,
  };

  const activeId = tables.some((t) => t.id === data.activeId) ? data.activeId : tables[0].id;
  return { version: 1, activeId, tables, settings };
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw)) : defaultState();
  } catch (err) {
    console.warn('Não foi possível ler os dados salvos; iniciando do zero.', err);
    return defaultState();
  }
}

/** Retorna false se o navegador bloqueou o salvamento (ex.: modo privado, armazenamento cheio). */
export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.warn('Falha ao salvar.', err);
    return false;
  }
}

/* ---------- Backup ---------- */

export function exportJSON(state) {
  return JSON.stringify(
    { app: 'desafio-200-dias', exportedAt: new Date().toISOString(), ...state },
    null,
    2
  );
}

export function importJSON(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('O arquivo não é um JSON válido.'); }
  return sanitize(data);
}
