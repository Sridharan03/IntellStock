const appEl = document.getElementById("app");
const toastEl = document.getElementById("toast");

const ICONS = {
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5M12 22V12"/></svg>',
  warehouse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-8h6v8"/></svg>',
  package: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m16.5 9.4-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>',
  truck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 17h4V5H2v12h3"/><path d="M14 17h5l3-5v-2h-8"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>',
  trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17 9 11l4 4 8-8"/><path d="M14 7h7v7"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m10.3 3.9-7.5 13A2 2 0 0 0 4.5 20h15a2 2 0 0 0 1.7-3.1l-7.5-13a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.7.9 1.2 1.5 1.3H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0 1.5 1Z"/></svg>',
};

const NAV = [
  { group: "OVERVIEW", items: [{ href: "/dashboard", label: "Dashboard", icon: "dash" }] },
  {
    group: "OPERATIONS",
    items: [
      { href: "/inventory", label: "Inventory", icon: "box" },
      { href: "/products", label: "Products", icon: "package" },
      { href: "/warehouses", label: "Warehouses", icon: "warehouse" },
      { href: "/assets", label: "Assets", icon: "package" },
    ],
  },
  {
    group: "SUPPLY CHAIN",
    items: [
      { href: "/suppliers", label: "Suppliers", icon: "truck" },
      { href: "/procurement", label: "Procurement", icon: "file" },
    ],
  },
  {
    group: "INTELLIGENCE",
    items: [
      { href: "/forecasting", label: "Forecasting", icon: "trend" },
      { href: "/portfolio", label: "3D RFM Portfolio", icon: "trend" },
      { href: "/festivals", label: "Festival Intelligence", icon: "spark" },
      { href: "/risk", label: "Risk & Anomalies", icon: "alert" },
      { href: "/digital-warehouse", label: "Digital Warehouse", icon: "warehouse" },
      { href: "/simulator", label: "What-If Simulator", icon: "trend" },
    ],
  },
  { group: "AI", items: [{ href: "/recommendations", label: "Recommendation Center", icon: "spark", ai: true }, { href: "/copilot", label: "INTELL-BOT", icon: "spark", ai: true }] },
  {
    group: "MANAGEMENT",
    items: [
      { href: "/reports", label: "Reports", icon: "file" },
      { href: "/users", label: "Users & Roles", icon: "users" },
      { href: "/audit", label: "Audit Logs", icon: "file" },
      { href: "/settings", label: "Settings", icon: "cog" },
    ],
  },
];

function _loadStoredUser() {
  try {
    return JSON.parse(sessionStorage.getItem("intellstock_user") || "null");
  } catch {
    sessionStorage.removeItem("intellstock_user");
    return null;
  }
}

const state = {
  user: _loadStoredUser(),
  token: sessionStorage.getItem("intellstock_token"),
  warehouse: "ALL",
  theme: localStorage.getItem("intellstock_theme") || "light",
  copilotOpen: false,
  copilotTyping: false,
  messages: [],
  pendingAction: null,
  searchOpen: false,
  notesOpen: false,
  modal: null,
  products: [],
  warehouses: [],
  portfolioPoints: [],
  portfolioRotation: { x: -18, y: 28 },
  portfolioZoom: 1,
  simRotation: { x: -18, y: 28 },
  simZoom: 1,
  simulationPoints: [],
};
let renderVersion = 0;
let renderInFlight = false;
let renderQueued = false;

document.documentElement.dataset.theme = state.theme === "dark" ? "dark" : "light";

function toast(msg) {
  toastEl.hidden = false;
  toastEl.textContent = msg;
  setTimeout(() => {
    toastEl.hidden = true;
  }, 3500);
}

function money(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
  return `₹${Math.round(v).toLocaleString("en-IN")}`;
}

function num(n) {
  return Number(n || 0).toLocaleString("en-IN");
}

function badge(level) {
  const map = {
    HEALTHY: "b-healthy",
    LOW: "b-low",
    WATCH: "b-watch",
    MEDIUM: "b-watch",
    HIGH: "b-high",
    CRITICAL: "b-critical",
    ACTIVE: "b-healthy",
    MAINTENANCE: "b-watch",
    DAMAGED: "b-critical",
    RETIRED: "b-gray",
    DRAFT: "b-gray",
    PENDING: "b-watch",
    APPROVED: "b-info",
    ORDERED: "b-info",
    IN_TRANSIT: "b-ai",
    RECEIVED: "b-healthy",
    CANCELLED: "b-critical",
    RISK: "b-critical",
    NORMAL: "b-watch",
    GOOD: "b-healthy",
  };
  return `<span class="badge ${map[level] || "b-gray"}">${escapeHtml(level)}</span>`;
}

function clearSession() {
  state.token = null;
  state.user = null;
  state.searchOpen = false;
  state.notesOpen = false;
  state.modal = null;
  state.copilotOpen = false;
  state.copilotTyping = false;
  state.pendingAction = null;
  state.lastCopilotQuestion = null;
  sessionStorage.removeItem("intellstock_token");
  sessionStorage.removeItem("intellstock_user");
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", "X-Workspace-Token": state.token || "", ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: "Unable to read the server response." };
  }
  if (!res.ok) {
    if (res.status === 401 && path !== "/api/auth/login") {
      clearSession();
    }
    const msg = typeof data.reply === "string" ? data.reply : (typeof data.detail === "string" ? data.detail : "Something went wrong. Please try again.");
    const error = new Error(msg);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function navigate(path) {
  if (location.pathname !== path) history.pushState({}, "", path);
  render();
}

window.addEventListener("popstate", () => render());
setInterval(() => {
  if (!renderInFlight && state.token && !state.copilotTyping && ["/dashboard", "/recommendations", "/risk", "/forecasting", "/portfolio"].includes(location.pathname) && !state.modal && !state.searchOpen) render();
}, 30000);
window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    state.searchOpen = true;
    render();
    setTimeout(() => document.getElementById("global-search")?.focus(), 20);
  }
  if (e.key === "Escape") {
    state.searchOpen = false;
    state.notesOpen = false;
    state.modal = null;
    render();
  }
});
document.addEventListener("click", (e) => {
  if (!e.target?.isConnected) return;
  if (state.searchOpen && !e.target.closest(".search-wrap")) {
    state.searchOpen = false;
    render();
  }
  if (state.notesOpen && !e.target.closest(".notes-wrap")) {
    state.notesOpen = false;
    render();
  }
});

function layout(inner) {
  const path = location.pathname;
  const navHtml = NAV.map((g) => {
    const items = g.items
      .map((it) => {
        const active = path === it.href || (it.href !== "/dashboard" && path.startsWith(it.href));
        return `<button class="nav-item ${active ? "active" : ""} ${it.ai ? "ai" : ""}" data-href="${escapeAttr(it.href)}">${ICONS[it.icon] || ""} ${escapeHtml(it.label)}</button>`;
      })
      .join("");
    return `<div class="nav-group">${g.group}</div>${items}`;
  }).join("");

  return `
    <div class="app">
      <div class="nav-scrim" id="nav-scrim"></div>
      <aside class="sidebar" id="sidebar">
        <div class="sidebar-brand">
          <div class="brand-mark">◈</div>
          <div>
            <strong>IntellStock</strong>
            <small>AI Warehouse Intelligence</small>
          </div>
        </div>
        <nav class="sidebar-nav">${navHtml}</nav>
      </aside>
      <section class="main">
        <header class="topbar">
          <div class="topbar-left">
            <button class="icon-btn mobile-toggle" id="menu-btn" aria-label="Open menu">☰</button>
            <div class="search-wrap">
              <button type="button" class="search-box" id="open-search"><span>Search products, SKU, suppliers…</span><kbd>Ctrl K</kbd></button>
              ${state.searchOpen ? `<div class="panel search-panel" id="search-panel"><input id="global-search" placeholder="Search products, SKU, suppliers, warehouses..." autofocus /><div id="search-results" class="search-results"></div></div>` : ""}
            </div>
          </div>
          <div class="topbar-right">
            <select id="wh-select" class="wh-select" aria-label="Warehouse">
              <option value="ALL">All warehouses</option>
              ${state.warehouses.map((warehouse) => `<option value="${escapeAttr(warehouse.warehouse_id)}">${escapeHtml(warehouse.warehouse_name)}</option>`).join("")}
            </select>
            <div class="notes-wrap">
              <button class="icon-btn" id="notes-btn" aria-label="Notifications" title="Alerts">🔔${state.notesOpen ? "" : '<span class="dot"></span>'}</button>
              ${state.notesOpen ? notesPanel() : ""}
            </div>
            <button class="btn btn-ai topbar-ask" id="ask-intellstock">✦ Ask</button>
            <div class="avatar" title="${escapeAttr(state.user?.full_name || "")}">${escapeHtml((state.user?.full_name || "A").slice(0, 1))}</div>
          </div>
        </header>
        <div class="page">${inner}</div>
      </section>
    </div>
    ${path === "/copilot" ? "" : state.copilotOpen ? copilotPanel() : `<button class="copilot-fab" id="fab" type="button">✦ INTELL-BOT</button>`}
    ${state.modal || ""}
  `;
}

function notesPanel() {
  return `<div class="panel" id="notes-panel">
    <div class="panel-head">
      <strong>System Alerts</strong>
      <span class="badge b-healthy">Live</span>
    </div>
    <div class="notes-list">
      <div class="note-item"><span class="badge b-critical">Priority</span><div><strong>Festival demand watch</strong><p>Review upcoming festival coverage in Festival Intelligence.</p></div></div>
      <div class="note-item"><span class="badge b-info">AI</span><div><strong>INTELL-BOT ready</strong><p>Ask questions grounded in your warehouse database.</p></div></div>
      <div class="note-item"><span class="badge b-healthy">Data</span><div><strong>Workspace ready</strong><p>Inventory, warehouses, and forecasts are in sync.</p></div></div>
    </div>
  </div>`;
}

// ── Session-persistent chat history ──────────────────────────────────
function _loadChatHistory() {
  try {
    return JSON.parse(sessionStorage.getItem("copilot_history") || "[]");
  } catch { return []; }
}
function _saveChatHistory(msgs) {
  try { sessionStorage.setItem("copilot_history", JSON.stringify(msgs.slice(-40))); } catch {}
}

// Initialise from session on first load
if (!state.messages.length) {
  const saved = _loadChatHistory();
  if (saved.length) state.messages = saved;
}

function _formatTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatInlineMarkdown(raw) {
  let s = escapeHtml(raw);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");
  return s;
}

function markdownTableCells(line) {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|")) text = text.slice(0, -1);
  return text.split("|").map((cell) => cell.trim());
}

function isMarkdownTableSeparator(line) {
  const cells = markdownTableCells(line);
  return cells.length >= 2 && cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s/g, "")));
}

function isMarkdownTableRow(line) {
  const text = line.trim();
  return text.includes("|") && !isMarkdownTableSeparator(text);
}

function formatMarkdown(text) {
  if (!text) return "";
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = Math.min(heading[1].length + 1, 5);
      html.push(`<h${level}>${formatInlineMarkdown(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (isMarkdownTableRow(trimmed) && i + 1 < lines.length && isMarkdownTableSeparator(lines[i + 1])) {
      const header = markdownTableCells(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && isMarkdownTableRow(lines[i])) {
        rows.push(markdownTableCells(lines[i]));
        i += 1;
      }
      html.push(
        `<div class="md-table"><table><thead><tr>${header.map((cell) => `<th>${formatInlineMarkdown(cell)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((row) => `<tr>${header.map((_, index) => `<td>${formatInlineMarkdown(row[index] || "")}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`
      );
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(formatInlineMarkdown(lines[i].trim().replace(/^[-*•]\s+/, "")));
        i += 1;
      }
      html.push(`<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`);
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(formatInlineMarkdown(lines[i].trim().replace(/^\d+[.)]\s+/, "")));
        i += 1;
      }
      html.push(`<ol>${items.map((item) => `<li>${item}</li>`).join("")}</ol>`);
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quotes = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quotes.push(formatInlineMarkdown(lines[i].trim().replace(/^>\s?/, "")));
        i += 1;
      }
      html.push(`<blockquote>${quotes.join("<br>")}</blockquote>`);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      html.push("<hr>");
      i += 1;
      continue;
    }

    const paragraph = [];
    while (i < lines.length) {
      const next = lines[i].trim();
      if (!next) break;
      if (/^#{1,4}\s+/.test(next)) break;
      if (/^[-*•]\s+/.test(next) || /^\d+[.)]\s+/.test(next) || next.startsWith(">")) break;
      if (isMarkdownTableRow(next) && i + 1 < lines.length && isMarkdownTableSeparator(lines[i + 1])) break;
      paragraph.push(next);
      i += 1;
    }
    html.push(`<p>${paragraph.map(formatInlineMarkdown).join("<br>")}</p>`);
  }

  return html.join("");
}

function _renderMsg(m, index) {
  const isUser = m.role === "user";
  const avatar = isUser
    ? `<span class="msg-avatar user-avatar">${escapeHtml((state.user?.full_name || "U")[0].toUpperCase())}</span>`
    : `<span class="msg-avatar bot-avatar">✦</span>`;
  const bubbleContent = isUser ? escapeHtml(m.text).replace(/\n/g, "<br>") : formatMarkdown(m.text);
  const retryText = m.retryText || state.lastCopilotQuestion || "";
  const canWaitCountdown = Boolean(m.retryAt && m.errorCode !== "quota_daily" && m.retryAt > Date.now());
  const retrySecs = canWaitCountdown ? Math.max(1, Math.ceil((m.retryAt - Date.now()) / 1000)) : 0;
  const retry = m.retryable && retryText
    ? `<button class="btn btn-secondary btn-small" type="button" data-retry-copilot data-retry-index="${Number.isInteger(index) ? index : ""}" ${canWaitCountdown ? `data-retry-at="${m.retryAt}" disabled` : ""}>${canWaitCountdown ? `Try again in ${retrySecs}s` : "Try again"}</button>`
    : "";
  const bubble = `<div class="msg-bubble">${bubbleContent}${retry ? `<div class="mt">${retry}</div>` : ""}</div>`;
  const ts = m.ts ? `<span class="msg-ts">${_formatTime(m.ts)}</span>` : "";
  return `<div class="msg-row ${isUser ? "msg-user" : "msg-bot"}">${avatar}<div class="msg-content">${bubble}${ts}</div></div>`;
}

function _typingIndicator() {
  return `<div class="msg-row msg-bot" id="typing-row">
    <span class="msg-avatar bot-avatar">✦</span>
    <div class="msg-content">
      <div class="msg-bubble typing-bubble" role="status" aria-label="INTELL-BOT is typing">
        <span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>
      </div>
    </div>
  </div>`;
}

