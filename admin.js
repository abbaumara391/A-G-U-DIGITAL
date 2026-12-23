(() => {
"use strict";
const config = window.AGU_CONFIG || {};
const $ = id => document.getElementById(id);
const ready = Boolean(window.supabase && config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);
const db = ready ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "agu-admin-session-memory" }
}) : null;
let pendingFactorId = null;
let customerOffset = 0;
const customerLimit = 25;
let customerTotal = 0;
let auditOffset = 0;
let auditTotal = 0;
const auditLimit = 30;

function message(text, error = true) {
  const el = $("adminMessage");
  el.textContent = text || "";
  el.style.color = error ? "#b42318" : "#087b50";
}
function loading(on) { $("adminLoading").classList.toggle("hidden", !on); }
function authView() {
  $("adminAuth").classList.remove("hidden");
  $("adminDashboard").classList.add("hidden");
  $("adminLoginForm").classList.remove("hidden");
  $("adminMfaForm").classList.add("hidden");
  $("adminEnroll").classList.add("hidden");
}
function showMfa() {
  $("adminLoginForm").classList.add("hidden");
  $("adminEnroll").classList.add("hidden");
  $("adminMfaForm").classList.remove("hidden");
}
function dashboardView(data) {
  $("adminPassword").value = "";
  $("adminId").value = "";
  $("adminMfaCode").value = "";
  $("adminEnrollCode").value = "";
  $("adminAuth").classList.add("hidden");
  $("adminDashboard").classList.remove("hidden");
  $("adminIdentity").textContent = data.admin_id + " · " + (data.role === "super_admin" ? "Super administrator" : "Administrator") + " · MFA verified";
}
async function verifyServerSession() {
  const { data: sessionData } = await db.auth.getSession();
  if (!sessionData.session) throw new Error("Administrator session expired. Sign in again.");
  const { data, error } = await db.functions.invoke("agu-admin-session", { body: {} });
  if (error || !data?.success || data.mfa !== "verified") throw new Error(data?.message || "Administrator authorization failed.");
  dashboardView(data);
}
async function startMfaFlow() {
  const { data: aal, error: aalError } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError) throw aalError;
  if (aal?.currentLevel === "aal2" && aal?.nextLevel === "aal2") {
    await verifyServerSession();
    return;
  }
  const { data: factors, error: factorsError } = await db.auth.mfa.listFactors();
  if (factorsError) throw factorsError;
  const verified = (factors.totp || []).find(f => f.status === "verified");
  if (verified) {
    pendingFactorId = verified.id;
    showMfa();
    message("Enter the current six-digit code from your authenticator app.", false);
    return;
  }
  const pending = (factors.all || []).find(f => f.factor_type === "totp" && f.status !== "verified");
  if (pending) await db.auth.mfa.unenroll({ factorId: pending.id });
  const { data: enrolled, error: enrollError } = await db.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "A G U DIGITAL Administrator"
  });
  if (enrollError) throw enrollError;
  pendingFactorId = enrolled.id;
  $("adminLoginForm").classList.add("hidden");
  $("adminMfaForm").classList.add("hidden");
  $("adminEnroll").classList.remove("hidden");
  const qr = $("adminQr");
  qr.replaceChildren();
  const qrImage = document.createElement("img");
  qrImage.alt = "Administrator authenticator setup QR code";
  qrImage.width = 260;
  qrImage.height = 260;
  qrImage.style.cssText = "display:block;width:min(260px,100%);height:auto;margin:0 auto;image-rendering:pixelated;background:#fff;padding:12px;border-radius:12px";
  qrImage.src = enrolled.totp.qr_code;
  qr.appendChild(qrImage);
  message("One-time setup only: scan the QR code, then enter the six-digit code. Future sign-ins will show only the six-digit verification field.", false);
}
$("adminLoginForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!db) return message("Supabase configuration is unavailable.");
  const button = $("adminLoginForm").querySelector('button[type="submit"]');
  button.disabled = true;
  loading(true);
  try {
    const adminId = $("adminId").value.trim().toUpperCase();
    const password = $("adminPassword").value;
    const { data, error } = await db.functions.invoke("agu-admin-login", {
      body: { admin_id: adminId, password }
    });
    if (error || !data?.success || !data.session) throw new Error(data?.message || "Administrator sign-in failed. Check your ID and password.");
    const { error: sessionError } = await db.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token
    });
    if (sessionError) throw sessionError;
    message("Administrator ID and password accepted. Complete the authenticator step to continue.", false);
    await startMfaFlow();
  } catch (err) {
    // Preserve entered details and display the actual session/MFA error.
    const detail = err?.message || String(err) || "Unknown authentication error";
    message("Sign-in could not continue: " + detail + ". Your administrator ID and password remain in the form; check the message and try again.");
  } finally {
    button.disabled = false;
    loading(false);
  }
});
$("adminMfaForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!pendingFactorId) return message("Authenticator challenge expired. Sign in again.");
  const button = $("adminMfaForm").querySelector('button[type="submit"]');
  button.disabled = true;
  loading(true);
  try {
    const code = $("adminMfaCode").value.trim();
    const { error } = await db.auth.mfa.challengeAndVerify({ factorId: pendingFactorId, code });
    if (error) throw new Error("Invalid or expired authentication code. Try the current code.");
    await verifyServerSession();
  } catch (err) {
    message(err.message || "Authentication failed.");
    $("adminMfaCode").value = "";
  } finally {
    button.disabled = false;
    loading(false);
  }
});
$("adminEnrollForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!pendingFactorId) return message("Authenticator setup expired. Sign in again.");
  const button = $("adminEnrollForm").querySelector('button[type="submit"]');
  button.disabled = true;
  loading(true);
  try {
    const { data: challenge, error: challengeError } = await db.auth.mfa.challenge({ factorId: pendingFactorId });
    if (challengeError) throw challengeError;
    const { error: verifyError } = await db.auth.mfa.verify({
      factorId: pendingFactorId,
      challengeId: challenge.id,
      code: $("adminEnrollCode").value.trim()
    });
    if (verifyError) throw new Error("The code is incorrect. Try the current code shown in your authenticator app.");
    await verifyServerSession();
  } catch (err) {
    message(err.message || "Authenticator setup failed.");
    $("adminEnrollCode").value = "";
  } finally {
    button.disabled = false;
    loading(false);
  }
});
$("adminLogout").addEventListener("click", async () => {
  loading(true);
  try { await db.auth.signOut(); pendingFactorId = null; authView(); }
  finally { loading(false); }
});
async function runCatalogueImport(functionName, buttonId) {
  const button = $(buttonId);
  if (!db || !button) return;
  const original = button.textContent;
  button.disabled = true;
  button.textContent = "Importing…";
  loading(true);
  try {
    const { data, error } = await db.functions.invoke(functionName, { body: {} });
    if (error || !data?.success) throw new Error(data?.message || error?.message || "Import failed.");
    message(data.message + (data.imported !== undefined ? " Countries inserted: " + data.imported + "." : "") + (data.currencies !== undefined ? " Currencies inserted: " + data.currencies + "; country-currency links: " + data.country_currency_links + "." : ""), false);
  } catch (err) {
    message(err.message || "Import failed.");
  } finally {
    button.disabled = false;
    button.textContent = original;
    loading(false);
  }
}
$("adminImportCountries").addEventListener("click", () => runCatalogueImport("agu-import-countries", "adminImportCountries"));
$("adminImportCurrencies").addEventListener("click", () => runCatalogueImport("agu-import-currencies", "adminImportCurrencies"));

