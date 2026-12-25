const HOST = "com.igi.visual_navigator";
const MAX_FRAMES = 250;
const CAPTURE_INTERVAL_MS = 600; // Chromium permits only a small number of visible-tab captures per second.
const state = new Map();
// A visual index is expensive and mutates the page scroll position.  Keep one
// authoritative job per tab; queries during that job must wait, never launch
// another competing scan.
const scanJobs = new Map();

const message = (tabId, payload) => chrome.tabs.sendMessage(tabId, payload);
const activeTab = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
const stateKey = tabId => `igi_visual_page_${tabId}`;

async function pageFor(tabId) {
  if (state.has(tabId) && state.get(tabId).words?.length) return state.get(tabId);
  state.delete(tabId);
  const stored = await chrome.storage.session.get(stateKey(tabId));
  const page = stored[stateKey(tabId)];
  if (page?.words?.length) { state.set(tabId, page); return page; }
  return null;
}

function nativeOcr(port, payload) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, words) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); port.onMessage.removeListener(listener); port.onDisconnect.removeListener(disconnected);
      error ? reject(error) : resolve(words);
    };
    const timer = setTimeout(() => finish(new Error("local OCR timed out")), 30000);
    const listener = reply => {
      if (reply.id !== payload.id) return;
      reply.error ? finish(new Error(reply.error)) : finish(null, reply.words || []);
    };
    const disconnected = () => finish(new Error(chrome.runtime.lastError?.message || "local OCR bridge disconnected"));
    port.onMessage.addListener(listener);
    port.onDisconnect.addListener(disconnected);
    port.postMessage(payload);
  });
}

async function scanNow(tab) {
  if (!tab?.id || !tab.url?.startsWith("http")) return;
  const port = chrome.runtime.connectNative(HOST);
  const words = [];
  const seenOffsets = new Set();
  let initial;
  try {
    initial = await message(tab.id, { type: "igi_metrics" });
    // A full-page finder cannot depend on where the reader happened to be
    // standing. Index top-to-bottom, then put them back at their original
    // position when the scan completes.
    await message(tab.id, { type: "igi_scroll_to", offset: 0 });
    await new Promise(resolve => setTimeout(resolve, 250));
    for (let frame = 0; frame < MAX_FRAMES; frame++) {
      const metrics = await message(tab.id, { type: "igi_metrics" });
      if (seenOffsets.has(metrics.scrollY)) break;
      seenOffsets.add(metrics.scrollY);
      await message(tab.id, { type: "igi_progress", frame, max: MAX_FRAMES });
      // Do not burst captureVisibleTab: Chrome rejects rapid consecutive
      // captures with MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND. This also lets
      // compositor scrolling settle before the frame is read.
      await new Promise(resolve => setTimeout(resolve, CAPTURE_INTERVAL_MS));
      const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      const result = await nativeOcr(port, { id: `${tab.id}:${frame}`, image, offset: metrics.scrollY, dpr: metrics.dpr, viewport: metrics.viewport });
      words.push(...result);
      const moved = await message(tab.id, { type: "igi_advance" });
      if (!moved) break;
    }
    // An empty OCR pass is not a valid search index.  Do not poison a prior
    // successful index with it and then tell the user that real text vanished.
    if (!words.length) throw new Error("No rendered text was read; previous index kept");
    const page = { url: tab.url, words, scannedAt: Date.now() };
    state.set(tab.id, page);
    // MV3 workers are intentionally short-lived. Retain this volatile index
    // for the current browser session so the finder does not forget a scan.
    await chrome.storage.session.set({ [stateKey(tab.id)]: page });
    // Returning the reader to where they started must complete before we
    // report readiness; a subsequent match selection can then scroll them to
    // the chosen result without a late restore fighting it.
    await message(tab.id, { type: "igi_restore", offset: initial.scrollY });
    initial = null;
    await message(tab.id, { type: "igi_ready", count: words.length });
  } catch (error) {
    await message(tab.id, { type: "igi_error", error: error.message });
  } finally {
    if (initial) await message(tab.id, { type: "igi_restore", offset: initial.scrollY }).catch(() => {});
    port.disconnect();
  }
}

function scan(tab) {
  if (!tab?.id || !tab.url?.startsWith("http")) return Promise.resolve();
  if (scanJobs.has(tab.id)) return scanJobs.get(tab.id);
  const job = scanNow(tab).finally(() => scanJobs.delete(tab.id));
  scanJobs.set(tab.id, job);
  return job;
}

chrome.commands.onCommand.addListener(async command => {
  if (command === "scan_visual_page") scan(await activeTab());
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (request.type === "igi_scan") { scan(sender.tab); sendResponse({ ok: true }); return; }
  if (request.type === "igi_query") {
    (async () => {
      const page = tabId ? await pageFor(tabId) : null;
      if (tabId && scanJobs.has(tabId)) {
        sendResponse({ pending: true, matches: [] });
        return;
      }
      if ((!page || page.url !== sender.tab?.url) && sender.tab) {
        // A service worker restart or a newly navigated tab must never look
        // like a real empty search. Start a fresh visual index instead.
        scan(sender.tab);
        sendResponse({ pending: true, matches: [] });
        return;
      }
      const q = request.query.toLowerCase();
      const matches = page ? page.words.filter(w => w.text.toLowerCase().includes(q)).slice(0, 200) : [];
      sendResponse({ matches });
    })();
    return true;
  }
});