function _actionDetails(action) {
  if (action.type === "PURCHASE_REQUEST") {
    return `<div class="ai-action-grid"><div><span>Product</span><strong>${escapeHtml(action.product_name || action.product_id)}</strong></div><div><span>Quantity</span><strong>${num(action.quantity)} units</strong></div><div><span>Estimated cost</span><strong>${money(action.estimated_cost)}</strong></div><div><span>Supplier</span><strong>${escapeHtml(action.supplier_id || "Selected supplier")}</strong></div></div><p class="ai-action-reason">${escapeHtml(action.reason || "Recommended from current inventory thresholds.")}</p>`;
  }
  if (action.type === "CANCEL_PURCHASE_ORDER") {
    return `<p>Cancel purchase order <strong>${escapeHtml(action.po_id)}</strong>?</p><p class="ai-action-reason">${escapeHtml(action.reason || "Cancellation requested through INTELL-BOT.")}</p>`;
  }
  return `<p>INTELL-BOT is ready to apply this warehouse action.</p>`;
}

function copilotPanel(mode = "float") {
  const hasHistory = state.messages.length > 0;
  const welcome = hasHistory ? "" : `<div class="copilot-welcome">
    <div class="copilot-welcome-icon">✦</div>
    <h3>INTELL-BOT</h3>
    <p>Powered by Gemini · Ask me anything about your inventory, suppliers, warehouses, or forecasts.</p>
  </div>`;
  const msgs = state.messages.map((m, i) => _renderMsg(m, i)).join("");
  const typingHtml = state.copilotTyping ? _typingIndicator() : "";
  const pending = state.pendingAction
    ? `<div class="ai-confirm-card">
        <div class="ai-confirm-header"><span class="ai-confirm-icon">⚡</span> Confirm ${state.pendingAction.type === "PURCHASE_REQUEST" ? "Purchase Request" : state.pendingAction.type === "CANCEL_PURCHASE_ORDER" ? "Order Cancellation" : "Action"}</div>
        ${_actionDetails(state.pendingAction)}
        <div class="ai-confirm-actions">
          <button class="btn btn-secondary" id="cancel-act">Cancel</button>
          <button class="btn btn-primary" id="confirm-act">Confirm</button>
        </div>
      </div>`
    : "";
  const chips = hasHistory ? "" : `<div class="chips">
    <button class="chip" data-prompt="What should I purchase before Diwali?">🎉 Festival planning</button>
    <button class="chip" data-prompt="Which products are at stockout risk?">⚠️ Stockout risk</button>
    <button class="chip" data-prompt="Which warehouse is almost full?">🏭 Warehouse capacity</button>
    <button class="chip" data-prompt="Who is the best supplier?">📦 Best supplier</button>
    <button class="chip" data-prompt="Give me an inventory summary">📊 Inventory summary</button>
  </div>`;
  return `
    <aside class="copilot${mode === "page" ? " copilot-page" : ""}" role="dialog" aria-label="INTELL-BOT">
      <header class="copilot-header">
        <div class="copilot-header-info">
          <span class="copilot-header-dot"></span>
          <div class="copilot-titles">
            <strong>INTELL-BOT</strong>
            <span class="copilot-powered">Gemini · AI Warehouse Copilot</span>
          </div>
        </div>
        <div class="copilot-header-actions">
          <button class="icon-btn" id="clear-copilot" title="Clear chat" type="button">🗑</button>
          ${mode === "page" ? "" : `<button class="icon-btn" id="close-copilot" title="Close" type="button">×</button>`}
        </div>
      </header>
      <div class="copilot-body" id="copilot-body">
        ${welcome}
        ${msgs}
        ${typingHtml}
        ${chips}
        ${pending}
      </div>
      <form class="copilot-input" id="copilot-form">
        <input id="copilot-q" name="q" maxlength="4000" placeholder="Ask about inventory, suppliers, forecasts…" autocomplete="off" ${state.copilotTyping ? "disabled" : ""} />
        <button class="btn btn-ai" type="submit" id="copilot-send" ${state.copilotTyping ? "disabled" : ""}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
        </button>
      </form>
    </aside>`;
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function loginView(err = "") {
  return `
    <div class="login-wrap">
      <form class="login-card" id="login-form">
        <div class="brand-mark">◈</div>
        <h1>IntellStock</h1>
        <p>Manage today. Predict tomorrow. Optimize automatically.</p>
        ${err ? `<div class="error-box">${escapeHtml(err)}</div>` : ""}
        <div class="field"><label>Username</label><input name="username" value="admin" required /></div>
        <div class="field"><label>Password</label><input name="password" type="password" value="123" required /></div>
        <button class="btn btn-primary btn-full" type="submit">Sign in</button>
        <p class="mt">Demo: admin / 123</p>
      </form>
    </div>`;
}

function forecastChart(points, range = 30) {
  const data = (points || []).filter((p) => Number.isFinite(Number(p.day_offset)) && p.day_offset >= -range && [p.historical, p.forecast, p.lower_bound, p.upper_bound].some((v) => Number.isFinite(Number(v))));
  if (!data.length) return "<p>No forecast series yet.</p>";
  const w = 820, h = 340, left = 64, right = 22, top = 28, bottom = 58;
  const ys = data.flatMap((p) => [p.historical, p.forecast, p.lower_bound, p.upper_bound].map(Number).filter(Number.isFinite));
  if (!ys.length) return "<p>No valid demand values are available.</p>";
  const min = Math.max(0, Math.floor(Math.min(...ys) * 0.9)),
    max = Math.ceil(Math.max(...ys) * 1.1),
    plotHeight = h - top - bottom;
  const x = (i) => left + (i / Math.max(1, data.length - 1)) * (w - left - right);
  const y = (v) => h - bottom - ((v - min) / (max - min || 1)) * plotHeight;
  const hist = data.map((p, i) => (p.historical != null ? `${x(i)},${y(p.historical)}` : null)).filter(Boolean);
  const fc = data.map((p, i) => (p.forecast != null ? `${x(i)},${y(p.forecast)}` : null)).filter(Boolean);
  const upper = data.map((p, i) => (p.upper_bound != null ? `${x(i)},${y(p.upper_bound)}` : null)).filter(Boolean);
  const lower = data.map((p, i) => (p.lower_bound != null ? `${x(i)},${y(p.lower_bound)}` : null)).filter(Boolean).reverse();
  const band = upper.length && lower.length ? `${upper.join(" ")} ${lower.join(" ")}` : "";
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const value = min + ((max - min) * i) / 4;
    const tickY = y(value);
    return `<line x1="${left}" y1="${tickY}" x2="${w - right}" y2="${tickY}" class="forecast-grid"/><text x="${left - 10}" y="${tickY + 4}" text-anchor="end" class="forecast-tick">${num(Math.round(value))}</text>`;
  }).join("");
  const labelIndexes = [...new Set([0, Math.floor((data.length - 1) / 2), data.length - 1])];
  const labels = labelIndexes.map((i) => `<text x="${x(i)}" y="${h - 26}" text-anchor="middle" class="forecast-tick">${escapeHtml(data[i].date || data[i].day || `Day ${data[i].day_offset}`)}</text>`).join("");
  const boundary = data.findIndex((p) => p.forecast != null);
  const boundaryX = boundary > 0 ? x(boundary) : null;
  return `<div class="forecast-chart-wrap"><svg class="forecast-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Demand forecast showing historical demand, forecast demand, and confidence range">
    ${ticks}<line x1="${left}" y1="${h - bottom}" x2="${w - right}" y2="${h - bottom}" class="forecast-axis"/><line x1="${left}" y1="${top}" x2="${left}" y2="${h - bottom}" class="forecast-axis"/>
    ${band ? `<polygon points="${band}" class="forecast-band"/>` : ""}${boundaryX ? `<line x1="${boundaryX}" y1="${top}" x2="${boundaryX}" y2="${h - bottom}" class="forecast-boundary"/><text x="${boundaryX + 8}" y="${top + 16}" class="forecast-boundary-label">Forecast starts</text>` : ""}
    <polyline class="forecast-historical" points="${hist.join(" ")}" /><polyline class="forecast-projected" points="${fc.join(" ")}" />${labels}
    <text x="${left}" y="16" class="forecast-axis-title">Demand (units)</text><text x="${w - right}" y="${h - 6}" text-anchor="end" class="forecast-axis-title">Time</text>
  </svg></div><div class="actions forecast-legend"><span><i class="forecast-key historical"></i>Historical demand</span><span><i class="forecast-key projected"></i>Forecast demand</span><span><i class="forecast-key confidence"></i>Confidence range</span></div><p class="forecast-help">The solid line shows recorded demand. The dashed line is the expected future demand; the shaded area shows the likely range around the forecast.</p>`;
}

function simulationPredictionChart(points) {
  if (!points?.length) return "<p>No prediction series available.</p>";
  const width = 620, height = 250, left = 46, right = 16, top = 18, bottom = 34;
  const max = Math.max(1, ...points.flatMap((point) => [point.baseline, point.scenario])) * 1.12;
  const x = (index) => left + (index / Math.max(1, points.length - 1)) * (width - left - right);
  const y = (value) => height - bottom - (value / max) * (height - top - bottom);
  const line = (key) => points.map((point, index) => `${x(index)},${y(point[key])}`).join(" ");
  const grid = [0, 0.25, 0.5, 0.75, 1].map((step) => {
    const gridY = y(max * step);
    return `<line x1="${left}" y1="${gridY}" x2="${width - right}" y2="${gridY}" class="sim-chart-grid"/><text x="${left - 8}" y="${gridY + 4}" text-anchor="end" class="sim-chart-tick">${num(Math.round(max * step))}</text>`;
  }).join("");
  const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  const labels = labelIndexes.map((index) => `<text x="${x(index)}" y="${height - 10}" text-anchor="middle" class="sim-chart-tick">Day ${points[index].day}</text>`).join("");
  const scenarioArea = `${x(0)},${height - bottom} ${line("scenario")} ${x(points.length - 1)},${height - bottom}`;
  return `<div class="sim-chart-wrap"><svg class="sim-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Fourteen-day baseline and scenario demand prediction"><polygon points="${scenarioArea}" class="sim-chart-area"/>${grid}<line x1="${left}" y1="${top}" x2="${left}" y2="${height - bottom}" class="sim-chart-axis"/><line x1="${left}" y1="${height - bottom}" x2="${width - right}" y2="${height - bottom}" class="sim-chart-axis"/><polyline points="${line("baseline")}" class="sim-chart-baseline"/><polyline points="${line("scenario")}" class="sim-chart-scenario"/>${labels}<text x="${left}" y="12" class="sim-chart-axis-title">Units demanded</text><text x="${width - right}" y="${height - 2}" text-anchor="end" class="sim-chart-axis-title">Days ahead</text></svg><div class="sim-chart-legend"><span class="sim-legend-base">Baseline forecast (normal demand)</span><span class="sim-legend-scenario">Scenario prediction (with your inputs)</span></div><p class="sim-chart-help">Read the graph from left to right. A higher scenario line means the selected demand, promotion, or supplier-delay assumptions increase expected demand above the normal forecast.</p></div>`;
}

function simulation3DChart(points) {
  if (!points?.length) return "<p>No prediction series available.</p>";
  const width = 760, height = 410, cx = 380, cy = 230;
  const maxDemand = Math.max(1, ...points.flatMap((p) => [Number(p.baseline), Number(p.scenario)]));
  const maxGap = Math.max(1, ...points.map((p) => Math.abs(Number(p.scenario) - Number(p.baseline))));
  const yaw = state.simRotation.y * Math.PI / 180;
  const pitch = state.simRotation.x * Math.PI / 180;
  const project = (x, y, z) => {
    const rotatedX = x * Math.cos(yaw) - z * Math.sin(yaw);
    const rotatedZ = x * Math.sin(yaw) + z * Math.cos(yaw);
    const rotatedY = y * Math.cos(pitch) - rotatedZ * Math.sin(pitch);
    const px = rotatedX * 280 * state.simZoom;
    const py = 150 - rotatedY * 230 * state.simZoom;
    return { x: cx + px, y: cy + py };
  };
  const line = (a, b, cls) => `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="${cls}"/>`;
  const origin = project(0, 0, 0), xEnd = project(1, 0, 0), yEnd = project(0, 1, 0), zEnd = project(0, 0, 1);
  const grid = [0.25, 0.5, 0.75, 1].map((v) => line(project(v, 0, 0), project(v, 0, 1), "sim3d-grid") + line(project(0, v, 0), project(1, v, 0), "sim3d-grid")).join("");
  const series = (key, cls) => points.map((p, i) => project(i / Math.max(1, points.length - 1), Number(p[key]) / maxDemand, Math.abs(Number(p.scenario) - Number(p.baseline)) / maxGap)).map((p, i, all) => i ? line(all[i - 1], p, cls) : "").join("");
  const dots = (key, cls) => points.map((p, i) => { const pos = project(i / Math.max(1, points.length - 1), Number(p[key]) / maxDemand, Math.abs(Number(p.scenario) - Number(p.baseline)) / maxGap); return `<circle cx="${pos.x}" cy="${pos.y}" r="5" class="${cls}"><title>Day ${p.day}: ${key} ${num(p[key])} units</title></circle>`; }).join("");
  return `<div class="sim3d-wrap"><div class="sim3d-toolbar"><strong>3D Scenario Demand Space</strong><span>Drag to rotate 360° · scroll to zoom</span><div class="actions"><button class="btn btn-secondary btn-small" data-sim-zoom="out">−</button><button class="btn btn-secondary btn-small" data-sim-zoom="in">+</button><button class="btn btn-secondary btn-small" data-sim-rotate="left">Rotate left</button><button class="btn btn-secondary btn-small" data-sim-rotate="right">Rotate right</button><button class="btn btn-secondary btn-small" data-sim-reset>Reset</button></div></div><svg class="sim3d-chart" id="sim3d-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Three-dimensional what-if simulation chart with X day, Y demand, and Z scenario impact axes"><defs><linearGradient id="sim3d-bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#071c2f"/><stop offset="1" stop-color="#123c52"/></linearGradient></defs><rect width="${width}" height="${height}" rx="18" fill="url(#sim3d-bg)"/>${grid}${line(origin, xEnd, "sim3d-axis")}${line(origin, yEnd, "sim3d-axis")}${line(origin, zEnd, "sim3d-axis")}${series("baseline", "sim3d-baseline")}${series("scenario", "sim3d-scenario")}${dots("baseline", "sim3d-base-dot")}${dots("scenario", "sim3d-scenario-dot")}<text x="${xEnd.x}" y="${xEnd.y + 24}" class="sim3d-label">X · DAYS AHEAD</text><text x="${yEnd.x - 10}" y="${yEnd.y - 12}" class="sim3d-label">Y · DEMAND (UNITS)</text><text x="${zEnd.x + 10}" y="${zEnd.y - 8}" class="sim3d-label">Z · SCENARIO IMPACT</text><text x="28" y="34" class="sim3d-title">3D SCENARIO DEMAND SPACE</text></svg><div class="sim-chart-legend"><span class="sim-legend-base">Baseline demand</span><span class="sim-legend-scenario">Scenario demand</span></div><p class="sim-chart-help">X shows time, Y shows demand volume, and Z shows scenario impact. Hover points for exact values.</p></div>`;
}

