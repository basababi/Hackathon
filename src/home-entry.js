import { askJoin, openAccount, openSignIn } from "./account.js";
import { contactEmail } from "./contact.js";
import { mountHousehold } from "./home-ui.js";
import { watchErrors } from "./errors.js";
import { openHouseholdTest } from "./home-scan.js";
import { openCardScan } from "./card-scan.js";
import { openHomeBackup } from "./home-backup.js";
import { readHome, householdSummary } from "./home-store.js";
import { connectHome, forgetHome, leaveAccount, startSync, syncHome, syncState } from "./home-sync.js";
import { openFamilyExport } from "./field-report.js";
import { enableOffline } from "./offline.js";
import { openReport } from "./report.js";
import { checkUpdate } from "./update.js";
import { accountsReady, currentAccount, onAccountChange, refreshAccount } from "./session.js";

watchErrors();
const home = mountHousehold(document.querySelector("#household-app"),{
  onScan:openCardScan,
  onTest:openHouseholdTest,
  onBackup:openHomeBackup,
  onExit:()=>location.assign("/"),
  onReport:()=>openFamilyExport(async()=>{
    const state=await readHome();
    return {id:state.householdId, revision:state.revision, summary:householdSummary(state)};
  }),
  onSignIn:signIn,
  onAccount:account,
  onProblem:contactEmail ? openReport : null,
  onSaved:syncHome,
  who:()=>accountsReady ? {account:currentAccount(),sync:syncState} : null
});

// Joins the phone's records with the account's, then keeps them the same.
async function connect() {
  try { await connectHome(askJoin); }
  catch (error) { home.tell(error.message); }
  await syncHome();
}
function signIn() {
  openSignIn({onDone:async()=>{ home.tell("Нэвтэрлээ."); await connect(); }});
}
function account() {
  const {status, message}=syncState;
  // Someone about to leave or delete the account keeps the latest records on this phone.
  syncHome();
  openAccount({
    note:status==="problem" ? message : "",
    onSaved:()=>{ home.tell("Бүртгэлийг хадгаллаа."); syncHome(); },
    async onLeave(everywhere) { await leaveAccount(everywhere); home.tell("Гарлаа. Тэмдэглэл бүртгэлд тань хадгалагдсан."); },
    async onDeleted(erase) { await forgetHome(erase); home.tell("Бүртгэл серверээс устлаа."); }
  });
}

let shown;
startSync(({status, refused, waiting})=>{
  if (status==="done" && refused?.length) {
    home.tell(`${refused.length} тэмдэглэл хадгалагдсангүй. ${refused[0].message}`);
    syncState.refused=[];
  }
  // Redrawing is only needed when something the person can see has changed.
  const next=status+waiting+currentAccount()?.email;
  if (status!=="busy") home.refresh(next!==shown);
  if (status!=="busy") shown=next;
});
if (accountsReady) {
  onAccountChange(()=>home.refresh(true));
  if (currentAccount()) {
    connect();
    refreshAccount().catch(()=>{});
  } else syncHome();
  if (location.hash==="#signin") {
    history.replaceState(null,"",location.pathname);
    if (currentAccount()) account(); else signIn();
  }
}
enableOffline();
checkUpdate();
