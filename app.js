// ==========================================
// A G U DIGITAL — APPLICATION ENGINE
// Paystack wallet funding integration (TEST MODE)
// Existing authentication, wallet overview, admin imports
// and service navigation preserved.
// ==========================================
(() => {
"use strict";

const config = window.AGU_CONFIG || {};
const $ = id => document.getElementById(id);
const loading = $("loading");

const clientReady = Boolean(
  window.supabase &&
  config.SUPABASE_URL &&
  config.SUPABASE_PUBLISHABLE_KEY
);

const db = clientReady
  ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY)
  : null;

const SERVICES = {
  airtime: {
    title: "Airtime", icon: "▤", status: "Planned",
    details: "A G U DIGITAL is preparing a mobile airtime top-up service.",
    features: ["Supported mobile networks", "Top-up denominations", "Order and delivery records", "International coverage where providers are available"],
    availability: "This service is not yet connected to a live airtime provider.",
    notice: "Airtime purchases are currently unavailable. Do not send money for airtime."
  },
  data: {
    title: "Mobile Data", icon: "◉", status: "Planned",
    details: "A G U DIGITAL is preparing mobile data bundle purchases.",
    features: ["Supported mobile networks", "Data bundle options", "Order and delivery records", "Supported countries"],
    availability: "This service is not yet connected to a live data provider.",
    notice: "Data purchases are currently unavailable. Do not send money for data."
  },
  bills: {
    title: "Bills", icon: "ϟ", status: "Planned",
    details: "The platform is preparing secure utility bill payments.",
    features: ["Electricity bill payments", "Meter and customer verification", "Payment references", "Transaction receipts"],
    availability: "No live electricity payment provider is connected yet.",
    notice: "Bill payments are not available at this stage."
  },
  tv: {
    title: "TV Subscription", icon: "▣", status: "Planned",
    details: "The platform is preparing television subscription payments.",
    features: ["Supported TV providers", "Package selection", "Smart-card or decoder verification", "Payment receipts"],
    availability: "No live television subscription provider is connected yet.",
    notice: "TV subscriptions are not available at this stage."
  },
  education: {
    title: "Education PINs", icon: "▣", status: "Planned",
    details: "The education service is being prepared to support examination PINs and other educational products.",
    features: ["WAEC PINs", "NECO PINs", "JAMB products", "Other supported examination products", "Order history and delivery records"],
    availability: "No verified education PIN supplier is connected yet.",
    notice: "Do not make payments for examination PINs through this dashboard."
  },
  giftcards: {
    title: "Gift Cards", icon: "◇", status: "Planned",
    details: "The gift card section is planned for supported digital gift card products.",
    features: ["Supported gift card categories", "Available denominations", "Order records", "Delivery information", "Supported international markets"],
    availability: "Gift card suppliers and fulfilment integrations are not active yet.",
    notice: "Gift card purchases are not currently available."
  },
  crypto: {
    title: "Crypto Dashboard", icon: "₿", status: "Test phase",
    details: "This section is intended for cryptocurrency market information and controlled testing.",
    features: ["Cryptocurrency market information", "Supported asset research", "Test tools when enabled"],
    availability: "Real crypto deposits, custody, transfers and conversion are not enabled.",
    notice: "Do not send cryptocurrency to this platform."
  },
  globalpayments: {
    title: "Global Payments", icon: "⇄", status: "Planned",
    details: "The platform is planning supported international payment options.",
    features: ["Supported payment corridors", "Currency information", "Payment records", "International service availability"],
    availability: "No live global payment provider is connected yet.",
    notice: "Global payments are not currently available."
  }
};

function showLoading(show) {
  if (loading) loading.classList.toggle("hidden", !show);
}

function showMessage(message, error = false) {
  const element = $("authMessage");
  if (!element) return;
  element.textContent = message;
  element.classList.remove("hidden", "error");
  if (error) element.classList.add("error");
}
function clearMessage() {
  const element = $("authMessage");
  if (element) element.classList.add("hidden");
}
function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[c]);
}
function money(amount, currency = "NGN") {
  const allowed = ["NGN", "USD", "EUR", "GBP"];
  const code = allowed.includes(currency) ? currency : "NGN";
  return new Intl.NumberFormat("en-NG", {
    style: "currency", currency: code, maximumFractionDigits: 2
  }).format(Number(amount) || 0);
}

// ---------------- LOGIN (BOUND EARLY) ----------------
const loginForm = $("loginForm");
const loginSubmitButton = $("loginSubmitBtn") || loginForm?.querySelector('button[type="submit"]');
async function handleCustomerLogin(event) {
  event.preventDefault();

  if (!db) {
    showMessage("Configuration error. Check config.js.", true);
    return;
  }

  clearMessage();
  const loginButton = $("loginForm").querySelector('button[type="submit"]');
  const email = $("loginEmail").value.trim();
  const password = $("loginPassword").value;
  if (!email || !password) {
    showMessage("Enter your email address and password to continue.", true);
    return;
  }
  if (loginButton) {
    loginButton.disabled = true;
    loginButton.textContent = "Signing in…";
  }
  showLoading(true);

  try {
    const { data, error } = await db.auth.signInWithPassword({ email, password });

    if (error) {
      showMessage(error.message, true);
      return;
    }

    await loadDashboard(data.user);
    await verifyReturnedFunding();

  } catch (error) {
    showMessage("Login failed. Please try again.", true);
    console.error(error);

  } finally {
    showLoading(false);
    if (loginButton) {
      loginButton.disabled = false;
      loginButton.textContent = "Sign in securely";
    }
  }
}
loginSubmitButton?.addEventListener("click", handleCustomerLogin);
loginForm?.addEventListener("submit", event => event.preventDefault());

// ---------------- AUTH TABS ----------------
function setTab(tab) {
  document.querySelectorAll(".tab").forEach(button =>
    button.classList.toggle("active", button.dataset.tab === tab)
  );
  $("loginForm").classList.toggle("hidden", tab !== "login");
  $("signupForm").classList.toggle("hidden", tab !== "signup");
  clearMessage();
}
document.querySelectorAll(".tab").forEach(button =>
  button.addEventListener("click", () => setTab(button.dataset.tab))
);

// ---------------- NAVIGATION ----------------
function showAuth() {
  $("authView").classList.remove("hidden");
  $("dashboardView").classList.add("hidden");
  $("logoutBtn").classList.add("hidden");
  closeServicePanel();
  closeFundingPanel();
}
function showDashboard() {
  $("authView").classList.add("hidden");
  $("dashboardView").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");
}

// ---------------- SERVICE INFORMATION ----------------
let servicePanel = null;
let previousFocusedElement = null;