function safeText(value, fallback = "—") {
  return value === null || value === undefined || value === "" ? fallback : String(value);
}
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}
function makeCell(row, value, header = false) {
  const cell = document.createElement(header ? "th" : "td");
  cell.textContent = safeText(value);
  row.appendChild(cell);
}
function renderCustomers(customers) {
  const host = $("customerResults");
  host.replaceChildren();
  if (!customers.length) {
    const empty = document.createElement("p");
    empty.className = "customer-empty";
    empty.textContent = "No matching customer records were found.";
    host.appendChild(empty);
    return;
  }
  customers.forEach(customer => {
    const section = document.createElement("section");
    section.className = "customer-record";
    const heading = document.createElement("div");
    heading.className = "customer-record-heading";
    const title = document.createElement("strong");
    title.textContent = safeText(customer.full_name, "Unnamed customer");
    const created = document.createElement("small");
    created.textContent = "Joined " + formatDate(customer.created_at);
    heading.append(title, created);
    section.appendChild(heading);
    const details = document.createElement("p");
    details.className = "customer-details";
    details.textContent = "Phone: " + safeText(customer.phone) + " · Country: " + safeText(customer.country_code) + " · ID: " + safeText(customer.id);
    section.appendChild(details);

    const walletTitle = document.createElement("h3");
    walletTitle.textContent = "Wallets";
    section.appendChild(walletTitle);
    if (!customer.wallets?.length) {
      const noWallet = document.createElement("p");
      noWallet.className = "customer-muted";
      noWallet.textContent = "No wallet records.";
      section.appendChild(noWallet);
    } else {
      const walletList = document.createElement("ul");
      walletList.className = "customer-wallet-list";
      customer.wallets.forEach(wallet => {
        const item = document.createElement("li");
        item.textContent = safeText(wallet.currency_code) + " " + Number(wallet.balance || 0).toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2}) + " · " + safeText(wallet.status);
        walletList.appendChild(item);
      });
      section.appendChild(walletList);
    }

    const txTitle = document.createElement("h3");
    txTitle.textContent = "Recent transactions";
    section.appendChild(txTitle);
    if (!customer.recent_transactions?.length) {
      const noTx = document.createElement("p");
      noTx.className = "customer-muted";
      noTx.textContent = "No transaction records.";
      section.appendChild(noTx);
    } else {
      const tableWrap = document.createElement("div");
      tableWrap.className = "customer-table-wrap";
      const table = document.createElement("table");
      const head = document.createElement("tr");
      ["Date", "Type", "Amount", "Status"].forEach(value => makeCell(head, value, true));
      table.appendChild(head);
      customer.recent_transactions.forEach(tx => {
        const tr = document.createElement("tr");
        makeCell(tr, formatDate(tx.created_at));
        makeCell(tr, tx.service_type || tx.description);
        makeCell(tr, safeText(tx.currency) + " " + Number(tx.amount || 0).toLocaleString());
        makeCell(tr, tx.status);
        table.appendChild(tr);
      });
      tableWrap.appendChild(table);
      section.appendChild(tableWrap);
    }
    host.appendChild(section);
  });
}
async function loadCustomers() {
  if (!db) return message("Supabase configuration is unavailable.");
  const button = $("customerSearchButton");
  button.disabled = true;
  $("customerPrevious").disabled = true;
  $("customerNext").disabled = true;
  loading(true);
  try {
    const { data, error } = await db.functions.invoke("agu-admin-customers", {
      body: { search: $("customerSearch").value.trim(), limit: customerLimit, offset: customerOffset }
    });
    if (error || !data?.success) throw new Error(data?.message || error?.message || "Customer lookup failed.");
    customerTotal = data.total || 0;
    renderCustomers(data.customers || []);
    const page = Math.floor(customerOffset / customerLimit) + 1;
    const pages = Math.max(1, Math.ceil(customerTotal / customerLimit));
    $("customerPageInfo").textContent = "Page " + page + " of " + pages + " · " + customerTotal + " customers";
    $("customerPrevious").disabled = customerOffset <= 0;
    $("customerNext").disabled = customerOffset + customerLimit >= customerTotal;
    message("Customer records loaded. This access has been recorded in the administrator audit log.", false);
  } catch (err) {
    $("customerResults").textContent = err.message || "Customer lookup failed.";
    message(err.message || "Customer lookup failed.");
  } finally {
    button.disabled = false;
    loading(false);
  }
}
$("customerSearchForm").addEventListener("submit", event => {
  event.preventDefault();
  customerOffset = 0;
  loadCustomers();
});
$("customerPrevious").addEventListener("click", () => {
  customerOffset = Math.max(0, customerOffset - customerLimit);
  loadCustomers();
});
$("customerNext").addEventListener("click", () => {
  if (customerOffset + customerLimit < customerTotal) {
    customerOffset += customerLimit;
    loadCustomers();
  }
});