async function pageDashboard() {
  const d = await api(`/api/dashboard?warehouse=${state.warehouse}`);
  state.warehouses = d.warehouses || [];
  if (!d.loaded) {
    return `
      <div class="page-head">
        <div>
          <h1>${greeting()}, ${escapeHtml((state.user?.full_name || "User").split(" ")[0])}</h1>
          <p>Inventory Intelligence System</p>
        </div>
      </div>
      <div class="card ai-card mb" style="border-left: 4px solid var(--accent-color, #315CFF); padding: 24px; margin-bottom: 20px;">
        <h2 style="margin:0 0 8px 0;">No Dataset Imported</h2>
        <p style="margin:0 0 16px 0; color:var(--text-secondary);">Upload a valid dataset to begin inventory analysis and AI forecasting.</p>
        ${datasetDropzone({ compact: false, loaded: false })}
      </div>
      <div class="kpi-grid">
        <div class="card"><div class="kpi-label">Inventory Value</div><div class="kpi-value" style="font-size:16px; color:#888;">No Data Available</div></div>
        <div class="card"><div class="kpi-label">Stockout Risk</div><div class="kpi-value" style="font-size:16px; color:#888;">No Data Available</div></div>
        <div class="card"><div class="kpi-label">Warehouse Utilization</div><div class="kpi-value" style="font-size:16px; color:#888;">No Data Available</div></div>
        <div class="card"><div class="kpi-label">Pending Procurement</div><div class="kpi-value" style="font-size:16px; color:#888;">No Data Available</div></div>
      </div>
      <div class="grid-2 mt">
        <div class="card">
          <h3>Demand Forecast</h3>
          <div style="padding: 40px; text-align: center; color:#888;"><p><strong>No Dataset Imported</strong></p><p>Import a CSV dataset to render AI demand forecasts.</p></div>
        </div>
        <div class="card ai-card">
          <div class="ai-label">✦ AI INSIGHT</div>
          <h3>AI Engine Waiting for Data</h3>
          <p>No inventory dataset loaded. Upload data to unlock stockout risk and demand insights.</p>
        </div>
      </div>
      <div class="grid-2 mt">
        <div class="card">
          <h3>Inventory Health</h3>
          <div style="padding: 30px; text-align: center; color:#888;"><p>No Data Available</p></div>
        </div>
        <div class="card ai-card">
          <div class="ai-label">✦ AI RECOMMENDATION</div>
          <h3>No Recommendations Available</h3>
          <p>Import a valid dataset to generate AI reorder and stock management recommendations.</p>
        </div>
      </div>
      <div class="card mt">
        <h3>Recent transactions</h3>
        <div style="padding: 30px; text-align: center; color:#888;"><p>No Records Available</p></div>
      </div>`;
  }
  const rec = d.recommendation;
  const hasFestival = Boolean(d.festival?.festival_id);
  return `
    <div class="page-head">
      <div>
        <h1>${greeting()}, ${escapeHtml((state.user?.full_name || "User").split(" ")[0])}</h1>
        <p>Here's what needs your attention today.</p>
      </div>
    </div>
    ${datasetDropzone({ compact: true, loaded: true })}
    <div class="kpi-grid">
      <div class="card"><div class="kpi-label">Inventory Value</div><div class="kpi-value">${money(d.kpis.inventory_value)}</div><div class="trend up">↑ ${d.kpis.inventory_value_trend}%</div></div>
      <div class="card"><div class="kpi-label">Stockout Risk</div><div class="kpi-value">${d.kpis.stockout_count}</div><div class="trend down">↑ ${d.kpis.stockout_trend} products</div></div>
      <div class="card"><div class="kpi-label">Warehouse Utilization</div><div class="kpi-value">${d.kpis.utilization}%</div><div class="trend up">+${d.kpis.utilization_trend}%</div></div>
      <div class="card"><div class="kpi-label">Pending Procurement</div><div class="kpi-value">${money(d.kpis.pending_value)}</div><div>${d.kpis.pending_orders} orders</div></div>
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>Demand Forecast</h3>
        ${forecastChart(d.forecast)}
      </div>
      <div class="card ai-card">
        <div class="ai-label">✦ AI INSIGHT</div>
        <h3>${escapeHtml(d.festival.festival_name)} demand is expected to change by approximately ${d.demand_lift}%.</h3>
        <p>${d.affected_products} products affected · ${d.at_risk} at elevated stockout risk.</p>
        ${hasFestival ? `<button class="btn btn-ai" data-href="/festivals/${encodeURIComponent(d.festival.festival_id)}">Analyze festival impact</button>` : ""}
      </div>
    </div>
    <div class="card ai-card mt">
      <div class="hero-fest">
        <div>
          <div class="ai-label">✦ UPCOMING FESTIVAL</div>
          <h2 style="margin:8px 0 0">${escapeHtml(d.festival.festival_name)}</h2>
          <p>${escapeHtml(d.festival.start_date)} · ${escapeHtml(d.festival.region)}</p>
        </div>
        <div class="days">${d.festival.days} DAYS</div>
      </div>
      <p>Expected demand <strong>+${d.demand_lift}%</strong></p>
      <div class="bar"><span style="width:${Math.min(100, d.demand_lift + 18)}%"></span></div>
      <p>${d.affected_products} products affected · ${d.at_risk} products at risk · Estimated opportunity ${money(d.estimated_revenue)}</p>
      ${hasFestival ? `<button class="btn btn-primary" data-href="/festivals/${encodeURIComponent(d.festival.festival_id)}">View Festival Intelligence →</button>` : ""}
    </div>
    <div class="grid-2 mt">
      <div class="card">
        <h3>Inventory Health</h3>
        <p>Healthy ${d.health_mix.HEALTHY} · Watch ${d.health_mix.WATCH} · High ${d.health_mix.HIGH} · Critical ${d.health_mix.CRITICAL}</p>
        <div class="bar"><span style="width:${d.kpis.health_avg}%"></span></div>
        <p>Average inventory health ${d.kpis.health_avg}/100</p>
      </div>
      <div class="card ai-card">
        <div class="ai-label">✦ AI RECOMMENDATION</div>
        <h3>Increase ${escapeHtml(rec ? rec.product_name : "stock")} inventory</h3>
        <p>Recommended quantity <strong>${num(rec ? rec.recommended_qty : 0)} units</strong> · Confidence ${rec ? rec.confidence_score : 0}%</p>
        <div class="actions">
          ${rec ? `<button class="btn btn-secondary" data-href="/products/${encodeURIComponent(rec.product_id)}">Review</button>` : ""}
          <button class="btn btn-primary" id="create-pr">Create Request</button>
        </div>
      </div>
    </div>
    <div class="card mt">
      <h3>Recent transactions</h3>
      ${txTable(d.transactions)}
    </div>`;
}

function txTable(rows) {
  if (!rows?.length) {
    return `<div class="empty"><p>No inventory transactions yet.</p><p>Start recording stock movements to build your warehouse intelligence dataset.</p><button class="btn btn-primary" data-modal="in">Record Stock In</button></div>`;
  }
  return `<div class="table-wrap"><table><thead><tr><th>When</th><th>Product</th><th>Type</th><th>Qty</th><th>Warehouse</th><th>Reason</th></tr></thead><tbody>
    ${rows
      .map(
        (t) =>
          `<tr><td>${escapeHtml(t.timestamp.replace("T", " ").slice(0, 16))}</td><td>${escapeHtml(t.product_name || t.product_id)}</td><td>${badge(t.transaction_type)}</td><td>${num(t.quantity)}</td><td>${escapeHtml(t.warehouse_name || t.warehouse_id)}</td><td>${escapeHtml(t.reason || "")}</td></tr>`
      )
      .join("")}
  </tbody></table></div>`;
}

function stockModal(kind, items = []) {
  const title = kind === "in" ? "Stock In" : kind === "out" ? "Stock Out" : "Transfer stock";
  if (!items.length) return `<div class="modal-bg" id="modal"><div class="modal"><h2>${title}</h2><p>No inventory records are available for this action.</p><button class="btn btn-secondary" id="close-modal">Close</button></div></div>`;
  const itemOptions = items.map((item, index) => `<option value="${escapeAttr(item.product_id)}" data-warehouse-id="${escapeAttr(item.warehouse_id)}" data-warehouse-name="${escapeAttr(item.warehouse_name)}" ${index === 0 ? "selected" : ""}>${escapeHtml(item.product_name)} (${escapeHtml(item.sku)})</option>`).join("");
  const first = items[0];
  const uniqueWarehouses = [...new Map(items.map((item) => [item.warehouse_id, item.warehouse_name])).entries()];
  const defaultDest = uniqueWarehouses.find(([id]) => id !== first.warehouse_id)?.[0] || uniqueWarehouses[0]?.[0] || "";
  const warehouseOptions = uniqueWarehouses
    .map(([id, name]) => `<option value="${escapeAttr(id)}" ${id === defaultDest ? "selected" : ""}>${escapeHtml(name)}</option>`).join("");
  return `<div class="modal-bg" id="modal"><form class="modal" id="stock-form" data-kind="${kind}">
    <h2>${title}</h2>
    <p>Updates inventory, writes a transaction, and records an audit event.</p>
    <div class="field"><label>Product</label>
      <select name="product_id" id="stock-product">${itemOptions}</select>
    </div>
    <input name="warehouse_id" id="stock-warehouse-id" type="hidden" value="${escapeAttr(first.warehouse_id)}" />
    <div class="field"><label>Warehouse</label><input id="stock-warehouse-name" value="${escapeAttr(first.warehouse_name)}" disabled /></div>
    ${kind === "transfer" ? `<div class="field"><label>To warehouse</label><select name="to_warehouse_id">${warehouseOptions}</select></div>` : ""}
    <div class="field"><label>Quantity</label><input name="quantity" type="number" min="1" value="100" required /></div>
    <div class="field"><label>Reason</label><input name="reason" value="Operational update" /></div>
    <div class="actions"><button type="button" class="btn btn-secondary" id="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Confirm</button></div>
  </form></div>`;
}

async function pageInventory() {
  const d = await api(`/api/inventory?warehouse=${state.warehouse}`);
  return `
    <div class="page-head">
      <div><h1>Inventory</h1><p>${d.items.length} SKUs in view</p></div>
      <div class="actions">
        <button class="btn btn-primary" data-modal="in">+ Stock In</button>
        <button class="btn btn-secondary" data-modal="out">+ Stock Out</button>
        <button class="btn btn-secondary" data-modal="transfer">Transfer</button>
      </div>
    </div>
    <div class="card">
      <div class="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Warehouse</th><th>Stock</th><th>Available</th><th>Forecast</th><th>Risk</th><th>Status</th></tr></thead><tbody>
      ${d.items
        .map(
          (p) => `<tr data-href="/products/${encodeURIComponent(p.product_id)}" style="cursor:pointer">
            <td>${escapeHtml(p.product_name)}</td><td>${escapeHtml(p.sku)}</td><td>${escapeHtml(p.warehouse_name)}</td>
            <td>${num(p.current_stock)}</td><td>${num(p.available_stock)}</td><td>${num(p.predicted_demand)}</td>
            <td>${p.stockout.probability}%</td><td>${badge(p.stockout.level)}</td></tr>`
        )
        .join("")}
      </tbody></table></div>
    </div>`;
}

function productRows(items) {
  if (!items.length) return `<tr><td colspan="7"><div class="empty">No products found.</div></td></tr>`;
  return items.map((p) => `<tr data-product-search="${escapeAttr(`${p.product_name} ${p.sku} ${p.category}`.toLowerCase())}">
    <td><div class="product-cell">${p.image_url ? `<img class="product-thumb" src="${escapeAttr(p.image_url)}" alt="" />` : `<div class="product-thumb product-placeholder">${escapeHtml(p.product_name.slice(0, 1))}</div>`}<span>${escapeHtml(p.product_name)}</span></div></td>
    <td>${escapeHtml(p.sku)}</td><td>${escapeHtml(p.category)}</td><td>${money(p.selling_price)}</td><td>${num(p.current_stock)}</td><td>${badge(p.health.status)}</td>
    <td><div class="actions product-actions"><button class="btn btn-secondary btn-small" data-href="/products/${encodeURIComponent(p.product_id)}">View</button><button class="btn btn-secondary btn-small" data-product-edit="${escapeAttr(p.product_id)}">Edit</button><button class="btn btn-danger btn-small" data-product-delete="${escapeAttr(p.product_id)}">Delete</button></div></td></tr>`).join("");
}

function productModal(product = null) {
  const editing = Boolean(product);
  return `<div class="modal-bg" id="modal"><form class="modal product-modal" id="product-form" data-product-id="${escapeAttr(product?.product_id || "")}">
    <div class="modal-title"><div><h2>${editing ? "Edit product" : "Add product"}</h2><p>Saved directly to the shared product catalogue.</p></div><button type="button" class="icon-btn" id="close-modal" aria-label="Close">x</button></div>
    <div class="field"><label>Product Name</label><input name="product_name" value="${escapeAttr(product?.product_name || "")}" required /></div>
    <div class="field"><label>Description</label><textarea name="product_description" placeholder="Describe the product">${escapeHtml(product?.product_description || "")}</textarea></div>
    <div class="form-grid"><div class="field"><label>Price</label><input name="selling_price" type="number" min="0" step="0.01" value="${product?.selling_price ?? ""}" required /></div><div class="field"><label>Quantity</label><input name="quantity" type="number" min="0" step="1" value="${product?.current_stock ?? "0"}" required /></div></div>
    <div class="field"><label>Category</label><input name="category" value="${escapeAttr(product?.category || "")}" placeholder="e.g. Electronics" required /></div>
    <div class="field"><label>Image URL</label><input name="image_url" type="url" value="${escapeAttr(product?.image_url || "")}" placeholder="https://example.com/product.jpg" /></div>
    <div class="actions"><button type="button" class="btn btn-secondary" id="close-modal">Cancel</button><button class="btn btn-primary" type="submit">${editing ? "Save changes" : "Add product"}</button></div>
  </form></div>`;
}