function createServicePanel() {
  if (servicePanel) return servicePanel;
  const panel = document.createElement("div");
  panel.id = "aguServicePanel";
  panel.className = "agu-service-overlay hidden";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "aguServiceTitle");
  panel.innerHTML = `
    <div class="agu-service-dialog">
      <button type="button" class="agu-service-close" aria-label="Close service information">&times;</button>
      <div class="agu-service-icon" id="aguServiceIcon"></div>
      <div class="eyebrow">A G U DIGITAL</div>
      <h2 id="aguServiceTitle"></h2>
      <span class="agu-service-status" id="aguServiceStatus"></span>
      <p id="aguServiceDescription"></p>
      <h3>What this service will offer</h3>
      <ul id="aguServiceFeatures"></ul>
      <div class="agu-service-availability"><b>Availability</b><p id="aguServiceAvailability"></p></div>
      <div class="agu-service-notice" id="aguServiceNotice"></div>
      <button type="button" class="btn btn-primary full" id="aguServiceCloseButton">Return to dashboard</button>
    </div>`;
  document.body.appendChild(panel);
  servicePanel = panel;
  panel.querySelector(".agu-service-close").addEventListener("click", closeServicePanel);
  panel.querySelector("#aguServiceCloseButton").addEventListener("click", closeServicePanel);
  panel.addEventListener("click", event => {
    if (event.target === panel) closeServicePanel();
  });
  return panel;
}
function openServicePanel(key, trigger) {
  const service = SERVICES[key];
  if (!service) return;
  const panel = createServicePanel();
  previousFocusedElement = trigger || document.activeElement;
  $("aguServiceIcon").textContent = service.icon;
  $("aguServiceTitle").textContent = service.title;
  $("aguServiceStatus").textContent = service.status;
  $("aguServiceDescription").textContent = service.details;
  $("aguServiceAvailability").textContent = service.availability;
  $("aguServiceNotice").textContent = service.notice;
  $("aguServiceFeatures").innerHTML = service.features.map(item => `<li>${safe(item)}</li>`).join("");
  panel.classList.remove("hidden");
  document.body.classList.add("agu-service-open");
  panel.querySelector(".agu-service-close").focus();
}
function closeServicePanel() {
  if (!servicePanel) return;
  servicePanel.classList.add("hidden");
  document.body.classList.remove("agu-service-open");
  if (previousFocusedElement?.focus) previousFocusedElement.focus();
  previousFocusedElement = null;
}
function configureServiceCards() {
  const grid = $("servicesGrid");
  if (!grid) return;
  grid.querySelectorAll(".service-pill").forEach(button => {
    const key = button.dataset.service;
    if (!SERVICES[key]) return;
    button.setAttribute("aria-label", `Open ${SERVICES[key].title} information`);
  });
}
function closeAccountDetailPanels() {
  document.querySelectorAll(".account-detail-panel").forEach(panel => {
    panel.classList.add("hidden");
    panel.setAttribute("aria-hidden", "true");
  });
  document.querySelectorAll("[data-panel-target]").forEach(button => {
    button.setAttribute("aria-expanded", "false");
  });
}
document.querySelectorAll("[data-panel-target]").forEach(button => {
  button.addEventListener("click", () => {
    const target = $(button.dataset.panelTarget);
    if (!target) return;
    const willOpen = target.classList.contains("hidden");
    closeAccountDetailPanels();
    if (willOpen) {
      target.classList.remove("hidden");
      target.setAttribute("aria-hidden", "false");
      button.setAttribute("aria-expanded", "true");
      window.setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "start" }), 40);
    }
  });
});
document.querySelectorAll("[data-panel-close]").forEach(button => {
  button.addEventListener("click", () => {
    const panel = $(button.dataset.panelClose);
    panel?.classList.add("hidden");
    panel?.setAttribute("aria-hidden", "true");
    document.querySelectorAll("[data-panel-target]").forEach(trigger => {
      if (trigger.dataset.panelTarget === button.dataset.panelClose) trigger.setAttribute("aria-expanded", "false");
    });
    $("servicesGrid")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});
const serviceGrid = $("servicesGrid");
if (serviceGrid) {
  serviceGrid.addEventListener("click", event => {
    const button = event.target.closest(".service-pill");
    if (!button || !serviceGrid.contains(button)) return;
    const key = button.dataset.service;
    if (key === "crypto") { openCryptoDashboard(button); return; }
    if (key && SERVICES[key]) openServicePanel(key, button);
  });
}

// ---------------- STYLES ----------------
function installStyles() {
  if ($("aguDynamicStyles")) return;
  const style = document.createElement("style");
  style.id = "aguDynamicStyles";
  style.textContent = `
    .agu-profile-overlay{position:fixed;inset:0;z-index:10001;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(3,15,29,.76);backdrop-filter:blur(7px);overflow:auto}
    .agu-profile-overlay.hidden{display:none!important}\n    body.agu-profile-open{overflow:hidden}
    .agu-profile-dialog{width:min(100%,560px);max-height:92vh;overflow:auto;background:#fff;color:#142f49;border-radius:20px;padding:22px;box-shadow:0 25px 80px #0005}
    .agu-profile-dialog header{display:flex;justify-content:space-between;align-items:center;gap:12px}
    .agu-profile-dialog h2{margin:5px 0 14px;font-size:24px}
    .agu-profile-close{width:40px;height:40px;border:0;border-radius:50%;background:#edf3f8;color:#173b5c;font-size:27px}
    .agu-profile-tabs{display:flex;gap:8px;border-bottom:1px solid #e4ebf2;margin-bottom:16px}
    .agu-profile-tabs button{border:0;background:transparent;padding:12px 10px;color:#60758a;font-weight:700;border-bottom:3px solid transparent}
    .agu-profile-tabs button.active{color:#087b58;border-color:#16a875}
    .agu-profile-content{display:grid;gap:9px}
    .agu-profile-content label{font-size:12px;font-weight:750;color:#38516a;margin-top:5px}
    .agu-profile-content input{width:100%;box-sizing:border-box;padding:13px;border:1px solid #d4e0eb;border-radius:10px;font-family:inherit;font-size:14px;color:#173b5c;background:#fff}
    .agu-profile-content input:disabled{background:#f1f4f7;color:#788797}
    .agu-profile-hint{font-size:11px;color:#74869a;line-height:1.5}
    .agu-profile-feedback{padding:11px 13px;border-radius:10px;font-size:12px;margin:10px 0}
    .agu-profile-feedback.success{background:#eaf8f0;color:#176b45}
    .agu-profile-feedback.error{background:#fff0f0;color:#a52e2e}
    .agu-profile-details{display:grid;gap:0;margin:0}
    .agu-profile-details div{padding:12px 2px;border-bottom:1px solid #edf1f5;display:grid;gap:5px}
    .agu-profile-details dt{font-size:11px;color:#77899b;font-weight:700}
    .agu-profile-details dd{margin:0;font-size:13px;color:#173b5c;overflow-wrap:anywhere}
    @media(max-width:480px){.agu-profile-dialog{padding:17px;border-radius:16px}.agu-profile-dialog h2{font-size:21px}}

    .agu-service-overlay,.agu-funding-overlay{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(2,12,25,.82);backdrop-filter:blur(8px);overflow-y:auto}
    .agu-service-overlay.hidden,.agu-funding-overlay.hidden{display:none!important}
    .agu-service-dialog,.agu-funding-dialog{position:relative;width:min(100%,540px);max-height:90vh;overflow-y:auto;padding:30px;border-radius:22px;background:#fff;color:#10243a;box-shadow:0 25px 80px rgba(0,0,0,.35)}
    .agu-service-close,.agu-funding-close{position:absolute;top:14px;right:17px;width:40px;height:40px;border:0;border-radius:50%;background:#edf2f7;color:#10243a;font-size:28px;cursor:pointer}
    .agu-service-icon{display:grid;place-items:center;width:58px;height:58px;margin-bottom:18px;border-radius:16px;background:#e6f4ed;color:#087b50;font-size:30px;font-weight:800}
    .agu-service-dialog h2,.agu-funding-dialog h2{margin:10px 0;font-size:27px}
    .agu-service-dialog h3{margin-top:24px;font-size:17px}
    .agu-service-status{display:inline-block;padding:6px 12px;border-radius:30px;background:#fff3d9;color:#8a5700;font-size:12px;font-weight:800}
    .agu-service-description{margin-top:18px;line-height:1.7;color:#536477}
    .agu-service-dialog ul{padding-left:22px;line-height:1.9;color:#34485c}
    .agu-service-availability{margin-top:22px;padding:16px;border-radius:12px;background:#edf4fb}
    .agu-service-availability p{margin-bottom:0;line-height:1.6}
    .agu-service-notice{margin:16px 0;padding:14px;border-left:4px solid #d69b20;border-radius:8px;background:#fff8e8;color:#624500;font-size:13px;line-height:1.6}
    .agu-clickable-service{transition:transform .2s ease,box-shadow .2s ease}
    .agu-clickable-service:hover,.agu-clickable-service:focus-visible{transform:translateY(-4px);outline:2px solid #20a875;outline-offset:3px;box-shadow:0 12px 30px rgba(0,0,0,.12)}
    body.agu-service-open,body.agu-funding-open{overflow:hidden}
    .agu-funding-dialog>label{display:block;margin:22px 0 8px;font-weight:700}
    .agu-amount-wrap{display:flex;align-items:center;gap:10px;border:1px solid #cbd5e1;border-radius:12px;padding:0 14px;background:#fff}
    .agu-amount-wrap span{font-size:22px;font-weight:800;color:#087b50}
    .agu-amount-wrap input{width:100%;min-width:0;padding:14px 0;border:0;outline:0;font-size:20px;color:#10243a;background:transparent}
    .agu-funding-message{min-height:24px;margin:12px 0;color:#34485c;font-size:14px;line-height:1.5}
    .agu-funding-message.error{color:#b42318}
    .agu-funding-message.success{color:#087b50}
    .agu-funding-actions{display:grid;gap:10px;margin:14px 0}
    .agu-funding-dialog small{display:block;line-height:1.6}
    @media(max-width:520px){.agu-service-dialog,.agu-funding-dialog{padding:24px 20px}}
  `;
  document.head.appendChild(style);
}
installStyles();

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    if (servicePanel && !servicePanel.classList.contains("hidden")) closeServicePanel();\n    if (profileModal && !profileModal.classList.contains("hidden")) closeProfileModal();
    const fundingOverlay = $("fundingOverlay");
    if (fundingOverlay && !fundingOverlay.classList.contains("hidden")) closeFundingPanel();
  }
});