function renderAuditRecords(records) {
  const host = $("auditResults"); host.replaceChildren();
  if (!records.length) { const p=document.createElement("p"); p.className="customer-empty"; p.textContent="No matching audit records."; host.appendChild(p); return; }
  records.forEach(record => {
    const item=document.createElement("article"); item.className="audit-record";
    const top=document.createElement("div"); top.className="audit-record-top";
    const action=document.createElement("strong"); action.textContent=safeText(record.action);
    const date=document.createElement("small"); date.textContent=formatDate(record.created_at);
    top.append(action,date); item.appendChild(top);
    const description=document.createElement("p"); description.textContent=safeText(record.reason);
    item.appendChild(description);
    const meta=document.createElement("dl"); meta.className="audit-meta";
    const values=[
      ["Administrator",record.metadata?.admin_id || record.actor_user_id],
      ["Target",record.target_table ? record.target_table + (record.target_id ? " · "+record.target_id : "") : "—"]
    ];
    values.forEach(([label,value])=>{const dt=document.createElement("dt");dt.textContent=label;const dd=document.createElement("dd");dd.textContent=safeText(value);meta.append(dt,dd);});
    item.appendChild(meta); host.appendChild(item);
  });
}
async function loadAuditRecords() {
  if (!db) return message("Supabase configuration is unavailable.");
  const button=$("auditSearchButton"); button.disabled=true;
  $("auditPrevious").disabled=true; $("auditNext").disabled=true; loading(true);
  try {
    const {data,error}=await db.functions.invoke("agu-admin-audit",{body:{
      search:$("auditSearch").value.trim(),action:$("auditAction").value,
      limit:auditLimit,offset:auditOffset
    }});
    if(error || !data?.success) throw new Error(data?.message || error?.message || "Audit lookup failed.");
    auditTotal=data.total||0; renderAuditRecords(data.records||[]);
    const page=Math.floor(auditOffset/auditLimit)+1, pages=Math.max(1,Math.ceil(auditTotal/auditLimit));
    $("auditPageInfo").textContent="Page "+page+" of "+pages+" · "+auditTotal+" records";
    $("auditPrevious").disabled=auditOffset<=0;
    $("auditNext").disabled=auditOffset+auditLimit>=auditTotal;
    message("Audit records loaded. This access has also been recorded.",false);
  } catch(err) {
    $("auditResults").textContent=err.message || "Audit lookup failed.";
    message(err.message || "Audit lookup failed.");
  } finally {button.disabled=false;loading(false);}
}
$("auditSearchForm").addEventListener("submit",event=>{event.preventDefault();auditOffset=0;loadAuditRecords();});
$("auditPrevious").addEventListener("click",()=>{auditOffset=Math.max(0,auditOffset-auditLimit);loadAuditRecords();});
$("auditNext").addEventListener("click",()=>{if(auditOffset+auditLimit<auditTotal){auditOffset+=auditLimit;loadAuditRecords();}});


