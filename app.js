(function () {
  "use strict";

  const STORAGE_KEYS = {
    PRODUCTS: "products",
    INVOICES: "invoices",
  };

  // --- Application State ---
  let products = [];
  let invoices = [];
  let cart = []; // { uid, product_id, barcode, name, qty, rate, gst, selected }
  let activeTab = "billing";
  let confirmResolver = null;

  // --- DOM Elements ---
  const el = {
    tabBtns: document.querySelectorAll(".tab-btn"),
    tabPanels: {
      billing: document.getElementById("tab-billing"),
      stock: document.getElementById("tab-stock"),
      invoices: document.getElementById("tab-invoices"),
    },

    // Billing Counter
    billCustomer: document.getElementById("bill-customer"),
    billPhone: document.getElementById("bill-phone"),
    billType: document.getElementById("bill-type"),

    scanForm: document.getElementById("barcode-scan-form"),
    scanBarcode: document.getElementById("scan-barcode"),
    scanQty: document.getElementById("scan-qty"),

    manualForm: document.getElementById("manual-item-form"),
    manualName: document.getElementById("manual-name"),
    manualRate: document.getElementById("manual-rate"),
    manualGst: document.getElementById("manual-gst"),
    manualQty: document.getElementById("manual-qty"),

    cartCountBadge: document.getElementById("cart-count-badge"),
    cartSelectAll: document.getElementById("cart-select-all"),
    cartTbody: document.getElementById("cart-tbody"),
    btnRemoveSelected: document.getElementById("btn-remove-selected"),
    btnClearBill: document.getElementById("btn-clear-bill"),
    billSubtotal: document.getElementById("bill-subtotal"),
    billGst: document.getElementById("bill-gst"),
    billGrandTotal: document.getElementById("bill-grand-total"),
    btnSaveBill: document.getElementById("btn-save-bill"),

    // Stock Management
    productFormTitle: document.getElementById("product-form-title"),
    productForm: document.getElementById("product-form"),
    prodEditId: document.getElementById("prod-edit-id"),
    prodBarcode: document.getElementById("prod-barcode"),
    prodName: document.getElementById("prod-name"),
    prodRate: document.getElementById("prod-rate"),
    prodGst: document.getElementById("prod-gst"),
    prodStock: document.getElementById("prod-stock"),
    btnSaveProduct: document.getElementById("btn-save-product"),
    btnCancelEdit: document.getElementById("btn-cancel-edit"),

    stockInForm: document.getElementById("stock-in-form"),
    stockInBarcode: document.getElementById("stock-in-barcode"),
    stockInQty: document.getElementById("stock-in-qty"),

    btnExportBackup: document.getElementById("btn-export-backup"),
    inputImportBackup: document.getElementById("input-import-backup"),
    btnResetData: document.getElementById("btn-reset-data"),

    stockSummaryBadge: document.getElementById("stock-summary-badge"),
    stockSearch: document.getElementById("stock-search"),
    stockTbody: document.getElementById("stock-tbody"),

    // Past Invoices
    invoicesSummaryBadge: document.getElementById("invoices-summary-badge"),
    invoicesTotalSales: document.getElementById("invoices-total-sales"),
    invoiceSearch: document.getElementById("invoice-search"),
    invoicesTbody: document.getElementById("invoices-tbody"),

    // Toasts & Modals
    toastContainer: document.getElementById("toast-container"),
    confirmModal: document.getElementById("confirm-modal"),
    confirmTitle: document.getElementById("confirm-title"),
    confirmMessage: document.getElementById("confirm-message"),
    confirmCancel: document.getElementById("confirm-cancel"),
    confirmOk: document.getElementById("confirm-ok"),

    invoiceModal: document.getElementById("invoice-modal"),
    invoicePrintArea: document.getElementById("invoice-print-area"),
    btnPrintInvoice: document.getElementById("btn-print-invoice"),
    btnCloseInvoice: document.getElementById("btn-close-invoice"),
  };

  // --- Utilities ---
  function round2(num) {
    return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
  }

  const inrFormatter = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  function formatCurrency(val) {
    return "\u20B9" + inrFormatter.format(round2(val || 0));
  }

  function formatNumberPlain(val) {
    const n = round2(val || 0);
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function generateId(prefix = "id") {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return `${prefix}_${window.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  /**
   * Strict numeric parser rejecting empty strings, NaN, Infinity, and out-of-range values.
   */
  function parseStrictNumber(raw, { min = 0, max = Infinity, allowZero = true } = {}) {
    if (raw === null || raw === undefined) return null;
    const str = String(raw).trim();
    if (str === "") return null;
    const num = Number(str);
    if (!Number.isFinite(num)) return null;
    if (allowZero ? num < min : num <= min) return null;
    if (num > max) return null;
    return num;
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatInvoiceTimestamp(dateObj) {
    const dd = pad2(dateObj.getDate());
    const mm = pad2(dateObj.getMonth() + 1);
    const yyyy = dateObj.getFullYear();
    let hours = dateObj.getHours();
    const minutes = pad2(dateObj.getMinutes());
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    if (hours === 0) hours = 12;
    return `${dd}-${mm}-${yyyy} ${pad2(hours)}:${minutes} ${ampm}`;
  }

  function generateInvoiceNumber(dateObj) {
    const yyyy = dateObj.getFullYear();
    const mm = pad2(dateObj.getMonth() + 1);
    const dd = pad2(dateObj.getDate());
    const hh = pad2(dateObj.getHours());
    const min = pad2(dateObj.getMinutes());
    const ss = pad2(dateObj.getSeconds());
    const baseNo = `SS-${yyyy}${mm}${dd}-${hh}${min}${ss}`;

    if (!invoices.some((inv) => inv.invoice_no === baseNo)) {
      return baseNo;
    }
    let counter = 1;
    while (invoices.some((inv) => inv.invoice_no === `${baseNo}-${counter}`)) {
      counter += 1;
    }
    return `${baseNo}-${counter}`;
  }

  function showToast(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    el.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(6px)";
      toast.style.transition = "opacity 0.18s ease, transform 0.18s ease";
      setTimeout(() => toast.remove(), 200);
    }, 3400);
  }

  function showConfirm(message, title = "Confirm Action", confirmLabel = "Confirm") {
    return new Promise((resolve) => {
      confirmResolver = resolve;
      el.confirmTitle.textContent = title;
      el.confirmMessage.textContent = message;
      el.confirmOk.textContent = confirmLabel;
      el.confirmModal.hidden = false;
      el.confirmOk.focus();
    });
  }

  function closeConfirm(result) {
    el.confirmModal.hidden = true;
    if (confirmResolver) {
      const resolver = confirmResolver;
      confirmResolver = null;
      resolver(result);
    }
  }

  // --- Persistence ---
  function loadStorage() {
    try {
      const rawProducts = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
      const parsedProducts = rawProducts ? JSON.parse(rawProducts) : [];
      products = Array.isArray(parsedProducts) ? parsedProducts.map(sanitizeProduct).filter(Boolean) : [];
    } catch {
      products = [];
    }

    try {
      const rawInvoices = localStorage.getItem(STORAGE_KEYS.INVOICES);
      const parsedInvoices = rawInvoices ? JSON.parse(rawInvoices) : [];
      invoices = Array.isArray(parsedInvoices) ? parsedInvoices.map(sanitizeInvoice).filter(Boolean) : [];
    } catch {
      invoices = [];
    }
  }

  function sanitizeProduct(p) {
    if (!p || typeof p !== "object") return null;
    const name = String(p.name || "").trim();
    const rate = parseStrictNumber(p.rate, { min: 0, allowZero: true });
    const gst = p.gst === undefined || p.gst === null || String(p.gst).trim() === ""
      ? 18
      : parseStrictNumber(p.gst, { min: 0, max: 100, allowZero: true });
    const stock = parseStrictNumber(p.stock, { min: 0, allowZero: true });

    if (!name || rate === null || gst === null || stock === null) return null;
    return {
      id: p.id ? String(p.id) : generateId("prod"),
      barcode: String(p.barcode || "").trim(),
      name,
      rate: round2(rate),
      gst: round2(gst),
      stock: round2(stock),
    };
  }

  function sanitizeInvoice(inv) {
    if (!inv || typeof inv !== "object") return null;
    if (!inv.invoice_no || !Array.isArray(inv.items)) return null;
    return {
      invoice_no: String(inv.invoice_no),
      date: String(inv.date || ""),
      customer: String(inv.customer || "Walk-in Customer"),
      phone: String(inv.phone || ""),
      gst_enabled: Boolean(inv.gst_enabled),
      subtotal: round2(Number(inv.subtotal) || 0),
      gst_amount: round2(Number(inv.gst_amount) || 0),
      grand_total: round2(Number(inv.grand_total) || 0),
      items: inv.items.map((item) => ({
        product_id: item.product_id ?? null,
        name: String(item.name || "Item"),
        qty: round2(Number(item.qty) || 0),
        rate: round2(Number(item.rate) || 0),
        gst: round2(Number(item.gst) || 0),
        amount: round2(Number(item.amount) || 0),
      })),
    };
  }

  function saveProducts() {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
  }

  function saveInvoices() {
    localStorage.setItem(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
  }

  // --- Navigation ---
  function switchTab(tabName) {
    activeTab = tabName;
    el.tabBtns.forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });

    Object.entries(el.tabPanels).forEach(([key, panel]) => {
      const show = key === tabName;
      panel.hidden = !show;
      panel.classList.toggle("active", show);
    });

    if (tabName === "billing") {
      renderCart();
      setTimeout(() => el.scanBarcode.focus(), 20);
    } else if (tabName === "stock") {
      renderStockTable();
    } else if (tabName === "invoices") {
      renderInvoicesTable();
    }
  }

  // --- Cart Calculations & Rendering ---
  function isGstEnabled() {
    return el.billType.value === "with_gst";
  }

  function calcLine(item, gstEnabled) {
    const base = round2(item.qty * item.rate);
    const tax = gstEnabled ? round2(base * (item.gst / 100)) : 0;
    const amount = round2(base + tax);
    return { base, tax, amount };
  }

  function calculateCartTotals() {
    const gstEnabled = isGstEnabled();
    let subtotal = 0;
    let gstAmount = 0;

    cart.forEach((item) => {
      const line = calcLine(item, gstEnabled);
      subtotal = round2(subtotal + line.base);
      gstAmount = round2(gstAmount + line.tax);
    });

    const grandTotal = round2(subtotal + gstAmount);
    return { subtotal, gstAmount, grandTotal, gstEnabled };
  }

  function renderCart() {
    const gstEnabled = isGstEnabled();
    const { subtotal, gstAmount, grandTotal } = calculateCartTotals();

    el.billSubtotal.textContent = formatCurrency(subtotal);
    el.billGst.textContent = formatCurrency(gstAmount);
    el.billGrandTotal.textContent = formatCurrency(grandTotal);

    const totalItems = cart.length;
    el.cartCountBadge.textContent = `${totalItems} ${totalItems === 1 ? "item" : "items"}`;

    const hasItems = totalItems > 0;
    const anySelected = cart.some((item) => item.selected);
    el.btnClearBill.disabled = !hasItems;
    el.btnRemoveSelected.disabled = !anySelected;
    el.cartSelectAll.checked = hasItems && cart.every((item) => item.selected);
    el.cartSelectAll.indeterminate = hasItems && anySelected && !el.cartSelectAll.checked;

    if (!hasItems) {
      el.cartTbody.innerHTML = `
        <tr class="empty-row">
          <td colspan="7">Cart is empty. Scan a barcode or add a manual item above.</td>
        </tr>
      `;
      return;
    }

    el.cartTbody.innerHTML = cart
      .map((item) => {
        const line = calcLine(item, gstEnabled);
        const prod = item.product_id ? products.find((p) => p.id === item.product_id) : null;
        const stockHint = item.product_id
          ? prod
            ? `Stock: ${formatNumberPlain(prod.stock)}${item.barcode ? ` \u2022 ${escapeHtml(item.barcode)}` : ""}`
            : "Product removed from inventory"
          : "Manual item";

        const gstDisplay = gstEnabled ? `${formatNumberPlain(item.gst)}%` : "0% (Off)";

        return `
          <tr data-uid="${escapeHtml(item.uid)}">
            <td class="col-check">
              <input type="checkbox" class="cart-row-check" ${item.selected ? "checked" : ""} aria-label="Select ${escapeHtml(item.name)}">
            </td>
            <td>
              <div class="item-name-cell">
                <strong>${escapeHtml(item.name)}</strong>
                <span class="item-meta">${stockHint}</span>
              </div>
            </td>
            <td class="col-qty">
              <div class="qty-stepper">
                <button type="button" class="qty-step-btn qty-dec" aria-label="Decrease quantity">-</button>
                <input type="number" class="qty-input-inline tabular" value="${formatNumberPlain(item.qty)}" min="1" step="1" aria-label="Quantity for ${escapeHtml(item.name)}">
                <button type="button" class="qty-step-btn qty-inc" aria-label="Increase quantity">+</button>
              </div>
            </td>
            <td class="num">${formatCurrency(item.rate)}</td>
            <td class="num">${gstDisplay}</td>
            <td class="num"><strong>${formatCurrency(line.amount)}</strong></td>
            <td class="col-action">
              <button type="button" class="btn btn-danger-outline btn-sm btn-remove-row">Remove</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Billing Actions ---
  function handleBarcodeScan(e) {
    e.preventDefault();
    const barcode = el.scanBarcode.value.trim();
    if (!barcode) {
      showToast("Please enter or scan a barcode.", "warning");
      el.scanBarcode.focus();
      return;
    }

    const scanQty = parseStrictNumber(el.scanQty.value, { min: 0, allowZero: false });
    if (scanQty === null) {
      showToast("Quantity must be a valid number greater than 0.", "error");
      el.scanQty.focus();
      return;
    }

    const product = products.find((p) => p.barcode === barcode);
    if (!product) {
      showToast(`No product found for barcode "${barcode}".`, "error");
      el.scanBarcode.select();
      return;
    }

    const existingItem = cart.find((item) => item.product_id === product.id);
    const existingCartQty = existingItem ? existingItem.qty : 0;
    const requestedTotalQty = round2(existingCartQty + scanQty);

    if (requestedTotalQty > product.stock) {
      showToast(
        `Insufficient stock for "${product.name}". Available: ${formatNumberPlain(product.stock)}, In Cart: ${formatNumberPlain(existingCartQty)}.`,
        "error"
      );
      el.scanBarcode.select();
      return;
    }

    if (existingItem) {
      existingItem.qty = requestedTotalQty;
      existingItem.rate = product.rate;
      existingItem.gst = product.gst;
      existingItem.name = product.name;
      existingItem.barcode = product.barcode;
    } else {
      cart.push({
        uid: generateId("cart"),
        product_id: product.id,
        barcode: product.barcode,
        name: product.name,
        qty: round2(scanQty),
        rate: product.rate,
        gst: product.gst,
        selected: false,
      });
    }

    el.scanBarcode.value = "";
    el.scanQty.value = "1";
    el.scanBarcode.focus();
    renderCart();
    showToast(`Added ${formatNumberPlain(scanQty)} x ${product.name}`, "success");
  }

  function handleManualAdd(e) {
    e.preventDefault();
    const name = el.manualName.value.trim();
    const rate = parseStrictNumber(el.manualRate.value, { min: 0, allowZero: true });
    const gst = parseStrictNumber(el.manualGst.value, { min: 0, max: 100, allowZero: true });
    const qty = parseStrictNumber(el.manualQty.value, { min: 0, allowZero: false });

    if (!name) {
      showToast("Please enter an item or service name.", "error");
      el.manualName.focus();
      return;
    }
    if (rate === null) {
      showToast("Please enter a valid non-negative Rate.", "error");
      el.manualRate.focus();
      return;
    }
    if (gst === null) {
      showToast("Please enter a valid GST % between 0 and 100.", "error");
      el.manualGst.focus();
      return;
    }
    if (qty === null) {
      showToast("Quantity must be greater than 0.", "error");
      el.manualQty.focus();
      return;
    }

    cart.push({
      uid: generateId("manual"),
      product_id: null,
      barcode: "",
      name,
      qty: round2(qty),
      rate: round2(rate),
      gst: round2(gst),
      selected: false,
    });

    el.manualName.value = "";
    el.manualRate.value = "";
    el.manualGst.value = "18";
    el.manualQty.value = "1";
    renderCart();
    showToast(`Added manual item: ${name}`, "success");
    el.scanBarcode.focus();
  }

  function updateCartItemQty(uid, newQty) {
    const item = cart.find((c) => c.uid === uid);
    if (!item) return;

    const validQty = parseStrictNumber(newQty, { min: 0, allowZero: false });
    if (validQty === null) {
      showToast("Quantity must be greater than 0.", "error");
      renderCart();
      return;
    }

    if (item.product_id) {
      const product = products.find((p) => p.id === item.product_id);
      if (!product) {
        showToast(`"${item.name}" is no longer in inventory. Please remove it from cart.`, "error");
        renderCart();
        return;
      }

      const otherQty = cart
        .filter((c) => c.product_id === item.product_id && c.uid !== item.uid)
        .reduce((sum, c) => sum + c.qty, 0);

      if (round2(otherQty + validQty) > product.stock) {
        showToast(
          `Only ${formatNumberPlain(product.stock)} available in stock for "${product.name}".`,
          "error"
        );
        renderCart();
        return;
      }
    }

    item.qty = round2(validQty);
    renderCart();
  }

  async function handleRemoveSelected() {
    const selectedCount = cart.filter((c) => c.selected).length;
    if (selectedCount === 0) return;

    const ok = await showConfirm(
      `Remove ${selectedCount} selected ${selectedCount === 1 ? "item" : "items"} from the bill?`,
      "Remove Selected Items",
      "Remove"
    );
    if (!ok) return;

    cart = cart.filter((c) => !c.selected);
    renderCart();
    el.scanBarcode.focus();
  }

  async function handleClearBill() {
    if (cart.length === 0) return;
    const ok = await showConfirm(
      "Clear all items from the current bill?",
      "Clear Bill",
      "Clear Bill"
    );
    if (!ok) return;

    cart = [];
    renderCart();
    el.scanBarcode.focus();
    showToast("Bill cleared.", "info");
  }

  function handleSaveBill() {
    if (cart.length === 0) {
      showToast("Cart is empty. Add items before saving the bill.", "warning");
      el.scanBarcode.focus();
      return;
    }

    // Aggregate quantities per product_id and re-verify stock
    const qtyByProduct = new Map();
    for (const item of cart) {
      if (item.qty <= 0 || !Number.isFinite(item.qty)) {
        showToast(`Invalid quantity for "${item.name}".`, "error");
        return;
      }
      if (item.product_id) {
        const current = qtyByProduct.get(item.product_id) || 0;
        qtyByProduct.set(item.product_id, round2(current + item.qty));
      }
    }

    for (const [productId, totalQty] of qtyByProduct.entries()) {
      const product = products.find((p) => p.id === productId);
      if (!product) {
        showToast("One or more cart products no longer exist in inventory. Please review the cart.", "error");
        return;
      }
      if (totalQty > product.stock) {
        showToast(
          `Stock changed: "${product.name}" only has ${formatNumberPlain(product.stock)} in stock (bill requires ${formatNumberPlain(totalQty)}).`,
          "error"
        );
        return;
      }
    }

    // Deduct stock
    for (const [productId, totalQty] of qtyByProduct.entries()) {
      const product = products.find((p) => p.id === productId);
      if (product) {
        product.stock = Math.max(0, round2(product.stock - totalQty));
      }
    }
    saveProducts();

    const now = new Date();
    const gstEnabled = isGstEnabled();
    const { subtotal, gstAmount, grandTotal } = calculateCartTotals();
    const customerName = el.billCustomer.value.trim() || "Walk-in Customer";
    const phone = el.billPhone.value.trim();

    const invoice = {
      invoice_no: generateInvoiceNumber(now),
      date: formatInvoiceTimestamp(now),
      customer: customerName,
      phone,
      gst_enabled: gstEnabled,
      subtotal,
      gst_amount: gstAmount,
      grand_total: grandTotal,
      items: cart.map((item) => {
        const line = calcLine(item, gstEnabled);
        return {
          product_id: item.product_id,
          name: item.name,
          qty: item.qty,
          rate: item.rate,
          gst: gstEnabled ? item.gst : 0,
          amount: line.amount,
        };
      }),
    };

    invoices.unshift(invoice);
    saveInvoices();

    // Reset billing fields
    cart = [];
    el.billCustomer.value = "";
    el.billPhone.value = "";
    el.billType.value = "without_gst";
    el.scanBarcode.value = "";
    el.scanQty.value = "1";
    renderCart();

    showToast(`Invoice ${invoice.invoice_no} saved!`, "success");
    openInvoiceModal(invoice);
  }

  // --- Stock Management ---
  function resetProductForm() {
    el.prodEditId.value = "";
    el.prodBarcode.value = "";
    el.prodName.value = "";
    el.prodRate.value = "";
    el.prodGst.value = "18";
    el.prodStock.value = "";
    el.productFormTitle.textContent = "Add / Update Product";
    el.btnSaveProduct.textContent = "Save Product";
    el.btnCancelEdit.hidden = true;
  }

  function handleSaveProduct(e) {
    e.preventDefault();
    const editingId = el.prodEditId.value.trim();
    const barcode = el.prodBarcode.value.trim();
    const name = el.prodName.value.trim();
    const rate = parseStrictNumber(el.prodRate.value, { min: 0, allowZero: true });
    const gst = parseStrictNumber(el.prodGst.value, { min: 0, max: 100, allowZero: true });
    const stock = parseStrictNumber(el.prodStock.value, { min: 0, allowZero: true });

    if (!name) {
      showToast("Product Name is required.", "error");
      el.prodName.focus();
      return;
    }
    if (rate === null) {
      showToast("Selling Rate must be a valid non-negative number.", "error");
      el.prodRate.focus();
      return;
    }
    if (gst === null) {
      showToast("GST % must be a valid number between 0 and 100.", "error");
      el.prodGst.focus();
      return;
    }
    if (stock === null) {
      showToast("Stock must be a valid non-negative number.", "error");
      el.prodStock.focus();
      return;
    }

    if (editingId) {
      const target = products.find((p) => p.id === editingId);
      if (!target) {
        showToast("Product being edited no longer exists.", "error");
        resetProductForm();
        return;
      }
      if (barcode) {
        const conflict = products.find((p) => p.barcode === barcode && p.id !== editingId);
        if (conflict) {
          showToast(`Barcode "${barcode}" is already assigned to "${conflict.name}".`, "error");
          el.prodBarcode.focus();
          return;
        }
      }

      target.barcode = barcode;
      target.name = name;
      target.rate = round2(rate);
      target.gst = round2(gst);
      target.stock = round2(stock);

      saveProducts();
      resetProductForm();
      renderStockTable();
      showToast(`Updated product "${target.name}".`, "success");
      return;
    }

    // Adding or updating by matching existing non-empty barcode
    if (barcode) {
      const existingByBarcode = products.find((p) => p.barcode === barcode);
      if (existingByBarcode) {
        existingByBarcode.name = name;
        existingByBarcode.rate = round2(rate);
        existingByBarcode.gst = round2(gst);
        existingByBarcode.stock = round2(stock);

        saveProducts();
        resetProductForm();
        renderStockTable();
        showToast(`Updated existing product "${name}" for barcode "${barcode}".`, "success");
        return;
      }
    }

    const newProduct = {
      id: generateId("prod"),
      barcode,
      name,
      rate: round2(rate),
      gst: round2(gst),
      stock: round2(stock),
    };
    products.unshift(newProduct);
    saveProducts();
    resetProductForm();
    renderStockTable();
    showToast(`Added "${newProduct.name}" to inventory.`, "success");
  }

  function handleQuickStockIn(e) {
    e.preventDefault();
    const barcode = el.stockInBarcode.value.trim();
    const qtyToAdd = parseStrictNumber(el.stockInQty.value, { min: 0, allowZero: false });

    if (!barcode) {
      showToast("Please enter or scan a Product Barcode.", "error");
      el.stockInBarcode.focus();
      return;
    }
    if (qtyToAdd === null) {
      showToast("Quantity to Add must be greater than 0.", "error");
      el.stockInQty.focus();
      return;
    }

    const product = products.find((p) => p.barcode === barcode);
    if (!product) {
      showToast(`No product found with barcode "${barcode}".`, "error");
      el.stockInBarcode.select();
      return;
    }

    product.stock = round2(product.stock + qtyToAdd);
    saveProducts();
    renderStockTable();

    el.stockInBarcode.value = "";
    el.stockInQty.value = "1";
    el.stockInBarcode.focus();
    showToast(`Added ${formatNumberPlain(qtyToAdd)} to "${product.name}". New stock: ${formatNumberPlain(product.stock)}.`, "success");
  }

  function startEditProduct(productId) {
    const product = products.find((p) => p.id === productId);
    if (!product) return;

    el.prodEditId.value = product.id;
    el.prodBarcode.value = product.barcode;
    el.prodName.value = product.name;
    el.prodRate.value = formatNumberPlain(product.rate);
    el.prodGst.value = formatNumberPlain(product.gst);
    el.prodStock.value = formatNumberPlain(product.stock);

    el.productFormTitle.textContent = `Edit Product: ${product.name}`;
    el.btnSaveProduct.textContent = "Update Product";
    el.btnCancelEdit.hidden = false;
    el.prodName.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteProduct(productId) {
    const product = products.find((p) => p.id === productId);
    if (!product) return;

    const ok = await showConfirm(
      `Delete "${product.name}" from inventory? Past invoices will remain intact.`,
      "Delete Product",
      "Delete"
    );
    if (!ok) return;

    products = products.filter((p) => p.id !== productId);
    saveProducts();
    if (el.prodEditId.value === productId) {
      resetProductForm();
    }
    renderStockTable();
    showToast(`Deleted "${product.name}".`, "info");
  }

  function renderStockTable() {
    const query = el.stockSearch.value.trim().toLowerCase();
    const filtered = products.filter((p) => {
      if (!query) return true;
      return (
        p.name.toLowerCase().includes(query) ||
        p.barcode.toLowerCase().includes(query)
      );
    });

    const lowCount = products.filter((p) => p.stock <= 2).length;
    el.stockSummaryBadge.textContent =
      `${products.length} ${products.length === 1 ? "product" : "products"}` +
      (lowCount > 0 ? ` \u2022 ${lowCount} low stock` : "");

    if (filtered.length === 0) {
      el.stockTbody.innerHTML = `
        <tr class="empty-row">
          <td colspan="6">${
            products.length === 0
              ? "No products added yet. Use the form above to add stock items."
              : "No matching products found."
          }</td>
        </tr>
      `;
      return;
    }

    el.stockTbody.innerHTML = filtered
      .map((p) => {
        let rowClass = "";
        let stockBadgeClass = "badge-success";
        let stockLabel = formatNumberPlain(p.stock);

        if (p.stock === 0) {
          rowClass = "out-stock-row";
          stockBadgeClass = "badge-danger";
          stockLabel = "0 (Out of Stock)";
        } else if (p.stock <= 2) {
          rowClass = "low-stock-row";
          stockBadgeClass = "badge-warning";
          stockLabel = `${formatNumberPlain(p.stock)} (Low)`;
        }

        return `
          <tr class="${rowClass}" data-id="${escapeHtml(p.id)}">
            <td>${p.barcode ? `<span class="barcode-chip">${escapeHtml(p.barcode)}</span>` : `<span class="hint-text">-</span>`}</td>
            <td><strong>${escapeHtml(p.name)}</strong></td>
            <td class="num">${formatCurrency(p.rate)}</td>
            <td class="num">${formatNumberPlain(p.gst)}%</td>
            <td class="num"><span class="badge ${stockBadgeClass} tabular">${stockLabel}</span></td>
            <td class="col-action">
              <div class="row-actions">
                <button type="button" class="btn btn-outline btn-sm btn-edit-product">Edit</button>
                <button type="button" class="btn btn-danger-outline btn-sm btn-delete-product">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Past Invoices ---
  function renderInvoicesTable() {
    const query = el.invoiceSearch.value.trim().toLowerCase();
    const filtered = invoices.filter((inv) => {
      if (!query) return true;
      return (
        inv.invoice_no.toLowerCase().includes(query) ||
        inv.customer.toLowerCase().includes(query) ||
        inv.phone.toLowerCase().includes(query)
      );
    });

    const totalRevenue = invoices.reduce((sum, inv) => round2(sum + inv.grand_total), 0);
    el.invoicesSummaryBadge.textContent = `${invoices.length} ${invoices.length === 1 ? "invoice" : "invoices"}`;
    el.invoicesTotalSales.textContent = `Total: ${formatCurrency(totalRevenue)}`;

    if (filtered.length === 0) {
      el.invoicesTbody.innerHTML = `
        <tr class="empty-row">
          <td colspan="7">${
            invoices.length === 0 ? "No invoices saved yet." : "No matching invoices found."
          }</td>
        </tr>
      `;
      return;
    }

    el.invoicesTbody.innerHTML = filtered
      .map((inv) => {
        const billBadge = inv.gst_enabled
          ? `<span class="badge badge-primary">With GST</span>`
          : `<span class="badge badge-neutral">Without GST</span>`;
        return `
          <tr data-inv="${escapeHtml(inv.invoice_no)}">
            <td><span class="barcode-chip">${escapeHtml(inv.invoice_no)}</span></td>
            <td>${escapeHtml(inv.date)}</td>
            <td><strong>${escapeHtml(inv.customer)}</strong></td>
            <td>${inv.phone ? escapeHtml(inv.phone) : "-"}</td>
            <td>${billBadge}</td>
            <td class="num"><strong>${formatCurrency(inv.grand_total)}</strong></td>
            <td class="col-action">
              <button type="button" class="btn btn-outline btn-sm btn-view-invoice">View / Print</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Printable Invoice Modal ---
  function openInvoiceModal(invoice) {
    const billTypeText = invoice.gst_enabled ? "With GST" : "Without GST";
    const mobileText = invoice.phone ? escapeHtml(invoice.phone) : "-";

    const itemRowsHtml = invoice.items
      .map((item) => {
        const base = round2(item.qty * item.rate);
        const gstTax = invoice.gst_enabled ? round2(item.amount - base) : 0;
        const gstCell = invoice.gst_enabled
          ? `${formatNumberPlain(item.gst)}% (${formatCurrency(gstTax)})`
          : "-";

        return `
          <tr>
            <td>${escapeHtml(item.name)}</td>
            <td class="num">${formatNumberPlain(item.qty)}</td>
            <td class="num">${formatCurrency(item.rate)}</td>
            <td class="num">${gstCell}</td>
            <td class="num"><strong>${formatCurrency(item.amount)}</strong></td>
          </tr>
        `;
      })
      .join("");

    el.invoicePrintArea.innerHTML = `
      <div class="inv-header">
        <h1 class="inv-brand">SHRI SAMARTHA CCTV</h1>
        <p class="inv-tagline">Sales &amp; Service</p>
        <p class="inv-address">Sarafa Line, Tiosa, Dist. Amravati | 8421864129</p>
      </div>

      <div class="inv-meta-grid">
        <div class="inv-meta-row">
          <span class="inv-meta-label">Invoice No:</span>
          <span class="inv-meta-val tabular">${escapeHtml(invoice.invoice_no)}</span>
        </div>
        <div class="inv-meta-row">
          <span class="inv-meta-label">Date &amp; Time:</span>
          <span class="inv-meta-val tabular">${escapeHtml(invoice.date)}</span>
        </div>
        <div class="inv-meta-row">
          <span class="inv-meta-label">Customer Name:</span>
          <span class="inv-meta-val">${escapeHtml(invoice.customer)}</span>
        </div>
        <div class="inv-meta-row">
          <span class="inv-meta-label">Mobile:</span>
          <span class="inv-meta-val tabular">${mobileText}</span>
        </div>
        <div class="inv-meta-row">
          <span class="inv-meta-label">Bill Type:</span>
          <span class="inv-meta-val">${billTypeText}</span>
        </div>
      </div>

      <table class="inv-table">
        <thead>
          <tr>
            <th>Item</th>
            <th class="num">Qty</th>
            <th class="num">Rate</th>
            <th class="num">GST</th>
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${itemRowsHtml}
        </tbody>
      </table>

      <div class="inv-summary-wrap">
        <div class="inv-summary">
          <div class="inv-summary-row">
            <span>Subtotal</span>
            <span>${formatCurrency(invoice.subtotal)}</span>
          </div>
          <div class="inv-summary-row">
            <span>GST</span>
            <span>${formatCurrency(invoice.gst_amount)}</span>
          </div>
          <div class="inv-summary-row inv-summary-grand">
            <span>Grand Total</span>
            <span>${formatCurrency(invoice.grand_total)}</span>
          </div>
        </div>
      </div>

      <div class="inv-footer">
        Thank you for your business!
      </div>
    `;

    el.invoiceModal.hidden = false;
    el.btnPrintInvoice.focus();
  }

  function closeInvoiceModal() {
    el.invoiceModal.hidden = true;
    if (activeTab === "billing") {
      el.scanBarcode.focus();
    }
  }

  // --- Backup / Restore / Reset ---
  function handleExportBackup() {
    const now = new Date();
    const stamp =
      `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}` +
      `-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;

    const payload = {
      app: "SHRI SAMARTHA CCTV",
      version: 1,
      exported_at: now.toISOString(),
      products,
      invoices,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shri-samartha-cctv-backup-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("JSON backup exported.", "success");
  }

  async function handleImportBackup(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);

      if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.invoices)) {
        showToast("Invalid backup file. Expected 'products' and 'invoices' arrays.", "error");
        return;
      }

      const importedProducts = parsed.products.map(sanitizeProduct).filter(Boolean);
      const importedInvoices = parsed.invoices.map(sanitizeInvoice).filter(Boolean);

      // Verify barcode uniqueness on imported products
      const seenBarcodes = new Set();
      for (const prod of importedProducts) {
        if (prod.barcode) {
          if (seenBarcodes.has(prod.barcode)) {
            showToast(`Backup contains duplicate barcode "${prod.barcode}". Import aborted.`, "error");
            return;
          }
          seenBarcodes.add(prod.barcode);
        }
      }

      const ok = await showConfirm(
        `Restore ${importedProducts.length} products and ${importedInvoices.length} invoices? This will replace current shop data.`,
        "Import Backup",
        "Restore Data"
      );
      if (!ok) return;

      products = importedProducts;
      invoices = importedInvoices;
      cart = [];
      saveProducts();
      saveInvoices();
      resetProductForm();
      renderCart();
      renderStockTable();
      renderInvoicesTable();
      showToast("Backup restored successfully.", "success");
    } catch {
      showToast("Could not read JSON backup file.", "error");
    }
  }

  async function handleResetData() {
    const ok = await showConfirm(
      "This will permanently delete ALL products, invoices, and current cart items. Export a backup first if needed. Continue?",
      "Reset All Shop Data",
      "Reset Everything"
    );
    if (!ok) return;

    products = [];
    invoices = [];
    cart = [];
    saveProducts();
    saveInvoices();
    resetProductForm();
    renderCart();
    renderStockTable();
    renderInvoicesTable();
    showToast("All shop data has been reset.", "info");
  }

  // --- Event Listeners ---
  function bindEvents() {
    // Tab switching
    el.tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Billing Counter
    el.billType.addEventListener("change", renderCart);
    el.scanForm.addEventListener("submit", handleBarcodeScan);
    el.manualForm.addEventListener("submit", handleManualAdd);

    el.cartSelectAll.addEventListener("change", (e) => {
      const checked = e.target.checked;
      cart.forEach((item) => {
        item.selected = checked;
      });
      renderCart();
    });

    el.cartTbody.addEventListener("change", (e) => {
      const row = e.target.closest("tr[data-uid]");
      if (!row) return;
      const uid = row.dataset.uid;
      const item = cart.find((c) => c.uid === uid);
      if (!item) return;

      if (e.target.classList.contains("cart-row-check")) {
        item.selected = e.target.checked;
        renderCart();
      } else if (e.target.classList.contains("qty-input-inline")) {
        updateCartItemQty(uid, e.target.value);
      }
    });

    el.cartTbody.addEventListener("click", (e) => {
      const row = e.target.closest("tr[data-uid]");
      if (!row) return;
      const uid = row.dataset.uid;
      const item = cart.find((c) => c.uid === uid);
      if (!item) return;

      if (e.target.classList.contains("qty-inc")) {
        updateCartItemQty(uid, item.qty + 1);
      } else if (e.target.classList.contains("qty-dec")) {
        if (item.qty <= 1) {
          showToast("Minimum quantity is 1. Click Remove to delete the item.", "warning");
          return;
        }
        updateCartItemQty(uid, item.qty - 1);
      } else if (e.target.classList.contains("btn-remove-row")) {
        cart = cart.filter((c) => c.uid !== uid);
        renderCart();
        el.scanBarcode.focus();
      }
    });

    el.btnRemoveSelected.addEventListener("click", handleRemoveSelected);
    el.btnClearBill.addEventListener("click", handleClearBill);
    el.btnSaveBill.addEventListener("click", handleSaveBill);

    // Stock Management
    el.productForm.addEventListener("submit", handleSaveProduct);
    el.btnCancelEdit.addEventListener("click", resetProductForm);
    el.stockInForm.addEventListener("submit", handleQuickStockIn);
    el.stockSearch.addEventListener("input", renderStockTable);

    el.stockTbody.addEventListener("click", (e) => {
      const row = e.target.closest("tr[data-id]");
      if (!row) return;
      const productId = row.dataset.id;

      if (e.target.classList.contains("btn-edit-product")) {
        startEditProduct(productId);
      } else if (e.target.classList.contains("btn-delete-product")) {
        deleteProduct(productId);
      }
    });

    el.btnExportBackup.addEventListener("click", handleExportBackup);
    el.inputImportBackup.addEventListener("change", handleImportBackup);
    el.btnResetData.addEventListener("click", handleResetData);

    // Past Invoices
    el.invoiceSearch.addEventListener("input", renderInvoicesTable);
    el.invoicesTbody.addEventListener("click", (e) => {
      if (!e.target.classList.contains("btn-view-invoice")) return;
      const row = e.target.closest("tr[data-inv]");
      if (!row) return;
      const inv = invoices.find((i) => i.invoice_no === row.dataset.inv);
      if (inv) openInvoiceModal(inv);
    });

    // Confirm Modal
    el.confirmCancel.addEventListener("click", () => closeConfirm(false));
    el.confirmOk.addEventListener("click", () => closeConfirm(true));
    el.confirmModal.addEventListener("click", (e) => {
      if (e.target === el.confirmModal) closeConfirm(false);
    });

    // Invoice Modal
    el.btnPrintInvoice.addEventListener("click", () => window.print());
    el.btnCloseInvoice.addEventListener("click", closeInvoiceModal);
    el.invoiceModal.addEventListener("click", (e) => {
      if (e.target === el.invoiceModal) closeInvoiceModal();
    });

    // Global Escape Key
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!el.confirmModal.hidden) {
        closeConfirm(false);
      } else if (!el.invoiceModal.hidden) {
        closeInvoiceModal();
      }
    });
  }

  // --- Initialization ---
  function init() {
    loadStorage();
    bindEvents();
    renderCart();
    renderStockTable();
    renderInvoicesTable();
    el.scanBarcode.focus();
  }

  init();
})();