// ---------------- TRANSACTIONS ----------------
function showEmptyTransactions() {
  $("transactionsBody").innerHTML = `<tr><td colspan="5" class="empty">No transactions recorded yet.</td></tr>`;
}
async function loadTransactions(userId) {
  const { data, error } = await db.from("transactions")
    .select("reference,service_type,amount,currency,status,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) {
    console.error("Transaction loading error:", error);
    showEmptyTransactions();
    return 0;
  }
  if (!data?.length) {
    showEmptyTransactions();
    return 0;
  }
  $("transactionsBody").innerHTML = data.map(tx => {
    const date = tx.created_at ? new Date(tx.created_at).toLocaleDateString() : "—";
    return `<tr>
      <td>${safe(tx.reference)}</td><td>${safe(tx.service_type)}</td>
      <td>${money(tx.amount, tx.currency)}</td><td>${safe(tx.status)}</td><td>${safe(date)}</td>
    </tr>`;
  }).join("");
  return data.length;
}

// ---------------- WALLET OVERVIEW ----------------
async function loadWallet(userId) {
  $("walletBalance").textContent = money(0);
  try {
    const { data: sessionData, error: sessionError } = await db.auth.getSession();
    if (sessionError || !sessionData.session) {
      console.error("Customer session not found.");
      return;
    }
    if (sessionData.session.user.id !== userId) {
      console.error("Customer account verification failed.");
      return;
    }
    const { data, error } = await db.functions.invoke("wallet-overview", { body: {} });
    if (error) {
      console.error("Wallet Edge Function error:", error.message);
      return;
    }
    if (!data?.success) {
      console.error("Wallet response error:", data?.message);
      return;
    }
    if (data.account_id !== userId) {
      console.error("Wallet account verification failed.");
      return;
    }
    const ngnWallet = (data.wallets || []).find(wallet => wallet.currency === "NGN");
    const balance = Number(ngnWallet?.balance || 0);
    if (!Number.isFinite(balance)) {
      console.error("Invalid wallet balance.");
      return;
    }
    $("walletBalance").textContent = money(balance);
  } catch (error) {
    console.error("Wallet loading failed:", error.message);
  }
}

// ---------------- PROFILE AND PROFILE PHOTO ----------------
function renderAvatar(path, fallback = "A") {
  const avatar = $("avatar");
  if (!avatar) return;
  avatar.replaceChildren();
  if (path && db) {
    const { data } = db.storage.from("avatars").getPublicUrl(path);
    const img = document.createElement("img");
    img.src = data.publicUrl + "?v=" + encodeURIComponent(path);
    img.alt = "Profile picture";
    img.className = "profile-avatar-image";
    img.onerror = () => { img.remove(); avatar.textContent = fallback; };
    avatar.appendChild(img);
  } else {
    avatar.textContent = fallback;
  }
}
async function loadProfile(user) {
  const { data, error } = await db.from("profiles")
    .select("full_name").eq("id", user.id).maybeSingle();
  if (error) console.error("Profile loading error:", error);
  const fullName = data?.full_name || user.user_metadata?.full_name || user.email?.split("@")[0] || "Customer";
  const firstName = fullName.trim().split(/\s+/)[0] || "Customer";
  $("userName").textContent = firstName;
  $("profileFullName").textContent = fullName;
  renderAvatar(user.user_metadata?.avatar_path, firstName.charAt(0).toUpperCase());
}
async function uploadProfilePicture(file) {
  if (!db) throw new Error("Profile picture storage is not connected.");
  const { data: authData, error: authError } = await db.auth.getUser();
  if (authError || !authData.user) throw new Error("Please sign in again before uploading.");
  const user = authData.user;
  const allowed = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp" };
  if (!file || !allowed[file.type]) throw new Error("Choose a JPG, PNG or WEBP image.");
  if (file.size > 2 * 1024 * 1024) throw new Error("Your picture must be 2 MB or smaller.");
  const oldPath = user.user_metadata?.avatar_path || null;
  const path = user.id + "/avatar-" + Date.now() + "." + allowed[file.type];
  const { error: uploadError } = await db.storage.from("avatars").upload(path, file, {
    cacheControl: "3600", contentType: file.type, upsert: false
  });
  if (uploadError) throw uploadError;
  const { error: metadataError } = await db.auth.updateUser({
    data: { ...user.user_metadata, avatar_path: path }
  });
  if (metadataError) {
    await db.storage.from("avatars").remove([path]);
    throw metadataError;
  }
  renderAvatar(path, (user.user_metadata?.full_name || user.email || "A").trim().charAt(0).toUpperCase());
  if (oldPath && oldPath !== path) {
    const { error: removeError } = await db.storage.from("avatars").remove([oldPath]);
    if (removeError) console.warn("Old profile image cleanup failed:", removeError.message);
  }
}