async function loadBankAccounts() {
  const button=$("bankRefreshButton"); button.disabled=true; loading(true);
  try {
    const {data,error}=await db.functions.invoke("agu-admin-bank-verification",{body:{action:"list",status:$("bankStatusFilter").value,limit:50,offset:0}});
    if(error||!data?.success) throw new Error(data?.message||error?.message||"Bank verification queue could not be loaded.");
    renderBankAccounts(data.accounts||[]);
    message("Bank verification records loaded. Withdrawals remain disabled.",false);
  } catch(err) {
    $("bankResults").textContent=err.message||"Could not load bank accounts.";
    message(err.message||"Could not load bank accounts.");
  } finally {button.disabled=false;loading(false);}
}
function renderBankAccounts(accounts) {
  const host=$("bankResults"); host.replaceChildren();
  if(!accounts.length){const p=document.createElement("p");p.className="customer-empty";p.textContent="No bank accounts found in this queue. Customer bank-account submission and provider verification are not yet connected.";host.appendChild(p);return;}
  accounts.forEach(account=>{
    const card=document.createElement("section");card.className="bank-record";
    const title=document.createElement("strong");title.textContent=safeText(account.customer?.full_name,"Customer") + " · " + safeText(account.bank_name);
    const detail=document.createElement("p");detail.textContent="Account name: "+safeText(account.account_name)+" · Account ending: •••• "+safeText(account.account_last4)+" · Bank code: "+safeText(account.bank_code);
    const phone=document.createElement("p");phone.textContent="Customer phone: "+safeText(account.customer?.phone)+" · Submitted: "+formatDate(account.submitted_at);
    const status=document.createElement("p");status.className="bank-status";status.textContent="Status: "+safeText(account.status)+" · Provider confirmed: "+(account.provider_verified?"Yes":"No")+" · Verification environment: "+safeText(account.verification_environment,"Unknown").toUpperCase();
    card.append(title,detail,phone,status);
    if(account.reviewed_at){const reviewed=document.createElement("p");reviewed.textContent="Reviewed: "+formatDate(account.reviewed_at)+" · Reviewer: "+safeText(account.reviewer_admin_id,"Administrator");card.appendChild(reviewed);}
    if(account.verification_provider||account.verification_reference){
      const provider=document.createElement("p");provider.textContent="Provider: "+safeText(account.verification_provider)+" · Reference: "+safeText(account.verification_reference);card.appendChild(provider);
    }
    if(account.review_reason){const reason=document.createElement("p");reason.textContent="Review note: "+account.review_reason;card.appendChild(reason);}
    if(account.status==="pending"){
      const actions=document.createElement("div");actions.className="bank-actions";
      const approve=document.createElement("button");approve.type="button";approve.textContent="Approve";approve.disabled=!account.provider_verified;
      approve.title=account.provider_verified?"Approve provider-confirmed account":"Approval unavailable until provider confirmation";
      approve.addEventListener("click",()=>reviewBankAccount(account.id,"verified"));
      const reject=document.createElement("button");reject.type="button";reject.textContent="Reject";reject.addEventListener("click",()=>reviewBankAccount(account.id,"rejected"));
      actions.append(approve,reject);card.appendChild(actions);
    }
    host.appendChild(card);
  });
}
async function reviewBankAccount(accountId,decision) {
  const reason=window.prompt(decision==="verified"?"Enter the reason for approving this provider-confirmed account (at least 8 characters):":"Enter the reason for rejecting this bank account (at least 8 characters):");
  if(reason===null)return;
  if(reason.trim().length<8){message("Please provide a review reason of at least 8 characters.");return;}
  loading(true);
  try{
    const {data,error}=await db.functions.invoke("agu-admin-bank-verification",{body:{action:"review",account_id:accountId,decision,reason:reason.trim()}});
    if(error||!data?.success)throw new Error(data?.message||error?.message||"Bank account review failed.");
    message(data.message||"Bank account review saved.",false);
    await loadBankAccounts();
  }catch(err){message(err.message||"Bank account review failed.");}
  finally{loading(false);}
}
$("bankRefreshButton").addEventListener("click",loadBankAccounts);
$("bankStatusFilter").addEventListener("change",loadBankAccounts);

async function init() {
  if (!db) { authView(); message("Supabase configuration is missing."); return; }
  loading(true);
  try {
    const { data, error } = await db.auth.getSession();
    if (error) throw error;
    if (!data.session) { authView(); return; }
    await startMfaFlow();
  } catch (err) {
    await db.auth.signOut();
    authView();
    message(err.message || "Could not verify administrator session.");
  } finally { loading(false); }
}
init();
})();