import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';

/**
 * Makes the phone/browser Back button behave like a native app:
 *  - Back closes the topmost open popup/modal/drawer first
 *  - Otherwise Back navigates to the previous visited screen (tab)
 *  - On native Android, pressing Back on the Home screen ('dashboard') prompts
 *    the user once and exits on a second press within 2 seconds.
 *
 * Uses Capacitor's hardware `backButton` listener on native platforms and
 * browser `history` / `popstate` on web browsers.
 */

type ModalEntry = { id: number; close: () => void };
type HistState = { utTab?: string; utModal?: number } | null;

let modalStack: ModalEntry[] = [];
let tabStack: string[] = ['dashboard'];
let nextId = 1;
/** history.back() calls WE made (to drop an entry) whose popstate must be ignored */
let ignorePops = 0;
let pendingBack: (() => void) | null = null;
let tabHandler: ((tab: string) => void) | null = null;
let exitPromptHandler: (() => void) | null = null;
let lastHomeBackTs = 0;
let listening = false;

// ---- tiny queue so browser history changes never overlap ------------------
type Op = () => Promise<void> | void;
const queue: Op[] = [];
let draining = false;

function enqueue(op: Op) {
  queue.push(op);
  if (!draining) void drain();
}

async function drain() {
  draining = true;
  while (queue.length) {
    const op = queue.shift()!;
    try {
      await op();
    } catch {
      /* ignore */
    }
  }
  draining = false;
}

/** Go back one entry and wait until the browser has really done it. */
function backAndWait(): Promise<void> {
  return new Promise<void>(resolve => {
    ignorePops++;
    pendingBack = resolve;
    history.back();
    setTimeout(() => {
      if (pendingBack === resolve) {
        pendingBack = null;
        ignorePops = Math.max(0, ignorePops - 1);
        resolve();
      }
    }, 400);
  });
}

function inStack(id: unknown): boolean {
  return modalStack.some(m => m.id === id);
}

function onPop(e: PopStateEvent) {
  if (ignorePops > 0) {
    ignorePops--;
    const done = pendingBack;
    pendingBack = null;
    if (done) done();
    return;
  }

  const state = (e.state || null) as HistState;

  // 1) A popup is open: Back closes the top one.
  if (modalStack.length) {
    const top = modalStack.pop()!;
    top.close();
    if (state && state.utModal !== undefined && !inStack(state.utModal)) {
      history.back();
    }
    return;
  }

  // 2) Landed on a leftover popup entry with nothing open: skip over it.
  if (state && state.utModal !== undefined) {
    history.back();
    return;
  }

  // 3) Normal screen change.
  if (state && state.utTab && tabHandler) {
    tabHandler(state.utTab);
  }
}

function handleNativeBack() {
  // 1) Close topmost open modal, sheet, or drawer first
  if (modalStack.length > 0) {
    const top = modalStack.pop()!;
    top.close();
    return;
  }

  // 2) Navigate back to the previous tab in the stack
  if (tabStack.length > 1) {
    tabStack.pop();
    const prevTab = tabStack[tabStack.length - 1] || 'dashboard';
    lastHomeBackTs = 0;
    tabHandler?.(prevTab);
    return;
  }

  // 3) If somehow not on Home ('dashboard'), go Home first
  const current = tabStack[0] || 'dashboard';
  if (current !== 'dashboard') {
    tabStack = ['dashboard'];
    lastHomeBackTs = 0;
    tabHandler?.('dashboard');
    return;
  }

  // 4) On Home screen: require double Back within 2 seconds to exit
  const now = Date.now();
  if (now - lastHomeBackTs < 2000) {
    void App.exitApp();
    return;
  }
  lastHomeBackTs = now;
  exitPromptHandler?.();
}

/** Call once at startup. Returns a cleanup function. */
export function initBackNav(
  currentTab: string,
  onTab: (tab: string) => void,
  options?: { onExitPrompt?: () => void }
): () => void {
  tabHandler = onTab;
  exitPromptHandler = options?.onExitPrompt || null;
  lastHomeBackTs = 0;
  tabStack = currentTab === 'dashboard' ? ['dashboard'] : ['dashboard', currentTab];

  // Native Android / Capacitor: use hardware Back button plugin directly
  if (Capacitor.isNativePlatform()) {
    let disposed = false;
    let handle: PluginListenerHandle | null = null;

    App.addListener('backButton', () => {
      handleNativeBack();
    })
      .then(h => {
        if (disposed) {
          void h.remove();
        } else {
          handle = h;
        }
      })
      .catch(err => {
        console.warn('Capacitor backButton listener failed:', err);
      });

    return () => {
      disposed = true;
      if (handle) {
        void handle.remove();
        handle = null;
      }
      tabHandler = null;
      exitPromptHandler = null;
    };
  }

  // Web browser: preserve existing history/popstate navigation
  try {
    const st = history.state as HistState;
    if (st && (st.utTab || st.utModal !== undefined)) {
      history.replaceState({ utTab: currentTab }, '');
    } else {
      history.replaceState({ utTab: 'dashboard' }, '');
      if (currentTab !== 'dashboard') history.pushState({ utTab: currentTab }, '');
    }
  } catch {
    /* history API blocked: Back simply behaves as before */
  }
  if (!listening) {
    window.addEventListener('popstate', onPop);
    listening = true;
  }
  return () => {
    window.removeEventListener('popstate', onPop);
    listening = false;
    tabHandler = null;
    exitPromptHandler = null;
  };
}

/** A new screen (tab) was opened by the user. */
export function pushTabEntry(tab: string) {
  lastHomeBackTs = 0;

  if (Capacitor.isNativePlatform()) {
    if (tab === 'dashboard') {
      tabStack = ['dashboard'];
    } else if (tabStack[tabStack.length - 1] !== tab) {
      tabStack.push(tab);
      if (tabStack.length > 25) {
        tabStack = ['dashboard', ...tabStack.slice(-24)];
      }
    }
    return;
  }

  enqueue(() => {
    try {
      history.pushState({ utTab: tab }, '');
    } catch {
      /* ignore */
    }
  });
}

/** A popup opened. `close` is called when the user presses Back. */
export function pushBackEntry(close: () => void): number {
  const id = nextId++;
  modalStack.push({ id, close });

  if (Capacitor.isNativePlatform()) {
    return id;
  }

  enqueue(() => {
    try {
      history.pushState({ utModal: id }, '');
    } catch {
      /* ignore */
    }
  });
  return id;
}

/** A popup closed by itself (button, tap outside...). Drops its history entry. */
export function removeBackEntry(id: number) {
  const idx = modalStack.findIndex(m => m.id === id);
  if (idx < 0) return; // already closed through the Back button
  modalStack.splice(idx, 1);

  if (Capacitor.isNativePlatform()) {
    return;
  }

  enqueue(async () => {
    const st = history.state as HistState;
    if (st && st.utModal === id) {
      await backAndWait();
    }
  });
}