// ---------------- FUNDING DIALOG ----------------
let fundingFocusReturn = null;
function setFundingMessage(message, type = "") {
  const el = $("fundingMessage");
  if (!el) return;
  el.textContent = message;
  el.className = `agu-funding-message${type ? " " + type : ""}`;
}
function openFundingPanel() {
  fundingFocusReturn = document.activeElement;
  setFundingMessage("Enter the amount you want to test. Checkout will open on Paystack.");
  $("fundingOverlay").classList.remove("hidden");
  document.body.classList.add("agu-funding-open");
  $("fundingAmount").focus();
}
function closeFundingPanel() {
  const overlay = $("fundingOverlay");
  if (!overlay || overlay.classList.contains("hidden")) return;
  overlay.classList.add("hidden");
  document.body.classList.remove("agu-funding-open");
  if (fundingFocusReturn?.focus) fundingFocusReturn.focus();
  fundingFocusReturn = null;
}
$("fundWalletBtn")?.addEventListener("click", openFundingPanel);
$("fundingCloseBtn")?.addEventListener("click", closeFundingPanel);
$("cancelFundingBtn")?.addEventListener("click", closeFundingPanel);
$("fundingOverlay")?.addEventListener("click", event => {
  if (event.target === $("fundingOverlay")) closeFundingPanel();
});

function formatAmountInput(value) {
  const raw = String(value ?? "").trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(raw)) return null;
  const number = Number(raw);
  if (!Number.isFinite(number) || number <= 0) return null;
  return number.toFixed(2);
}

async function startWalletFunding() {
  if (!db) {
    setFundingMessage("The Supabase connection is not ready. Refresh and sign in again.", "error");
    return;
  }

  const amount = formatAmountInput($("fundingAmount").value);
  if (!amount) {
    setFundingMessage("Enter a valid amount greater than zero, with no more than two decimal places.", "error");
    $("fundingAmount").focus();
    return;
  }

  const button = $("startFundingBtn");
  button.disabled = true;
  button.textContent = "Preparing secure checkout…";
  setFundingMessage("Connecting to Paystack Test Mode. Please wait.");

  try {
    const { data: sessionData, error: sessionError } = await db.auth.getSession();
    const session = sessionData?.session;
    if (sessionError || !session?.user) throw new Error("Your session has expired. Sign in again.");

    const { data, error } = await db.functions.invoke("paystack-initialize", {
      body: { amount }
    });

    if (error) throw new Error(error.message || "Could not initialize Paystack checkout.");
    if (!data?.success || !data.authorization_url || !data.reference) {
      throw new Error(data?.message || "The payment provider did not return a valid checkout session.");
    }

    sessionStorage.setItem("agu_pending_funding_reference", data.reference);
    setFundingMessage("Secure checkout is ready. Redirecting to Paystack…", "success");
    window.location.assign(data.authorization_url);
  } catch (error) {
    console.error("Wallet funding initialization failed:", error);
    setFundingMessage(error.message || "Unable to start checkout. Please try again.", "error");
    button.disabled = false;
    button.textContent = "Continue to Paystack Test Checkout";
  }
}
$("startFundingBtn")?.addEventListener("click", startWalletFunding);
// ---------------- PAYSTACK RETURN VERIFICATION ----------------
function getReturnedPaymentReference() {
  const params = new URLSearchParams(window.location.search);
  return params.get("reference") || params.get("trxref") || "";
}

function clearPaymentQuery() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("reference");
    url.searchParams.delete("trxref");
    url.searchParams.delete("status");
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
  } catch (error) {
    console.warn("Could not clean callback URL:", error);
  }
}

async function verifyReturnedFunding() {
  const reference = getReturnedPaymentReference();
  if (!reference) return false;

  clearPaymentQuery();

  const pending = sessionStorage.getItem("agu_pending_funding_reference");

  if (!/^AGU[a-f0-9]{32}$/.test(reference)) {
    openFundingPanel();
    setFundingMessage("The returned payment reference is not recognised. No wallet credit was made.", "error");
    return true;
  }

  if (pending && pending !== reference) {
    openFundingPanel();
    setFundingMessage("The returned reference does not match the checkout started in this browser. No wallet credit was made.", "error");
    return true;
  }

  openFundingPanel();
  $("startFundingBtn").disabled = true;
  $("startFundingBtn").textContent = "Verifying payment…";
  setFundingMessage("Checking payment directly with the secure server. Please wait.");

  try {
    const { data: sessionData, error: sessionError } = await db.auth.getSession();

    if (sessionError || !sessionData?.session?.user) {
      throw new Error("Your sign-in session is missing. Sign in again before checking this payment.");
    }

    const { data, error } = await db.functions.invoke("paystack-verify", {
      body: { reference }
    });

    if (error) throw new Error(error.message || "The server could not verify this payment.");
    if (!data?.success) {
      throw new Error(data?.message || data?.error || "Payment is not confirmed. No wallet credit was made.");
    }

    sessionStorage.removeItem("agu_pending_funding_reference");
    await loadDashboard(sessionData.session.user);

    setFundingMessage(
      "Payment verified successfully by the server. Your wallet overview has been refreshed.",
      "success"
    );

    $("startFundingBtn").textContent = "Verified";
    $("cancelFundingBtn").textContent = "Close";

  } catch (error) {
    console.error("Paystack verification failed:", error);

    setFundingMessage(
      `${error.message || "Verification failed."} No wallet credit is confirmed by this page. Keep this reference for support: ${reference}`,
      "error"
    );

    $("startFundingBtn").disabled = false;
    $("startFundingBtn").textContent = "Retry verification";
    $("startFundingBtn").onclick = () => retryFundingVerification(reference);
  }

  return true;
}