async function pageProducts() {
  const d = await api("/api/products");
  state.products = d.items;
  return `<div class="page-head"><div><h1>Product Management</h1><p>${d.items.length} products saved in the catalogue.</p></div><button class="btn btn-primary" id="add-product">+ Add Product</button></div>
    <div class="card"><div class="product-toolbar"><input id="product-search" placeholder="Search by product, SKU, or category" /><span id="product-count">${d.items.length} products</span></div>
    <div class="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Price</th><th>Quantity</th><th>Health</th><th>Actions</th></tr></thead><tbody id="products-body">${productRows(d.items)}</tbody></table></div></div>`;
}

async function pageProduct(id) {
  const d = await api(`/api/products/${id}`);
  const p = d.product;
  return `
    <div class="page-head">
      <div><h1>${escapeHtml(p.product_name)}</h1>      <p>${escapeHtml(p.sku)} · ${escapeHtml(p.category)} / ${escapeHtml(p.subcategory || "")}</p></div>
      <div class="actions"><button class="btn btn-secondary" data-modal="in">Stock In</button><button class="btn btn-secondary" data-modal="out">Stock Out</button></div>
    </div>
    <div class="kpi-grid">
      <div class="card"><div class="kpi-label">Current stock</div><div class="kpi-value">${num(p.current_stock)}</div></div>
      <div class="card"><div class="kpi-label">Available</div><div class="kpi-value">${num(p.available_stock)}</div></div>
      <div class="card"><div class="kpi-label">Reserved</div><div class="kpi-value">${num(p.reserved_stock)}</div></div>
      <div class="card"><div class="kpi-label">Reorder point</div><div class="kpi-value">${num(p.reorder_point)}</div></div>
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>Supplier</h3>
        <p>${escapeHtml(p.supplier_name)} · reliability ${p.reliability_score} · lead time ${p.lead_time_days} days</p>
        <h3>Festival impact</h3>
        <p>Upcoming festival demand lift: +${p.festival_lift_percent ?? 0}%.</p>
      </div>
      <div class="card ai-card">
        <div class="ai-label">✦ INTELLSTOCK ANALYSIS</div>
        <p>Demand outlook: <strong>${escapeHtml(p.health.status)}</strong></p>
        <p>Festival impact: +${p.festival_lift_percent ?? 0}%</p>
        <p>Stockout probability: ${p.stockout.probability}%</p>
        <p>Recommended order: <strong>${num(p.recommended_qty)} units</strong></p>
        <p>Recommended date: within ${Math.max(1, p.lead_time_days - 3)} days</p>
        <p>Confidence ${p.confidence_score}% · ${badge(p.health.status)}</p>
      </div>
    </div>
    <div class="card mt"><h3>Stock movement</h3>${txTable(d.history)}</div>`;
}

async function pageWarehouses() {
  const d = await api("/api/warehouses");
  state.warehouses = d.items || [];
  return `<div class="page-head"><div><h1>Warehouses</h1><p>Capacity, occupancy and operational risk.</p></div></div>
    <div class="grid-3">${d.items
      .map(
        (w) => `<div class="card">
        <h3>${escapeHtml(w.warehouse_name)}</h3>
        <div class="kpi-value">${w.utilization}%</div>
        <div class="bar"><span style="width:${w.utilization}%"></span></div>
        <p>${escapeHtml(w.location)} · Manager ${escapeHtml(w.manager)}</p>
        <p>${w.sku_count} SKUs · ${money(w.inventory_value)} · ${badge(w.risk)}</p>
      </div>`
      )
      .join("")}</div>`;
}

async function pageDigital() {
  const d = await api("/api/warehouses");
  const a = d.items.find((w) => w.warehouse_id === "WH-A") || d.items[0];
  if (!a) return `<div class="card error-box">Warehouse map data is unavailable.</div>`;
  return `<div class="page-head"><div><h1>Digital Warehouse</h1><p>${escapeHtml(a.warehouse_name)} zone utilization.</p></div></div>
    <div class="card"><div class="wh-map">
      ${a.zones
        .map(
          (z) => `<div class="zone ${z.utilization >= 90 ? "hot" : z.utilization >= 80 ? "warm" : ""}">
          <strong>${escapeHtml(z.zone_name)}</strong>
          <div class="kpi-value" style="font-size:24px">${z.utilization}%</div>
          <p>${money(z.inventory_value)} · ${badge(z.risk)}</p>
          <p>Top: ${escapeHtml(z.top_product || "—")}</p>
        </div>`
        )
        .join("")}
    </div></div>`;
}

async function pageAssets() {
  const d = await api("/api/assets");
  return `<div class="page-head"><div><h1>Assets</h1><p>Fleet, handling equipment and maintenance.</p></div></div>
    <div class="grid-3">${d.items
      .map(
        (a) => {
         const qrUrl = a.tracking_qr_svg ? `data:image/svg+xml,${encodeURIComponent(a.tracking_qr_svg)}` : "";
         return `<div class="card asset-card"><div class="asset-card-head"><div><h3>${escapeHtml(a.asset_name)}</h3>${badge(a.status)}</div><div class="asset-qr"><img src="${escapeAttr(qrUrl)}" alt="Tracking QR code for ${escapeAttr(a.asset_name)}" loading="lazy" /><small>Scan for location</small></div></div>
        <p>${escapeHtml(a.warehouse_name)} · ${escapeHtml(a.location || "")}</p>
        <p>Value ${money(a.value)}</p>
        <p>Last maintenance ${escapeHtml(a.maintenance_date || "—")}</p>
        <p>Next ${escapeHtml(a.next_maintenance_date || "—")}</p><p class="asset-tracking-id">Tracking ID: ${escapeHtml(a.asset_id)}</p></div>`;
        }
      )
      .join("")}</div>`;
}

async function pageSuppliers() {
  const d = await api("/api/suppliers");
  return `<div class="page-head"><div><h1>Suppliers</h1><p>Reliability, quality, cost and lead-time intelligence.</p></div></div>
    <div class="grid-3">${d.items
      .map(
        (s) => `<div class="card">
        <h3>${escapeHtml(s.supplier_name)}</h3>
        <div class="kpi-value">${s.overall}/100</div>
        <p>Reliability ${s.reliability_score}% · Quality ${s.quality_score}%</p>
        <p>Lead time ${s.average_lead_time} days · On-time ${s.on_time_delivery_rate}%</p>
        <p>${escapeHtml(s.location)} · ${escapeHtml(s.payment_terms)}</p>
      </div>`
      )
      .join("")}</div>
    <div class="card mt"><h3>Comparison</h3>
    <div class="table-wrap"><table><thead><tr><th>Supplier</th><th>Cost index</th><th>Lead time</th><th>Quality</th><th>Reliability</th><th>Overall</th></tr></thead><tbody>
    ${d.items.map((s) => `<tr><td>${escapeHtml(s.supplier_name)}</td><td>${s.unit_cost_index}</td><td>${s.average_lead_time}d</td><td>${s.quality_score}</td><td>${s.reliability_score}</td><td>${s.overall}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}

async function pageProcurement() {
  const d = await api("/api/purchase-orders");
  return `<div class="page-head"><div><h1>Procurement</h1><p>Request → approval → order → transit → received.</p></div></div>
    <div class="card">${d.items.length ? `<div class="table-wrap"><table><thead><tr><th>PO</th><th>Supplier</th><th>Warehouse</th><th>Status</th><th>Value</th><th>Date</th><th>Actions</th></tr></thead><tbody>
    ${d.items
      .map(
        (p) => `<tr data-href="/procurement/${encodeURIComponent(p.po_id)}" style="cursor:pointer"><td>${escapeHtml(p.po_id)}</td><td>${escapeHtml(p.supplier_name)}</td><td>${escapeHtml(p.warehouse_name)}</td><td>${badge(p.status)}</td><td>${money(p.total_value)}</td><td>${escapeHtml(p.order_date)}</td><td><button class="btn btn-danger btn-small" data-po-delete="${escapeAttr(p.po_id)}">Delete</button></td></tr>`
      )
      .join("")}
    </tbody></table></div>` : `<div class="empty"><h3>No purchase orders yet</h3><p>Purchase requests created from INTELL-BOT or the inventory workflow will appear here with supplier, warehouse, status, value, and order date.</p><button class="btn btn-ai" data-href="/copilot">Ask INTELL-BOT to create a purchase request</button></div>`}</div>`;
}

async function pagePO(id) {
  const d = await api("/api/purchase-orders");
  const p = d.items.find((x) => x.po_id === decodeURIComponent(id));
  if (!p) return `<div class="card error-box">Purchase document not found.</div>`;
  return `<div class="page-head"><div><h1>${escapeHtml(p.po_id)}</h1><p>${escapeHtml(p.supplier_name)} · ${badge(p.status)}</p></div></div>
    <div class="grid-2"><div class="card">
      <div class="table-wrap"><table><thead><tr><th>Product</th><th>Qty</th><th>Unit cost</th><th>Total</th></tr></thead><tbody>
      ${p.items.map((i) => `<tr><td>${escapeHtml(i.product_name)}</td><td>${num(i.quantity)}</td><td>${money(i.unit_cost)}</td><td>${money(i.quantity * i.unit_cost)}</td></tr>`).join("")}
      </tbody></table></div>
      <p>Total ${money(p.total_value)}</p>
      <div class="actions">
        ${!["RECEIVED", "CANCELLED"].includes(p.status) ? `<button class="btn btn-primary" data-po-receive="${escapeAttr(p.po_id)}">Record Goods Receipt</button>` : ""}
        <button class="btn btn-danger" data-po-delete="${escapeAttr(p.po_id)}">Delete purchase order</button>
      </div>
    </div>
    <div class="card ai-card"><div class="ai-label">✦ AI PROCUREMENT ANALYSIS</div>
      <p>Festival demand: HIGH</p>
      <p>Track this order against the selected festival coverage. Late receipts on affected SKUs raise stockout probability quickly.</p>
    </div></div>`;
}

