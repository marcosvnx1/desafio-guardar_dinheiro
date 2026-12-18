/* ==========================================================
   notifications.js — lembretes diários

   COMO FUNCIONA (e o que é possível na web de verdade):
   1) Com o app ABERTO (ou em segundo plano recente): um timer verifica
      o horário e dispara a notificação via Service Worker.
   2) Com o app FECHADO: tentamos registrar "Periodic Background Sync"
      (só Chrome/Edge/Android, app instalado). O navegador decide quando
      acordar o SW, então o aviso pode atrasar. Não há como garantir o
      minuto exato sem servidor de push.
   3) App NATIVO (Capacitor): se window.Capacitor existir, usamos
      @capacitor/local-notifications com agendamento diário exato.
      Nesse caso nada do código web precisa mudar.

   COMO TESTAR LOCALMENTE
   - Rode um servidor local (Service Worker não funciona em file://):
       npx serve .        ou        python3 -m http.server 8080
     e abra http://localhost:8080 (localhost conta como contexto seguro).
   - Configurações → ligue o lembrete → permita as notificações →
     toque em "Testar notificação agora".
   - Para testar o horário: coloque daqui a 1–2 minutos e deixe a aba aberta.
   - Chrome DevTools → Application → Service Workers: "Push" e
     "Periodic Sync" (digite a tag: daily-reminder) simulam eventos do SW.
   ========================================================== */

const TITLE = 'Desafio dos 200 Dias';
const ICON = 'icons/icon-192.png';
const NATIVE_ID = 200;

const pad = (n) => String(n).padStart(2, '0');

/** Data local no formato AAAA-MM-DD (usada para não repetir o aviso no mesmo dia). */
export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* ---------- Detecção de ambiente ---------- */

export const isNative = () => Boolean(window.Capacitor?.isNativePlatform?.());
const nativePlugin = () => window.Capacitor?.Plugins?.LocalNotifications;

export const isSupported = () =>
  isNative() || ('Notification' in window && 'serviceWorker' in navigator);

export const isGranted = () =>
  isNative() ? true : 'Notification' in window && Notification.permission === 'granted';

export const permissionState = () =>
  isNative() ? 'granted' : 'Notification' in window ? Notification.permission : 'unsupported';

/** Deve ser chamada a partir de um toque do usuário (exigência dos navegadores). */
export async function requestPermission() {
  if (isNative()) {
    const res = await nativePlugin()?.requestPermissions();
    return res?.display === 'granted';
  }
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

/* ---------- Exibir uma notificação agora ---------- */

export async function showReminder(body) {
  if (isNative()) {
    await nativePlugin()?.schedule({
      notifications: [{ id: NATIVE_ID + 1, title: TITLE, body, schedule: { at: new Date(Date.now() + 500) } }],
    });
    return;
  }
  const options = {
    body,
    icon: ICON,
    badge: ICON,
    tag: 'daily-reminder', // mesma tag = substitui a anterior em vez de empilhar
    data: { url: './' },
  };
  const reg = await navigator.serviceWorker?.ready;
  if (reg) await reg.showNotification(TITLE, options);
  else new Notification(TITLE, options); // fallback sem SW
}

/* ---------- Integração com o Service Worker ---------- */

/** Envia horário/estado ao SW (ele não enxerga o localStorage). */
export async function syncSettingsToSW(settings, body) {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.ready;
  reg.active?.postMessage({ type: 'SYNC_SETTINGS', settings, body });
}

/** Periodic Background Sync (opcional; só Chromium com app instalado). */
export async function setPeriodicSync(enabled) {
  try {
    const reg = await navigator.serviceWorker?.ready;
    if (!reg?.periodicSync) return false;
    if (enabled) {
      const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
      if (status.state !== 'granted') return false;
      await reg.periodicSync.register('daily-reminder', { minInterval: 60 * 60 * 1000 });
    } else {
      await reg.periodicSync.unregister('daily-reminder');
    }
    return true;
  } catch {
    return false;
  }
}

/* ---------- Agendamento nativo (Capacitor) ---------- */

async function applyNative(settings, body) {
  const LN = nativePlugin();
  if (!LN) return;
  await LN.cancel({ notifications: [{ id: NATIVE_ID }] }).catch(() => {});
  if (!settings.reminderEnabled) return;
  const [hour, minute] = settings.reminderTime.split(':').map(Number);
  await LN.schedule({
    notifications: [{
      id: NATIVE_ID,
      title: TITLE,
      body,
      schedule: { on: { hour, minute }, allowWhileIdle: true }, // repete todo dia
    }],
  });
}

/** Chame sempre que o usuário alterar ligar/desligar ou horário. */
export async function applyReminderSettings(settings, body) {
  if (isNative()) return applyNative(settings, body);
  await syncSettingsToSW(settings, body);
  await setPeriodicSync(settings.reminderEnabled);
}

/* ---------- Verificador enquanto o app está aberto ---------- */

export function startReminderLoop({ getSettings, getBody, onFired }) {
  if (isNative()) return; // o sistema operacional cuida do agendamento

  const check = async () => {
    const s = getSettings();
    if (!s.reminderEnabled || !isGranted()) return;

    const now = new Date();
    const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    if (hhmm < s.reminderTime) return;             // ainda não chegou a hora
    if (s.lastNotified === todayKey(now)) return;  // já avisou hoje

    onFired(); // marca antes de enviar para evitar duplicidade
    try { await showReminder(getBody()); } catch (e) { console.warn(e); }
  };

  setInterval(check, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  check();
}