async function retryFundingVerification(reference) {
  const button = $("startFundingBtn");
  button.disabled = true;
  button.textContent = "Verifying…";
  setFundingMessage("Retrying secure server verification…");

  try {
    const { data: sessionData, error: sessionError } = await db.auth.getSession();

    if (sessionError || !sessionData?.session?.user) {
      throw new Error("Please sign in again before retrying.");
    }

    const { data, error } = await db.functions.invoke("paystack-verify", {
      body: { reference }
    });

    if (error) throw new Error(error.message || "Verification request failed.");
    if (!data?.success) {
      throw new Error(data?.message || data?.error || "Payment is not confirmed.");
    }

    sessionStorage.removeItem("agu_pending_funding_reference");
    await loadDashboard(sessionData.session.user);

    setFundingMessage(
      "Payment verified successfully. Your wallet overview has been refreshed.",
      "success"
    );

    button.textContent = "Verified";
    $("cancelFundingBtn").textContent = "Close";

  } catch (error) {
    setFundingMessage(
      `${error.message} No wallet credit is confirmed by this page. Keep your reference for support: ${reference}`,
      "error"
    );

    button.disabled = false;
    button.textContent = "Retry verification";
  }
}


 // ---------------- CUSTOMER BANK ACCOUNT VERIFICATION ----------------
 const bankFunction = "customer-bank-verification";
 function bankMessage(text, error=false) {
   const el=$("customerBankMessage"); if(!el)return;
   el.textContent=text; el.classList.toggle("error",error); el.classList.toggle("success",!error);
 }
 async function bankRequest(body) {
   const {data:{session}}=await db.auth.getSession();
   if(!session?.access_token) throw new Error("Your session expired. Sign in again.");
   const {data,error}=await db.functions.invoke(bankFunction,{body});
   if(error||!data?.success) throw new Error(data?.message||error?.message||"Bank verification request failed.");
   return data;
 }
 let customerBankOptions = [];
 function renderBankPicker(){
   const query=($("customerBankSearch")?.value||"").trim().toLowerCase();
   const matches=customerBankOptions.filter(b=>b.name.toLowerCase().includes(query));
   const frequentNames=["palmpay","access bank","first bank","moniepoint","opay","united bank for africa","uba"];
   const frequent=frequentNames.map(n=>customerBankOptions.find(b=>b.name.toLowerCase().includes(n))).filter(Boolean).filter((b,i,a)=>a.findIndex(x=>x.code===b.code)===i);
   $("bankFrequentlySection").classList.toggle("hidden",!!query||!frequent.length);
   const f=$("bankFrequentlyList");f.replaceChildren();frequent.forEach(b=>{const btn=document.createElement("button");btn.type="button";btn.className="bank-frequent-item";btn.textContent=b.name;btn.addEventListener("click",()=>chooseBank(b));f.appendChild(btn);});
   const host=$("bankPickerList");host.replaceChildren();
   if(!matches.length){const empty=document.createElement("p");empty.className="bank-picker-empty";empty.textContent="No matching bank found";host.appendChild(empty);}
   let last="";matches.sort((a,b)=>a.name.localeCompare(b.name)).forEach(b=>{const letter=/^[A-Za-z]/.test(b.name)?b.name[0].toUpperCase():"#";if(letter!==last){const h=document.createElement("div");h.className="bank-picker-letter";h.id="bank-letter-"+letter;h.textContent=letter;host.appendChild(h);last=letter;}const row=document.createElement("button");row.type="button";row.className="bank-picker-row";row.textContent=b.name;row.addEventListener("click",()=>chooseBank(b));host.appendChild(row);});
   const alpha=$("bankAlphabet");alpha.replaceChildren();if(!query){("#ABCDEFGHIJKLMNOPQRSTUVWXYZ").split("").forEach(letter=>{const btn=document.createElement("button");btn.type="button";btn.textContent=letter;btn.addEventListener("click",()=>document.getElementById("bank-letter-"+letter)?.scrollIntoView({block:"start",behavior:"smooth"}));alpha.appendChild(btn);});} 
 }
 function chooseBank(bank){const select=$("customerBankSelect");select.value=bank.code;$("bankPickerSelected").textContent=bank.name;closeBankPicker();scheduleBankNameResolution();}
 function openBankPicker(){$("bankPickerOverlay").classList.remove("hidden");$("bankPickerOverlay").setAttribute("aria-hidden","false");$("customerBankSearch").value="";renderBankPicker();setTimeout(()=>$("customerBankSearch").focus(),80);}
 function closeBankPicker(){$("bankPickerOverlay").classList.add("hidden");$("bankPickerOverlay").setAttribute("aria-hidden","true");}
 $("bankPickerOpen")?.addEventListener("click",openBankPicker);$("bankPickerBack")?.addEventListener("click",closeBankPicker);$("customerBankSearch")?.addEventListener("input",renderBankPicker);
 async function loadCustomerBanks(){const select=$("customerBankSelect");if(!select)return;try{const data=await bankRequest({action:"banks"});customerBankOptions=(data.banks||[]).map(b=>({name:String(b.name),code:String(b.code)}));renderBankPicker();}catch(error){customerBankOptions=[];select.replaceChildren(new Option("Bank list unavailable — retry later",""));bankMessage(error.message||"Could not load supported banks.",true);}}
 let bankResolveTimer=null,bankResolveSequence=0,resolvedBankName="";
 function bankResolveStatus(message,error=false){const el=$("customerBankResolveStatus");if(el){el.textContent=message;el.classList.toggle("error",error);el.classList.toggle("success",!error);}}
 function clearResolvedBankName(){resolvedBankName="";$("customerBankResolvedName")?.classList.add("hidden");$("customerBankResolvedNameText").textContent="";}
 async function resolveCustomerBankName(){const bankCode=$("customerBankSelect")?.value||"",account=$("customerBankNumber")?.value.replace(/\s/g,"")||"";clearResolvedBankName();const seq=++bankResolveSequence;if(!bankCode||!/^[0-9]{10}$/.test(account)){bankResolveStatus("Select a bank and enter all 10 account-number digits.");return;}if(!$("customerBankConsent")?.checked){bankResolveStatus("Confirm the account-lookup authorisation to check the name.");return;}bankResolveStatus("Checking account name with the verification provider…");try{const result=await bankRequest({action:"resolve_only",bank_code:bankCode,account_number:account});if(seq!==bankResolveSequence)return;resolvedBankName=result.account_name;$("customerBankResolvedNameText").textContent=result.account_name;$("customerBankResolvedName").classList.remove("hidden");bankResolveStatus("Account name returned by the verification provider.");}catch(error){if(seq===bankResolveSequence)bankResolveStatus(error.message||"Account name could not be verified.",true);}}
 function scheduleBankNameResolution(){clearTimeout(bankResolveTimer);clearResolvedBankName();bankResolveTimer=setTimeout(resolveCustomerBankName,450);}
 $("customerBankNumber")?.addEventListener("input",scheduleBankNameResolution);$("customerBankConsent")?.addEventListener("change",scheduleBankNameResolution);
 function renderCustomerBankAccounts(accounts) {
   const host=$("customerBankAccounts"); if(!host)return;
   host.replaceChildren();
   if(!accounts.length){const p=document.createElement("p");p.className="muted";p.textContent="You have not submitted any bank accounts.";host.appendChild(p);return;}
   accounts.forEach(account=>{
     const card=document.createElement("article");card.className="customer-bank-record";
     const title=document.createElement("strong");title.textContent=account.bank_name;
     const name=document.createElement("p");name.textContent=account.account_name;
     const digits=document.createElement("p");digits.textContent="Account ending •••• "+account.account_last4;
     const status=document.createElement("span");status.className="customer-bank-status";status.textContent=account.status==="pending"?"Pending administrator review":account.status==="verified"?"Verified":"Rejected";
     const environment=document.createElement("small");environment.textContent="Verification environment: "+String(account.verification_environment||"unknown").toUpperCase();
     const date=document.createElement("small");date.textContent="Submitted: "+new Date(account.submitted_at).toLocaleString();
     card.append(title,name,digits,status,environment,date);
     if(account.reviewed_at){const reviewed=document.createElement("small");reviewed.textContent="Reviewed: "+new Date(account.reviewed_at).toLocaleString();card.appendChild(reviewed);}
     if(account.status!=="pending"){const outcome=document.createElement("p");outcome.textContent=account.status==="verified"?"Review outcome: Approved":"Review outcome: Rejected";card.appendChild(outcome);}
     if(account.review_reason){const reason=document.createElement("p");reason.textContent="Administrator review reason: "+account.review_reason;card.appendChild(reason);}
     host.appendChild(card);
   });
 }
 async function refreshCustomerBankAccounts() {
   try {const data=await bankRequest({action:"list"});renderCustomerBankAccounts(data.accounts||[]);}
   catch(error){bankMessage(error.message||"Could not load your bank accounts.",true);}
 }
 const bankForm=$("customerBankForm");
 if(bankForm) bankForm.addEventListener("submit",async event=>{
   event.preventDefault();
   const button=$("customerBankSubmit");
   const bank_code=$("customerBankSelect").value;
   const account_number=$("customerBankNumber").value.replace(/\s/g,"");
   const consent=$("customerBankConsent").checked;
   if(!bank_code||!consent||!/^[0-9]{10}$/.test(account_number)){bankMessage("Select a bank, enter a valid 10-digit account number and confirm authorisation.",true);return;}
   if(!resolvedBankName||resolvedBankName!==$("customerBankResolvedNameText").textContent){bankMessage("Wait for a successful account-name lookup before submitting.",true);return;}
   button.disabled=true;button.textContent="Verifying account…";showLoading(true);
   try{
     const data=await bankRequest({action:"resolve_submit",bank_code,account_number,consent});
     $("customerBankNumber").value="";$("customerBankConsent").checked=false;
     bankMessage(data.message||"Account submitted for review.");
     await refreshCustomerBankAccounts();
   }catch(error){bankMessage(error.message||"Account verification failed.",true);}
   finally{button.disabled=false;button.textContent="Verify and submit account";showLoading(false);}
 });
 if($("customerBankRefresh"))$("customerBankRefresh").addEventListener("click",refreshCustomerBankAccounts);
 if($("customerBankDemo"))$("customerBankDemo").addEventListener("click",async()=>{
   const button=$("customerBankDemo");button.disabled=true;button.textContent="Creating demo…";showLoading(true);
   try{
     const data=await bankRequest({action:"demo_submit"});
     bankMessage(data.message||"Demo record created.");
     await refreshCustomerBankAccounts();
   }catch(error){bankMessage(error.message||"Demo submission failed.",true);}
   finally{button.disabled=false;button.textContent="Create fictional demo submission";showLoading(false);}
 });


