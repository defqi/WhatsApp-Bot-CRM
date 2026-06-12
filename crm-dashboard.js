const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");

const PORT = Number(process.env.CRM_PORT || 3010);
const CRM_FILE = path.join(__dirname, "crm_contacts.json");

function getCRMFileMeta() {
  try {
    if (!fs.existsSync(CRM_FILE)) {
      return { exists: false };
    }
    const stat = fs.statSync(CRM_FILE);
    return {
      exists: true,
      sizeBytes: stat.size,
      mtime: stat.mtime.toISOString()
    };
  } catch (error) {
    return { exists: false, error: error.message };
  }
}

function loadCRMRecords() {
  try {
    if (!fs.existsSync(CRM_FILE)) {
      return [];
    }

    const raw = fs.readFileSync(CRM_FILE, "utf8").trim();
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);
    return Object.values(parsed)
      .filter(record => record && typeof record === "object")
      .sort((a, b) => {
        const aTime = Date.parse(a.lastContactAt || 0) || 0;
        const bTime = Date.parse(b.lastContactAt || 0) || 0;
        return bTime - aTime;
      });
  } catch (error) {
    console.error("❌ Gagal memuat CRM dashboard:", error.message);
    return [];
  }
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function sendHtml(res, html) {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

function renderDashboardPage() {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CRM Dashboard - Prima Assistant</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f7fb;
      --card: #ffffff;
      --line: #d9e2f1;
      --text: #172033;
      --muted: #64748b;
      --primary: #1d4ed8;
      --primary-soft: #dbeafe;
      --success: #15803d;
      --warning: #b45309;
      --danger: #b91c1c;
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
    }

    .shell {
      max-width: 1400px;
      margin: 0 auto;
      padding: 24px;
    }

    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 20px;
    }

    .header h1 {
      margin: 0 0 8px;
      font-size: 28px;
    }

    .header p {
      margin: 0;
      color: var(--muted);
    }

    .badge {
      display: inline-flex;
      align-items: center;
      padding: 8px 12px;
      border-radius: 999px;
      background: var(--primary-soft);
      color: var(--primary);
      font-size: 13px;
      font-weight: 700;
    }

    .stats {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 16px;
      margin-bottom: 20px;
    }

    .card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 16px;
      box-shadow: 0 6px 18px rgba(15, 23, 42, 0.05);
    }

    .stat-card {
      padding: 18px;
    }

    .stat-label {
      font-size: 13px;
      color: var(--muted);
      margin-bottom: 8px;
    }

    .stat-value {
      font-size: 28px;
      font-weight: 700;
    }

    .filters {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr 1fr;
      gap: 12px;
      padding: 16px;
      margin-bottom: 20px;
    }

    .filters input,
    .filters select {
      width: 100%;
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 12px 14px;
      font-size: 14px;
      background: #fff;
      color: var(--text);
    }

    .layout {
      display: grid;
      grid-template-columns: 1.1fr 0.9fr;
      gap: 20px;
    }

    .table-wrap {
      overflow: auto;
    }

    table {
      width: 100%;
      border-collapse: collapse;
    }

    th, td {
      padding: 14px 16px;
      border-bottom: 1px solid var(--line);
      text-align: left;
      vertical-align: top;
      font-size: 14px;
    }

    th {
      color: var(--muted);
      font-weight: 700;
      background: #f8fafc;
      position: sticky;
      top: 0;
    }

    tr[data-selected="true"] {
      background: #eff6ff;
    }

    tr:hover {
      background: #f8fbff;
      cursor: pointer;
    }

    .name {
      font-weight: 700;
      margin-bottom: 4px;
    }

    .sub {
      color: var(--muted);
      font-size: 12px;
    }

    .pill {
      display: inline-flex;
      padding: 5px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      border: 1px solid transparent;
    }

    .pill.stage-new_lead { background: #e0f2fe; color: #0369a1; }
    .pill.stage-engaged { background: #ede9fe; color: #6d28d9; }
    .pill.stage-interested { background: #fef3c7; color: #b45309; }
    .pill.stage-converted { background: #dcfce7; color: #15803d; }
    .pill.stage-inactive { background: #e5e7eb; color: #374151; }
    .pill.priority-hot { background: #fee2e2; color: #b91c1c; }
    .pill.priority-warm { background: #fef3c7; color: #b45309; }
    .pill.priority-cold { background: #e0f2fe; color: #0369a1; }

    .detail {
      padding: 20px;
      min-height: 640px;
    }

    .detail h2 {
      margin: 0 0 6px;
      font-size: 24px;
    }

    .detail .meta {
      color: var(--muted);
      margin-bottom: 16px;
      font-size: 14px;
    }

    .section {
      margin-bottom: 18px;
    }

    .section-title {
      font-size: 13px;
      font-weight: 700;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-bottom: 8px;
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px 14px;
    }

    .field {
      padding: 12px;
      border-radius: 12px;
      background: #f8fafc;
      border: 1px solid var(--line);
    }

    .field-label {
      display: block;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 6px;
    }

    .field-value {
      font-size: 14px;
      font-weight: 600;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .tag {
      padding: 6px 10px;
      border-radius: 999px;
      background: var(--primary-soft);
      color: var(--primary);
      font-size: 12px;
      font-weight: 700;
    }

    .empty {
      padding: 40px 20px;
      color: var(--muted);
      text-align: center;
    }

    .footer-note {
      margin-top: 18px;
      color: var(--muted);
      font-size: 12px;
    }

    @media (max-width: 1100px) {
      .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .layout { grid-template-columns: 1fr; }
    }

    @media (max-width: 720px) {
      .shell { padding: 14px; }
      .header { flex-direction: column; }
      .filters { grid-template-columns: 1fr; }
      .stats { grid-template-columns: 1fr; }
      .grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <div class="header">
      <div>
        <h1>CRM Dashboard</h1>
        <p>Monitoring prospek dan kontak yang masuk ke Prima Assistant secara lokal.</p>
      </div>
      <div class="badge" id="last-updated">Memuat data...</div>
    </div>

    <div class="stats">
      <div class="card stat-card">
        <div class="stat-label">Total Kontak</div>
        <div class="stat-value" id="stat-total">0</div>
      </div>
      <div class="card stat-card">
        <div class="stat-label">Butuh Admin</div>
        <div class="stat-value" id="stat-admin">0</div>
      </div>
      <div class="card stat-card">
        <div class="stat-label">Interested</div>
        <div class="stat-value" id="stat-interested">0</div>
      </div>
      <div class="card stat-card">
        <div class="stat-label">Hot Leads</div>
        <div class="stat-value" id="stat-hot">0</div>
      </div>
    </div>

    <div class="card filters">
      <input id="search-input" type="text" placeholder="Cari nama, nomor, tag, minat..." />
      <select id="stage-filter">
        <option value="">Semua stage</option>
        <option value="new_lead">new_lead</option>
        <option value="engaged">engaged</option>
        <option value="interested">interested</option>
        <option value="converted">converted</option>
        <option value="inactive">inactive</option>
      </select>
      <select id="priority-filter">
        <option value="">Semua priority</option>
        <option value="hot">hot</option>
        <option value="warm">warm</option>
        <option value="cold">cold</option>
      </select>
      <select id="admin-filter">
        <option value="">Semua status admin</option>
        <option value="yes">Perlu admin</option>
        <option value="no">Tidak perlu admin</option>
      </select>
    </div>

    <div class="layout">
      <div class="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Kontak</th>
              <th>Stage</th>
              <th>Priority</th>
              <th>Intent</th>
              <th>Last Contact</th>
            </tr>
          </thead>
          <tbody id="contact-table"></tbody>
        </table>
        <div id="empty-table" class="empty" hidden>Tidak ada kontak yang cocok dengan filter saat ini.</div>
      </div>

      <div class="card detail" id="detail-panel">
        <div class="empty">Pilih salah satu kontak untuk melihat detail CRM.</div>
      </div>
    </div>
  </div>

  <script>
    const state = {
      contacts: [],
      filtered: [],
      selectedChatId: ""
    };

    const els = {
      total: document.getElementById("stat-total"),
      admin: document.getElementById("stat-admin"),
      interested: document.getElementById("stat-interested"),
      hot: document.getElementById("stat-hot"),
      updated: document.getElementById("last-updated"),
      table: document.getElementById("contact-table"),
      empty: document.getElementById("empty-table"),
      detail: document.getElementById("detail-panel"),
      search: document.getElementById("search-input"),
      stage: document.getElementById("stage-filter"),
      priority: document.getElementById("priority-filter"),
      adminFilter: document.getElementById("admin-filter")
    };

    function escapeHtml(value) {
      return String(value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function formatDate(value) {
      if (!value) return "-";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return value;
      return date.toLocaleString("id-ID");
    }

    function badgeHtml(type, value) {
      if (!value) return "-";
      return '<span class="pill ' + type + '-' + escapeHtml(value) + '">' + escapeHtml(value) + '</span>';
    }

    function computeStats(contacts) {
      els.total.textContent = contacts.length;
      els.admin.textContent = contacts.filter(item => item.needsAdmin).length;
      els.interested.textContent = contacts.filter(item => item.stage === "interested").length;
      els.hot.textContent = contacts.filter(item => item.priority === "hot").length;
    }

    function applyFilters() {
      const keyword = els.search.value.trim().toLowerCase();
      const stage = els.stage.value;
      const priority = els.priority.value;
      const adminValue = els.adminFilter.value;

      state.filtered = state.contacts.filter(item => {
        const haystack = [
          item.displayName,
          item.preferredName,
          item.phoneNumber,
          item.lastIntent,
          item.lastTopic,
          item.needsSummary,
          ...(item.tags || []),
          ...(item.interests || [])
        ].join(" ").toLowerCase();

        if (keyword && !haystack.includes(keyword)) return false;
        if (stage && item.stage !== stage) return false;
        if (priority && item.priority !== priority) return false;
        if (adminValue === "yes" && !item.needsAdmin) return false;
        if (adminValue === "no" && item.needsAdmin) return false;
        return true;
      });

      if (!state.filtered.find(item => item.chatId === state.selectedChatId)) {
        state.selectedChatId = state.filtered[0]?.chatId || "";
      }

      renderTable();
      renderDetail();
      computeStats(state.contacts);
    }

    function renderTable() {
      if (!state.filtered.length) {
        els.table.innerHTML = "";
        els.empty.hidden = false;
        return;
      }

      els.empty.hidden = true;
      els.table.innerHTML = state.filtered.map(item => {
        const name = item.preferredName || item.displayName || item.phoneNumber || item.chatId;
        return '<tr data-chat-id="' + escapeHtml(item.chatId) + '" data-selected="' + String(item.chatId === state.selectedChatId) + '">' +
          '<td><div class="name">' + escapeHtml(name) + '</div><div class="sub">' + escapeHtml(item.phoneNumber || "-") + '</div></td>' +
          '<td>' + badgeHtml("stage", item.stage) + '</td>' +
          '<td>' + badgeHtml("priority", item.priority) + '</td>' +
          '<td>' + escapeHtml(item.lastIntent || "-") + '</td>' +
          '<td>' + escapeHtml(formatDate(item.lastContactAt)) + '</td>' +
        '</tr>';
      }).join("");

      Array.from(els.table.querySelectorAll("tr")).forEach(row => {
        row.addEventListener("click", () => {
          state.selectedChatId = row.dataset.chatId;
          renderTable();
          renderDetail();
        });
      });
    }

    function renderDetail() {
      const item = state.filtered.find(contact => contact.chatId === state.selectedChatId);
      if (!item) {
        els.detail.innerHTML = '<div class="empty">Pilih salah satu kontak untuk melihat detail CRM.</div>';
        return;
      }

      const tags = (item.tags || []).length
        ? '<div class="tags">' + item.tags.map(tag => '<span class="tag">' + escapeHtml(tag) + '</span>').join("") + '</div>'
        : '<div class="field-value">-</div>';

      const interests = (item.interests || []).length
        ? '<div class="tags">' + item.interests.map(tag => '<span class="tag">' + escapeHtml(tag) + '</span>').join("") + '</div>'
        : '<div class="field-value">-</div>';

      els.detail.innerHTML = '' +
        '<h2>' + escapeHtml(item.preferredName || item.displayName || item.phoneNumber || "Tanpa Nama") + '</h2>' +
        '<div class="meta">' + escapeHtml(item.phoneNumber || item.chatId) + '</div>' +
        '<div class="section"><div class="grid">' +
          '<div class="field"><span class="field-label">Stage</span><div class="field-value">' + badgeHtml("stage", item.stage) + '</div></div>' +
          '<div class="field"><span class="field-label">Priority</span><div class="field-value">' + badgeHtml("priority", item.priority) + '</div></div>' +
          '<div class="field"><span class="field-label">Customer Type</span><div class="field-value">' + escapeHtml(item.customerType || "-") + '</div></div>' +
          '<div class="field"><span class="field-label">Lead Source</span><div class="field-value">' + escapeHtml(item.leadSource || "-") + '</div></div>' +
          '<div class="field"><span class="field-label">First Contact</span><div class="field-value">' + escapeHtml(formatDate(item.firstContactAt)) + '</div></div>' +
          '<div class="field"><span class="field-label">Last Contact</span><div class="field-value">' + escapeHtml(formatDate(item.lastContactAt)) + '</div></div>' +
          '<div class="field"><span class="field-label">Interaction Count</span><div class="field-value">' + escapeHtml(item.interactionCount || 0) + '</div></div>' +
          '<div class="field"><span class="field-label">Needs Admin</span><div class="field-value">' + escapeHtml(item.needsAdmin ? "Ya" : "Tidak") + '</div></div>' +
        '</div></div>' +
        '<div class="section"><div class="section-title">Minat</div>' + interests + '</div>' +
        '<div class="section"><div class="section-title">Tags</div>' + tags + '</div>' +
        '<div class="section"><div class="grid">' +
          '<div class="field"><span class="field-label">Last Intent</span><div class="field-value">' + escapeHtml(item.lastIntent || "-") + '</div></div>' +
          '<div class="field"><span class="field-label">Last Topic</span><div class="field-value">' + escapeHtml(item.lastTopic || "-") + '</div></div>' +
          '<div class="field"><span class="field-label">Last CTA</span><div class="field-value">' + escapeHtml(item.lastCTA || "-") + '</div></div>' +
          '<div class="field"><span class="field-label">Assigned Admin</span><div class="field-value">' + escapeHtml(item.assignedAdmin || "-") + '</div></div>' +
        '</div></div>' +
        '<div class="section"><div class="section-title">Ringkasan Kebutuhan</div><div class="field"><div class="field-value">' + escapeHtml(item.needsSummary || "-") + '</div></div></div>' +
        '<div class="section"><div class="section-title">Pertanyaan Terakhir</div><div class="field"><div class="field-value">' + escapeHtml(item.lastQuestion || "-") + '</div></div></div>' +
        '<div class="section"><div class="section-title">Quoted Context</div><div class="field"><div class="field-value">' + escapeHtml(item.lastQuotedContext || "-") + '</div></div></div>' +
        '<div class="section"><div class="section-title">Catatan Internal</div><div class="field"><div class="field-value">' + escapeHtml(item.internalNotes || "-") + '</div></div></div>' +
        '<div class="footer-note">Dashboard ini membaca data dari crm_contacts.json yang diperbarui otomatis oleh bot.</div>';
    }

    async function loadData() {
      try {
        const response = await fetch("/api/contacts");
        const payload = await response.json();
        state.contacts = payload.contacts || [];
        state.selectedChatId = state.selectedChatId || state.contacts[0]?.chatId || "";
        els.updated.textContent = "Update terakhir: " + (payload.generatedAt ? formatDate(payload.generatedAt) : "-");
        applyFilters();
      } catch (error) {
        els.updated.textContent = "Gagal memuat data";
        els.detail.innerHTML = '<div class="empty">Gagal memuat data CRM dashboard.</div>';
      }
    }

    [els.search, els.stage, els.priority, els.adminFilter].forEach(element => {
      element.addEventListener("input", applyFilters);
      element.addEventListener("change", applyFilters);
    });

    loadData();
    setInterval(loadData, 10000);
  </script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);

  if (parsedUrl.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      service: "crm-dashboard",
      generatedAt: new Date().toISOString()
    });
    return;
  }

  if (parsedUrl.pathname === "/api/meta") {
    const contacts = loadCRMRecords();
    const lastContactAt = contacts
      .map(item => Date.parse(item.lastContactAt || 0) || 0)
      .reduce((maxValue, currentValue) => Math.max(maxValue, currentValue), 0);

    sendJson(res, 200, {
      ok: true,
      generatedAt: new Date().toISOString(),
      crmFile: {
        path: CRM_FILE,
        ...getCRMFileMeta()
      },
      counts: {
        total: contacts.length,
        needsAdmin: contacts.filter(item => item.needsAdmin).length,
        interested: contacts.filter(item => item.stage === "interested").length,
        hot: contacts.filter(item => item.priority === "hot").length
      },
      lastContactAt: lastContactAt ? new Date(lastContactAt).toISOString() : ""
    });
    return;
  }

  if (parsedUrl.pathname === "/api/contacts") {
    const contacts = loadCRMRecords();
    sendJson(res, 200, {
      contacts,
      generatedAt: new Date().toISOString()
    });
    return;
  }

  if (parsedUrl.pathname === "/" || parsedUrl.pathname === "/index.html") {
    sendHtml(res, renderDashboardPage());
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => {
  console.log(`✅ CRM Dashboard aktif di http://localhost:${PORT}`);
});
