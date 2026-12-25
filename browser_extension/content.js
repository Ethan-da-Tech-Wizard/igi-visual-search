let bar, input, label, matches = [], selected = 0, indexReady = false, queryVersion = 0;

function ensureBar() {
  if (bar) return;
  bar = document.createElement("div");
  bar.style.cssText = "position:fixed;z-index:2147483647;right:24px;top:24px;padding:10px;background:#202124;color:white;border:1px solid #f8c12d;border-radius:10px;font:14px sans-serif;box-shadow:0 6px 20px #0008";
  input = document.createElement("input"); input.placeholder = "Find rendered text…";
  input.style.cssText = "width:260px;background:#303134;border:0;color:white;padding:8px;outline:none";
  label = document.createElement("span"); label.style.marginLeft = "8px";
  bar.append(input, label); document.documentElement.append(bar); input.focus();
  input.addEventListener("input", async () => {
    if (!indexReady) { label.textContent = "indexing rendered page…"; return; }
    const version = ++queryVersion;
    const reply = await chrome.runtime.sendMessage({ type: "igi_query", query: input.value });
    if (version !== queryVersion) return;
    if (reply?.pending) { indexReady = false; label.textContent = "indexing rendered page…"; return; }
    matches = reply?.matches || []; selected = 0; showSelected();
  });
  input.addEventListener("keydown", e => {
    if (e.key === "Escape") { bar.remove(); bar = null; clearHighlight(); }
    if ((e.key === "Enter" || e.key === "ArrowDown") && matches.length) { e.preventDefault(); selected = (selected + 1) % matches.length; showSelected(); }
    if (e.key === "ArrowUp" && matches.length) { e.preventDefault(); selected = (selected - 1 + matches.length) % matches.length; showSelected(); }
  });
}
function clearHighlight() { document.querySelectorAll(".igi-visual-hit").forEach(e => e.remove()); }
function showSelected() {
  clearHighlight(); label.textContent = matches.length ? `${selected + 1} of ${matches.length}` : "no matches";
  const m = matches[selected]; if (!m) return;
  window.scrollTo({ top: m.offset, behavior: "instant" });
  setTimeout(() => {
    const hit = document.createElement("div"); hit.className = "igi-visual-hit";
    hit.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;left:${m.x / m.dpr}px;top:${m.y / m.dpr}px;width:${m.w / m.dpr}px;height:${m.h / m.dpr}px;background:#ffcf0080;outline:3px solid #ffcf00;`;
    document.documentElement.append(hit);
  }, 120);
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === "igi_metrics") {
    // Some Wayland Chromium builds return a desktop-sized capture for
    // captureVisibleTab. Supply the actual document viewport so the native
    // bridge can crop before OCR and coordinates remain true to this tab.
    const dpr = devicePixelRatio;
    sendResponse({
      scrollY, dpr,
      viewport: {
        x: Math.round(screenX * dpr),
        y: Math.round((screenY + outerHeight - innerHeight) * dpr),
        width: Math.round(innerWidth * dpr), height: Math.round(innerHeight * dpr)
      }
    });
    return;
  }
  if (request.type === "igi_advance") {
    const before = scrollY; scrollBy(0, Math.max(innerHeight * 0.82, 200));
    setTimeout(() => sendResponse(scrollY !== before), 150); return true;
  }
  if (request.type === "igi_scroll_to") {
    window.scrollTo({ top: request.offset, behavior: "instant" });
    setTimeout(() => sendResponse({ scrollY }), 180); return true;
  }
  if (request.type === "igi_progress") {
    ensureBar(); indexReady = false; input.disabled = true;
    input.style.opacity = "0.65"; label.textContent = `indexing rendered page (${request.frame + 1})…`; return;
  }
  if (request.type === "igi_ready") {
    ensureBar(); indexReady = true; input.disabled = false; input.style.opacity = "1";
    label.textContent = `${request.count} visual words indexed`;
    // The field is disabled while scanning. Browsers drop focus from disabled
    // controls, so explicitly return it here: the next character must search,
    // never land in the web page behind the finder.
    input.focus();
    // Re-run an already-entered query as soon as a delayed scan becomes ready.
    if (input.value) input.dispatchEvent(new Event("input"));
    return;
  }
  if (request.type === "igi_restore") { window.scrollTo({ top: request.offset, behavior: "instant" }); return; }
  if (request.type === "igi_error") { ensureBar(); indexReady = false; input.disabled = false; input.style.opacity = "1"; label.textContent = `scan failed: ${request.error}`; return; }
});