// ---------------- CRYPTO DASHBOARD: SANDBOX ADAPTER ----------------
const cryptoActionLabels = {
  deposit: ["Sandbox deposit", "Create a simulated deposit. No blockchain transaction or deposit address is created."],
  buy: ["Sandbox buy", "Credit a simulated crypto purchase. No NGN wallet is charged."],
  sell: ["Sandbox sell", "Debit your sandbox crypto balance and record a simulated NGN quote. No NGN is paid."],
  swap: ["Sandbox swap", "Move a sandbox balance between assets using a test output amount. No live market quote is used."],
  transfer: ["Sandbox transfer", "Record a simulated transfer. No blockchain or customer-to-customer transfer occurs."],
  withdraw: ["Sandbox withdrawal", "Debit a sandbox balance and record a simulated withdrawal. No external wallet receives crypto."]
};
let activeCryptoAction = "deposit";
function cryptoMessage(message, error=false) {
  const el=$("cryptoMessage"); if(!el)return;
  el.textContent=message; el.classList.toggle("error",error); el.classList.toggle("success",!error);
}
function openCryptoDashboard(trigger) {
  closeAccountDetailPanels();
  closeServicePanel();
  const panel=$("cryptoDashboard");
  if(!panel)return;
  panel.classList.remove("hidden");
  panel.setAttribute("aria-hidden","false");
  document.querySelector('[data-service="crypto"]')?.setAttribute("aria-expanded","true");
  panel.scrollIntoView({behavior:"smooth",block:"start"});
  loadCryptoOverview();
}
function setCryptoAction(action) {
  if(!cryptoActionLabels[action])return;
  activeCryptoAction=action;
  document.querySelectorAll("[data-crypto-action]").forEach(b=>b.classList.toggle("active",b.dataset.cryptoAction===action));
  $("cryptoFormTitle").textContent=cryptoActionLabels[action][0];
  $("cryptoFormHint").textContent=cryptoActionLabels[action][1];
  $("cryptoSwapFields").classList.toggle("hidden",action!=="swap");
  $("cryptoDestinationField").classList.toggle("hidden",!["transfer","withdraw"].includes(action));
  $("cryptoSubmit").textContent="Run sandbox "+action;
  $("cryptoAsset").value="BTC";
  $("cryptoAmount").value="";
  $("cryptoQuoteAmount").value="";
  $("cryptoDestination").value="";
  cryptoMessage("Sandbox simulator ready. No real funds or blockchain networks are used.");
}
document.querySelectorAll("[data-crypto-action]").forEach(b=>b.addEventListener("click",()=>setCryptoAction(b.dataset.cryptoAction)));
async function cryptoRequest(payload) {
  const {data:{session},error:sessionError}=await db.auth.getSession();
  if(sessionError||!session?.access_token)throw new Error("Your sign-in session expired. Sign in again.");
  const {data,error}=await db.functions.invoke("crypto-sandbox",{body:payload});
  if(error)throw new Error(error.message||"Crypto sandbox request failed.");
  if(!data?.success)throw new Error(data?.message||"Crypto sandbox request failed.");
  return data;
}
function renderCryptoOverview(data) {
  const balances=data.balances||[], tx=data.transactions||[];
  $("cryptoAssetCount").textContent=balances.filter(x=>Number(x.available)>0).length+" assets";
  const host=$("cryptoBalances"); host.replaceChildren();
  if(!balances.length){const p=document.createElement("p");p.className="muted";p.textContent="No crypto balances yet. Use a sandbox deposit or buy to test the interface.";host.appendChild(p);}
  balances.forEach(item=>{
    const row=document.createElement("div");row.className="crypto-balance-row";
    const name=document.createElement("strong");name.textContent=item.asset;
    const network=document.createElement("small");network.textContent=item.network==="native"?"Native":item.network;
    const amount=document.createElement("b");amount.textContent=Number(item.available).toLocaleString("en-US",{maximumFractionDigits:12});
    row.append(name,network,amount);host.appendChild(row);
  });
  const tbody=$("cryptoTransactions");tbody.replaceChildren();
  if(!tx.length){const tr=document.createElement("tr");const td=document.createElement("td");td.colSpan=6;td.className="empty";td.textContent="No sandbox activity yet.";tr.appendChild(td);tbody.appendChild(tr);}
  tx.forEach(item=>{
    const tr=document.createElement("tr");
    [item.reference,item.action.toUpperCase(),item.asset+" · "+(item.network||"native"),Number(item.amount).toLocaleString("en-US",{maximumFractionDigits:12}),"SANDBOX",new Date(item.created_at).toLocaleString()].forEach(value=>{const td=document.createElement("td");td.textContent=value;tr.appendChild(td);});
    tbody.appendChild(tr);
  });
}
async function loadCryptoOverview() {
  $("cryptoRefresh").disabled=true;
  try{const data=await cryptoRequest({action:"overview"});renderCryptoOverview(data);cryptoMessage("Sandbox balances and activity refreshed.");}
  catch(error){cryptoMessage(error.message,true);}
  finally{$("cryptoRefresh").disabled=false;}
}
$("cryptoRefresh")?.addEventListener("click",loadCryptoOverview);
$("cryptoActionForm")?.addEventListener("submit",async event=>{
  event.preventDefault();
  const button=$("cryptoSubmit");
  const asset=$("cryptoAsset").value;
  const amount=Number($("cryptoAmount").value);
  const network=asset==="USDT"?$("cryptoNetwork").value:"native";
  if(!Number.isFinite(amount)||amount<=0){cryptoMessage("Enter an amount greater than zero.",true);return;}
  if(activeCryptoAction==="swap"&&($("cryptoQuoteAsset").value===asset||!(Number($("cryptoQuoteAmount").value)>0))){cryptoMessage("Choose a different receive asset and enter a positive simulated output amount.",true);return;}
  if(["transfer","withdraw"].includes(activeCryptoAction)&&!$("cryptoDestination").value.trim()){cryptoMessage("Enter a test destination or recipient reference.",true);return;}
  button.disabled=true;button.textContent="Processing sandbox action…";
  try{
    const payload={action:activeCryptoAction,asset,amount,network};
    if(activeCryptoAction==="swap"){payload.quote_asset=$("cryptoQuoteAsset").value;payload.quote_amount=Number($("cryptoQuoteAmount").value);}
    if(["transfer","withdraw"].includes(activeCryptoAction))payload.destination=$("cryptoDestination").value.trim();
    const result=await cryptoRequest(payload);
    cryptoMessage("Sandbox action completed. Reference: "+result.reference+" · No real asset or money moved.");
    $("cryptoAmount").value="";$("cryptoQuoteAmount").value="";
    await loadCryptoOverview();
  }catch(error){cryptoMessage(error.message||"Sandbox action failed.",true);}
  finally{button.disabled=false;button.textContent="Run sandbox "+activeCryptoAction;}
});