function escapeAttr(s) {
  return escapeHtml(s).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

async function pageForecast() {
  const d = await api("/api/forecast");
  const metrics = Number.isFinite(d.mae) && Number.isFinite(d.rmse) ? `Chronological holdout · MAE ${d.mae} · RMSE ${d.rmse}` : (d.status_message || "Dataset baseline shown where history is insufficient.");
  const revenue = (d.products || []).reduce((totals, p) => {
    const price = Number(p.selling_price) || 0;
    totals.forecast += (Number(p.predicted_demand) || 0) * price;
    totals.lower += (Number(p.lower_bound) || 0) * price;
    totals.upper += (Number(p.upper_bound) || 0) * price;
    return totals;
  }, { forecast: 0, lower: 0, upper: 0 });
  const reportedRevenue = d.revenue || { predicted_demand: revenue.forecast, lower_bound: revenue.lower, upper_bound: revenue.upper };
  return `<div class="page-head"><div><h1>Demand Forecast</h1><p>${escapeHtml(d.model || "Disabled")} · ${escapeHtml(metrics)}</p></div></div>
    <div class="card">${forecastChart(d.points, 90)}</div>
    <div class="card mt"><div class="table-wrap"><table><thead><tr><th>Product</th><th>Predicted</th><th>Lower</th><th>Upper</th><th>Confidence</th></tr></thead><tbody>
    ${(d.products || []).map((p) => `<tr><td>${escapeHtml(p.product_name)}</td><td>${num(p.predicted_demand)}</td><td>${num(p.lower_bound)}</td><td>${num(p.upper_bound)}</td><td>${p.confidence_score ?? "—"}%</td></tr>`).join("")}
    </tbody></table></div>
    <div class="forecast-revenue"><div><span>Expected revenue</span><strong>${money(reportedRevenue.predicted_demand)}</strong></div><div><span>Confidence range</span><strong>${money(reportedRevenue.lower_bound)} – ${money(reportedRevenue.upper_bound)}</strong></div></div></div>`;
}

function portfolioPlot(points) {
  points = (points || []).filter((p) => [p.recency, p.frequency, p.monetary].every((value) => Number.isFinite(Number(value))));
  if (!points.length) return `<div class="empty">No valid product movement history is available for RFM clustering.</div>`;
  const width = 980, height = 560;
  const range = (values, logarithmic = false) => {
    const mapped = values.map((value) => logarithmic ? Math.log1p(value) : value);
    const low = Math.min(...mapped), high = Math.max(...mapped);
    const padding = Math.max((high - low) * 0.08, 0.5);
    return { low: low - padding, high: high + padding, logarithmic };
  };
  const recencyRange = range(points.map((p) => p.recency));
  const frequencyRange = range(points.map((p) => p.frequency), true);
  const monetaryRange = range(points.map((p) => p.monetary), true);
  const normalize = (value, domain) => {
    const mapped = domain.logarithmic ? Math.log1p(value) : value;
    return Math.max(-1, Math.min(1, ((mapped - domain.low) / (domain.high - domain.low)) * 2 - 1));
  };
  const displayValue = (ratio, domain) => {
    const mapped = domain.low + (domain.high - domain.low) * ratio;
    return domain.logarithmic ? Math.max(0, Math.expm1(mapped)) : Math.max(0, mapped);
  };
  const color = { RISK: "#fb7185", NORMAL: "#fbbf24", GOOD: "#2dd4bf" };
  const yaw = state.portfolioRotation.y * Math.PI / 180;
  const pitch = state.portfolioRotation.x * Math.PI / 180;
  // Visual axes match standard RFM charts: X = recency, Y = frequency, Z = monetary.
  const project = (recency, frequency, monetary) => {
    const x = recency;
    const y = monetary;
    const z = frequency;
    const rx = x * Math.cos(yaw) - z * Math.sin(yaw);
    const rz = x * Math.sin(yaw) + z * Math.cos(yaw);
    const ry = y * Math.cos(pitch) - rz * Math.sin(pitch);
    const depth = y * Math.sin(pitch) + rz * Math.cos(pitch);
    const scale = (215 * state.portfolioZoom) / (2.8 + depth * 0.32);
    return { x: 455 + rx * scale, y: 280 - ry * scale, depth };
  };
  const line = (start, end, name = "axis") => { const a = project(...start), b = project(...end); return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="${name}"/>`; };
  const gridLine = (start, end, name = "grid-line") => { const a = project(...start), b = project(...end); return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="${name}"/>`; };
  const tick = (point, label) => { const pos = project(...point); return `<text class="holo-tick" x="${pos.x + 9}" y="${pos.y - 8}">${label}</text>`; };
  const polygon = (corners, name) => `<polygon class="${name}" points="${corners.map((corner) => { const p = project(...corner); return `${p.x},${p.y}`; }).join(" ")}"/>`;
  const compact = (value) => value >= 100000 ? `${Math.round(value / 1000)}k` : String(Math.round(value));
  const gridValues = [-1, -0.5, 0, 0.5, 1], labelValues = [-1, 0, 1];
  const faces = [
    polygon([[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], "holo-face holo-floor"),
    polygon([[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]], "holo-face holo-back"),
    polygon([[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], "holo-face holo-side"),
  ].join("");
  const grid = gridValues.map((v) => gridLine([v, -1, -1], [v, -1, 1], "holo-grid") + gridLine([-1, -1, v], [1, -1, v], "holo-grid") + gridLine([v, -1, -1], [v, 1, -1], "holo-grid") + gridLine([-1, v, -1], [1, v, -1], "holo-grid") + gridLine([-1, -1, v], [-1, 1, v], "holo-grid") + gridLine([-1, v, -1], [-1, v, 1], "holo-grid")).join("");
  const edges = [[[-1,-1,-1],[1,-1,-1]],[[-1,-1,-1],[-1,1,-1]],[[-1,-1,-1],[-1,-1,1]],[[1,1,1],[1,1,-1]],[[1,1,1],[1,-1,1]],[[1,1,1],[-1,1,1]],[[1,-1,-1],[1,1,-1]],[[1,-1,-1],[1,-1,1]],[[-1,1,-1],[1,1,-1]],[[-1,1,-1],[-1,1,1]],[[-1,-1,1],[1,-1,1]],[[-1,-1,1],[-1,1,1]]].map(([a,b]) => line(a,b,"holo-edge")).join("");
  const ticks = labelValues.map((v) => { const ratio = (v + 1) / 2; return tick([v, -1, -1], `${Math.round(displayValue(ratio, recencyRange))}d`) + tick([-1, -1, v], `${Math.round(displayValue(ratio, frequencyRange))}`) + tick([-1, v, -1], compact(displayValue(ratio, monetaryRange))); }).join("");
  const axisTitle = (point, label) => { const pos = project(...point); return `<text class="holo-axis-title" x="${pos.x}" y="${pos.y}">${label}</text>`; };
  const dots = points.map((p, index) => {
    const r = normalize(p.recency, recencyRange) + (((index * 17) % 5) - 2) * 0.018;
    const f = normalize(p.frequency, frequencyRange) + (((index * 11) % 5) - 2) * 0.018;
    const m = normalize(p.monetary, monetaryRange) + (((index * 7) % 5) - 2) * 0.018;
    return { p, pos: project(r, f, m) };
  }).sort((a, b) => a.pos.depth - b.pos.depth).map(({ p, pos }) => `<g class="portfolio-point" data-product-id="${escapeAttr(p.product_id)}" tabindex="0" role="link" aria-label="Open ${escapeAttr(p.product_name)}"><circle class="point-halo" cx="${pos.x}" cy="${pos.y}" r="16" fill="${color[p.segment] || "#94a3b8"}"/><circle class="point-core" cx="${pos.x}" cy="${pos.y}" r="7" fill="${color[p.segment] || "#94a3b8"}"><title>${escapeHtml(p.product_name)} | ${escapeHtml(p.warehouse_name || "Unknown warehouse")} | Demand: ${num(p.expected_demand)} | Risk: ${p.risk_probability}% | Recency: ${p.recency} days | Frequency: ${p.frequency} movements | Monetary: ${money(p.monetary)}</title></circle><g class="point-details"><rect x="${pos.x + 12}" y="${pos.y - 72}" width="246" height="58" rx="8"/><text x="${pos.x + 22}" y="${pos.y - 54}" class="point-detail-title">${escapeHtml(p.product_name)}</text><text x="${pos.x + 22}" y="${pos.y - 38}" class="point-detail-text">${escapeHtml(p.warehouse_name || "Unknown warehouse")} · ${escapeHtml(p.segment || "UNCLASSIFIED")} · Risk ${p.risk_probability}%</text><text x="${pos.x + 22}" y="${pos.y - 22}" class="point-detail-text">R ${p.recency}d · F ${p.frequency} · M ${money(p.monetary)} · Demand ${num(p.expected_demand)}</text></g><text class="point-label" x="${pos.x + 12}" y="${pos.y - 12}">${escapeHtml(p.product_name)}</text></g>`).join("");
  return `<svg class="portfolio-chart" id="portfolio-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Interactive transparent three-dimensional RFM warehouse portfolio. Drag to rotate and use the controls to zoom."><defs><filter id="holo-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter><radialGradient id="holo-bg"><stop stop-color="#123c52"/><stop offset=".58" stop-color="#071d31"/><stop offset="1" stop-color="#04111f"/></radialGradient></defs><rect width="${width}" height="${height}" rx="18" fill="url(#holo-bg)"/>${faces}${grid}${edges}${line([-1, -1, -1], [1, -1, -1], "holo-axis")}${line([-1, -1, -1], [-1, 1, -1], "holo-axis")}${line([-1, -1, -1], [-1, -1, 1], "holo-axis")}${ticks}${axisTitle([1.22,-1,-1],"RECENCY →")}${axisTitle([-1,1.22,-1],"MONETARY ↑")}${axisTitle([-1,-1,1.22],"FREQUENCY ↗")}<text class="holo-kicker" x="34" y="45">RFM HOLOGRAPHIC SPACE</text><text class="holo-hint" x="34" y="70">Drag to inspect · scroll or use controls to zoom · hover a point for product detail</text><g filter="url(#holo-glow)">${dots}</g></svg>`;
}

async function pagePortfolio() {
  const d = await api("/api/analytics/rfm-portfolio");
  state.portfolioPoints = d.points || [];
  return `<div class="page-head"><div><h1>3D Demand & RFM Portfolio</h1><p>${escapeHtml(d.method || "Product-level RFM")}. ${escapeHtml(d.status_message || "Segments are calculated from recorded product demand movements, not customer data.")}</p></div><button class="btn btn-secondary" id="retry">Refresh now</button></div>
    <div class="portfolio-stats"><div><strong>${d.points?.length || 0}</strong><span>Products mapped</span></div><div><strong>${d.clusters?.length || 0}</strong><span>Segments found</span></div><div><strong>${d.points?.filter((p) => p.segment === "GOOD").length || 0}</strong><span>High-value products</span></div><div><strong>${d.points?.filter((p) => p.segment === "RISK").length || 0}</strong><span>Products to watch</span></div></div>
    <div class="card portfolio-shell"><div class="portfolio-title"><div><h3>RFM holographic portfolio</h3><p class="portfolio-subtitle">Each glowing point is a product. Drag to rotate, zoom to inspect, and hover for the full RFM profile.</p></div><div class="actions"><button class="btn btn-secondary btn-small" data-zoom="out" aria-label="Zoom out">−</button><button class="btn btn-secondary btn-small" data-zoom="in" aria-label="Zoom in">+</button><button class="btn btn-secondary btn-small" data-rotate="left">Rotate left</button><button class="btn btn-secondary btn-small" data-rotate="right">Rotate right</button><button class="btn btn-secondary btn-small" data-portfolio-reset>Reset view</button></div></div><div id="portfolio-chart-wrap">${portfolioPlot(d.points)}</div><div class="portfolio-legend"><span class="dot-risk">Risk</span><span class="dot-normal">Normal</span><span class="dot-good">Good</span><span class="legend-note">Recency = days since movement (lower is better) · Frequency = movements · Monetary = sales value</span></div></div>
    <div class="grid-3 mt">${(d.clusters || []).map((c) => `<div class="card"><div class="kpi-label">${c.segment} CLUSTER</div><div class="kpi-value">${c.count}</div><p>Average risk ${c.avg_risk}%</p><p>R: ${c.avg_recency} days · F: ${c.avg_frequency} movements · M: ${money(c.avg_monetary)}</p></div>`).join("")}</div>
    <div class="card mt"><div class="table-wrap"><table><thead><tr><th>Product</th><th>Warehouse</th><th>Segment</th><th>Recency</th><th>Frequency</th><th>Monetary</th><th>Expected demand</th><th>Risk</th></tr></thead><tbody>${(d.points || []).map((p) => `<tr data-href="/products/${encodeURIComponent(p.product_id)}" style="cursor:pointer"><td>${escapeHtml(p.product_name)}</td><td>${escapeHtml(p.warehouse_name || "—")}</td><td>${badge(p.segment)}</td><td>${p.recency} days</td><td>${p.frequency}</td><td>${money(p.monetary)}</td><td>${num(p.expected_demand)}</td><td>${p.risk_probability}%</td></tr>`).join("")}</tbody></table></div></div>`;
}

async function pageFestivals() {
  const d = await api("/api/festivals");
  if (!d.items.length) return `<div class="page-head"><div><h1>Festival Intelligence</h1><p>Understand how upcoming events could affect warehouse demand.</p></div></div><div class="card empty">No festival events are included in the current dataset.</div>`;
  return `<div class="page-head"><div><h1>Festival Intelligence</h1><p>Understand how upcoming events could affect warehouse demand.</p></div></div>
    <div class="grid-3">${d.items
      .map(
        (f) => `        <div class="card ${f.festival_id === "F-DIW" ? "ai-card" : ""}" data-href="/festivals/${encodeURIComponent(f.festival_id)}" style="cursor:pointer">
        <div class="ai-label">${f.days >= 0 ? `${f.days} DAYS` : "PASSED"}</div>
        <h3>${escapeHtml(f.festival_name)}</h3>
        <p>${escapeHtml(f.start_date)} · ${escapeHtml(f.region)}</p>
        <p>Expected multiplier ${f.expected_demand_multiplier}x · ${badge(f.festival_importance)}</p>
      </div>`
      )
      .join("")}</div>`;
}

async function pageFestival(id) {
  const d = await api(`/api/festivals/${id}`);
  const f = d.festival;
  return `<div class="page-head"><div><h1>${escapeHtml(f.festival_name)}</h1><p>Understand how this event could affect warehouse demand.</p></div></div>
    <div class="card ai-card hero-fest">
      <div><div class="ai-label">DEMAND IMPACT +${d.demand_lift}%</div>
      <p>${d.affected} products affected · ${d.at_risk} at risk · Estimated revenue ${money(d.estimated_revenue)}</p></div>
      <div class="days">${f.days} DAYS TO GO</div>
    </div>
    <div class="card mt"><h3>Festival product table</h3>
    <div class="table-wrap"><table><thead><tr><th>Product</th><th>Normal</th><th>Festival</th><th>Predicted</th><th>Stock</th><th>Risk</th><th>Recommended</th></tr></thead><tbody>
    ${d.products
      .map(
        (p) => `<tr data-href="/products/${encodeURIComponent(p.product_id)}" style="cursor:pointer"><td>${escapeHtml(p.product_name)}</td><td>${num(p.normal_demand)}</td><td>${num(p.festival_demand)}</td><td>${num(p.predicted)}</td><td>${num(p.current_stock)}</td><td>${badge(p.risk)}</td><td>${num(p.recommended)}</td></tr>`
      )
      .join("")}
    </tbody></table></div></div>
    <div class="actions mt"><button class="btn btn-ai" data-href="/simulator">Open What-If Simulator</button><button class="btn btn-secondary" data-href="/copilot">Ask INTELL-BOT why</button></div>`;
}

async function pageRisk() {
  const d = await api("/api/risks");
  return `<div class="page-head"><div><h1>Risk & Anomalies</h1><p>Critical ${d.summary.CRITICAL} · High ${d.summary.HIGH} · Medium ${d.summary.MEDIUM} · Healthy ${d.summary.LOW}</p></div></div>
    <div class="grid-2">
      ${d.stockouts
        .map(
          (p) => `<div class="card"><div class="kpi-label">STOCKOUT RISK</div><h3>${escapeHtml(p.product_name)}</h3>
          <p>Probability ${p.stockout.probability}% · Expected stockout ${p.stockout.days_remaining} days</p>
          <button class="btn btn-secondary" data-href="/products/${encodeURIComponent(p.product_id)}">Investigate</button></div>`
        )
        .join("")}
    </div>
    <div class="card mt">${d.anomalies
      .map(
        (a) => `<h3>Unusual inventory movement</h3><p>${escapeHtml(a.product)} · ${escapeHtml(a.warehouse)}</p>
        <p>Observed ${a.observed} vs expected ~${a.expected} · Anomaly score ${a.score}/100</p>`
      )
      .join("")}</div>`;
}

async function pageRecommendations() {
  const d = await api("/api/intelligence/recommendations");
  const festival = d.festival || {};
  const festivalRecommendations = festival.recommendations || [];
  const festivalHtml = festival.name
    ? `<div class="card ai-card mt"><div class="ai-label">✦ FESTIVAL PURCHASE PLAN</div><h2>${escapeHtml(festival.name)} · ${escapeHtml(festival.date || "")}</h2><p>${festival.days_until} days away. These products are projected to need replenishment before the festival demand peak.</p>${festivalRecommendations.length ? `<div class="table-wrap"><table><thead><tr><th>Product</th><th>Projected demand</th><th>Available</th><th>Buy</th><th>Supplier</th><th>Reason</th></tr></thead><tbody>${festivalRecommendations.map((r) => `<tr><td><strong>${escapeHtml(r.product_name)}</strong><br><small>${escapeHtml(r.sku)} · ${escapeHtml(r.warehouse_name)}</small></td><td>${num(r.projected_demand)}</td><td>${num(r.available_stock)}</td><td><strong>${num(r.quantity)}</strong></td><td>${escapeHtml(r.supplier_name || "—")}</td><td>${escapeHtml(r.reason)}</td></tr>`).join("")}</tbody></table></div>` : "<p>No additional festival purchase is required based on current projected demand and stock.</p>"}</div>`
    : `<div class="card ai-card mt"><div class="ai-label">✦ FESTIVAL PURCHASE PLAN</div><h3>No upcoming festival found</h3><p>Upload festival dates and demand columns to generate automatic event-based purchase recommendations.</p></div>`;
  const anomalyHtml = d.anomalies.length
    ? d.anomalies.map((a) => `<div class="insight-row"><strong>${escapeHtml(a.product)} - ${escapeHtml(a.warehouse)}</strong><p>Observed ${num(a.observed)} vs expected ${num(a.expected)}. Score ${a.score}/100.</p></div>`).join("")
    : "<p>No unusual inventory movements in the latest transaction window.</p>";
  const routeHtml = d.routes.length
    ? d.routes.map((r) => `<div class="insight-row"><strong>${escapeHtml(r.product_name)}</strong><p>Move ${num(r.quantity)} units: ${escapeHtml(r.from_warehouse)} to ${escapeHtml(r.to_warehouse)}.</p><p class="kpi-label">${escapeHtml(r.reason)}</p></div>`).join("")
    : "<p>No internal transfer is more efficient than purchasing externally right now.</p>";
  return `<div class="page-head"><div><h1>AI Recommendation Center</h1><p>Live intelligence refreshes every 30 seconds. Updated ${escapeHtml(d.generated_at.replace("T", " ").slice(0, 16))}.</p></div><button class="btn btn-secondary" id="retry">Refresh now</button></div>
    <div class="kpi-grid"><div class="card"><div class="kpi-label">Critical risks</div><div class="kpi-value">${d.summary.critical_risks}</div></div><div class="card"><div class="kpi-label">Reorders</div><div class="kpi-value">${d.summary.reorders}</div></div><div class="card"><div class="kpi-label">Anomalies</div><div class="kpi-value">${d.summary.anomalies}</div></div><div class="card"><div class="kpi-label">Transfer routes</div><div class="kpi-value">${d.summary.transfer_routes}</div></div></div>
    <div class="grid-2"><div class="card ai-card"><div class="ai-label">INTELLIGENT REORDER RECOMMENDATIONS</div><h3>Purchase before stockout</h3>${d.reorders.length ? d.reorders.map((r) => `<div class="insight-row"><strong>${escapeHtml(r.product_name)}</strong> ${badge(r.risk)}<p>Order ${num(r.quantity)} units. ${escapeHtml(r.reason)}</p><button class="btn btn-secondary btn-small" data-href="/products/${encodeURIComponent(r.product_id)}">Review</button></div>`).join("") : "<p>No immediate purchase action.</p>"}</div><div class="card"><div class="kpi-label">INTELLIGENT WAREHOUSE ROUTING</div><h3>Transfer before purchase</h3>${routeHtml}</div></div>
    ${festivalHtml}
    <div class="grid-2 mt"><div class="card"><div class="kpi-label">AI DEMAND FORECAST</div><h3>${escapeHtml(d.demand_model.model)}: next-day demand ${num(d.demand_model.next_demand)}</h3><p>Trend ${d.demand_model.trend_pct}% · Confidence ${d.demand_model.confidence}%</p><div class="table-wrap"><table><thead><tr><th>Product</th><th>Demand</th><th>Confidence</th><th>Risk</th></tr></thead><tbody>${d.forecast.map((p) => `<tr data-href="/products/${encodeURIComponent(p.product_id)}" style="cursor:pointer"><td>${escapeHtml(p.product_name)}</td><td>${num(p.predicted_demand)}</td><td>${p.confidence_score}%</td><td>${badge(p.stockout.level)}</td></tr>`).join("")}</tbody></table></div></div><div class="card"><div class="kpi-label">AI ANOMALY DETECTION</div><h3>Isolation Forest: unexpected movement</h3>${anomalyHtml}</div></div>`;
}

async function pageSimulator() {
  const festivals = await api("/api/festivals");
  const festivalOptions = festivals.items.length
    ? festivals.items.map((festival) => `<option value="${escapeAttr(festival.festival_id)}">${escapeHtml(festival.festival_name)}</option>`).join("")
    : '<option value="">General demand scenario</option>';
  return `<div class="page-head"><div><h1>What-If Simulator</h1><p>Explore how future events could affect your warehouse.</p></div></div>
    <div class="sim-grid">
      <form class="card" id="sim-form">
        <h3>Scenario</h3>
        <div class="field"><label>Festival</label><select name="festival_id">${festivalOptions}</select></div>
        <div class="field"><label>Demand change (%)</label><input name="demand_change" type="number" value="30" /></div>
        <div class="field"><label>Supplier delay (days)</label><input name="supplier_delay" type="number" value="4" /></div>
        <div class="field"><label>Promotion (%)</label><input name="promotion" type="number" value="15" /></div>
        <div class="field"><label>Warehouse capacity (%)</label><input name="capacity" type="number" value="85" /></div>
        <button class="btn btn-primary btn-full" type="submit">Run simulation</button>
      </form>
      <div class="card" id="sim-result"><p>Set a scenario and run the engine. Results recalculate forecast pressure, stockout risk, extra stock and lost revenue.</p></div>
    </div>`;
}

async function pageCopilot() {
  return `<div class="page-head"><div><h1>INTELL-BOT</h1><p>Ask in natural language. Answers render as headings, lists, and tables from your workspace data.</p></div></div>
    ${copilotPanel("page")}`;
}

async function pageReports() {
  const d = await api("/api/reports");
  return `<div class="page-head"><div><h1>Reports</h1><p>Export operational and intelligence views.</p></div>
    <div class="actions"><a class="btn btn-secondary" data-export href="/api/reports/inventory.csv">Export CSV</a></div></div>
    <div class="grid-3">${d.reports.map((r) => `<div class="card"><h3>${escapeHtml(r.name)}</h3><p>${r.rows} rows</p></div>`).join("")}</div>`;
}

async function pageAudit() {
  const d = await api("/api/audit");
  return `<div class="page-head"><div><h1>Audit Logs</h1><p>Every important action is recorded.</p></div></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>User</th><th>Action</th><th>Entity</th><th>Old</th><th>New</th><th>Time</th></tr></thead><tbody>
    ${d.items.map((a) => `<tr><td>${escapeHtml(a.full_name || a.user_id)}</td><td>${escapeHtml(a.action)}</td><td>${escapeHtml(a.entity_type)} ${escapeHtml(a.entity_id)}</td><td>${escapeHtml(a.old_value || "—")}</td><td>${escapeHtml(a.new_value || "—")}</td><td>${escapeHtml(a.timestamp)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}

async function pageUsers() {
  const d = await api("/api/users");
  return `<div class="page-head"><div><h1>Users & Roles</h1><p>Admin, warehouse, procurement, operator, viewer.</p></div></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Email</th></tr></thead><tbody>
    ${d.items.map((u) => `<tr><td>${escapeHtml(u.full_name)}</td><td>${escapeHtml(u.username)}</td><td>${badge(u.role)}</td><td>${escapeHtml(u.email)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}

async function pageSettings() {
  const isAdmin = state.user?.role === "ADMIN";
  const [dataset, historyData, dbStatus] = await Promise.all([
    api("/api/dataset/status"),
    api("/api/dataset/history").catch(() => ({ items: [] })),
    isAdmin ? api("/api/admin/db-status").catch(() => null) : Promise.resolve(null),
  ]);
  const historyRows = (historyData.items || []);
  const historyHtml = historyRows.length
    ? `<div class="card mb">
        <h3>Dataset import history</h3>
        <div class="table-wrap"><table><thead><tr><th>File</th><th>Mode</th><th>Status</th><th>Inserted</th><th>Updated</th><th>Skipped</th><th>Errors</th><th>When</th></tr></thead><tbody>
        ${historyRows.map((h) => `<tr><td>${escapeHtml(h.file_name)}</td><td>${escapeHtml(h.import_mode)}</td><td>${badge(h.status === "SUCCESS" ? "ACTIVE" : "CRITICAL")}</td><td>${num(h.inserted_rows)}</td><td>${num(h.updated_rows)}</td><td>${num(h.skipped_rows)}</td><td>${num(h.error_count)}</td><td>${escapeHtml(String(h.created_at || "").replace("T", " "))}</td></tr>${(h.errors && h.errors.length) ? `<tr><td colspan="8" style="color:var(--danger);font-size:12px;">${h.errors.slice(0, 5).map((e) => escapeHtml(e.error_message)).join(" · ")}</td></tr>` : ""}`).join("")}
        </tbody></table></div>
      </div>`
    : "";
  const dbBadgeHtml = isAdmin && dbStatus
    ? `<div class="field"><label>Database Status</label><p>${badge(dbStatus.status === "connected" ? "HEALTHY" : "CRITICAL")} ${escapeHtml(dbStatus.engine || "PostgreSQL")} · ${escapeHtml(dbStatus.status === "connected" ? "Connected" : "Unavailable")}</p></div>`
    : "";
  return `<div class="page-head"><div><h1>Settings</h1><p>Workspace appearance, session, and permanent PostgreSQL data source.</p></div></div>
    ${datasetUploadCard(dataset)}
    ${historyHtml}
    <div class="card">
      ${dbBadgeHtml}
      <div class="field"><label>Theme</label>
        <select id="theme-select"><option value="light">Light</option><option value="dark">Dark</option></select>
      </div>
      <button class="btn btn-danger" id="logout">Sign out</button>
    </div>`;
}

function datasetUploadCard(dataset) {
  const status = dataset.loaded
    ? `${num(dataset.products)} products saved in PostgreSQL${dataset.imported_at ? ` (last import ${escapeHtml(String(dataset.imported_at).replace("T", " "))})` : ""}.`
    : "No dataset is loaded yet. Upload a CSV file to populate the shared PostgreSQL database.";
  return `<div class="card ai-card mb">
    <h3>Dataset import</h3>
    <p>${status}</p>
    <p class="kpi-label">Required headers: sku, product_name, category, selling_price, current_stock, warehouse_name, supplier_name. Excel titles such as Product Name or Selling Price are accepted. Re-importing updates matching SKUs safely without wiping existing data.</p>
    ${datasetDropzone({ loaded: dataset.loaded })}
  </div>`;
}

function datasetDropzone({ compact = false, loaded = false } = {}) {
  const canImport = ["ADMIN", "WAREHOUSE_MANAGER", "PROCUREMENT_MANAGER", "OPERATOR"].includes(state.user?.role);
  const isAdmin = state.user?.role === "ADMIN";
  const replacementNote = loaded ? "Saves permanently to PostgreSQL without erasing existing products." : "CSV files up to 10 MB; saved permanently in PostgreSQL.";
  if (!canImport) return `<section class="dataset-dropzone ${compact ? "dataset-dropzone-compact" : ""}" aria-label="Dataset access status"><div class="dataset-dropzone-copy"><strong>Dataset import is read-only for your role</strong><span>Ask an operational user to upload data for AI/ML analysis.</span></div></section>`;
  return `<section class="dataset-dropzone ${compact ? "dataset-dropzone-compact" : ""}" id="dataset-dropzone" aria-label="Upload CSV dataset">
    <input id="dataset-file" type="file" accept=".csv,text/csv" hidden />
    <div class="dataset-dropzone-copy">
      <strong>Drop a working CSV here</strong>
      <span>Required headers: <code>sku, product_name, category, selling_price, current_stock, warehouse_name, supplier_name</code></span>
      <span>or <button class="link-button" type="button" id="dataset-browse">browse files</button> · ${replacementNote}</span>
      <span class="dataset-file-name" id="dataset-file-name" aria-live="polite"></span>
    </div>
    <div class="dataset-dropzone-actions">
      <select id="dataset-import-mode" aria-label="Import mode" class="wh-select">
        <option value="upsert">Add &amp; update SKUs</option>
        <option value="add_only">Add new SKUs only</option>
        ${isAdmin ? `<option value="replace_all">Replace all (Admin)</option>` : ""}
      </select>
      <button class="btn btn-primary" type="button" id="dataset-import" disabled>Process data</button>
    </div>
  </section>`;
}

function datasetRequiredView() {
  return `<div class="page-head"><div><h1>Import your dataset</h1><p>Upload a CSV file to populate the IntellStock dashboard.</p></div></div>${datasetUploadCard({ loaded: false })}`;
}

async function render() {
  if (renderInFlight) {
    renderQueued = true;
    return;
  }
  renderInFlight = true;
  const version = ++renderVersion;
  const path = location.pathname === "/" ? "/dashboard" : location.pathname;
  if (!state.token || !state.user) {
    appEl.innerHTML = loginView();
    bind();
    renderInFlight = false;
    if (renderQueued) {
      renderQueued = false;
      render();
    }
    return;
  }
  let inner = null;
  if (!appEl.querySelector(".page-head") && !appEl.querySelector(".login")) {
    inner = `<div class="card"><h3>Loading workspace data</h3><p>Please wait while the loaded dataset is being prepared.</p><div class="skel mt"></div></div>`;
    appEl.innerHTML = layout(inner);
    bind();
  }
  try {
    const dataset = await api("/api/dataset/status");
    if (!dataset.loaded && path !== "/settings") inner = datasetRequiredView();
    else if (path === "/dashboard") inner = await pageDashboard();
    else if (path === "/inventory") inner = await pageInventory();
    else if (path === "/products") inner = await pageProducts();
    else if (path.startsWith("/products/")) inner = await pageProduct(path.split("/")[2]);
    else if (path === "/warehouses") inner = await pageWarehouses();
    else if (path === "/digital-warehouse") inner = await pageDigital();
    else if (path === "/assets") inner = await pageAssets();
    else if (path === "/suppliers") inner = await pageSuppliers();
    else if (path === "/procurement") inner = await pageProcurement();
    else if (path.startsWith("/procurement/")) inner = await pagePO(path.split("/").slice(2).join("/"));
    else if (path === "/forecasting") inner = await pageForecast();
    else if (path === "/portfolio") inner = await pagePortfolio();
    else if (path === "/festivals") inner = await pageFestivals();
    else if (path.startsWith("/festivals/")) inner = await pageFestival(path.split("/")[2]);
    else if (path === "/risk") inner = await pageRisk();
    else if (path === "/recommendations") inner = await pageRecommendations();
    else if (path === "/simulator") inner = await pageSimulator();
    else if (path === "/copilot") inner = await pageCopilot();
    else if (path === "/reports") inner = await pageReports();
    else if (path === "/audit") inner = await pageAudit();
    else if (path === "/users") inner = await pageUsers();
    else if (path === "/settings") inner = await pageSettings();
    else inner = `<div class="card error-box"><h3>Page not found</h3><p>Use the sidebar to return to the command center.</p></div>`;
  } catch (e) {
    if (e.status === 401 || !state.token) {
      clearSession();
      appEl.innerHTML = loginView(e.message || "Please sign in again.");
      bind();
      renderInFlight = false;
      if (renderQueued) {
        renderQueued = false;
        render();
      }
      return;
    }
    inner = `<div class="card error-box"><h3>Something went wrong</h3><p>${escapeHtml(e.message)}</p><button class="btn btn-primary" id="retry">Retry</button></div>`;
  }
  if (version !== renderVersion) {
    renderInFlight = false;
    if (renderQueued) {
      renderQueued = false;
      render();
    }
    return;
  }
  appEl.innerHTML = layout(inner);
  bind();
  renderInFlight = false;
  if (renderQueued) {
    renderQueued = false;
    render();
  }
}

async function sendCopilot(text, { isRetry = false, retryIndex = null } = {}) {
  const cleanText = String(text || "").trim();
  if (!cleanText || state.copilotTyping) return;
  state.copilotTyping = true;

  if (isRetry && Number.isInteger(retryIndex) && retryIndex >= 0 && retryIndex < state.messages.length && state.messages[retryIndex]?.error) {
    state.messages.splice(retryIndex, 1);
    _saveChatHistory(state.messages);
  }

  const body = document.getElementById("copilot-body");
  if (body && !isRetry) {
    const welcome = body.querySelector(".copilot-welcome");
    if (welcome) welcome.remove();
    const chips = body.querySelector(".chips");
    if (chips) chips.remove();
    const latest = state.messages[state.messages.length - 1];
    if (latest?.role === "user") {
      body.insertAdjacentHTML("beforeend", _renderMsg(latest, state.messages.length - 1));
    }
    body.insertAdjacentHTML("beforeend", _typingIndicator());
    const input = document.getElementById("copilot-q");
    const button = document.getElementById("copilot-send");
    if (input) input.disabled = true;
    if (button) button.disabled = true;
  } else {
    render();
  }
  _scrollCopilot();

  const priorMessages = state.messages
    .filter((m) => !m.error)
    .slice(0, isRetry ? undefined : -1)
    .slice(-12);
  const historyForApi = priorMessages.map((m) => ({
    role: m.role === "user" ? "user" : "assistant",
    content: m.text,
  }));
  // Remove trailing copy of the current prompt on retry so it isn't duplicated
  if (historyForApi.length && historyForApi[historyForApi.length - 1].role === "user" && historyForApi[historyForApi.length - 1].content.trim() === cleanText) {
    historyForApi.pop();
  }

  const buildBotError = (payload, fallbackMsg) => {
    const retryAfterSec = Number(payload.retry_after_seconds);
    const errorCode = payload.error_code || "";
    const hasShortCountdown = Number.isFinite(retryAfterSec) && retryAfterSec > 0 && retryAfterSec <= 120 && errorCode !== "quota_daily";
    return {
      role: "bot",
      text: payload.reply || fallbackMsg,
      error: true,
      errorCode,
      retryable: Boolean(payload.retryable),
      retryText: payload.retryable ? cleanText : null,
      retryAt: hasShortCountdown ? Date.now() + retryAfterSec * 1000 : null,
      ts: new Date().toISOString(),
    };
  };

  try {
    const data = await api("/api/ai/chat", {
      method: "POST",
      body: JSON.stringify({ message: cleanText, token: state.token, history: historyForApi }),
    });
    state.copilotTyping = false;
    if (data.error) {
      state.messages.push(buildBotError(data, "No response received."));
      state.lastCopilotQuestion = data.retryable ? cleanText : null;
    } else {
      const reply = data.reply || "No response received.";
      state.messages.push({ role: "bot", text: reply, error: false, retryable: false, ts: new Date().toISOString() });
      state.pendingAction = data.pending_action || null;
      state.lastCopilotQuestion = null;
    }
  } catch (e) {
    state.copilotTyping = false;
    if (e.status === 401 || !state.token) {
      clearSession();
      appEl.innerHTML = loginView(e.message || "Please sign in again.");
      bind();
      return;
    }
    const failure = e.data || {};
    state.messages.push(
      buildBotError(failure, e.message || "🌐 INTELL-BOT is temporarily unavailable. Please check your connection and try again.")
    );
    state.lastCopilotQuestion = failure.retryable ? cleanText : null;
  }
  _saveChatHistory(state.messages);
  const liveBody = document.getElementById("copilot-body");
  if (liveBody && !state.pendingAction) {
    document.getElementById("typing-row")?.remove();
    const newIndex = state.messages.length - 1;
    liveBody.insertAdjacentHTML("beforeend", _renderMsg(state.messages[newIndex], newIndex));
    _bindRetryButtons(liveBody.lastElementChild || liveBody);
    const input = document.getElementById("copilot-q");
    const button = document.getElementById("copilot-send");
    if (input) {
      input.disabled = false;
      input.focus();
    }
    if (button) button.disabled = false;
  } else {
    render();
  }
  _scrollCopilot();
}

function _bindRetryButtons(scope = document) {
  scope.querySelectorAll("[data-retry-copilot]").forEach((button) => {
    const startCountdown = () => {
      const retryAt = Number(button.getAttribute("data-retry-at") || 0);
      if (!retryAt || retryAt <= Date.now()) {
        button.disabled = false;
        button.textContent = "Try again";
        button.removeAttribute("data-retry-at");
        return;
      }
      const tick = () => {
        if (!button.isConnected) return;
        const left = Math.ceil((retryAt - Date.now()) / 1000);
        if (left <= 0) {
          button.disabled = false;
          button.textContent = "Try again";
          button.removeAttribute("data-retry-at");
          return;
        }
        button.disabled = true;
        button.textContent = `Try again in ${left}s`;
        setTimeout(tick, 1000);
      };
      tick();
    };
    if (button.hasAttribute("data-retry-at")) startCountdown();
    button.addEventListener("click", () => {
      if (state.copilotTyping || button.disabled) return;
      const idxAttr = button.getAttribute("data-retry-index");
      const idx = idxAttr !== null && idxAttr !== "" ? Number(idxAttr) : null;
      const msg = idx !== null && Number.isInteger(idx) ? state.messages[idx] : null;
      const q = msg?.retryText || state.lastCopilotQuestion;
      if (q) sendCopilot(q, { isRetry: true, retryIndex: idx });
    });
  });
}

function _scrollCopilot() {
  requestAnimationFrame(() => {
    const body = document.getElementById("copilot-body");
    if (body) body.scrollTop = body.scrollHeight;
  });
}

function bind() {
  const login = document.getElementById("login-form");
  if (login) {
    login.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(login);
      try {
        const data = await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username: fd.get("username"), password: fd.get("password") }),
        });
        state.token = data.token;
        state.user = data.user;
        sessionStorage.setItem("intellstock_token", data.token);
        sessionStorage.setItem("intellstock_user", JSON.stringify(data.user));
        navigate("/dashboard");
      } catch (err) {
        appEl.innerHTML = loginView(err.message);
        bind();
      }
    });
    return;
  }

  document.querySelectorAll("[data-href]").forEach((el) =>
    el.addEventListener("click", () => {
      document.getElementById("sidebar")?.classList.remove("open");
      document.getElementById("nav-scrim")?.classList.remove("open");
      navigate(el.getAttribute("data-href"));
    })
  );
  let portfolioRedrawFrame = null;
  const redrawPortfolio = () => {
    const wrap = document.getElementById("portfolio-chart-wrap");
    if (wrap) wrap.innerHTML = portfolioPlot(state.portfolioPoints);
  };
  const schedulePortfolioRedraw = () => {
    if (portfolioRedrawFrame !== null) return;
    portfolioRedrawFrame = requestAnimationFrame(() => {
      portfolioRedrawFrame = null;
      redrawPortfolio();
    });
  };
  document.querySelectorAll("[data-rotate]").forEach((button) =>
    button.addEventListener("click", () => {
      state.portfolioRotation.y += button.dataset.rotate === "left" ? -18 : 18;
      schedulePortfolioRedraw();
    })
  );
  document.querySelectorAll("[data-zoom]").forEach((button) =>
    button.addEventListener("click", () => {
      state.portfolioZoom = Math.max(0.25, Math.min(16, state.portfolioZoom + (button.dataset.zoom === "in" ? 0.5 : -0.5)));
      schedulePortfolioRedraw();
    })
  );
  document.querySelector("[data-portfolio-reset]")?.addEventListener("click", () => {
    state.portfolioRotation = { x: -18, y: 28 };
    state.portfolioZoom = 1;
    schedulePortfolioRedraw();
  });
  const portfolioSurface = document.getElementById("portfolio-chart-wrap");
  if (portfolioSurface) {
    let previous = null;
    portfolioSurface.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      previous = { x: event.clientX, y: event.clientY };
      portfolioSurface.dataset.dragged = "false";
      portfolioSurface.classList.add("is-dragging");
      portfolioSurface.setPointerCapture(event.pointerId);
    });
    portfolioSurface.addEventListener("pointermove", (event) => {
      if (!previous) return;
      if (Math.abs(event.clientX - previous.x) > 3 || Math.abs(event.clientY - previous.y) > 3) portfolioSurface.dataset.dragged = "true";
      state.portfolioRotation.y = (state.portfolioRotation.y + (event.clientX - previous.x) * 0.6) % 360;
      state.portfolioRotation.x = Math.max(-75, Math.min(75, state.portfolioRotation.x + (event.clientY - previous.y) * 0.45));
      previous = { x: event.clientX, y: event.clientY };
      schedulePortfolioRedraw();
    });
    portfolioSurface.addEventListener("click", (event) => {
      const point = event.target.closest(".portfolio-point");
      if (!point || portfolioSurface.dataset.dragged === "true") return;
      const productId = point.dataset.productId;
      if (productId) navigate(`/products/${encodeURIComponent(productId)}`);
    });
    portfolioSurface.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      const productId = event.target.closest(".portfolio-point")?.dataset.productId;
      if (productId) navigate(`/products/${encodeURIComponent(productId)}`);
    });
    portfolioSurface.addEventListener("pointerup", () => { previous = null; portfolioSurface.classList.remove("is-dragging"); });
    portfolioSurface.addEventListener("pointercancel", () => { previous = null; portfolioSurface.classList.remove("is-dragging"); });
    portfolioSurface.addEventListener("wheel", (event) => {
      event.preventDefault();
      state.portfolioZoom = Math.max(0.25, Math.min(16, state.portfolioZoom + (event.deltaY < 0 ? 0.35 : -0.35)));
      schedulePortfolioRedraw();
    }, { passive: false });
  }
  const redrawSimulator = () => {
    const chart = document.getElementById("sim3d-chart");
    if (chart) {
      chart.style.transform = `perspective(1200px) rotateX(${state.simRotation.x}deg) rotateY(${state.simRotation.y}deg) scale(${state.simZoom})`;
    }
  };
  const bindSimulatorControls = () => {
  document.querySelectorAll("[data-sim-rotate]:not([data-bound])").forEach((button) => {
      button.dataset.bound = "true";
      button.addEventListener("click", () => {
      state.simRotation.y = (state.simRotation.y + (button.dataset.simRotate === "left" ? -18 : 18)) % 360;
      redrawSimulator();
      });
    });
  document.querySelectorAll("[data-sim-zoom]:not([data-bound])").forEach((button) => {
      button.dataset.bound = "true";
      button.addEventListener("click", () => {
      state.simZoom = Math.max(0.25, Math.min(8, state.simZoom + (button.dataset.simZoom === "in" ? 0.25 : -0.25)));
      redrawSimulator();
      });
    });
  document.querySelectorAll("[data-sim-reset]:not([data-bound])").forEach((button) => {
      button.dataset.bound = "true";
      button.addEventListener("click", () => {
        state.simRotation = { x: -18, y: 28 };
        state.simZoom = 1;
        redrawSimulator();
      });
    });
  };
  bindSimulatorControls();
  const bindSimulatorSurface = () => {
    const simulatorSurface = document.getElementById("sim3d-chart");
    if (simulatorSurface && !simulatorSurface.dataset.bound) {
    simulatorSurface.dataset.bound = "true";
    let previous = null;
    simulatorSurface.addEventListener("pointerdown", (event) => {
      previous = { x: event.clientX, y: event.clientY };
      simulatorSurface.setPointerCapture(event.pointerId);
    });
    simulatorSurface.addEventListener("pointermove", (event) => {
      if (!previous) return;
      state.simRotation.y = (state.simRotation.y + (event.clientX - previous.x) * 0.7) % 360;
      state.simRotation.x = Math.max(-75, Math.min(75, state.simRotation.x + (event.clientY - previous.y) * 0.5));
      previous = { x: event.clientX, y: event.clientY };
      redrawSimulator();
    });
    simulatorSurface.addEventListener("pointerup", () => { previous = null; });
    simulatorSurface.addEventListener("pointercancel", () => { previous = null; });
    simulatorSurface.addEventListener("wheel", (event) => {
      event.preventDefault();
      state.simZoom = Math.max(0.25, Math.min(8, state.simZoom + (event.deltaY < 0 ? 0.2 : -0.2)));
      redrawSimulator();
    }, { passive: false });
    }
  };
  bindSimulatorControls();
  bindSimulatorSurface();
  redrawSimulator();
  const toggleNav = (open) => {
    document.getElementById("sidebar")?.classList.toggle("open", open);
    document.getElementById("nav-scrim")?.classList.toggle("open", open);
  };
  document.getElementById("menu-btn")?.addEventListener("click", () => {
    const opening = !document.getElementById("sidebar")?.classList.contains("open");
    toggleNav(opening);
  });
  document.getElementById("nav-scrim")?.addEventListener("click", () => toggleNav(false));
  document.getElementById("open-search")?.addEventListener("click", (e) => {
    e.stopPropagation();
    state.searchOpen = !state.searchOpen;
    state.notesOpen = false;
    render();
    if (state.searchOpen) setTimeout(() => document.getElementById("global-search")?.focus(), 20);
  });
  document.getElementById("notes-btn")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    state.notesOpen = !state.notesOpen;
    await render();
    if (state.notesOpen) {
      try {
        const d = await api("/api/dashboard");
        const el = document.getElementById("notes-panel");
        if (el) {
          const items = (d.notifications || []).map((n) => `<div class="note-item"><span class="badge ${n.severity === "CRITICAL" || n.severity === "HIGH" ? "b-critical" : "b-info"}">${escapeHtml(n.severity)}</span><div><strong>${escapeHtml(n.title)}</strong><p>${escapeHtml(n.body)}</p></div></div>`).join("");
          el.innerHTML = `<div class="panel-head"><strong>Notifications</strong></div><div class="notes-list">${items || '<p class="empty-notes">No alerts right now.</p>'}</div>`;
        }
      } catch (e) {
        toast(e.message);
      }
    }
  });
  const wh = document.getElementById("wh-select");
  if (wh) {
    wh.value = state.warehouse;
    wh.addEventListener("change", () => {
      state.warehouse = wh.value;
      render();
    });
  }
  document.getElementById("ask-intellstock")?.addEventListener("click", () => {
    state.copilotOpen = true;
    render();
  });
  document.getElementById("fab")?.addEventListener("click", () => {
    state.copilotOpen = !state.copilotOpen;
    render();
  });
  document.getElementById("clear-copilot")?.addEventListener("click", () => {
    state.messages = [];
    state.pendingAction = null;
    state.copilotTyping = false;
    state.lastCopilotQuestion = null;
    _saveChatHistory([]);
    render();
  });
  document.getElementById("close-copilot")?.addEventListener("click", () => {
    state.copilotOpen = false;
    render();
  });
  _bindRetryButtons(document);
  document.getElementById("copilot-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.copilotTyping) return;
    const input = document.getElementById("copilot-q") || e.target.q;
    const q = (input?.value || "").trim();
    if (!q) return;
    if (input) input.value = "";
    state.messages.push({ role: "user", text: q, ts: new Date().toISOString() });
    _saveChatHistory(state.messages);
    sendCopilot(q);
  });
  document.querySelectorAll("[data-prompt]").forEach((el) =>
    el.addEventListener("click", () => {
      if (state.copilotTyping) return;
      state.copilotOpen = true;
      const q = el.getAttribute("data-prompt");
      if (!q) return;
      state.messages.push({ role: "user", text: q, ts: new Date().toISOString() });
      _saveChatHistory(state.messages);
      sendCopilot(q);
    })
  );
  document.getElementById("confirm-act")?.addEventListener("click", async () => {
    if (!state.pendingAction) return;
    try {
      const data = await api("/api/ai/action/confirm", {
        method: "POST",
        body: JSON.stringify({ token: state.token, action: state.pendingAction }),
      });
      state.pendingAction = null;
      state.messages.push({ role: "bot", text: data.message, ts: new Date().toISOString() });
      _saveChatHistory(state.messages);
      toast(data.message);
      render();
    } catch (e) {
      if (e.status === 401 || !state.token) {
        clearSession();
        appEl.innerHTML = loginView(e.message || "Please sign in again.");
        bind();
        return;
      }
      if (e.status === 400 || e.status === 403 || e.status === 404) {
        state.pendingAction = null;
        state.messages.push({ role: "bot", text: `⚠️ ${e.message}`, error: true, ts: new Date().toISOString() });
        _saveChatHistory(state.messages);
        render();
      }
      toast(e.message);
    }
  });
  document.getElementById("cancel-act")?.addEventListener("click", () => {
    state.pendingAction = null;
    render();
  });
  document.getElementById("create-pr")?.addEventListener("click", () => {
    if (state.copilotTyping) return;
    state.copilotOpen = true;
    state.messages.push({ role: "user", text: "Create a purchase request", ts: new Date().toISOString() });
    _saveChatHistory(state.messages);
    sendCopilot("Create a purchase request");
  });
  document.querySelectorAll("[data-modal]").forEach((el) =>
    el.addEventListener("click", async () => {
      try {
        const productId = location.pathname.startsWith("/products/") ? location.pathname.split("/")[2] : null;
        const data = productId
          ? await api(`/api/products/${productId}`)
          : await api(`/api/inventory?warehouse=${state.warehouse}`);
        const items = productId ? [data.product] : data.items;
        state.modal = stockModal(el.getAttribute("data-modal"), items);
        render();
      } catch (error) {
        toast(error.message);
      }
    })
  );
  document.getElementById("add-product")?.addEventListener("click", () => {
    state.modal = productModal();
    render();
  });
  document.querySelectorAll("[data-product-edit]").forEach((el) =>
    el.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        const data = await api(`/api/products/${el.getAttribute("data-product-edit")}`);
        state.modal = productModal(data.product);
        render();
      } catch (err) {
        toast(err.message);
      }
    })
  );
  document.querySelectorAll("[data-product-delete]").forEach((el) =>
    el.addEventListener("click", async (e) => {
      e.stopPropagation();
      const pid = el.getAttribute("data-product-delete");
      if (!confirm("Delete this product? Products with history will offer archiving instead.")) return;
      try {
        const data = await api(`/api/products/${pid}`, {
          method: "DELETE",
          body: JSON.stringify({ token: state.token }),
        });
        toast(data.message);
        if (location.pathname.startsWith("/products/")) navigate("/products");
        else render();
      } catch (err) {
        if (err.status === 409 && confirm(`${err.message}\n\nArchive this product now instead?`)) {
          try {
            const data = await api(`/api/products/${pid}?archive=true`, {
              method: "DELETE",
              body: JSON.stringify({ token: state.token }),
            });
            toast(data.message);
            if (location.pathname.startsWith("/products/")) navigate("/products");
            else render();
            return;
          } catch (archiveErr) {
            toast(archiveErr.message);
            return;
          }
        }
        toast(err.message);
      }
    })
  );
  document.querySelectorAll("[data-po-receive]").forEach((el) =>
    el.addEventListener("click", async (e) => {
      e.stopPropagation();
      const poId = el.getAttribute("data-po-receive");
      if (!confirm(`Record goods receipt for ${poId}? This will increase warehouse inventory atomically.`)) return;
      try {
        const data = await api(`/api/purchase-orders/${encodeURIComponent(poId)}/receive`, {
          method: "POST",
          body: JSON.stringify({ notes: "Received via Procurement UI" }),
        });
        toast(data.message);
        render();
      } catch (err) {
        toast(err.message);
      }
    })
  );
  document.querySelectorAll("[data-po-delete]").forEach((el) =>
    el.addEventListener("click", async (e) => {
      e.stopPropagation();
      const poId = el.getAttribute("data-po-delete");
      if (!confirm(`Delete purchase order ${poId}? This cannot be undone.`)) return;
      try {
        const data = await api(`/api/purchase-orders/${encodeURIComponent(poId)}`, {
          method: "DELETE",
          body: JSON.stringify({ token: state.token }),
        });
        toast(data.message);
        navigate("/procurement");
      } catch (err) {
        toast(err.message);
      }
    })
  );
  document.getElementById("close-modal")?.addEventListener("click", () => {
    state.modal = null;
    render();
  });
  document.getElementById("product-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const productId = e.target.dataset.productId;
    const payload = {
      token: state.token,
      product_name: form.get("product_name"),
      product_description: form.get("product_description"),
      selling_price: Number(form.get("selling_price")),
      quantity: Number(form.get("quantity")),
      category: form.get("category"),
      image_url: form.get("image_url"),
    };
    try {
      const data = await api(productId ? `/api/products/${productId}` : "/api/products", {
        method: productId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      state.modal = null;
      toast(data.message);
      if (productId && location.pathname.startsWith("/products/")) navigate(`/products/${productId}`);
      else render();
    } catch (err) {
      toast(err.message);
    }
  });
  document.getElementById("stock-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const kind = e.target.dataset.kind;
    const path = kind === "in" ? "/api/inventory/stock-in" : kind === "out" ? "/api/inventory/stock-out" : "/api/inventory/transfer";
    try {
      const data = await api(path, {
        method: "POST",
        body: JSON.stringify({
          product_id: fd.get("product_id"),
          warehouse_id: fd.get("warehouse_id"),
          to_warehouse_id: fd.get("to_warehouse_id"),
          quantity: Number(fd.get("quantity")),
          reason: fd.get("reason"),
        }),
      });
      state.modal = null;
      toast(data.message);
      render();
    } catch (err) {
      toast(err.message);
    }
  });
  document.getElementById("sim-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const r = await api("/api/simulation/run", {
        method: "POST",
        body: JSON.stringify({
          festival_id: fd.get("festival_id"),
          demand_change: Number(fd.get("demand_change")),
          supplier_delay: Number(fd.get("supplier_delay")),
          promotion: Number(fd.get("promotion")),
          capacity: Number(fd.get("capacity")),
        }),
      });
      state.simulationPoints = r.prediction || [];
      document.getElementById("sim-result").innerHTML = `
        <h3>Simulation result</h3>
        <p class="kpi-label">This 2D chart compares expected daily demand under normal conditions with the selected scenario.</p>
        ${simulationPredictionChart(r.prediction)}
        <p>Stockout risk</p>
        <div class="delta">${r.stockout_risk_before}% → ${r.stockout_risk_after}%</div>
        <p>Additional stock ${num(r.additional_stock)}</p>
        <p>Procurement cost ${money(r.procurement_cost)}</p>
        <p>Warehouse utilization ${r.warehouse_utilization_before}% → ${r.warehouse_utilization_after}%</p>
        <p>Potential lost revenue ${money(r.potential_lost_revenue)}</p>
        <p>${escapeHtml(r.recommended_action)}</p>`;
    } catch (err) {
      toast(err.message);
    }
  });
  document.getElementById("theme-select") && (document.getElementById("theme-select").value = state.theme);
  const dropzone = document.getElementById("dataset-dropzone");
  const datasetFileInput = document.getElementById("dataset-file");
  const datasetImport = document.getElementById("dataset-import");
  const datasetFileName = document.getElementById("dataset-file-name");
  let selectedDatasetFile = null;
  const selectDatasetFile = (file) => {
    if (!file) return;
    const isCsv = file.name.toLowerCase().endsWith(".csv") || file.type === "text/csv";
    if (!isCsv) {
      toast("Please choose a CSV file.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast("The CSV file must be smaller than 10 MB.");
      return;
    }
    selectedDatasetFile = file;
    try {
      const files = new DataTransfer();
      files.items.add(file);
      datasetFileInput.files = files.files;
    } catch {
      // File inputs selected through the file picker are already populated.
    }
    datasetFileName.textContent = `${file.name} (${Math.ceil(file.size / 1024).toLocaleString()} KB) ready to import`;
    datasetImport.disabled = false;
    dropzone?.classList.add("has-file");
  };
  document.getElementById("dataset-browse")?.addEventListener("click", () => datasetFileInput?.click());
  datasetFileInput?.addEventListener("change", () => selectDatasetFile(datasetFileInput.files?.[0]));
  if (dropzone) {
    ["dragenter", "dragover"].forEach((eventName) => dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("is-dragging");
    }));
    ["dragleave", "drop"].forEach((eventName) => dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("is-dragging");
    }));
    dropzone.addEventListener("drop", (event) => selectDatasetFile(event.dataTransfer?.files?.[0]));
  }
  const importCsvText = async (csvText, fileName = "dataset.csv") => {
    if (!datasetImport) return;
    const importMode = document.getElementById("dataset-import-mode")?.value || "upsert";
    if (importMode === "replace_all" && !confirm("Replace ALL existing business records in PostgreSQL with this CSV? This action cannot be undone.")) {
      return;
    }
    datasetImport.disabled = true;
    datasetImport.textContent = "Processing…";
    try {
      const result = await api("/api/dataset/import", {
        method: "POST",
        body: JSON.stringify({ token: state.token, csv_text: csvText, file_name: fileName, import_mode: importMode }),
      });
      toast(result.message || `${result.dataset.products} products saved to PostgreSQL.`);
      navigate("/dashboard");
    } catch (error) {
      datasetImport.disabled = false;
      datasetImport.textContent = "Process data";
      toast(error.message);
    }
  };
  datasetImport?.addEventListener("click", async () => {
    const file = selectedDatasetFile || datasetFileInput?.files?.[0];
    if (!file) return toast("Choose a CSV file first.");
    await importCsvText(await file.text(), file.name);
  });
  document.getElementById("stock-product")?.addEventListener("change", (event) => {
    const selected = event.target.selectedOptions[0];
    document.getElementById("stock-warehouse-id").value = selected.dataset.warehouseId;
    document.getElementById("stock-warehouse-name").value = selected.dataset.warehouseName;
  });
  document.getElementById("theme-select")?.addEventListener("change", (e) => {
    state.theme = e.target.value;
    localStorage.setItem("intellstock_theme", state.theme);
    document.documentElement.dataset.theme = state.theme === "dark" ? "dark" : "light";
  });
  document.getElementById("logout")?.addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { method: "POST", body: JSON.stringify({ token: state.token }) });
    } catch {}
    clearSession();
    state.messages = [];
    sessionStorage.clear();
    navigate("/login");
  });
  document.getElementById("retry")?.addEventListener("click", () => render());
  document.querySelectorAll("[data-export]").forEach((link) => link.addEventListener("click", async (event) => {
    event.preventDefault();
    try {
      const response = await fetch(link.getAttribute("href"), { headers: { "X-Workspace-Token": state.token || "" } });
      if (response.status === 401) {
        clearSession();
        appEl.innerHTML = loginView("Please sign in again.");
        bind();
        return;
      }
      if (!response.ok) throw new Error("Unable to export this report.");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const download = document.createElement("a");
      download.href = objectUrl;
      download.download = "inventory-report.csv";
      document.body.appendChild(download);
      download.click();
      download.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      toast(error.message);
    }
  }));
  const gs = document.getElementById("global-search");
  gs?.addEventListener("input", async () => {
    const q = gs.value.trim();
    const box = document.getElementById("search-results");
    if (!q) {
      box.innerHTML = "";
      return;
    }
    try {
      const d = await api(`/api/search?q=${encodeURIComponent(q)}`);
      box.innerHTML = [
        ...d.products.map((p) => `<button class="search-hit" data-href="/products/${encodeURIComponent(p.product_id)}">${escapeHtml(p.product_name)} · ${escapeHtml(p.sku)}</button>`),
        ...d.warehouses.map((w) => `<button class="search-hit" data-href="/warehouses">${escapeHtml(w.warehouse_name)}</button>`),
        ...d.suppliers.map((s) => `<button class="search-hit" data-href="/suppliers">${escapeHtml(s.supplier_name)}</button>`),
        ...d.assets.map((a) => `<button class="search-hit" data-href="/assets">${escapeHtml(a.asset_name)}</button>`),
        ...d.purchase_orders.map((p) => `<button class="search-hit" data-href="/procurement/${encodeURIComponent(p.po_id)}">${escapeHtml(p.po_id)}</button>`),
      ].join("") || "<p>No matches.</p>";
      box.querySelectorAll("[data-href]").forEach((b) =>
        b.addEventListener("click", () => {
          state.searchOpen = false;
          navigate(b.getAttribute("data-href"));
        })
      );
    } catch (e) {
      box.textContent = e.message;
    }
  });
  document.getElementById("product-search")?.addEventListener("input", (e) => {
    const query = e.target.value.trim().toLowerCase();
    const productRows = [...document.querySelectorAll("#products-body [data-product-search]")];
    const filtered = productRows.filter((row) => {
      const matches = row.dataset.productSearch.includes(query);
      row.hidden = !matches;
      return matches;
    });
    document.getElementById("product-count").textContent = `${filtered.length} product${filtered.length === 1 ? "" : "s"}`;
  });
}

if (location.pathname === "/login" && state.token) navigate("/dashboard");
else render();
