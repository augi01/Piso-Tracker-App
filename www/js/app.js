(() => {
  const STORAGE_KEY = "piso_tracker_v1";

  const defaultState = {
    wallets: {
      gcash: 0,
      cash: 0
    },
    savings: {
      alkansya: 0,
      digital: 0
    },
    payables: [],
    transactions: []
  };

  let state = loadState();
  let activeMainTab = "home"; // "home" | "savings"
  let toastTimer = null;

  // ================= IN-APP NOTIFICATION & CONFIRM HELPERS =================
  const TOAST_ICONS = {
    info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`,
    success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>`,
    error: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>`
  };

  function showToast(title, message, type = "info") {
    const toastEl = document.getElementById("app-toast");
    const iconEl = document.getElementById("toast-icon");
    const titleEl = document.getElementById("toast-title");
    const msgEl = document.getElementById("toast-msg");

    if (!toastEl) return;

    iconEl.className = `toast-icon ${type}`;
    iconEl.innerHTML = TOAST_ICONS[type] || TOAST_ICONS.info;
    titleEl.textContent = title;
    msgEl.textContent = message;

    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 3000);
  }

  function askConfirm({ title, message, confirmLabel = "Confirm", tone = "amber" }) {
    return new Promise((resolve) => {
      const backdrop = document.getElementById("confirm-backdrop");
      const sheet = document.getElementById("modal-confirm");
      const titleEl = document.getElementById("confirm-title");
      const msgEl = document.getElementById("confirm-msg");
      const okBtn = document.getElementById("confirm-ok");
      const cancelBtn = document.getElementById("confirm-cancel");

      titleEl.textContent = title;
      msgEl.textContent = message;
      okBtn.textContent = confirmLabel;
      okBtn.className = `btn-primary pressable ${tone === "danger" ? "btn-danger" : "btn-amber"}`;

      backdrop.classList.remove("hidden");
      sheet.classList.remove("hidden");

      const cleanup = (result) => {
        backdrop.classList.add("hidden");
        sheet.classList.add("hidden");
        okBtn.removeEventListener("click", onOk);
        cancelBtn.removeEventListener("click", onCancel);
        backdrop.removeEventListener("click", onCancel);
        resolve(result);
      };

      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);

      okBtn.addEventListener("click", onOk);
      cancelBtn.addEventListener("click", onCancel);
      backdrop.addEventListener("click", onCancel);
    });
  }

  // ================= STORAGE HELPERS =================
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return {
        wallets: { gcash: Number(parsed.wallets?.gcash || 0), cash: Number(parsed.wallets?.cash || 0) },
        savings: { alkansya: Number(parsed.savings?.alkansya || 0), digital: Number(parsed.savings?.digital || 0) },
        payables: Array.isArray(parsed.payables) ? parsed.payables : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : []
      };
    } catch {
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // ================= FORMATTING & DATE HELPERS =================
  function formatPeso(num) {
    const val = Number(num || 0);
    return "₱" + val.toLocaleString("en-PH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function getLocalDateParts(dateObj = new Date()) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, "0");
    const day = String(dateObj.getDate()).padStart(2, "0");
    const time = dateObj.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit"
    });
    return {
      isoDate: `${year}-${month}-${day}`,
      time
    };
  }

  function formatReadableDay(isoDate) {
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function walletLabel(key) {
    if (key === "gcash") return "GCash";
    if (key === "cash") return "Cash on Hand";
    if (key === "alkansya") return "Alkansya";
    if (key === "digital") return "Digital Stash";
    return key;
  }

  // ================= CALCULATIONS =================
  function getReservedByWallet() {
    return state.payables.reduce(
      (acc, item) => {
        if (item.wallet === "gcash") acc.gcash += Number(item.amount);
        else acc.cash += Number(item.amount);
        return acc;
      },
      { gcash: 0, cash: 0 }
    );
  }

  function getTotals() {
    const gcash = state.wallets.gcash;
    const cash = state.wallets.cash;
    const actualTotal = gcash + cash;

    const reserved = getReservedByWallet();
    const totalReserved = reserved.gcash + reserved.cash;
    const safeToSpend = Math.max(0, actualTotal - totalReserved);

    const safeRatio = actualTotal > 0
      ? Math.max(0, Math.min(100, Math.round((safeToSpend / actualTotal) * 100)))
      : 100;

    const totalSavings = state.savings.alkansya + state.savings.digital;

    return {
      gcash,
      cash,
      actualTotal,
      reserved,
      totalReserved,
      safeToSpend,
      safeRatio,
      totalSavings
    };
  }

  // ================= RENDERING =================
  function renderAll() {
    const t = getTotals();

    document.getElementById("display-safe-spend").textContent = formatPeso(t.safeToSpend);
    document.getElementById("display-actual-total").textContent = formatPeso(t.actualTotal);
    document.getElementById("display-reserved-badge").textContent = `Reserved ${formatPeso(t.totalReserved)}`;

    document.getElementById("display-gcash").textContent = formatPeso(t.gcash);
    document.getElementById("note-gcash").textContent =
      t.reserved.gcash > 0 ? `${formatPeso(t.reserved.gcash)} reserved` : "Available";

    document.getElementById("display-cash").textContent = formatPeso(t.cash);
    document.getElementById("note-cash").textContent =
      t.reserved.cash > 0 ? `${formatPeso(t.reserved.cash)} reserved` : "Available";

    document.getElementById("display-safe-ratio").textContent = `${t.safeRatio}%`;
    document.getElementById("safe-ratio-bar").style.width = `${t.safeRatio}%`;

    document.getElementById("display-total-savings").textContent = formatPeso(t.totalSavings);
    document.getElementById("display-alkansya").textContent = formatPeso(state.savings.alkansya);
    document.getElementById("display-digital-savings").textContent = formatPeso(state.savings.digital);

    renderPayables();
    renderRecentTransactions();
    renderSavingsTransactions();
    populateHistoryFilters();
    renderFullHistory();
  }

  function renderPayables() {
    const listEl = document.getElementById("payable-list");
    const countEl = document.getElementById("payable-count");
    countEl.textContent = state.payables.length;

    if (state.payables.length === 0) {
      listEl.innerHTML = `<div class="empty-state">No upcoming payables reserved right now.</div>`;
      return;
    }

    listEl.innerHTML = state.payables
      .map(
        (item) => `
        <div class="payable-item">
          <div class="payable-info">
            <h4>${escapeHtml(item.title)}</h4>
            <span>${formatPeso(item.amount)} • From ${walletLabel(item.wallet)}</span>
          </div>
          <div class="payable-actions">
            <button type="button" class="btn-paid pressable" data-pay-id="${item.id}">Mark Paid</button>
            <button type="button" class="btn-release pressable" data-release-id="${item.id}">Cancel</button>
          </div>
        </div>
      `
      )
      .join("");
  }

  function txIconSvg(direction) {
    if (direction === "in") {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>`;
    }
    if (direction === "save") {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>`;
  }

  function renderTxRow(tx) {
    const isPositive = tx.flow === "in";
    const badgeClass = tx.category === "savings" ? "save" : isPositive ? "in" : "out";
    const sign = isPositive ? "+" : "−";
    const amountClass = isPositive ? "text-green" : "text-red";

    return `
      <div class="tx-row">
        <div class="tx-left">
          <div class="tx-badge ${badgeClass}">
            ${txIconSvg(tx.category === "savings" ? "save" : tx.flow)}
          </div>
          <div>
            <div class="tx-title">${escapeHtml(tx.title)}</div>
            <div class="tx-meta">${escapeHtml(tx.subtitle)} • ${tx.time}</div>
          </div>
        </div>
        <div class="tx-right">
          <div class="tx-amount ${amountClass}">${sign}${formatPeso(tx.amount)}</div>
          <button type="button" class="tx-undo-btn pressable" data-del-tx="${tx.id}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/>
            </svg>
            Undo
          </button>
        </div>
      </div>
    `;
  }

  function renderRecentTransactions() {
    const el = document.getElementById("recent-tx-list");
    const recent = state.transactions.slice(0, 5);
    if (recent.length === 0) {
      el.innerHTML = `<div class="empty-state">No transactions logged yet.</div>`;
      return;
    }
    el.innerHTML = recent.map(renderTxRow).join("");
  }

  function renderSavingsTransactions() {
    const el = document.getElementById("savings-tx-list");
    const savTx = state.transactions.filter((tx) => tx.category === "savings");
    if (savTx.length === 0) {
      el.innerHTML = `<div class="empty-state">No savings recorded yet.</div>`;
      return;
    }
    el.innerHTML = savTx.map(renderTxRow).join("");
  }

  // ================= HISTORY (MONTH / DAY / YEAR) =================
  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  function populateHistoryFilters() {
    const monthSel = document.getElementById("filter-month");
    const yearSel = document.getElementById("filter-year");
    const now = new Date();

    const prevMonth = monthSel.value || String(now.getMonth() + 1).padStart(2, "0");
    const prevYear = yearSel.value || String(now.getFullYear());

    monthSel.innerHTML =
      `<option value="all">All Months</option>` +
      MONTH_NAMES.map((name, idx) => {
        const val = String(idx + 1).padStart(2, "0");
        return `<option value="${val}">${name}</option>`;
      }).join("");
    monthSel.value = prevMonth;

    const yearsSet = new Set([String(now.getFullYear())]);
    state.transactions.forEach((tx) => {
      if (tx.date) yearsSet.add(tx.date.slice(0, 4));
    });
    const sortedYears = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));

    yearSel.innerHTML = sortedYears
      .map((y) => `<option value="${y}">${y}</option>`)
      .join("");
    yearSel.value = sortedYears.includes(prevYear) ? prevYear : sortedYears[0];
  }

  function renderFullHistory() {
    const container = document.getElementById("full-history-container");
    const selMonth = document.getElementById("filter-month").value;
    const selYear = document.getElementById("filter-year").value;

    const filtered = state.transactions.filter((tx) => {
      if (!tx.date) return false;
      const [y, m] = tx.date.split("-");
      if (y !== selYear) return false;
      if (selMonth !== "all" && m !== selMonth) return false;
      return true;
    });

    let totalIn = 0;
    let totalOut = 0;
    filtered.forEach((tx) => {
      if (tx.meta?.type === "to_savings" || tx.meta?.type === "withdraw_savings") return;
      if (tx.flow === "in") totalIn += Number(tx.amount);
      else totalOut += Number(tx.amount);
    });

    document.getElementById("month-total-in").textContent = `+${formatPeso(totalIn)}`;
    document.getElementById("month-total-out").textContent = `−${formatPeso(totalOut)}`;

    if (filtered.length === 0) {
      container.innerHTML = `<div class="glass-card"><div class="empty-state">No transactions found for this period.</div></div>`;
      return;
    }

    const grouped = {};
    filtered.forEach((tx) => {
      if (!grouped[tx.date]) grouped[tx.date] = [];
      grouped[tx.date].push(tx);
    });

    const sortedDays = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

    container.innerHTML = sortedDays
      .map(
        (day) => `
        <div class="day-group">
          <div class="day-header">${formatReadableDay(day)}</div>
          <div class="glass-card">
            <div class="tx-list">
              ${grouped[day].map(renderTxRow).join("")}
            </div>
          </div>
        </div>
      `
      )
      .join("");
  }

  // ================= UNDO / DELETE TRANSACTION =================
  async function undoTransaction(txId) {
    const idx = state.transactions.findIndex((t) => t.id === txId);
    if (idx === -1) return;
    const tx = state.transactions[idx];

    const confirmed = await askConfirm({
      title: "Undo Transaction?",
      message: `Remove "${tx.title}" (${formatPeso(tx.amount)}) and restore your previous balances?`,
      confirmLabel: "Yes, Undo",
      tone: "amber"
    });
    if (!confirmed) return;

    const amt = Number(tx.amount);
    const meta = tx.meta || {};

    if (meta.type === "income") {
      state.wallets[meta.wallet] = Math.max(0, state.wallets[meta.wallet] - amt);
    } else if (meta.type === "expense" || meta.type === "payable_paid") {
      state.wallets[meta.wallet] += amt;
    } else if (meta.type === "to_savings") {
      state.savings[meta.to] = Math.max(0, state.savings[meta.to] - amt);
      state.wallets[meta.from] += amt;
    } else if (meta.type === "direct_savings") {
      state.savings[meta.to] = Math.max(0, state.savings[meta.to] - amt);
    } else if (meta.type === "withdraw_savings") {
      state.savings[meta.from] += amt;
      if (meta.to) {
        state.wallets[meta.to] = Math.max(0, state.wallets[meta.to] - amt);
      }
    } else if (meta.type === "reconcile") {
      state.wallets[meta.wallet] = Number(meta.previousBalance || 0);
    }

    state.transactions.splice(idx, 1);
    saveState();
    renderAll();
    showToast("Transaction Undone", `Restored ${formatPeso(amt)} to your balance.`, "warning");
  }

  // ================= NAVIGATION & MODALS =================
  function switchMainTab(tab) {
    activeMainTab = tab;
    const appEl = document.getElementById("app");
    const homeBtn = document.getElementById("tab-home");
    const savBtn = document.getElementById("tab-savings");

    appEl.classList.toggle("mode-home", tab === "home");
    appEl.classList.toggle("mode-savings", tab === "savings");

    homeBtn.classList.toggle("active", tab === "home");
    homeBtn.setAttribute("aria-selected", tab === "home");
    savBtn.classList.toggle("active", tab === "savings");
    savBtn.setAttribute("aria-selected", tab === "savings");

    showView(tab === "home" ? "view-home" : "view-savings");
  }

  function showView(viewId) {
    const switcherBar = document.getElementById("switcher-bar");
    switcherBar.classList.toggle("hidden", viewId === "view-history");

    ["view-home", "view-savings", "view-history"].forEach((id) => {
      document.getElementById(id).classList.toggle("hidden", id !== viewId);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openModal(modalId) {
    document.getElementById("modal-backdrop").classList.remove("hidden");
    document.getElementById(modalId).classList.remove("hidden");
  }

  function closeAllModals() {
    document.getElementById("modal-backdrop").classList.add("hidden");
    document.querySelectorAll(".bottom-modal:not(.confirm-sheet)").forEach((m) => m.classList.add("hidden"));
  }

  // ================= EVENT WIRING =================
  window.addEventListener("DOMContentLoaded", () => {
    const splash = document.getElementById("splash-screen");
    if (splash) {
      setTimeout(() => {
        splash.classList.add("fade-out");
        setTimeout(() => splash.remove(), 500);
      }, 1150);
    }

    renderAll();

    // Dismiss toast on tap
    document.getElementById("app-toast").addEventListener("click", () => {
      document.getElementById("app-toast").classList.remove("show");
    });

    // Tapping top logo returns to Homepage
    document.getElementById("btn-logo-home").addEventListener("click", () => {
      switchMainTab("home");
    });

    // [ Home | Savings ] switcher
    document.getElementById("tab-home").addEventListener("click", () => switchMainTab("home"));
    document.getElementById("tab-savings").addEventListener("click", () => switchMainTab("savings"));

    // History navigation
    document.getElementById("btn-goto-history").addEventListener("click", () => showView("view-history"));
    document.getElementById("btn-see-all-history").addEventListener("click", () => showView("view-history"));
    document.getElementById("btn-back-home").addEventListener("click", () => {
      showView(activeMainTab === "home" ? "view-home" : "view-savings");
    });

    // Month & Year filter change
    document.getElementById("filter-month").addEventListener("change", renderFullHistory);
    document.getElementById("filter-year").addEventListener("change", renderFullHistory);

    // Open modal triggers
    document.querySelectorAll("[data-modal]").forEach((btn) => {
      btn.addEventListener("click", () => openModal(btn.getAttribute("data-modal")));
    });

    // Open Count Money
    document.getElementById("btn-open-reconcile").addEventListener("click", () => {
      document.getElementById("rec-cash").value = state.wallets.cash.toFixed(2);
      document.getElementById("rec-gcash").value = state.wallets.gcash.toFixed(2);
      openModal("modal-reconcile");
    });

    // Close modal triggers
    document.getElementById("modal-backdrop").addEventListener("click", closeAllModals);
    document.querySelectorAll(".close-modal").forEach((btn) => {
      btn.addEventListener("click", closeAllModals);
    });

    // Quick suggestion chips
    document.querySelectorAll(".chip-row").forEach((row) => {
      const targetInput = document.getElementById(row.getAttribute("data-target"));
      row.querySelectorAll(".chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          if (targetInput) targetInput.value = chip.textContent.trim();
        });
      });
    });

    // 1. Submit Allowance / Money In
    document.getElementById("form-income").addEventListener("submit", (e) => {
      e.preventDefault();
      const amount = parseFloat(document.getElementById("inc-amount").value);
      const wallet = document.querySelector('input[name="inc-wallet"]:checked').value;
      const source = document.getElementById("inc-source").value.trim() || "Allowance";
      if (!amount || amount <= 0) return;

      const { isoDate, time } = getLocalDateParts();
      state.wallets[wallet] += amount;
      state.transactions.unshift({
        id: Date.now(),
        flow: "in",
        category: "wallet",
        title: source,
        subtitle: `Added to ${walletLabel(wallet)}`,
        amount,
        date: isoDate,
        time,
        meta: { type: "income", wallet }
      });

      e.target.reset();
      saveState();
      renderAll();
      closeAllModals();
      showToast("Allowance Added", `+${formatPeso(amount)} added to ${walletLabel(wallet)}`, "info");
    });

    // 2. Submit Spending / Expense
    document.getElementById("form-expense").addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = parseFloat(document.getElementById("exp-amount").value);
      const wallet = document.querySelector('input[name="exp-wallet"]:checked').value;
      const title = document.getElementById("exp-title").value.trim() || "General Expense";
      if (!amount || amount <= 0) return;

      const currentBal = state.wallets[wallet];
      if (amount > currentBal) {
        showToast("Insufficient Balance", `${walletLabel(wallet)} only has ${formatPeso(currentBal)}.`, "error");
        return;
      }

      const reserved = getReservedByWallet()[wallet];
      const safeInWallet = currentBal - reserved;
      if (reserved > 0 && amount > safeInWallet) {
        const proceed = await askConfirm({
          title: "Dips Into Reserved Funds",
          message: `${formatPeso(reserved)} in ${walletLabel(wallet)} is set aside for Upcoming Payables. Spend anyway?`,
          confirmLabel: "Spend Anyway",
          tone: "danger"
        });
        if (!proceed) return;
      }

      const { isoDate, time } = getLocalDateParts();
      state.wallets[wallet] -= amount;
      state.transactions.unshift({
        id: Date.now(),
        flow: "out",
        category: "wallet",
        title,
        subtitle: `Paid via ${walletLabel(wallet)}`,
        amount,
        date: isoDate,
        time,
        meta: { type: "expense", wallet }
      });

      e.target.reset();
      saveState();
      renderAll();
      closeAllModals();
      showToast("Expense Logged", `−${formatPeso(amount)} for ${title}`, "warning");
    });

    // 3. Submit Future Payable
    document.getElementById("form-payable").addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("pay-title").value.trim();
      const amount = parseFloat(document.getElementById("pay-amount").value);
      const wallet = document.querySelector('input[name="pay-wallet"]:checked').value;
      if (!title || !amount || amount <= 0) return;

      const reserved = getReservedByWallet()[wallet];
      const unreserved = state.wallets[wallet] - reserved;
      if (amount > unreserved) {
        showToast(
          "Not Enough Unreserved Funds",
          `Only ${formatPeso(Math.max(0, unreserved))} unreserved in ${walletLabel(wallet)}.`,
          "error"
        );
        return;
      }

      state.payables.unshift({
        id: Date.now(),
        title,
        amount,
        wallet
      });

      e.target.reset();
      saveState();
      renderAll();
      closeAllModals();
      showToast("Payable Reserved", `${formatPeso(amount)} set aside for ${title}`, "warning");
    });

    // Payable Actions (Mark Paid or Cancel)
    document.getElementById("payable-list").addEventListener("click", (e) => {
      const paidId = e.target.getAttribute("data-pay-id");
      const releaseId = e.target.getAttribute("data-release-id");

      if (paidId) {
        const idx = state.payables.findIndex((p) => String(p.id) === paidId);
        if (idx === -1) return;
        const item = state.payables[idx];

        if (state.wallets[item.wallet] < item.amount) {
          showToast("Insufficient Balance", `Not enough funds in ${walletLabel(item.wallet)}.`, "error");
          return;
        }

        const { isoDate, time } = getLocalDateParts();
        state.wallets[item.wallet] -= Number(item.amount);
        state.payables.splice(idx, 1);

        state.transactions.unshift({
          id: Date.now(),
          flow: "out",
          category: "wallet",
          title: item.title,
          subtitle: `Payable settled via ${walletLabel(item.wallet)}`,
          amount: Number(item.amount),
          date: isoDate,
          time,
          meta: { type: "payable_paid", wallet: item.wallet }
        });

        saveState();
        renderAll();
        showToast("Payable Settled", `${item.title} (${formatPeso(item.amount)}) paid.`, "success");
      } else if (releaseId) {
        const idx = state.payables.findIndex((p) => String(p.id) === releaseId);
        if (idx === -1) return;
        const item = state.payables[idx];
        state.payables.splice(idx, 1);
        saveState();
        renderAll();
        showToast("Reservation Released", `${formatPeso(item.amount)} returned to Safe to Spend.`, "info");
      }
    });

    // 4. Move to Savings
    document.getElementById("form-to-savings").addEventListener("submit", (e) => {
      e.preventDefault();
      const amount = parseFloat(document.getElementById("sav-amount").value);
      const from = document.querySelector('input[name="sav-from"]:checked').value;
      const to = document.querySelector('input[name="sav-to"]:checked').value;
      if (!amount || amount <= 0) return;

      if (amount > state.wallets[from]) {
        showToast("Insufficient Balance", `Not enough funds in ${walletLabel(from)}.`, "error");
        return;
      }

      const { isoDate, time } = getLocalDateParts();
      state.wallets[from] -= amount;
      state.savings[to] += amount;

      state.transactions.unshift({
        id: Date.now(),
        flow: "in",
        category: "savings",
        title: `Saved to ${walletLabel(to)}`,
        subtitle: `${walletLabel(from)} → ${walletLabel(to)}`,
        amount,
        date: isoDate,
        time,
        meta: { type: "to_savings", from, to }
      });

      e.target.reset();
      saveState();
      renderAll();
      closeAllModals();
      showToast("Moved to Savings", `${formatPeso(amount)} transferred to ${walletLabel(to)}`, "success");
    });

    // 5. Direct Drop to Savings
    document.getElementById("form-direct-savings").addEventListener("submit", (e) => {
      e.preventDefault();
      const amount = parseFloat(document.getElementById("dir-amount").value);
      const to = document.querySelector('input[name="dir-to"]:checked').value;
      const note = document.getElementById("dir-note").value.trim() || `Direct drop to ${walletLabel(to)}`;
      if (!amount || amount <= 0) return;

      const { isoDate, time } = getLocalDateParts();
      state.savings[to] += amount;

      state.transactions.unshift({
        id: Date.now(),
        flow: "in",
        category: "savings",
        title: note,
        subtitle: `Direct drop → ${walletLabel(to)}`,
        amount,
        date: isoDate,
        time,
        meta: { type: "direct_savings", to }
      });

      e.target.reset();
      saveState();
      renderAll();
      closeAllModals();
      showToast("Savings Updated", `+${formatPeso(amount)} added to ${walletLabel(to)}`, "success");
    });

    // 6. Withdraw from Savings
    document.getElementById("form-withdraw-savings").addEventListener("submit", (e) => {
      e.preventDefault();
      const amount = parseFloat(document.getElementById("wit-amount").value);
      const from = document.querySelector('input[name="wit-from"]:checked').value;
      const to = document.querySelector('input[name="wit-to"]:checked').value;
      const note = document.getElementById("wit-note").value.trim() || "Savings withdrawal";
      if (!amount || amount <= 0) return;

      if (amount > state.savings[from]) {
        showToast("Insufficient Savings", `${walletLabel(from)} only has ${formatPeso(state.savings[from])}.`, "error");
        return;
      }

      const { isoDate, time } = getLocalDateParts();
      state.savings[from] -= amount;
      state.wallets[to] += amount;

      state.transactions.unshift({
        id: Date.now(),
        flow: "out",
        category: "savings",
        title: note,
        subtitle: `${walletLabel(from)} → ${walletLabel(to)}`,
        amount,
        date: isoDate,
        time,
        meta: { type: "withdraw_savings", from, to }
      });

      e.target.reset();
      saveState();
      renderAll();
      closeAllModals();
      showToast("Savings Withdrawn", `${formatPeso(amount)} moved to ${walletLabel(to)}`, "info");
    });

    // 7. Count Money (Reconcile)
    document.getElementById("form-reconcile").addEventListener("submit", (e) => {
      e.preventDefault();
      const actualCash = parseFloat(document.getElementById("rec-cash").value);
      const actualGcash = parseFloat(document.getElementById("rec-gcash").value);
      if (isNaN(actualCash) || isNaN(actualGcash) || actualCash < 0 || actualGcash < 0) return;

      const { isoDate, time } = getLocalDateParts();
      const cashDiff = +(actualCash - state.wallets.cash).toFixed(2);
      const gcashDiff = +(actualGcash - state.wallets.gcash).toFixed(2);

      if (cashDiff === 0 && gcashDiff === 0) {
        closeAllModals();
        showToast("Already Balanced", "Your wallet totals already match reality.", "success");
        return;
      }

      if (cashDiff !== 0) {
        const prev = state.wallets.cash;
        state.wallets.cash = actualCash;
        state.transactions.unshift({
          id: Date.now() + 1,
          flow: cashDiff > 0 ? "in" : "out",
          category: "wallet",
          title: cashDiff > 0 ? "Cash Count Adjustment (+)" : "Unrecorded Cash Expense",
          subtitle: "Synced via Count Money",
          amount: Math.abs(cashDiff),
          date: isoDate,
          time,
          meta: { type: "reconcile", wallet: "cash", previousBalance: prev }
        });
      }

      if (gcashDiff !== 0) {
        const prev = state.wallets.gcash;
        state.wallets.gcash = actualGcash;
        state.transactions.unshift({
          id: Date.now() + 2,
          flow: gcashDiff > 0 ? "in" : "out",
          category: "wallet",
          title: gcashDiff > 0 ? "GCash Count Adjustment (+)" : "Unrecorded GCash Expense",
          subtitle: "Synced via Count Money",
          amount: Math.abs(gcashDiff),
          date: isoDate,
          time,
          meta: { type: "reconcile", wallet: "gcash", previousBalance: prev }
        });
      }

      saveState();
      renderAll();
      closeAllModals();
      showToast("Balances Synced", "Updated your wallets to match your actual count.", "info");
    });

    // Global Undo listener
    document.body.addEventListener("click", (e) => {
      const undoBtn = e.target.closest("[data-del-tx]");
      if (undoBtn) {
        undoTransaction(Number(undoBtn.getAttribute("data-del-tx")));
      }
    });
  });
})();