// ---------------- DASHBOARD ----------------
async function loadDashboard(user) {
  // Keep the sign-in screen visible until the account dashboard has been prepared.
  const email = user.email || "";
  const metadataName = user.user_metadata?.full_name || "";

  const fullName = metadataName || email.split("@")[0] || "Customer";
  const firstName = fullName.trim().split(/\s+/)[0] || "Customer";
  $("userEmail").textContent = email;
  $("profileFullName").textContent = fullName;
  $("userName").textContent = firstName;
  renderAvatar(user.user_metadata?.avatar_path, firstName.charAt(0).toUpperCase());

  $("walletBalance").textContent = money(0);
  $("transactionCount").textContent = "0";
  showEmptyTransactions();
  configureServiceCards();
  loadCustomerBanks();
  refreshCustomerBankAccounts();

  try {
    await loadProfile(user);

    const [count] = await Promise.all([
      loadTransactions(user.id),
      loadWallet(user.id)
    ]);

    $("transactionCount").textContent = String(count);
  } catch (error) {
    console.error("Dashboard error:", error);
  }

  // Switch views only after the dashboard initialization attempt is complete.
  showDashboard();
}

// ---------------- PROFILE MENU AND DASHBOARD ADVERTISING ----------------
const profileToggle = $("profileToggle");
const profileMenu = $("profileMenu");
const avatarUploadButton = $("uploadAvatarBtn");
const avatarFileInput = $("avatarFileInput");
avatarUploadButton?.addEventListener("click", () => avatarFileInput?.click());
avatarFileInput?.addEventListener("change", async () => {
  const file = avatarFileInput.files?.[0];
  if (!file) return;
  avatarUploadButton.disabled = true;
  avatarUploadButton.textContent = "Uploading picture…";
  try {
    await uploadProfilePicture(file);
    avatarUploadButton.textContent = "Change profile picture";
    profileMenu?.classList.add("hidden");
    profileToggle?.setAttribute("aria-expanded", "false");
    window.alert("Your profile picture has been updated.");
  } catch (error) {
    console.error("Profile picture upload failed:", error);
    window.alert(error.message || "Could not upload your profile picture. Please try again.");
    avatarUploadButton.textContent = "Change profile picture";
  } finally {
    avatarUploadButton.disabled = false;
    avatarFileInput.value = "";
  }
});
profileToggle?.addEventListener("click", () => {
  const opening = profileMenu.classList.contains("hidden");
  profileMenu.classList.toggle("hidden", !opening);
  profileToggle.setAttribute("aria-expanded", String(opening));
});
document.addEventListener("click", event => {
  if (profileMenu && !profileMenu.contains(event.target) && !profileToggle?.contains(event.target)) {
    profileMenu.classList.add("hidden");
    profileToggle?.setAttribute("aria-expanded", "false");
  }
});
// ---------------- CUSTOMER PROFILE CENTER ----------------
let profileModal = null;
function closeProfileModal() {
  profileModal?.classList.add("hidden");
  document.body.classList.remove("agu-profile-open");
}
function ensureProfileModal() {
  if (profileModal) return profileModal;
  profileModal = document.createElement("div");
  profileModal.id = "aguProfileModal";
  profileModal.className = "agu-profile-overlay hidden";
  profileModal.setAttribute("role", "dialog");
  profileModal.setAttribute("aria-modal", "true");
  profileModal.innerHTML = `
    <section class="agu-profile-dialog">
      <header><div><span class="eyebrow">A G U DIGITAL ACCOUNT</span><h2 id="aguProfileTitle">Profile</h2></div><button type="button" class="agu-profile-close" aria-label="Close">×</button></header>
      <nav class="agu-profile-tabs">
        <button type="button" data-profile-tab="edit" class="active">Edit profile</button>
        <button type="button" data-profile-tab="personal">Personal information</button>
      </nav>
      <div id="aguProfileFeedback" class="agu-profile-feedback hidden" role="status" aria-live="polite"></div>
      <form id="aguProfileEditForm" class="agu-profile-content">
        <p class="muted">Update the name and phone number associated with your A G U DIGITAL account.</p>
        <label for="aguProfileName">Full name</label><input id="aguProfileName" maxlength="100" required autocomplete="name">
        <label for="aguProfilePhone">Phone number</label><input id="aguProfilePhone" type="tel" maxlength="24" autocomplete="tel" placeholder="+234...">
        <label for="aguProfileEmail">Email address</label><input id="aguProfileEmail" type="email" disabled>
        <small class="agu-profile-hint">Email changes are not available in this profile editor.</small>
        <button id="aguProfileSave" class="btn btn-primary full" type="submit">Save changes</button>
      </form>
      <div id="aguProfilePersonal" class="agu-profile-content hidden">
        <p class="muted">Account information currently held by A G U DIGITAL.</p>
        <dl class="agu-profile-details">
          <div><dt>Full name</dt><dd id="aguInfoName">—</dd></div>
          <div><dt>Email address</dt><dd id="aguInfoEmail">—</dd></div>
          <div><dt>Phone number</dt><dd id="aguInfoPhone">—</dd></div>
          <div><dt>Account ID</dt><dd id="aguInfoId">—</dd></div>
          <div><dt>Account created</dt><dd id="aguInfoCreated">—</dd></div>
          <div><dt>Email confirmation</dt><dd id="aguInfoVerified">—</dd></div>
        </dl>
        <p class="agu-profile-hint">For your security, your account ID is displayed for reference only. Never share passwords or verification codes.</p>
      </div>
    </section>`;
  document.body.appendChild(profileModal);
  profileModal.querySelector(".agu-profile-close").addEventListener("click", closeProfileModal);
  profileModal.addEventListener("click", event => { if (event.target === profileModal) closeProfileModal(); });
  profileModal.querySelectorAll("[data-profile-tab]").forEach(tab => tab.addEventListener("click", () => setProfileTab(tab.dataset.profileTab)));
  $("aguProfileEditForm").addEventListener("submit", saveProfileChanges);
  return profileModal;
}
function setProfileTab(tab) {
  const edit = tab === "edit";
  $("aguProfileEditForm").classList.toggle("hidden", !edit);
  $("aguProfilePersonal").classList.toggle("hidden", edit);
  profileModal.querySelectorAll("[data-profile-tab]").forEach(button => button.classList.toggle("active", button.dataset.profileTab === tab));
  $("aguProfileTitle").textContent = edit ? "Edit profile" : "Personal information";
  $("aguProfileFeedback").classList.add("hidden");
  if (!edit) loadPersonalInformation();
}
function profileFeedback(message, error = false) {
  const box = $("aguProfileFeedback");
  box.textContent = message;
  box.classList.remove("hidden", "error", "success");
  box.classList.add(error ? "error" : "success");
}
async function getCurrentProfileUser() {
  if (!db) throw new Error("Account service is unavailable. Please try again later.");
  const { data, error } = await db.auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error("Your session has expired. Please sign in again.");
  return data.user;
}
async function openProfileCenter(tab) {
  profileMenu?.classList.add("hidden");
  profileToggle?.setAttribute("aria-expanded", "false");
  const modal = ensureProfileModal();
  modal.classList.remove("hidden");
  document.body.classList.add("agu-profile-open");
  try {
    const user = await getCurrentProfileUser();
    $("aguProfileName").value = user.user_metadata?.full_name || "";
    $("aguProfilePhone").value = user.user_metadata?.phone || "";
    $("aguProfileEmail").value = user.email || "";
    setProfileTab(tab);
  } catch (error) {
    profileFeedback(error.message || "Could not load your account details.", true);
  }
}
async function loadPersonalInformation() {
  try {
    const user = await getCurrentProfileUser();
    $("aguInfoName").textContent = user.user_metadata?.full_name || "Not provided";
    $("aguInfoEmail").textContent = user.email || "Not available";
    $("aguInfoPhone").textContent = user.user_metadata?.phone || "Not provided";
    $("aguInfoId").textContent = user.id || "Not available";
    $("aguInfoCreated").textContent = user.created_at ? new Date(user.created_at).toLocaleDateString("en-NG", {day:"numeric",month:"long",year:"numeric"}) : "Not available";
    $("aguInfoVerified").textContent = user.email_confirmed_at ? "Confirmed" : "Not confirmed";
  } catch (error) {
    profileFeedback(error.message || "Could not load personal information.", true);
  }
}
async function saveProfileChanges(event) {
  event.preventDefault();
  const save = $("aguProfileSave");
  const fullName = $("aguProfileName").value.trim();
  const phone = $("aguProfilePhone").value.trim();
  if (!fullName) { profileFeedback("Please enter your full name.", true); return; }
  save.disabled = true;
  save.textContent = "Saving…";
  try {
    const { data, error } = await db.auth.updateUser({ data: { full_name: fullName, phone } });
    if (error) throw error;
    const user = data.user;
    const firstName = fullName.split(/\s+/)[0] || "Customer";
    $("profileFullName").textContent = fullName;
    $("userName").textContent = firstName;
    $("userEmail").textContent = user.email || "";
    renderAvatar(user.user_metadata?.avatar_path, firstName.charAt(0).toUpperCase());
    profileFeedback("Your profile details have been updated successfully.");
  } catch (error) {
    profileFeedback(error.message || "Could not save your profile. Please try again.", true);
  } finally {
    save.disabled = false;
    save.textContent = "Save changes";
  }
}
document.querySelectorAll("[data-profile-action]").forEach(button => {
  button.addEventListener("click", () => {
    const action = button.dataset.profileAction;
    if (action === "edit" || action === "personal") { openProfileCenter(action); return; }
    const messages = {
      settings: "Account settings will be added in the next dashboard update.",
      security: "Security settings will be added separately. Your sign-in is currently managed by Supabase Authentication."
    };
    profileMenu?.classList.add("hidden");
    profileToggle?.setAttribute("aria-expanded", "false");
    window.alert(messages[action] || "This option is not available yet.");
  });
});
const adMessages = [
  "Your digital world, connected in one place.",
  "A G U DIGITAL — one dashboard for everyday digital services.",
  "Explore a simpler way to manage your digital account.",
  "One world. One wallet. Unlimited possibilities."
];
let adIndex = 0;
function rotateDashboardAd() {
  const text = $("adBannerText");
  if (!text) return;
  const banner = $("adBanner");
  banner?.classList.add("ad-fade");
  window.setTimeout(() => {
    adIndex = (adIndex + 1) % adMessages.length;
    text.textContent = adMessages[adIndex];
    banner?.classList.remove("ad-fade");
  }, 250);
}
window.setInterval(rotateDashboardAd, 4000);

