// Temporary browser-test diagnostics (REBEL_E2E_DIAG=1 only): records when
// React commits, which components changed state, when streamed Suspense
// content arrives or is client-rendered, and client navigations. The log goes
// to the console and to a hidden <pre id="__diag"> so Playwright traces keep it.
export const e2eDiagnosticsScript = `(() => {
  if (!window.__diagRun) return; // bisect: script present but inert
  const t0 = performance.now(), lines = [];
  const log = (m) => {
    lines.push(Math.round(performance.now() - t0) + "ms " + m);
    console.log("[diag] " + m);
    const pre = document.getElementById("__diag");
    if (pre) pre.textContent = lines.slice(-400).join("\\n");
  };
  window.__diag = log;
  // React reveals streamed sections in $RV, scheduled by $RC with
  // requestAnimationFrame or a timer; log both and whether frames run.
  for (const key of window.__diagWrapReveal ? ["$RC", "$RV"] : []) {
    let value;
    Object.defineProperty(window, key, {
      configurable: true,
      get: () => value,
      set: (f) => {
        value = function (...args) {
          log(key + "(" + args.map((a) => (Array.isArray(a) ? "[" + a.length + "]" : String(a))).join(",") + ")");
          return f.apply(this, args);
        };
      },
    });
  }
  log("visibility " + document.visibilityState);
  document.addEventListener("visibilitychange", () => log("visibility " + document.visibilityState));
  // Passive only: requesting animation frames here made CI pass, so do not.
  let reports = 0;
  const report = setInterval(() => {
    log("visibility=" + document.visibilityState + " S0=" + !!document.getElementById("S:0") + " RB=" + (window.$RB ? window.$RB.length : "-") + " RT=" + typeof window.$RT);
    if (++reports >= 8) clearInterval(report);
  }, 2500);
  const label = (n) => n.nodeType === 8 ? "<!--" + n.data + "-->" : n.nodeName + (n.id ? "#" + n.id : "");
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes)
        if ((n.nodeType === 1 && /^[SB]:/.test(n.id || "")) || (n.nodeType === 8 && /^[$\\/]/.test(n.data)))
          log("dom+ " + label(n) + " in " + label(r.target));
      for (const n of r.removedNodes)
        if ((n.nodeType === 1 && /^[SB]:/.test(n.id || "")) || (n.nodeType === 8 && /^[$\\/]/.test(n.data)))
          log("dom- " + label(n) + " from " + label(r.target));
    }
  }).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", () => log("DOMContentLoaded"));
  addEventListener("load", () => log("load"));
  for (const k of ["pushState", "replaceState"]) {
    const original = history[k];
    history[k] = function (...args) { log("history." + k + " " + String(args[2] || "")); return original.apply(this, args); };
  }
  const originalFetch = window.fetch;
  window.fetch = function (input, init) {
    const headers = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
    const url = typeof input === "string" ? input : input.url || String(input);
    if (headers.has("rsc") || headers.has("next-action"))
      log("fetch " + (headers.has("next-action") ? "action " : "rsc ") + url.replace(location.origin, ""));
    return originalFetch.apply(this, arguments);
  };
  const name = (f) => {
    const t = f.type;
    if (!t) return "tag" + f.tag;
    if (typeof t === "string") return t;
    return t.displayName || t.name || (t.render && (t.render.displayName || t.render.name)) || "anon(tag" + f.tag + ")";
  };
  let commits = 0;
  if (window.__diagReactHook) window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false, supportsFiber: true, renderers: new Map(),
    inject(renderer) { const id = this.renderers.size + 1; this.renderers.set(id, renderer); log("react " + renderer.version); return id; },
    checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    onCommitFiberRoot(id, root, priority) {
      if (++commits > 60) return;
      const changed = [], suspense = [];
      const visit = (f, depth) => {
        for (let c = f; c; c = c.sibling) {
          const a = c.alternate;
          if (c.tag === 13 || c.tag === 31) {
            const describe = (s) => !s ? "shown" : s.dehydrated ? "dehydrated" : "fallback";
            const was = a ? describe(a.memoizedState) : "none", now = describe(c.memoizedState);
            if (was !== now || (c.flags & 128))
              suspense.push(was + "->" + now + (c.flags & 128 ? "(didCapture)" : ""));
          }
          if (a && (c.tag === 0 || c.tag === 1 || c.tag === 11 || c.tag === 15) && c.memoizedState !== a.memoizedState)
            changed.push(name(c));
          if (c.child && depth < 400) visit(c.child, depth + 1);
        }
      };
      try { visit(root.current, 0); } catch (e) { log("walk error " + e); }
      log("commit#" + commits + " priority=" + priority + " stateChanged=[" + changed.slice(0, 12).join(",") + "] suspense=[" + suspense.slice(0, 8).join(" ") + "]");
    },
  };
})();`;
