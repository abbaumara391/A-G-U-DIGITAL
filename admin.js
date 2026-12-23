(() => {
"use strict";
const config=window.AGU_CONFIG||{};
const $=id=>document.getElementById(id);
const ready=Boolean(window.supabase&&config.SUPABASE_URL&&config.SUPABASE_PUBLISHABLE_KEY);
const db=ready?window.supabase.createClient(config.SUPABASE_URL,config.SUPABASE_PUBLISHABLE_KEY):null;
let pendingFactorId=null;
function message(text,error=true){const el=$("adminMessage");el.textContent=text||"";el.style.color=error?"#b42318":"#087b50";}
function loading(on){$("adminLoading").classList.toggle("hidden",!on);}
function authView(){ $("adminAuth").classList.remove("hidden");$("adminDashboard").classList.add("hidden");$("adminLoginForm").classList.remove("hidden");$("adminMfaForm").classList.add("hidden");$("adminEnroll").classList.add("hidden"); }
function dashboardView(user){$("adminAuth").classList.add("hidden");$("adminDashboard").classList.remove("hidden");$("adminIdentity").textContent=user.email||"Verified administrator";}
async function roleCheck(user){
 const {data,error}=await db.from("user_roles").select("role").eq("user_id",user.id).in("role",["admin","super_admin"]);
 if(error)throw new Error("Administrator authorization could not be verified. Access denied.");
 if(!data||!data.length)throw new Error("This account is not authorized as an administrator.");
 return true;
}
async function assurance(){
 const {data,error}=await db.auth.mfa.getAuthenticatorAssuranceLevel();
 if(error)throw error;
 return data;
}
async function enterIfSecure(user){
 await roleCheck(user);
 const level=await assurance();
 if(level.currentLevel!=="aal2"||level.nextLevel!=="aal2")return false;
 dashboardView(user);return true;
}
async function startMfa(user){
 const {data,error}=await db.auth.mfa.listFactors();
 if(error)throw error;
 const verified=(data.totp||[]).find(f=>f.status==="verified");
 if(verified){
  $("adminLoginForm").classList.add("hidden");$("adminMfaForm").classList.remove("hidden");
  message("Enter your authenticator code to complete administrator sign-in.",false);
  return;
 }
 const unverified=(data.totp||[]).find(f=>f.status!=="verified");
 if(unverified){await db.auth.mfa.unenroll({factorId:unverified.id});}
 const {data:enrolled,error:enrollError}=await db.auth.mfa.enroll({factorType:"totp",friendlyName:"A G U DIGITAL Administrator"});
 if(enrollError)throw enrollError;
 pendingFactorId=enrolled.id;
 $("adminLoginForm").classList.add("hidden");$("adminEnroll").classList.remove("hidden");
 $("adminQr").innerHTML=enrolled.totp.qr_code;
 $("adminSecret").textContent="Manual setup key: "+enrolled.totp.secret;
 message("Authenticator setup is required before this administrator account can enter the dashboard.",false);
}
$("adminLoginForm").addEventListener("submit",async e=>{
 e.preventDefault();if(!db){message("Supabase configuration is unavailable.");return;}
 loading(true);message("");
 try{
  const {data,error}=await db.auth.signInWithPassword({email:$("adminEmail").value.trim(),password:$("adminPassword").value});
  if(error)throw new Error("Sign-in failed. Check your credentials.");
  await roleCheck(data.user);
  await startMfa(data.user);
 }catch(err){await db.auth.signOut();authView();message(err.message||"Administrator sign-in failed.");}
 finally{loading(false);}
});
$("adminMfaForm").addEventListener("submit",async e=>{
 e.preventDefault();loading(true);message("");
 try{
  const {data}=await db.auth.getSession();const user=data.session?.user;if(!user)throw new Error("Your session expired. Sign in again.");
  await roleCheck(user);
  const factors=await db.auth.mfa.listFactors();if(factors.error)throw factors.error;
  const factor=(factors.data.totp||[]).find(f=>f.status==="verified");if(!factor)throw new Error("No verified authenticator is enrolled.");
  const challenge=await db.auth.mfa.challenge({factorId:factor.id});if(challenge.error)throw challenge.error;
  const verify=await db.auth.mfa.verify({factorId:factor.id,challengeId:challenge.data.id,code:$("adminMfaCode").value.trim()});if(verify.error)throw new Error("Invalid or expired authentication code.");
  const ok=await enterIfSecure(user);if(!ok)throw new Error("Two-step verification was not completed. Access denied.");
 }catch(err){message(err.message||"Authentication failed.");}
 finally{loading(false);}
});
$("adminEnrollForm").addEventListener("submit",async e=>{
 e.preventDefault();loading(true);message("");
 try{
  if(!pendingFactorId)throw new Error("Authenticator setup expired. Sign in again.");
  const challenge=await db.auth.mfa.challenge({factorId:pendingFactorId});if(challenge.error)throw challenge.error;
  const verify=await db.auth.mfa.verify({factorId:pendingFactorId,challengeId:challenge.data.id,code:$("adminEnrollCode").value.trim()});if(verify.error)throw new Error("The code is incorrect. Try the current code from your authenticator app.");
  const {data}=await db.auth.getSession();if(!data.session?.user)throw new Error("Session expired. Sign in again.");
  const ok=await enterIfSecure(data.session.user);if(!ok)throw new Error("MFA verification did not reach the required security level.");
 }catch(err){message(err.message||"Authenticator setup failed.");}
 finally{loading(false);}
});
$("adminLogout").addEventListener("click",async()=>{loading(true);try{await db.auth.signOut();authView();}finally{loading(false);}});
async function init(){
 if(!db){authView();message("Supabase configuration is missing.");return;}
 loading(true);
 try{
  const {data,error}=await db.auth.getSession();if(error)throw error;
  if(!data.session?.user){authView();return;}
  try{
   await roleCheck(data.session.user);
   const level=await assurance();
   if(level.currentLevel==="aal2"&&level.nextLevel==="aal2"){dashboardView(data.session.user);return;}
   await startMfa(data.session.user);
  }catch(err){await db.auth.signOut();authView();message(err.message||"Access denied.");}
 }catch(err){authView();message(err.message||"Could not verify administrator session.");}
 finally{loading(false);}
}
init();
})();