// ---------------- REGISTRATION ----------------
$("signupForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!db) {
    showMessage("Configuration error. Check config.js.", true);
    return;
  }

  clearMessage();
  showLoading(true);

  const fullName = $("signupName").value.trim();
  const email = $("signupEmail").value.trim();
  const phone = $("signupPhone").value.trim();
  const password = $("signupPassword").value;

  try {
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, phone },
        emailRedirectTo: window.location.origin + window.location.pathname
      }
    });

    if (error) {
      showMessage(error.message, true);
      return;
    }

    if (data.session && data.user) {
      await loadDashboard(data.user);
    } else {
      showMessage(
        "Account created successfully. Check your email for the confirmation link. After confirming, return here and sign in."
      );
    }

  } catch (error) {
    showMessage("Registration failed. Please try again.", true);
    console.error(error);

  } finally {
    showLoading(false);
  }
});

// ---------------- LOGOUT ----------------
$("logoutBtn").addEventListener("click", async () => {
  if (!db) return;

  showLoading(true);

  try {
    const { error } = await db.auth.signOut();

    if (error) {
      console.error("Logout error:", error);
      showMessage(error.message, true);
      return;
    }

    closeServicePanel();
    closeFundingPanel();
    showAuth();

  } finally {
    showLoading(false);
  }
});

// ---------------- SESSION INITIALIZATION ----------------
async function initializeApp() {
  if (!clientReady) {
    showAuth();
    showMessage("Supabase configuration is missing. Check config.js.", true);
    return;
  }

  showLoading(true);

  try {
    const {
      data: { session },
      error
    } = await db.auth.getSession();

    if (error) throw error;

    if (session?.user) {
      await loadDashboard(session.user);
      await verifyReturnedFunding();
    } else {
      showAuth();
    }

  } catch (error) {
    console.error("Session error:", error);
    showAuth();

  } finally {
    showLoading(false);
  }

  db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) {
      setTimeout(() => loadDashboard(session.user), 0);
    }

    if (event === "SIGNED_OUT") {
      closeServicePanel();
      closeFundingPanel();
      showAuth();
    }
  });
}

// ---------------- SERVICE WORKER ----------------
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(error =>
      console.error("Service worker registration failed:", error)
    );
  });
}

initializeApp();
})();
