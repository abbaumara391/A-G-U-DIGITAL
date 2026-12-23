(() => {
"use strict";
const config = window.AGU_CONFIG || {};
const $ = id => document.getElementById(id);
const ready = Boolean(window.supabase && config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);
const db = ready ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "agu-admin-session-memory" }
}) : null;
let pendingFactorId = null;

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
    $("adminPassword").value = "";
    await startMfaFlow();
  } catch (err) {
    await db.auth.signOut();
    authView();
    message(err.message || "Administrator sign-in failed.");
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