(() => {
  const state = {
    data: null,
    activeTab: "disposal",
    viewMode: "calendar",
    calendarBasis: "announceDate", // announceDate | startDate
    market: "ALL",
    interval: "ALL",
    stockOnly: true,
    search: "",
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(), // 0-indexed
    noticeSearch: "",
    noticeMarket: "ALL",
    noticeDate: "LATEST",
    noticeStockOnly: true,
  };

  const els = {
    nextTradingDay: document.getElementById("nextTradingDay"),
    updatedAt: document.getElementById("updatedAt"),
    tomorrowDateLabel: document.getElementById("tomorrowDateLabel"),
    noticeTabCount: document.getElementById("noticeTabCount"),
    disposalView: document.getElementById("disposalView"),
    noticeView: document.getElementById("noticeView"),
    stockOnlyToggle: document.getElementById("stockOnlyToggle"),
    startingCount: document.getElementById("startingCount"),
    startingList: document.getElementById("startingList"),
    ongoingCount: document.getElementById("ongoingCount"),
    ongoingList: document.getElementById("ongoingList"),
    endingCount: document.getElementById("endingCount"),
    endingList: document.getElementById("endingList"),
    searchInput: document.getElementById("searchInput"),
    calendarPanel: document.getElementById("calendarPanel"),
    listPanel: document.getElementById("listPanel"),
    calendarBasisGroup: document.getElementById("calendarBasisGroup"),
    yearSelect: document.getElementById("yearSelect"),
    monthSelect: document.getElementById("monthSelect"),
    prevMonthBtn: document.getElementById("prevMonthBtn"),
    nextMonthBtn: document.getElementById("nextMonthBtn"),
    todayBtn: document.getElementById("todayBtn"),
    calendarGrid: document.getElementById("calendarGrid"),
    disposalTableBody: document.getElementById("disposalTableBody"),
    noticeSearchInput: document.getElementById("noticeSearchInput"),
    noticeDateSelect: document.getElementById("noticeDateSelect"),
    noticeStockOnlyToggle: document.getElementById("noticeStockOnlyToggle"),
    noticeTableBody: document.getElementById("noticeTableBody"),
    detailModal: document.getElementById("detailModal"),
    modalBadges: document.getElementById("modalBadges"),
    modalTitle: document.getElementById("modalTitle"),
    modalBody: document.getElementById("modalBody"),
    closeModalBtn: document.getElementById("closeModalBtn"),
  };

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTaipeiTime(isoStr) {
    if (!isoStr) return "--";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${y}/${m}/${day} ${hh}:${mm}`;
  }

  function formatWeekday(isoDate) {
    if (!isoDate) return "";
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const names = ["日", "一", "二", "三", "四", "五", "六"];
    return `${isoDate}（週${names[dt.getDay()]}）`;
  }

  function intervalTagClass(item) {
    if (item.intervalGroup === "2分盤") return "tag-2";
    if (item.intervalGroup === "5分盤") return "tag-5";
    if (item.intervalGroup === "20分盤") return "tag-20";
    return "tag-other";
  }

  function intervalLabel(item) {
    return item.intervalMinutes ? `${item.intervalMinutes}分盤` : item.intervalGroup || "其他";
  }

  function getStatusForTarget(item, targetIso) {
    const s = item.startDate;
    const e = item.endDate;
    if (!s || !e || !targetIso) return { text: "已公告", cls: "badge-status-done" };
    if (s === targetIso) return { text: "明日新進處置", cls: "badge-status-start" };
    if (e === targetIso) return { text: "明日最後一天", cls: "badge-status-end" };
    if (s < targetIso && targetIso < e) return { text: "處置中", cls: "badge-status-ongoing" };
    if (s > targetIso) return { text: "即將處置", cls: "badge-status-start" };
    return { text: "已結束", cls: "badge-status-done" };
  }

  function filterDisposals(rawList) {
    const q = state.search.trim().toLowerCase();
    return rawList.filter((item) => {
      if (state.stockOnly && item.securityType !== "stock") return false;
      if (state.market !== "ALL" && item.market !== state.market) return false;
      if (state.interval !== "ALL" && item.intervalGroup !== state.interval) return false;
      if (q) {
        const hay = `${item.code} ${item.name} ${item.condition || ""} ${item.measure || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTomorrowSummary() {
    const targetIso = state.data.nextTradingDay;
    els.tomorrowDateLabel.textContent = formatWeekday(targetIso);

    const base = (state.data.disposals || []).filter(
      (item) => !state.stockOnly || item.securityType === "stock"
    );

    const starting = base.filter((d) => d.startDate === targetIso);
    const ongoing = base.filter(
      (d) => d.startDate && d.endDate && d.startDate <= targetIso && targetIso <= d.endDate
    );
    const ending = base.filter((d) => d.endDate === targetIso);

    els.startingCount.textContent = `${starting.length}檔`;
    els.ongoingCount.textContent = `${ongoing.length}檔`;
    els.endingCount.textContent = `${ending.length}檔`;

    renderChipList(els.startingList, starting, "目前尚未有明日新進處置股");
    renderChipList(els.ongoingList, ongoing, "明日無處置中標的");
    renderChipList(els.endingList, ending, "明日無即將出關標的");
  }

  function renderChipList(container, items, emptyText) {
    if (!items.length) {
      container.innerHTML = `<span class="empty-muted">${escapeHtml(emptyText)}</span>`;
      return;
    }
    container.innerHTML = items
      .map(
        (item) => `
        <button class="stock-chip" data-id="${escapeHtml(item.id)}" title="${escapeHtml(item.market)}｜${escapeHtml(item.periodRaw || "")}">
          <span>${escapeHtml(item.name)}</span>
          <span class="chip-code">${escapeHtml(item.code)}</span>
          <span class="chip-tag ${intervalTagClass(item)}">${escapeHtml(intervalLabel(item))}</span>
        </button>
      `
      )
      .join("");

    container.querySelectorAll(".stock-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = (state.data.disposals || []).find((x) => x.id === btn.dataset.id);
        if (found) openItemModal(found);
      });
    });
  }

  function initCalendarSelects() {
    const years = new Set([state.calYear - 1, state.calYear, state.calYear + 1]);
    (state.data.disposals || []).forEach((d) => {
      if (d.announceDate) years.add(Number(d.announceDate.slice(0, 4)));
      if (d.startDate) years.add(Number(d.startDate.slice(0, 4)));
    });

    els.yearSelect.innerHTML = [...years]
      .sort((a, b) => a - b)
      .map((y) => `<option value="${y}">${y} 年</option>`)
      .join("");

    els.monthSelect.innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i}">${i + 1} 月</option>`).join("");
  }

  function renderCalendar() {
    els.yearSelect.value = String(state.calYear);
    els.monthSelect.value = String(state.calMonth);

    const filtered = filterDisposals(state.data.disposals || []);
    const byDate = new Map();
    for (const item of filtered) {
      const key = item[state.calendarBasis] || item.announceDate;
      if (!key) continue;
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(item);
    }

    const firstDay = new Date(state.calYear, state.calMonth, 1);
    const startOffset = firstDay.getDay();
    const gridStart = new Date(state.calYear, state.calMonth, 1 - startOffset);

    const todayIso = state.data.today;
    const nextIso = state.data.nextTradingDay;

    const cellsHtml = [];
    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const y = cellDate.getFullYear();
      const m = cellDate.getMonth();
      const day = cellDate.getDate();
      const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isOutside = m !== state.calMonth;
      const items = byDate.get(iso) || [];

      const classes = ["cal-cell"];
      if (isOutside) classes.push("outside");
      if (items.length) classes.push("has-items");
      if (iso === nextIso) classes.push("is-next-td");

      let flagHtml = "";
      if (iso === nextIso) flagHtml = `<span class="day-flag next">明日</span>`;
      else if (iso === todayIso) flagHtml = `<span class="day-flag today">今日</span>`;

      const maxShow = 6;
      const shown = items.slice(0, maxShow);
      const remain = items.length - shown.length;

      const stocksHtml = shown
        .map(
          (item) => `
          <button class="cal-stock-btn" data-id="${escapeHtml(item.id)}" title="${escapeHtml(item.code)} ${escapeHtml(item.name)}（${escapeHtml(intervalLabel(item))}）">
            ${escapeHtml(item.name)}
          </button>
        `
        )
        .join("");

      const moreHtml =
        remain > 0
          ? `<button class="cal-more-btn" data-day="${iso}">+ 還有 ${remain} 檔（看全部）</button>`
          : "";

      cellsHtml.push(`
        <div class="${classes.join(" ")}">
          <div class="cal-cell-top">
            <span class="cal-day-num">${day}${flagHtml}</span>
            ${items.length ? `<span class="cal-count-badge">${items.length}檔</span>` : ""}
          </div>
          ${items.length ? `<div class="cal-stocks">${stocksHtml}</div>` : ""}
          ${moreHtml}
        </div>
      `);
    }

    els.calendarGrid.innerHTML = cellsHtml.join("");

    els.calendarGrid.querySelectorAll(".cal-stock-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = (state.data.disposals || []).find((x) => x.id === btn.dataset.id);
        if (found) openItemModal(found);
      });
    });

    els.calendarGrid.querySelectorAll(".cal-more-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dayIso = btn.dataset.day;
        const list = byDate.get(dayIso) || [];
        openDayModal(dayIso, list);
      });
    });
  }

  function renderDisposalTable() {
    const filtered = filterDisposals(state.data.disposals || []);
    const targetIso = state.data.nextTradingDay;

    if (!filtered.length) {
      els.disposalTableBody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-dim);padding:28px;">查無符合條件的處置股公告</td></tr>`;
      return;
    }

    els.disposalTableBody.innerHTML = filtered
      .map((item) => {
        const st = getStatusForTarget(item, targetIso);
        const marketCls = item.market === "上市" ? "badge-twse" : "badge-tpex";
        return `
          <tr>
            <td><span class="badge ${marketCls}">${escapeHtml(item.market)}</span></td>
            <td><strong>${escapeHtml(item.name)}</strong> <span class="chip-code">${escapeHtml(item.code)}</span></td>
            <td><span class="chip-tag ${intervalTagClass(item)}">${escapeHtml(intervalLabel(item))}</span></td>
            <td><span class="badge ${st.cls}">${escapeHtml(st.text)}</span></td>
            <td>${escapeHtml(item.announceDate || "--")}</td>
            <td>${escapeHtml(item.startDate || "--")} ～ ${escapeHtml(item.endDate || "--")}</td>
            <td>${escapeHtml(item.condition || "--")}</td>
            <td><button class="detail-link-btn" data-id="${escapeHtml(item.id)}">查看</button></td>
          </tr>
        `;
      })
      .join("");

    els.disposalTableBody.querySelectorAll(".detail-link-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = (state.data.disposals || []).find((x) => x.id === btn.dataset.id);
        if (found) openItemModal(found);
      });
    });
  }

  function initNoticeDateSelect() {
    const dates = [...new Set((state.data.notices || []).map((n) => n.date).filter(Boolean))].sort().reverse();
    const latest = dates[0] || "";
    const options = [`<option value="LATEST">最新交易日（${latest || "無"}）</option>`, `<option value="ALL">近 14 天全部</option>`];
    dates.forEach((d) => options.push(`<option value="${d}">${d}</option>`));
    els.noticeDateSelect.innerHTML = options.join("");
    state.noticeDate = "LATEST";

    // 更新分頁徽章：顯示最新一日個股注意股數量
    const latestStockCount = (state.data.notices || []).filter(
      (n) => n.date === latest && n.securityType === "stock"
    ).length;
    els.noticeTabCount.textContent = String(latestStockCount);
  }

  function renderNoticeTable() {
    const all = state.data.notices || [];
    const latestDate = [...new Set(all.map((n) => n.date).filter(Boolean))].sort().reverse()[0] || "";
    const q = state.noticeSearch.trim().toLowerCase();

    const filtered = all.filter((n) => {
      if (state.noticeStockOnly && n.securityType !== "stock") return false;
      if (state.noticeMarket !== "ALL" && n.market !== state.noticeMarket) return false;
      if (state.noticeDate === "LATEST" && n.date !== latestDate) return false;
      if (state.noticeDate !== "LATEST" && state.noticeDate !== "ALL" && n.date !== state.noticeDate) return false;
      if (q) {
        const hay = `${n.code} ${n.name} ${n.reason || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      els.noticeTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-dim);padding:28px;">查無符合條件的注意股公告</td></tr>`;
      return;
    }

    els.noticeTableBody.innerHTML = filtered
      .map((n) => {
        const cnt = Number(n.count) || 0;
        const cntCls = cnt >= 3 ? "badge-risk-high" : cnt === 2 ? "badge-risk-mid" : "badge-risk-low";
        const marketCls = n.market === "上市" ? "badge-twse" : "badge-tpex";
        return `
          <tr>
            <td>${escapeHtml(n.date || "--")}</td>
            <td><span class="badge ${marketCls}">${escapeHtml(n.market)}</span></td>
            <td><strong>${escapeHtml(n.name)}</strong> <span class="chip-code">${escapeHtml(n.code)}</span></td>
            <td><span class="badge ${cntCls}">累計 ${escapeHtml(n.count || "1")} 次</span></td>
            <td>${escapeHtml(n.closePrice || "--")}</td>
            <td>${escapeHtml(n.peRatio || "--")}</td>
            <td style="max-width:480px;">${escapeHtml(n.reason || "--")}</td>
          </tr>
        `;
      })
      .join("");
  }

  function openItemModal(item) {
    const st = getStatusForTarget(item, state.data.nextTradingDay);
    const marketCls = item.market === "上市" ? "badge-twse" : "badge-tpex";
    els.modalBadges.innerHTML = `
      <span class="badge ${marketCls}">${escapeHtml(item.market)}</span>
      <span class="chip-tag ${intervalTagClass(item)}">${escapeHtml(intervalLabel(item))}</span>
      <span class="badge ${st.cls}">${escapeHtml(st.text)}</span>
      ${item.measure ? `<span class="badge badge-status-done">${escapeHtml(item.measure)}</span>` : ""}
    `;
    els.modalTitle.textContent = `${item.code} ${item.name}`;

    const mopsCode = item.code.slice(0, 4);
    els.modalBody.innerHTML = `
      <div class="kv-grid">
        <div class="kv-box">
          <div class="kv-label">處置起訖期間</div>
          <div class="kv-val">${escapeHtml(item.startDate || "--")} ～ ${escapeHtml(item.endDate || "--")}</div>
        </div>
        <div class="kv-box">
          <div class="kv-label">交易所公布日期</div>
          <div class="kv-val">${escapeHtml(item.announceDate || "--")}</div>
        </div>
        <div class="kv-box">
          <div class="kv-label">處置條件</div>
          <div class="kv-val">${escapeHtml(item.condition || "--")}</div>
        </div>
        <div class="kv-box">
          <div class="kv-label">處置次數／收盤價</div>
          <div class="kv-val">累計 ${escapeHtml(item.count || "--")} 次${item.closePrice ? `｜收盤 ${escapeHtml(item.closePrice)}` : ""}</div>
        </div>
      </div>
      <div>
        <div class="kv-label" style="margin-bottom:6px;">官方完整處置內容</div>
        <pre class="detail-pre">${escapeHtml(item.detail || "無詳細內容")}</pre>
      </div>
      <div class="modal-links">
        <a class="ext-link" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener">前往交易所處置公告頁 ↗</a>
        <a class="ext-link" href="https://tw.stock.yahoo.com/quote/${escapeHtml(mopsCode)}.TW" target="_blank" rel="noopener">Yahoo 股市報價 ↗</a>
      </div>
    `;
    els.detailModal.classList.remove("hidden");
  }

  function openDayModal(dayIso, items) {
    const label = state.calendarBasis === "announceDate" ? "公布日" : "開始處置日";
    els.modalBadges.innerHTML = `<span class="badge badge-status-start">${label}</span>`;
    els.modalTitle.textContent = `${formatWeekday(dayIso)}（共 ${items.length} 檔）`;
    els.modalBody.innerHTML = `
      <div class="day-modal-list">
        ${items
          .map(
            (item) => `
          <div class="day-modal-item" data-id="${escapeHtml(item.id)}">
            <div>
              <strong>${escapeHtml(item.code)} ${escapeHtml(item.name)}</strong>
              <div style="font-size:0.8rem;color:var(--text-muted);margin-top:2px;">
                ${escapeHtml(item.market)}｜${escapeHtml(item.startDate || "--")} ～ ${escapeHtml(item.endDate || "--")}｜${escapeHtml(item.condition || "")}
              </div>
            </div>
            <span class="chip-tag ${intervalTagClass(item)}">${escapeHtml(intervalLabel(item))}</span>
          </div>
        `
          )
          .join("")}
      </div>
    `;
    els.modalBody.querySelectorAll(".day-modal-item").forEach((row) => {
      row.addEventListener("click", () => {
        const found = items.find((x) => x.id === row.dataset.id);
        if (found) openItemModal(found);
      });
    });
    els.detailModal.classList.remove("hidden");
  }

  function closeModal() {
    els.detailModal.classList.add("hidden");
  }

  function renderAllDisposal() {
    renderTomorrowSummary();
    if (state.viewMode === "calendar") {
      els.calendarPanel.classList.remove("hidden");
      els.listPanel.classList.add("hidden");
      els.calendarBasisGroup.classList.remove("hidden");
      renderCalendar();
    } else {
      els.calendarPanel.classList.add("hidden");
      els.listPanel.classList.remove("hidden");
      els.calendarBasisGroup.classList.add("hidden");
      renderDisposalTable();
    }
  }

  function bindEvents() {
    // 主分頁切換
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.activeTab = btn.dataset.tab;
        if (state.activeTab === "disposal") {
          els.disposalView.classList.remove("hidden");
          els.noticeView.classList.add("hidden");
        } else {
          els.disposalView.classList.add("hidden");
          els.noticeView.classList.remove("hidden");
          renderNoticeTable();
        }
      });
    });

    // 檢視模式
    document.querySelectorAll("[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-view]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.viewMode = btn.dataset.view;
        renderAllDisposal();
      });
    });

    // 月曆基準
    document.querySelectorAll("[data-basis]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-basis]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.calendarBasis = btn.dataset.basis;
        renderCalendar();
      });
    });

    // 市場篩選
    document.querySelectorAll("[data-market]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-market]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.market = btn.dataset.market;
        renderAllDisposal();
      });
    });

    // 分盤篩選
    document.querySelectorAll("[data-interval]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-interval]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.interval = btn.dataset.interval;
        renderAllDisposal();
      });
    });

    els.stockOnlyToggle.addEventListener("change", () => {
      state.stockOnly = els.stockOnlyToggle.checked;
      renderAllDisposal();
    });

    els.searchInput.addEventListener("input", () => {
      state.search = els.searchInput.value;
      renderAllDisposal();
    });

    // 月曆導覽
    els.prevMonthBtn.addEventListener("click", () => {
      state.calMonth -= 1;
      if (state.calMonth < 0) {
        state.calMonth = 11;
        state.calYear -= 1;
      }
      renderCalendar();
    });

    els.nextMonthBtn.addEventListener("click", () => {
      state.calMonth += 1;
      if (state.calMonth > 11) {
        state.calMonth = 0;
        state.calYear += 1;
      }
      renderCalendar();
    });

    els.yearSelect.addEventListener("change", () => {
      state.calYear = Number(els.yearSelect.value);
      renderCalendar();
    });

    els.monthSelect.addEventListener("change", () => {
      state.calMonth = Number(els.monthSelect.value);
      renderCalendar();
    });

    els.todayBtn.addEventListener("click", () => {
      const ref = state.data.nextTradingDay || state.data.today;
      const [y, m] = ref.split("-").map(Number);
      state.calYear = y;
      state.calMonth = m - 1;
      renderCalendar();
    });

    // 注意股控制
    els.noticeSearchInput.addEventListener("input", () => {
      state.noticeSearch = els.noticeSearchInput.value;
      renderNoticeTable();
    });

    els.noticeDateSelect.addEventListener("change", () => {
      state.noticeDate = els.noticeDateSelect.value;
      renderNoticeTable();
    });

    document.querySelectorAll("[data-nmarket]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-nmarket]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.noticeMarket = btn.dataset.nmarket;
        renderNoticeTable();
      });
    });

    els.noticeStockOnlyToggle.addEventListener("change", () => {
      state.noticeStockOnly = els.noticeStockOnlyToggle.checked;
      renderNoticeTable();
    });

    // Modal 關閉
    els.closeModalBtn.addEventListener("click", closeModal);
    els.detailModal.addEventListener("click", (e) => {
      if (e.target === els.detailModal) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
    });
  }

  async function loadData() {
    try {
      const resp = await fetch(`./data/latest.json?t=${Date.now()}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } catch (err) {
      if (window.__DISPOSAL_DATA__) {
        return window.__DISPOSAL_DATA__;
      }
      throw err;
    }
  }

  async function boot() {
    bindEvents();
    try {
      const data = await loadData();
      state.data = data;

      els.nextTradingDay.textContent = formatWeekday(data.nextTradingDay);
      els.updatedAt.textContent = formatTaipeiTime(data.updatedAt);

      if (data.today) {
        const [y, m] = data.today.split("-").map(Number);
        state.calYear = y;
        state.calMonth = m - 1;
      }

      initCalendarSelects();
      initNoticeDateSelect();
      renderAllDisposal();
    } catch (err) {
      els.updatedAt.textContent = "資料載入失敗";
      els.startingList.innerHTML = `<span class="empty-muted">無法讀取最新資料（${escapeHtml(err.message)}）</span>`;
    }
  }

  boot();
})();
