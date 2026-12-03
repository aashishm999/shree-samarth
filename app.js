(function () {
  "use strict";

  const STORAGE_KEYS = {
    PRODUCTS: "ss_products",
    INVOICES: "ss_invoices",
  };

  // --- Application State ---
  let products = [];
  let invoices = [];
  let cart = []; // { uid, product_id, barcode, name, hsn, qty, rate, gst }
  let activeTab = "new-bill";
  let selectedAutocompleteId = null;
  let dropdownHighlightIndex = -1;
  let confirmResolver = null;

  // Camera Scanner State
  let cameraStream = null;
  let cameraScanTimer = null;
  let barcodeDetectorInstance = null;

  // --- DOM References ---
  const el = {
    topBar: document.querySelector(".top-bar"),
    workspace: document.querySelector(".workspace"),
    tabBtns: document.querySelectorAll(".tab-btn"),
    screens: {
      "new-bill": document.getElementById("screen-new-bill"),
      products: document.getElementById("screen-products"),
      "saved-bills": document.getElementById("screen-saved-bills"),
    },

    // Screen 1: New Bill
    billCustomer: document.getElementById("bill-customer"),
    billPhone: document.getElementById("bill-phone"),
    billAddress: document.getElementById("bill-address"),
    billType: document.getElementById("bill-type"),

    scanAddForm: document.getElementById("scan-add-form"),
    scanSearch: document.getElementById("scan-search"),
    btnCameraScan: document.getElementById("btn-camera-scan"),
    productDropdown: document.getElementById("product-dropdown"),
    scanQty: document.getElementById("scan-qty"),

    manualAddForm: document.getElementById("manual-add-form"),
    manualDesc: document.getElementById("manual-desc"),
    manualRate: document.getElementById("manual-rate"),
    manualGst: document.getElementById("manual-gst"),
    manualQty: document.getElementById("manual-qty"),

    billItemCount: document.getElementById("bill-item-count"),
    billTbody: document.getElementById("bill-tbody"),
    btnClearBill: document.getElementById("btn-clear-bill"),
    billSubtotal: document.getElementById("bill-subtotal"),
    billGst: document.getElementById("bill-gst"),
    billGrandTotal: document.getElementById("bill-grand-total"),
    btnPrintPreview: document.getElementById("btn-print-preview"),
    btnSavePrint: document.getElementById("btn-save-print"),

    // Screen 2: Products & Stock
    productFormHeading: document.getElementById("product-form-heading"),
    productForm: document.getElementById("product-form"),
    prodId: document.getElementById("prod-id"),
    prodBarcode: document.getElementById("prod-barcode"),
    prodName: document.getElementById("prod-name"),
    prodHsn: document.getElementById("prod-hsn"),
    prodRate: document.getElementById("prod-rate"),
    prodGst: document.getElementById("prod-gst"),
    prodStock: document.getElementById("prod-stock"),
    btnSaveProduct: document.getElementById("btn-save-product"),
    btnCancelProdEdit: document.getElementById("btn-cancel-prod-edit"),

    btnExportBackup: document.getElementById("btn-export-backup"),
    inputImportBackup: document.getElementById("input-import-backup"),

    quickStockForm: document.getElementById("quick-stock-form"),
    stockInSelect: document.getElementById("stock-in-select"),
    stockInBarcode: document.getElementById("stock-in-barcode"),
    stockInQty: document.getElementById("stock-in-qty"),

    productCountPill: document.getElementById("product-count-pill"),
    productSearch: document.getElementById("product-search"),
    productsTbody: document.getElementById("products-tbody"),

    // Screen 3: Saved Bills
    savedBillsCount: document.getElementById("saved-bills-count"),
    billsSearch: document.getElementById("bills-search"),
    billsTbody: document.getElementById("bills-tbody"),

    // Print View
    printView: document.getElementById("print-view"),
    printViewStatus: document.getElementById("print-view-status"),
    btnPrintBack: document.getElementById("btn-print-back"),
    btnPrintNow: document.getElementById("btn-print-now"),
    invoiceSheet: document.getElementById("invoice-sheet"),

    // Camera Modal
    cameraModal: document.getElementById("camera-modal"),
    cameraVideo: document.getElementById("camera-video"),
    cameraStatus: document.getElementById("camera-status"),
    btnCameraClose: document.getElementById("btn-camera-close"),

    // Confirm Dialog & Toast
    confirmDialog: document.getElementById("confirm-dialog"),
    dialogTitle: document.getElementById("dialog-title"),
    dialogMessage: document.getElementById("dialog-message"),
    dialogCancel: document.getElementById("dialog-cancel"),
    dialogOk: document.getElementById("dialog-ok"),
    toastStack: document.getElementById("toast-stack"),
  };

  // --- Numeric & Formatting Helpers ---
  function round2(num) {
    return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
  }

  const inrFormat = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  function formatINR(val) {
    return "\u20B9" + inrFormat.format(round2(val || 0));
  }

  function formatQtyOrRate(val) {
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
   * Strict numeric validation: rejects empty strings, NaN, Infinity, and out-of-range values.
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

  function formatTimestamp(dateObj) {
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

  function generateInvoiceNo(dateObj) {
    const base =
      `SS-${dateObj.getFullYear()}${pad2(dateObj.getMonth() + 1)}${pad2(dateObj.getDate())}` +
      `-${pad2(dateObj.getHours())}${pad2(dateObj.getMinutes())}${pad2(dateObj.getSeconds())}`;
    if (!invoices.some((inv) => inv.invoice_no === base)) {
      return base;
    }
    let idx = 1;
    while (invoices.some((inv) => inv.invoice_no === `${base}-${idx}`)) {
      idx += 1;
    }
    return `${base}-${idx}`;
  }

  /**
   * Converts a non-negative rupee amount into Indian English words.
   */
  function amountToWords(amount) {
    const clean = round2(Math.max(0, Number(amount) || 0));
    const whole = Math.floor(clean);
    const paise = Math.round((clean - whole) * 100);

    const ones = [
      "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
      "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
      "Seventeen", "Eighteen", "Nineteen",
    ];
    const tens = [
      "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
    ];

    function twoDigits(n) {
      if (n === 0) return "";
      if (n < 20) return ones[n];
      return tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "");
    }

    function threeDigits(n) {
      if (n === 0) return "";
      const h = Math.floor(n / 100);
      const rem = n % 100;
      const parts = [];
      if (h > 0) parts.push(`${ones[h]} Hundred`);
      if (rem > 0) parts.push(twoDigits(rem));
      return parts.join(" ");
    }

    function integerToIndianWords(num) {
      if (num === 0) return "Zero";
      const crore = Math.floor(num / 10000000);
      const lakh = Math.floor((num % 10000000) / 100000);
      const thousand = Math.floor((num % 100000) / 1000);
      const rest = num % 1000;

      const segments = [];
      if (crore > 0) segments.push(`${integerToIndianWords(crore)} Crore`);
      if (lakh > 0) segments.push(`${twoDigits(lakh)} Lakh`);
      if (thousand > 0) segments.push(`${twoDigits(thousand)} Thousand`);
      if (rest > 0) segments.push(threeDigits(rest));
      return segments.join(" ");
    }

    let result = `Rupees ${integerToIndianWords(whole)}`;
    if (paise > 0) {
      result += ` and ${twoDigits(paise)} Paise`;
    }
    return `${result} Only`;
  }

  // --- Notifications & Dialog ---
  function showToast(message, type = "info") {
    const node = document.createElement("div");
    node.className = `toast toast-${type}`;
    node.textContent = message;
    el.toastStack.appendChild(node);

    setTimeout(() => {
      node.remove();
    }, 3200);
  }

  function showConfirm(message, title = "Confirm") {
    return new Promise((resolve) => {
      confirmResolver = resolve;
      el.dialogTitle.textContent = title;
      el.dialogMessage.textContent = message;
      el.confirmDialog.hidden = false;
      el.dialogOk.focus();
    });
  }

  function resolveConfirm(choice) {
    el.confirmDialog.hidden = true;
    if (confirmResolver) {
      const fn = confirmResolver;
      confirmResolver = null;
      fn(choice);
    }
  }

  // --- LocalStorage Persistence ---
  function sanitizeProduct(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = String(raw.name || "").trim();
    const rate = parseStrictNumber(raw.rate, { min: 0, allowZero: true });
    const gstRaw = raw.gst === undefined || raw.gst === null || String(raw.gst).trim() === "" ? 18 : raw.gst;
    const gst = parseStrictNumber(gstRaw, { min: 0, max: 100, allowZero: true });
    const stock = parseStrictNumber(raw.stock, { min: 0, allowZero: true });

    if (!name || rate === null || gst === null || stock === null) return null;
    return {
      id: raw.id ? String(raw.id) : generateId("prod"),
      barcode: String(raw.barcode || "").trim(),
      name,
      hsn: String(raw.hsn || "").trim(),
      rate: round2(rate),
      gst: round2(gst),
      stock: round2(stock),
    };
  }

  function sanitizeInvoice(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (!raw.invoice_no || !Array.isArray(raw.items)) return null;
    return {
      invoice_no: String(raw.invoice_no),
      date: String(raw.date || ""),
      customer: String(raw.customer || "Walk-in Customer"),
      phone: String(raw.phone || ""),
      address: String(raw.address || ""),
      gst_enabled: Boolean(raw.gst_enabled),
      subtotal: round2(Number(raw.subtotal) || 0),
      gst_amount: round2(Number(raw.gst_amount) || 0),
      grand_total: round2(Number(raw.grand_total) || 0),
      items: raw.items.map((item) => ({
        product_id: item.product_id ?? null,
        name: String(item.name || "Item"),
        hsn: String(item.hsn || ""),
        qty: round2(Number(item.qty) || 0),
        rate: round2(Number(item.rate) || 0),
        gst: round2(Number(item.gst) || 0),
        amount: round2(Number(item.amount) || 0),
      })),
    };
  }

  function loadData() {
    try {
      const rawProducts = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
      const parsed = rawProducts ? JSON.parse(rawProducts) : [];
      products = Array.isArray(parsed) ? parsed.map(sanitizeProduct).filter(Boolean) : [];
    } catch {
      products = [];
    }

    try {
      const rawInvoices = localStorage.getItem(STORAGE_KEYS.INVOICES);
      const parsed = rawInvoices ? JSON.parse(rawInvoices) : [];
      invoices = Array.isArray(parsed) ? parsed.map(sanitizeInvoice).filter(Boolean) : [];
    } catch {
      invoices = [];
    }
  }

  function persistProducts() {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
  }

  function persistInvoices() {
    localStorage.setItem(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
  }

  // --- Navigation ---
  function switchTab(tabKey) {
    activeTab = tabKey;
    el.tabBtns.forEach((btn) => {
      const active = btn.dataset.tab === tabKey;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    Object.entries(el.screens).forEach(([key, screen]) => {
      const show = key === tabKey;
      screen.hidden = !show;
      screen.classList.toggle("active", show);
    });

    if (tabKey === "new-bill") {
      renderBillTable();
      if (window.innerWidth > 768) {
        setTimeout(() => el.scanSearch.focus(), 10);
      }
    } else if (tabKey === "products") {
      renderProductsTable();
      renderStockInSelect();
    } else if (tabKey === "saved-bills") {
      renderSavedBillsTable();
    }
  }

  // --- Screen 1: New Bill Logic ---
  function isGstEnabled() {
    return el.billType.value === "with_gst";
  }

  function computeLine(item, gstEnabled) {
    const base = round2(item.qty * item.rate);
    const tax = gstEnabled ? round2(base * (item.gst / 100)) : 0;
    const amount = round2(base + tax);
    return { base, tax, amount };
  }

  function computeBillTotals() {
    const gstEnabled = isGstEnabled();
    let subtotal = 0;
    let gstAmount = 0;

    for (const item of cart) {
      const line = computeLine(item, gstEnabled);
      subtotal = round2(subtotal + line.base);
      gstAmount = round2(gstAmount + line.tax);
    }

    return {
      gstEnabled,
      subtotal,
      gstAmount,
      grandTotal: round2(subtotal + gstAmount),
    };
  }

  function renderBillTable() {
    const { gstEnabled, subtotal, gstAmount, grandTotal } = computeBillTotals();

    el.billSubtotal.textContent = formatINR(subtotal);
    el.billGst.textContent = formatINR(gstAmount);
    el.billGrandTotal.textContent = formatINR(grandTotal);
    el.billItemCount.textContent = `${cart.length} ${cart.length === 1 ? "item" : "items"}`;
    el.btnClearBill.disabled = cart.length === 0;

    if (cart.length === 0) {
      el.billTbody.innerHTML = `
        <tr class="empty-state">
          <td colspan="7">No items added yet. Scan a barcode, search a product, or add a custom item.</td>
        </tr>
      `;
      return;
    }

    el.billTbody.innerHTML = cart
      .map((item, idx) => {
        const line = computeLine(item, gstEnabled);
        const prod = item.product_id ? products.find((p) => p.id === item.product_id) : null;
        const subParts = [];
        if (item.hsn) subParts.push(`HSN: ${escapeHtml(item.hsn)}`);
        if (item.product_id) {
          subParts.push(prod ? `Avail: ${formatQtyOrRate(prod.stock)}` : "Removed from stock");
        } else {
          subParts.push("Custom");
        }

        return `
          <tr data-uid="${escapeHtml(item.uid)}">
            <td class="col-sr tabular cell-sr" data-label="#">${idx + 1}</td>
            <td class="cell-title" data-label="Item">
              <strong>${escapeHtml(item.name)}</strong>
              <span class="item-sub">${subParts.join(" \u2022 ")}</span>
            </td>
            <td class="col-qty cell-qty" data-label="Qty">
              <div class="qty-control">
                <button type="button" class="qty-btn qty-dec" aria-label="Decrease quantity">&minus;</button>
                <input type="number" inputmode="numeric" class="qty-inline tabular" value="${formatQtyOrRate(item.qty)}" min="1" step="1" aria-label="Quantity">
                <button type="button" class="qty-btn qty-inc" aria-label="Increase quantity">+</button>
              </div>
            </td>
            <td class="num" data-label="Rate">${formatINR(item.rate)}</td>
            <td class="num" data-label="GST">${gstEnabled ? `${formatQtyOrRate(item.gst)}%` : "0%"}</td>
            <td class="num cell-total" data-label="Total"><strong>${formatINR(line.amount)}</strong></td>
            <td class="col-del cell-del" data-label="Remove">
              <button type="button" class="remove-x-btn" title="Remove item" aria-label="Remove ${escapeHtml(item.name)}">&times;</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function addProductToBill(product, qtyToAdd) {
    const existing = cart.find((c) => c.product_id === product.id);
    const currentQty = existing ? existing.qty : 0;
    const nextQty = round2(currentQty + qtyToAdd);

    if (nextQty > product.stock) {
      showToast(
        `Insufficient stock for "${product.name}". Available: ${formatQtyOrRate(product.stock)}, In Bill: ${formatQtyOrRate(currentQty)}.`,
        "error"
      );
      return false;
    }

    if (existing) {
      existing.qty = nextQty;
      existing.rate = product.rate;
      existing.gst = product.gst;
      existing.name = product.name;
      existing.hsn = product.hsn;
    } else {
      cart.push({
        uid: generateId("item"),
        product_id: product.id,
        barcode: product.barcode,
        name: product.name,
        hsn: product.hsn,
        qty: round2(qtyToAdd),
        rate: product.rate,
        gst: product.gst,
      });
    }

    renderBillTable();
    return true;
  }

  // Autocomplete Dropdown for Barcode / Product Search
  function getMatchingProducts(query) {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 15);
    return products
      .filter((p) => p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q))
      .slice(0, 15);
  }

  function renderAutocomplete() {
    const matches = getMatchingProducts(el.scanSearch.value);
    if (matches.length === 0) {
      el.productDropdown.hidden = true;
      el.productDropdown.innerHTML = "";
      dropdownHighlightIndex = -1;
      return;
    }

    if (dropdownHighlightIndex >= matches.length) {
      dropdownHighlightIndex = 0;
    }

    el.productDropdown.innerHTML = matches
      .map((p, idx) => {
        const activeCls = idx === dropdownHighlightIndex ? "is-active" : "";
        const sub = `${p.barcode ? `Barcode: ${escapeHtml(p.barcode)} \u2022 ` : "No Barcode \u2022 "}Stock: ${formatQtyOrRate(p.stock)}`;
        return `
          <button type="button" class="autocomplete-item ${activeCls}" data-prod-id="${escapeHtml(p.id)}" role="option">
            <span class="ac-main">
              <span class="ac-name">${escapeHtml(p.name)}</span>
              <span class="ac-sub">${sub}</span>
            </span>
            <span class="ac-right">${formatINR(p.rate)}</span>
          </button>
        `;
      })
      .join("");
    el.productDropdown.hidden = false;
  }

  function closeAutocomplete() {
    el.productDropdown.hidden = true;
    dropdownHighlightIndex = -1;
  }

  function processBarcodeOrQuery(rawQuery) {
    const qty = parseStrictNumber(el.scanQty.value, { min: 0, allowZero: false });
    if (qty === null) {
      showToast("Quantity must be greater than 0.", "error");
      el.scanQty.focus();
      return;
    }

    // 1. Exact barcode match (USB scanner or camera scanner workflow)
    let target = products.find((p) => p.barcode && p.barcode === rawQuery);

    // 2. Selected autocomplete item
    if (!target && selectedAutocompleteId) {
      const picked = products.find((p) => p.id === selectedAutocompleteId);
      if (picked && picked.name.toLowerCase() === rawQuery.toLowerCase()) {
        target = picked;
      }
    }

    // 3. Highlighted dropdown item or exact name match
    if (!target && !el.productDropdown.hidden && dropdownHighlightIndex >= 0) {
      const matches = getMatchingProducts(rawQuery);
      if (matches[dropdownHighlightIndex]) {
        target = matches[dropdownHighlightIndex];
      }
    }
    if (!target) {
      target = products.find((p) => p.name.toLowerCase() === rawQuery.toLowerCase());
    }

    if (!target) {
      showToast(`No product found for "${rawQuery}".`, "error");
      el.scanSearch.select();
      return;
    }

    if (addProductToBill(target, qty)) {
      el.scanSearch.value = "";
      el.scanQty.value = "1";
      selectedAutocompleteId = null;
      closeAutocomplete();
      if (window.innerWidth > 768) {
        el.scanSearch.focus();
      }
      showToast(`Added ${formatQtyOrRate(qty)} \u00D7 ${target.name}`, "success");
    } else {
      el.scanSearch.select();
    }
  }

  function handleScanAddSubmit(e) {
    e.preventDefault();
    const rawQuery = el.scanSearch.value.trim();
    if (!rawQuery) {
      showToast("Scan a barcode or select a product.", "warning");
      el.scanSearch.focus();
      return;
    }
    processBarcodeOrQuery(rawQuery);
  }

  // --- Camera Barcode Scanner ---
  function stopCameraScanner() {
    if (cameraScanTimer) {
      clearTimeout(cameraScanTimer);
      cameraScanTimer = null;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
    }
    el.cameraVideo.srcObject = null;
  }

  function closeCameraModal() {
    stopCameraScanner();
    el.cameraModal.hidden = true;
  }

  async function openCameraScanner() {
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast(
        "Camera barcode scanning is not supported in this browser. Please search manually or use a USB scanner.",
        "warning"
      );
      return;
    }

    try {
      let formats = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "itf", "codabar", "qr_code"];
      if (typeof window.BarcodeDetector.getSupportedFormats === "function") {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const filtered = formats.filter((f) => supported.includes(f));
        if (filtered.length > 0) formats = filtered;
      }
      barcodeDetectorInstance = new window.BarcodeDetector({ formats });
    } catch {
      showToast("Could not initialize barcode scanner on this device.", "error");
      return;
    }

    el.cameraStatus.textContent = "Starting camera...";
    el.cameraModal.hidden = false;

    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      el.cameraVideo.srcObject = cameraStream;
      await el.cameraVideo.play();
      el.cameraStatus.textContent = "Point camera at product barcode...";
      runCameraDetectionLoop();
    } catch {
      closeCameraModal();
      showToast("Camera access denied or unavailable.", "error");
    }
  }

  async function runCameraDetectionLoop() {
    if (el.cameraModal.hidden || !cameraStream || !barcodeDetectorInstance) return;

    try {
      if (el.cameraVideo.readyState >= 2) {
        const codes = await barcodeDetectorInstance.detect(el.cameraVideo);
        if (codes && codes.length > 0 && codes[0].rawValue) {
          const scannedValue = codes[0].rawValue.trim();
          closeCameraModal();
          el.scanSearch.value = scannedValue;
          processBarcodeOrQuery(scannedValue);
          return;
        }
      }
    } catch {
      // Ignore transient frame decode errors and continue scanning
    }

    cameraScanTimer = setTimeout(runCameraDetectionLoop, 180);
  }

  function handleManualAddSubmit(e) {
    e.preventDefault();
    const name = el.manualDesc.value.trim();
    const rate = parseStrictNumber(el.manualRate.value, { min: 0, allowZero: true });
    const gst = parseStrictNumber(el.manualGst.value, { min: 0, max: 100, allowZero: true });
    const qty = parseStrictNumber(el.manualQty.value, { min: 0, allowZero: false });

    if (!name) {
      showToast("Please enter an Item Description.", "error");
      el.manualDesc.focus();
      return;
    }
    if (rate === null) {
      showToast("Rate must be a valid non-negative number.", "error");
      el.manualRate.focus();
      return;
    }
    if (gst === null) {
      showToast("GST % must be between 0 and 100.", "error");
      el.manualGst.focus();
      return;
    }
    if (qty === null) {
      showToast("Quantity must be greater than 0.", "error");
      el.manualQty.focus();
      return;
    }

    cart.push({
      uid: generateId("custom"),
      product_id: null,
      barcode: "",
      name,
      hsn: "",
      qty: round2(qty),
      rate: round2(rate),
      gst: round2(gst),
    });

    el.manualDesc.value = "";
    el.manualRate.value = "";
    el.manualGst.value = "18";
    el.manualQty.value = "1";
    renderBillTable();
    if (window.innerWidth > 768) {
      el.scanSearch.focus();
    }
    showToast(`Added "${name}"`, "success");
  }

  function updateBillItemQty(uid, rawQty) {
    const item = cart.find((c) => c.uid === uid);
    if (!item) return;

    const validQty = parseStrictNumber(rawQty, { min: 0, allowZero: false });
    if (validQty === null) {
      showToast("Quantity must be greater than 0.", "error");
      renderBillTable();
      return;
    }

    if (item.product_id) {
      const prod = products.find((p) => p.id === item.product_id);
      if (!prod) {
        showToast(`"${item.name}" is no longer in inventory. Remove it from the bill.`, "error");
        renderBillTable();
        return;
      }
      if (validQty > prod.stock) {
        showToast(`Only ${formatQtyOrRate(prod.stock)} available for "${prod.name}".`, "error");
        renderBillTable();
        return;
      }
    }

    item.qty = round2(validQty);
    renderBillTable();
  }

  async function handleClearBill() {
    if (cart.length === 0) return;
    const ok = await showConfirm("Clear all items from the current bill?", "Clear Bill");
    if (!ok) return;

    cart = [];
    renderBillTable();
    if (window.innerWidth > 768) {
      el.scanSearch.focus();
    }
  }

  function buildInvoiceObject({ isPreview }) {
    const now = new Date();
    const { gstEnabled, subtotal, gstAmount, grandTotal } = computeBillTotals();
    return {
      invoice_no: isPreview ? "PREVIEW" : generateInvoiceNo(now),
      date: formatTimestamp(now),
      customer: el.billCustomer.value.trim() || "Walk-in Customer",
      phone: el.billPhone.value.trim(),
      address: el.billAddress.value.trim(),
      gst_enabled: gstEnabled,
      subtotal,
      gst_amount: gstAmount,
      grand_total: grandTotal,
      items: cart.map((item) => {
        const line = computeLine(item, gstEnabled);
        return {
          product_id: item.product_id,
          name: item.name,
          hsn: item.hsn || "",
          qty: item.qty,
          rate: item.rate,
          gst: gstEnabled ? item.gst : 0,
          amount: line.amount,
        };
      }),
    };
  }

  function handlePrintPreview() {
    if (cart.length === 0) {
      showToast("Add items to preview the bill.", "warning");
      el.scanSearch.focus();
      return;
    }
    const previewInvoice = buildInvoiceObject({ isPreview: true });
    openPrintView(previewInvoice, { isPreview: true });
  }

  function handleSaveAndPrintBill() {
    if (cart.length === 0) {
      showToast("Add items before saving the bill.", "warning");
      el.scanSearch.focus();
      return;
    }

    // Aggregate quantities per product_id and validate against live stock
    const qtyMap = new Map();
    for (const item of cart) {
      if (item.qty <= 0 || !Number.isFinite(item.qty)) {
        showToast(`Invalid quantity for "${item.name}".`, "error");
        return;
      }
      if (item.product_id) {
        qtyMap.set(item.product_id, round2((qtyMap.get(item.product_id) || 0) + item.qty));
      }
    }

    for (const [prodId, neededQty] of qtyMap.entries()) {
      const prod = products.find((p) => p.id === prodId);
      if (!prod) {
        showToast("One of the billed products was deleted from inventory. Please review the bill.", "error");
        return;
      }
      if (neededQty > prod.stock) {
        showToast(
          `Insufficient stock for "${prod.name}" (Available: ${formatQtyOrRate(prod.stock)}, Needed: ${formatQtyOrRate(neededQty)}).`,
          "error"
        );
        return;
      }
    }

    // Deduct sold stock
    for (const [prodId, neededQty] of qtyMap.entries()) {
      const prod = products.find((p) => p.id === prodId);
      if (prod) {
        prod.stock = Math.max(0, round2(prod.stock - neededQty));
      }
    }
    persistProducts();

    const invoice = buildInvoiceObject({ isPreview: false });
    invoices.unshift(invoice);
    persistInvoices();

    // Reset bill form
    cart = [];
    el.billCustomer.value = "";
    el.billPhone.value = "";
    el.billAddress.value = "";
    el.billType.value = "without_gst";
    el.scanSearch.value = "";
    el.scanQty.value = "1";
    selectedAutocompleteId = null;
    renderBillTable();

    showToast(`Saved bill ${invoice.invoice_no}`, "success");
    openPrintView(invoice, { isPreview: false });
  }

  // --- Screen 2: Products & Stock ---
  function resetProductForm() {
    el.prodId.value = "";
    el.prodBarcode.value = "";
    el.prodName.value = "";
    el.prodHsn.value = "";
    el.prodRate.value = "";
    el.prodGst.value = "18";
    el.prodStock.value = "";
    el.productFormHeading.textContent = "Add / Edit Product";
    el.btnSaveProduct.textContent = "Save Product";
    el.btnCancelProdEdit.hidden = true;
  }

  function handleSaveProduct(e) {
    e.preventDefault();
    const editId = el.prodId.value.trim();
    const barcode = el.prodBarcode.value.trim();
    const name = el.prodName.value.trim();
    const hsn = el.prodHsn.value.trim();
    const rate = parseStrictNumber(el.prodRate.value, { min: 0, allowZero: true });
    const gst = parseStrictNumber(el.prodGst.value, { min: 0, max: 100, allowZero: true });
    const stock = parseStrictNumber(el.prodStock.value, { min: 0, allowZero: true });

    if (!name) {
      showToast("Product Name is required.", "error");
      el.prodName.focus();
      return;
    }
    if (rate === null) {
      showToast("Rate must be a valid non-negative number.", "error");
      el.prodRate.focus();
      return;
    }
    if (gst === null) {
      showToast("GST % must be between 0 and 100.", "error");
      el.prodGst.focus();
      return;
    }
    if (stock === null) {
      showToast("Stock Qty must be a valid non-negative number.", "error");
      el.prodStock.focus();
      return;
    }

    if (editId) {
      const target = products.find((p) => p.id === editId);
      if (!target) {
        resetProductForm();
        showToast("Product not found.", "error");
        return;
      }
      if (barcode) {
        const duplicate = products.find((p) => p.barcode === barcode && p.id !== editId);
        if (duplicate) {
          showToast(`Barcode "${barcode}" already belongs to "${duplicate.name}".`, "error");
          el.prodBarcode.focus();
          return;
        }
      }

      target.barcode = barcode;
      target.name = name;
      target.hsn = hsn;
      target.rate = round2(rate);
      target.gst = round2(gst);
      target.stock = round2(stock);

      persistProducts();
      resetProductForm();
      renderProductsTable();
      renderStockInSelect();
      showToast(`Updated "${target.name}".`, "success");
      return;
    }

    // Adding: if non-empty barcode exists, update that product
    if (barcode) {
      const existing = products.find((p) => p.barcode === barcode);
      if (existing) {
        existing.name = name;
        existing.hsn = hsn;
        existing.rate = round2(rate);
        existing.gst = round2(gst);
        existing.stock = round2(stock);

        persistProducts();
        resetProductForm();
        renderProductsTable();
        renderStockInSelect();
        showToast(`Updated existing product "${name}".`, "success");
        return;
      }
    }

    const newProd = {
      id: generateId("prod"),
      barcode,
      name,
      hsn,
      rate: round2(rate),
      gst: round2(gst),
      stock: round2(stock),
    };
    products.unshift(newProd);
    persistProducts();
    resetProductForm();
    renderProductsTable();
    renderStockInSelect();
    showToast(`Added "${newProd.name}".`, "success");
  }

  function startEditProduct(productId) {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;

    el.prodId.value = prod.id;
    el.prodBarcode.value = prod.barcode;
    el.prodName.value = prod.name;
    el.prodHsn.value = prod.hsn;
    el.prodRate.value = formatQtyOrRate(prod.rate);
    el.prodGst.value = formatQtyOrRate(prod.gst);
    el.prodStock.value = formatQtyOrRate(prod.stock);

    el.productFormHeading.textContent = `Edit Product: ${prod.name}`;
    el.btnSaveProduct.textContent = "Update Product";
    el.btnCancelProdEdit.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    el.prodName.focus();
  }

  async function deleteProduct(productId) {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;

    const ok = await showConfirm(`Delete "${prod.name}" from inventory?`, "Delete Product");
    if (!ok) return;

    products = products.filter((p) => p.id !== productId);
    persistProducts();
    if (el.prodId.value === productId) resetProductForm();
    renderProductsTable();
    renderStockInSelect();
    showToast(`Deleted "${prod.name}".`, "info");
  }

  function renderStockInSelect() {
    const current = el.stockInSelect.value;
    const options = ['<option value="">-- Select Product --</option>'];
    const sorted = [...products].sort((a, b) => a.name.localeCompare(b.name));
    for (const p of sorted) {
      options.push(
        `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (Stock: ${formatQtyOrRate(p.stock)})</option>`
      );
    }
    el.stockInSelect.innerHTML = options.join("");
    if (products.some((p) => p.id === current)) {
      el.stockInSelect.value = current;
    }
  }

  function handleQuickStockIn(e) {
    e.preventDefault();
    const barcode = el.stockInBarcode.value.trim();
    const selectedId = el.stockInSelect.value;
    const qtyToAdd = parseStrictNumber(el.stockInQty.value, { min: 0, allowZero: false });

    if (qtyToAdd === null) {
      showToast("Qty to Add must be greater than 0.", "error");
      el.stockInQty.focus();
      return;
    }

    let target = null;
    if (barcode) {
      target = products.find((p) => p.barcode === barcode);
      if (!target) {
        showToast(`No product found for barcode "${barcode}".`, "error");
        el.stockInBarcode.select();
        return;
      }
    } else if (selectedId) {
      target = products.find((p) => p.id === selectedId);
    }

    if (!target) {
      showToast("Select a product or scan a barcode.", "warning");
      return;
    }

    target.stock = round2(target.stock + qtyToAdd);
    persistProducts();
    renderProductsTable();
    renderStockInSelect();

    el.stockInBarcode.value = "";
    el.stockInSelect.value = "";
    el.stockInQty.value = "1";
    showToast(`Added ${formatQtyOrRate(qtyToAdd)} to "${target.name}" (Stock: ${formatQtyOrRate(target.stock)}).`, "success");
  }

  function renderProductsTable() {
    const q = el.productSearch.value.trim().toLowerCase();
    const filtered = products.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.hsn.toLowerCase().includes(q)
      );
    });

    el.productCountPill.textContent = `${products.length} ${products.length === 1 ? "product" : "products"}`;

    if (filtered.length === 0) {
      el.productsTbody.innerHTML = `
        <tr class="empty-state">
          <td colspan="7">${
            products.length === 0
              ? "No products added yet. Use the form above to add your first item."
              : "No matching products found."
          }</td>
        </tr>
      `;
      return;
    }

    el.productsTbody.innerHTML = filtered
      .map((p) => {
        const isLow = p.stock <= 2;
        const badgeCls = isLow ? "stock-badge stock-low tabular" : "stock-badge stock-ok tabular";
        return `
          <tr data-id="${escapeHtml(p.id)}">
            <td data-label="Barcode">${p.barcode ? `<span class="code-chip">${escapeHtml(p.barcode)}</span>` : "-"}</td>
            <td class="cell-title" data-label="Product Name"><strong>${escapeHtml(p.name)}</strong></td>
            <td data-label="HSN">${p.hsn ? escapeHtml(p.hsn) : "-"}</td>
            <td class="num" data-label="Rate">${formatINR(p.rate)}</td>
            <td class="num" data-label="GST">${formatQtyOrRate(p.gst)}%</td>
            <td class="num" data-label="Stock"><span class="${badgeCls}">${formatQtyOrRate(p.stock)}</span></td>
            <td class="col-actions cell-actions" data-label="Actions">
              <div class="inline-actions">
                <button type="button" class="btn btn-outline btn-sm btn-edit-prod">Edit</button>
                <button type="button" class="btn btn-danger-text btn-sm btn-del-prod">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Screen 3: Saved Bills ---
  function renderSavedBillsTable() {
    const q = el.billsSearch.value.trim().toLowerCase();
    const filtered = invoices.filter((inv) => {
      if (!q) return true;
      return (
        inv.invoice_no.toLowerCase().includes(q) ||
        inv.customer.toLowerCase().includes(q) ||
        inv.phone.toLowerCase().includes(q)
      );
    });

    el.savedBillsCount.textContent = `${invoices.length} ${invoices.length === 1 ? "bill" : "bills"}`;

    if (filtered.length === 0) {
      el.billsTbody.innerHTML = `
        <tr class="empty-state">
          <td colspan="7">${invoices.length === 0 ? "No saved bills yet." : "No matching bills found."}</td>
        </tr>
      `;
      return;
    }

    el.billsTbody.innerHTML = filtered
      .map((inv) => {
        const typeText = inv.gst_enabled ? "With GST" : "Without GST";
        return `
          <tr data-inv="${escapeHtml(inv.invoice_no)}">
            <td class="cell-title" data-label="Invoice No."><span class="code-chip">${escapeHtml(inv.invoice_no)}</span></td>
            <td class="tabular" data-label="Date">${escapeHtml(inv.date)}</td>
            <td data-label="Customer"><strong>${escapeHtml(inv.customer)}</strong></td>
            <td class="tabular" data-label="Mobile">${inv.phone ? escapeHtml(inv.phone) : "-"}</td>
            <td data-label="Type">${typeText}</td>
            <td class="num cell-total" data-label="Grand Total"><strong>${formatINR(inv.grand_total)}</strong></td>
            <td class="col-actions cell-actions" data-label="Action">
              <button type="button" class="btn btn-outline btn-sm btn-view-bill">View / Print Bill</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Dedicated Print Invoice View ---
  function openPrintView(invoice, { isPreview = false } = {}) {
    const docTitle = invoice.gst_enabled ? "TAX INVOICE" : "ESTIMATE / BILL OF SUPPLY";
    const billMode = invoice.gst_enabled ? "With GST" : "Without GST";

    // Split GST 50/50 into CGST & SGST while preserving exact grand total
    const cgst = invoice.gst_enabled ? round2(invoice.gst_amount / 2) : 0;
    const sgst = invoice.gst_enabled ? round2(invoice.gst_amount - cgst) : 0;

    const itemRows = invoice.items
      .map((item, idx) => {
        const gstCell = invoice.gst_enabled ? `<td class="num">${formatQtyOrRate(item.gst)}%</td>` : "";
        return `
          <tr>
            <td class="center tabular">${idx + 1}</td>
            <td>${escapeHtml(item.name)}</td>
            <td class="center">${item.hsn ? escapeHtml(item.hsn) : "-"}</td>
            <td class="num">${formatQtyOrRate(item.qty)}</td>
            <td class="num">${formatINR(item.rate)}</td>
            ${gstCell}
            <td class="num"><strong>${formatINR(item.amount)}</strong></td>
          </tr>
        `;
      })
      .join("");

    const gstHeader = invoice.gst_enabled ? `<th class="num">GST %</th>` : "";
    const gstSummaryRows = invoice.gst_enabled
      ? `
        <tr>
          <td>CGST</td>
          <td>${formatINR(cgst)}</td>
        </tr>
        <tr>
          <td>SGST</td>
          <td>${formatINR(sgst)}</td>
        </tr>
      `
      : "";

    el.invoiceSheet.innerHTML = `
      <div class="inv-doc-header">
        <h1 class="inv-shop-title">SHRI SAMARTHA CCTV</h1>
        <p class="inv-shop-sub">Sales &amp; Service</p>
        <p class="inv-shop-addr">Sarafa Line, Tiosa, Dist. Amravati | Phone: 8421864129</p>
        <div class="inv-doc-type">${docTitle}</div>
      </div>

      <div class="inv-info-box">
        <div class="inv-info-col">
          <div class="inv-info-heading">Billed To</div>
          <div class="inv-info-line"><strong>${escapeHtml(invoice.customer)}</strong></div>
          <div class="inv-info-line">Mobile: ${invoice.phone ? escapeHtml(invoice.phone) : "-"}</div>
          ${invoice.address ? `<div class="inv-info-line">Address: ${escapeHtml(invoice.address)}</div>` : ""}
        </div>
        <div class="inv-info-col">
          <div class="inv-info-pair">
            <span><strong>Invoice No:</strong></span>
            <span class="tabular">${escapeHtml(invoice.invoice_no)}</span>
          </div>
          <div class="inv-info-pair">
            <span><strong>Date &amp; Time:</strong></span>
            <span class="tabular">${escapeHtml(invoice.date)}</span>
          </div>
          <div class="inv-info-pair">
            <span><strong>Bill Mode:</strong></span>
            <span>${billMode}</span>
          </div>
        </div>
      </div>

      <table class="inv-items-table">
        <thead>
          <tr>
            <th class="center" style="width:40px;">Sr.</th>
            <th>Description of Goods / Service</th>
            <th class="center" style="width:76px;">HSN</th>
            <th class="num" style="width:66px;">Qty</th>
            <th class="num" style="width:96px;">Rate (&#8377;)</th>
            ${gstHeader}
            <th class="num" style="width:110px;">Amount (&#8377;)</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
        </tbody>
      </table>

      <div class="inv-bottom-grid">
        <div class="inv-words-terms">
          <div>
            <div class="inv-words-label">Total Amount in Words</div>
            <div class="inv-words-val">${escapeHtml(amountToWords(invoice.grand_total))}</div>
          </div>
          <div class="inv-terms">
            <strong>Terms &amp; Conditions:</strong>
            <ol>
              <li>Goods once sold will not be taken back.</li>
              <li>Manufacturer warranty applicable as per brand terms.</li>
            </ol>
          </div>
        </div>

        <div>
          <table class="inv-summary-table">
            <tbody>
              <tr>
                <td>Subtotal</td>
                <td>${formatINR(invoice.subtotal)}</td>
              </tr>
              ${gstSummaryRows}
              <tr class="inv-grand-row">
                <td>Grand Total</td>
                <td>${formatINR(invoice.grand_total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="inv-signatures">
        <div class="sig-box">Customer Signature</div>
        <div class="sig-box">For SHRI SAMARTHA CCTV<br><small>Authorized Signatory</small></div>
      </div>
    `;

    el.printViewStatus.textContent = isPreview
      ? "Print Preview (Not Saved)"
      : `Invoice ${invoice.invoice_no}`;

    el.topBar.hidden = true;
    el.workspace.hidden = true;
    el.printView.hidden = false;
    window.scrollTo(0, 0);
    el.btnPrintNow.focus();
  }

  function closePrintView() {
    el.printView.hidden = true;
    el.topBar.hidden = false;
    el.workspace.hidden = false;
    if (activeTab === "new-bill") {
      if (window.innerWidth > 768) {
        el.scanSearch.focus();
      }
    } else if (activeTab === "saved-bills") {
      renderSavedBillsTable();
    }
  }

  // --- Backup Export / Import ---
  function handleExportBackup() {
    const now = new Date();
    const stamp =
      `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}` +
      `-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;

    const backup = {
      app: "SHRI SAMARTHA CCTV",
      exported_at: now.toISOString(),
      ss_products: products,
      ss_invoices: invoices,
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shri-samartha-cctv-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Backup exported.", "success");
  }

  async function handleImportBackup(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawProducts = Array.isArray(parsed.ss_products)
        ? parsed.ss_products
        : Array.isArray(parsed.products)
        ? parsed.products
        : null;
      const rawInvoices = Array.isArray(parsed.ss_invoices)
        ? parsed.ss_invoices
        : Array.isArray(parsed.invoices)
        ? parsed.invoices
        : null;

      if (!rawProducts || !rawInvoices) {
        showToast("Invalid backup JSON file.", "error");
        return;
      }

      const nextProducts = rawProducts.map(sanitizeProduct).filter(Boolean);
      const nextInvoices = rawInvoices.map(sanitizeInvoice).filter(Boolean);

      const seenBarcodes = new Set();
      for (const p of nextProducts) {
        if (p.barcode) {
          if (seenBarcodes.has(p.barcode)) {
            showToast(`Duplicate barcode "${p.barcode}" in backup. Import cancelled.`, "error");
            return;
          }
          seenBarcodes.add(p.barcode);
        }
      }

      const ok = await showConfirm(
        `Restore ${nextProducts.length} products and ${nextInvoices.length} invoices? Current data will be replaced.`,
        "Import Backup"
      );
      if (!ok) return;

      products = nextProducts;
      invoices = nextInvoices;
      cart = [];
      persistProducts();
      persistInvoices();
      resetProductForm();
      renderBillTable();
      renderProductsTable();
      renderStockInSelect();
      renderSavedBillsTable();
      showToast("Backup restored successfully.", "success");
    } catch {
      showToast("Failed to parse JSON backup file.", "error");
    }
  }

  // --- Event Binding ---
  function bindEvents() {
    el.tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Bill Type toggle immediately recalculates
    el.billType.addEventListener("change", renderBillTable);

    // Autocomplete & Barcode Input
    el.scanSearch.addEventListener("focus", () => {
      if (products.length > 0) renderAutocomplete();
    });

    el.scanSearch.addEventListener("input", () => {
      selectedAutocompleteId = null;
      dropdownHighlightIndex = -1;
      if (products.length > 0) renderAutocomplete();
    });

    el.scanSearch.addEventListener("keydown", (e) => {
      if (el.productDropdown.hidden) return;
      const matches = getMatchingProducts(el.scanSearch.value);
      if (matches.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        dropdownHighlightIndex = (dropdownHighlightIndex + 1) % matches.length;
        renderAutocomplete();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        dropdownHighlightIndex = dropdownHighlightIndex <= 0 ? matches.length - 1 : dropdownHighlightIndex - 1;
        renderAutocomplete();
      } else if (e.key === "Escape") {
        closeAutocomplete();
      }
    });

    el.productDropdown.addEventListener("mousedown", (e) => {
      const btn = e.target.closest(".autocomplete-item");
      if (!btn) return;
      e.preventDefault();
      const prod = products.find((p) => p.id === btn.dataset.prodId);
      if (!prod) return;

      selectedAutocompleteId = prod.id;
      el.scanSearch.value = prod.barcode || prod.name;
      closeAutocomplete();

      const qty = parseStrictNumber(el.scanQty.value, { min: 0, allowZero: false });
      if (qty !== null && addProductToBill(prod, qty)) {
        el.scanSearch.value = "";
        el.scanQty.value = "1";
        selectedAutocompleteId = null;
        showToast(`Added ${formatQtyOrRate(qty)} \u00D7 ${prod.name}`, "success");
      }
      if (window.innerWidth > 768) {
        el.scanSearch.focus();
      }
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".autocomplete-wrap")) {
        closeAutocomplete();
      }
    });

    el.scanAddForm.addEventListener("submit", handleScanAddSubmit);
    el.btnCameraScan.addEventListener("click", openCameraScanner);
    el.btnCameraClose.addEventListener("click", closeCameraModal);
    el.cameraModal.addEventListener("click", (e) => {
      if (e.target === el.cameraModal) closeCameraModal();
    });

    el.manualAddForm.addEventListener("submit", handleManualAddSubmit);

    // Bill Table Inline Controls
    el.billTbody.addEventListener("change", (e) => {
      if (!e.target.classList.contains("qty-inline")) return;
      const row = e.target.closest("tr[data-uid]");
      if (row) updateBillItemQty(row.dataset.uid, e.target.value);
    });

    el.billTbody.addEventListener("click", (e) => {
      const row = e.target.closest("tr[data-uid]");
      if (!row) return;
      const uid = row.dataset.uid;
      const item = cart.find((c) => c.uid === uid);
      if (!item) return;

      if (e.target.classList.contains("qty-inc")) {
        updateBillItemQty(uid, item.qty + 1);
      } else if (e.target.classList.contains("qty-dec")) {
        if (item.qty <= 1) {
          showToast("Minimum quantity is 1. Tap \u00D7 to remove.", "warning");
          return;
        }
        updateBillItemQty(uid, item.qty - 1);
      } else if (e.target.classList.contains("remove-x-btn")) {
        cart = cart.filter((c) => c.uid !== uid);
        renderBillTable();
        if (window.innerWidth > 768) {
          el.scanSearch.focus();
        }
      }
    });

    el.btnClearBill.addEventListener("click", handleClearBill);
    el.btnPrintPreview.addEventListener("click", handlePrintPreview);
    el.btnSavePrint.addEventListener("click", handleSaveAndPrintBill);

    // Products & Stock
    el.productForm.addEventListener("submit", handleSaveProduct);
    el.btnCancelProdEdit.addEventListener("click", resetProductForm);
    el.quickStockForm.addEventListener("submit", handleQuickStockIn);
    el.stockInSelect.addEventListener("change", () => {
      if (el.stockInSelect.value) el.stockInBarcode.value = "";
    });
    el.stockInBarcode.addEventListener("input", () => {
      if (el.stockInBarcode.value.trim()) el.stockInSelect.value = "";
    });
    el.productSearch.addEventListener("input", renderProductsTable);

    el.productsTbody.addEventListener("click", (e) => {
      const row = e.target.closest("tr[data-id]");
      if (!row) return;
      const id = row.dataset.id;
      if (e.target.classList.contains("btn-edit-prod")) {
        startEditProduct(id);
      } else if (e.target.classList.contains("btn-del-prod")) {
        deleteProduct(id);
      }
    });

    el.btnExportBackup.addEventListener("click", handleExportBackup);
    el.inputImportBackup.addEventListener("change", handleImportBackup);

    // Saved Bills
    el.billsSearch.addEventListener("input", renderSavedBillsTable);
    el.billsTbody.addEventListener("click", (e) => {
      if (!e.target.classList.contains("btn-view-bill")) return;
      const row = e.target.closest("tr[data-inv]");
      if (!row) return;
      const inv = invoices.find((i) => i.invoice_no === row.dataset.inv);
      if (inv) openPrintView(inv, { isPreview: false });
    });

    // Print View
    el.btnPrintNow.addEventListener("click", () => window.print());
    el.btnPrintBack.addEventListener("click", closePrintView);

    // Confirm Dialog
    el.dialogCancel.addEventListener("click", () => resolveConfirm(false));
    el.dialogOk.addEventListener("click", () => resolveConfirm(true));
    el.confirmDialog.addEventListener("click", (e) => {
      if (e.target === el.confirmDialog) resolveConfirm(false);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!el.cameraModal.hidden) {
        closeCameraModal();
      } else if (!el.confirmDialog.hidden) {
        resolveConfirm(false);
      } else if (!el.printView.hidden) {
        closePrintView();
      }
    });
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }
  }

  // --- Boot ---
  function init() {
    loadData();
    bindEvents();
    registerServiceWorker();
    renderBillTable();
    renderProductsTable();
    renderStockInSelect();
    renderSavedBillsTable();
    if (window.innerWidth > 768) {
      el.scanSearch.focus();
    }
  }

  init();
})();
