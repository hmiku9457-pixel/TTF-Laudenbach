import {API,CMS_ORIGIN,GH,targetFor,readDraft,randomUrlSafe,challenge,trustedUrl,jsonRequest,oauthMetadata,registerClient,cmsFile,commitSha,githubCurrent,workflowStatus,preflight} from './cms-import-api.mjs?v=1';
import {DRAFT_KEY} from './cms-save-bridge.mjs?v=1';
const $=id=>document.getElementById(id);
const OAUTH='ttf-cms-oauth-v1',PENDING='ttf-cms-pending-v1';
const redirectUri=location.origin+location.pathname;
let draft,target,accessToken='',busy=false,submitted=null,uncertain=false;
const msg=s=>{$('message').textContent=s;};
const storage=(key)=>{try{return JSON.parse(sessionStorage.getItem(key)||'null');}catch{return null;}};
const clear=key=>sessionStorage.removeItem(key);
const store=(key,value)=>sessionStorage.setItem(key,JSON.stringify(value));
function controls(){
 $('login').disabled=!draft||busy||Boolean(accessToken)||Boolean(submitted)||uncertain;
 $('token-connect').disabled=!draft||busy||Boolean(accessToken)||Boolean(submitted)||uncertain;
 $('save').disabled=!draft||busy||!accessToken||Boolean(submitted)||uncertain;
 $('disconnect').disabled=busy||!accessToken;
 $('copy').disabled=!draft||busy||Boolean(submitted)||uncertain;
}
function showLink(label,url){const a=document.createElement('a');a.textContent=label;a.href=url;a.target='_blank';a.rel='noopener noreferrer';$('run-links').append(a,document.createTextNode(' · '));}
function statusLinks(){
 $('run-links').replaceChildren();
 if(submitted)showLink('GitHub-Commit',GH.replace('api.github.com/repos','github.com')+'/commit/'+submitted);
 showLink('Import-Workflow','https://github.com/hmiku9457-pixel/TTF-Laudenbach/actions/workflows/'+target.workflow);
 const refresh=document.createElement('button');refresh.className='secondary';refresh.textContent='Status aktualisieren';refresh.onclick=checkStatus;$('run-links').append(refresh);
}
async function checkStatus(){
 if(busy||!draft)return;
 busy=true;controls();statusLinks();
 try{
  if(!submitted){
   const current=await githubCurrent(target);
   if(current.payload!==draft.payload){msg('Speicherausgang noch nicht bestätigt. Kein erneutes Senden. Bitte GitHub-Importstatus prüfen.');return;}
   submitted=current.sha;uncertain=false;store(PENDING,{kind:draft.kind,payload:draft.payload,sha:submitted});
  }
  const run=await workflowStatus(target,submitted);statusLinks();
  if(run.id)showLink('Konkreter Importlauf','https://github.com/hmiku9457-pixel/TTF-Laudenbach/actions/runs/'+run.id);
  if(run.status==='completed'&&run.conclusion==='success')msg('CMS-Commit und Import-Workflow erfolgreich. Live-Veröffentlichung bei Bedarf über den Live-Datenstand prüfen.');
  else if(run.status==='completed')msg('CMS-Commit vorhanden; Import-Workflow '+(run.conclusion||'fehlgeschlagen')+'. Protokoll prüfen.');
  else if(run.status==='not_found')msg('CMS-Commit vorhanden. Der zugehörige Importlauf ist noch nicht sichtbar.');
  else msg('CMS-Commit vorhanden. Import-Workflow: '+run.status+'.');
 }catch(e){msg('Status derzeit nicht verifizierbar: '+e.message);}
 finally{busy=false;controls();}
}
async function connect(token){
 if(typeof token!=='string'||!token.trim())throw Error('Kein Zugriffstoken erhalten.');
 await cmsFile(target,token,'GET');accessToken=token;msg('CMS-Verbindung hergestellt. Änderungen können gespeichert werden.');
}
$('login').onclick=async()=>{
 if(!draft||busy||submitted||uncertain)return;
 busy=true;controls();
 try{
  const meta=await oauthMetadata();
  const client=await registerClient(meta,redirectUri);
  const verifier=randomUrlSafe(48),state=randomUrlSafe();
  store(OAUTH,{state,verifier,client,tokenEndpoint:trustedUrl(meta.token_endpoint).href,created:Date.now(),kind:draft.kind});
  const auth=trustedUrl(meta.authorization_endpoint);
  for(const [k,v] of Object.entries({client_id:client,redirect_uri:redirectUri,response_type:'code',scope:'read write',resource:API,state,code_challenge:await challenge(verifier),code_challenge_method:'S256'}))auth.searchParams.set(k,v);
  location.assign(auth.href);
 }catch(e){msg('OAuth nicht verfügbar: '+e.message+' Der manuelle CMS-Weg bleibt verfügbar.');clear(OAUTH);}
 finally{busy=false;controls();}
};
$('token-connect').onclick=async()=>{
 if(!draft||busy||submitted||uncertain)return;
 const token=$('token').value.trim();$('token').value='';busy=true;controls();
 try{await connect(token);}catch(e){msg('Verbindung fehlgeschlagen: '+e.message);}
 finally{busy=false;controls();}
};
$('disconnect').onclick=()=>{accessToken='';$('token').value='';msg('Verbindung getrennt.');controls();};
$('save').onclick=async()=>{
 if(!draft||busy||!accessToken||submitted||uncertain)return;
 busy=true;controls();msg('Aktuelle Revision und vorherigen Import prüfen …');
 try{
  const check=await preflight(target,accessToken,draft.payload);
  if(check.same){submitted=check.sha;store(PENDING,{kind:draft.kind,payload:draft.payload,sha:submitted});msg('Identischer Datenblock bereits im CMS vorhanden.');}
  else{
   const body={revision:check.revision,content:{payload:draft.payload},message:'Redaktion: geprüften '+target.label+' speichern'};
   const idem='ttf-'+randomUrlSafe(24);
   // Mark as uncertain before issuing a write: a lost response must not trigger a second write.
   store(PENDING,{kind:draft.kind,payload:draft.payload,sha:null});uncertain=true;
   const result=await cmsFile(target,accessToken,'PUT',body,idem);
   submitted=commitSha(result.commit);
   if(submitted){uncertain=false;store(PENDING,{kind:draft.kind,payload:draft.payload,sha:submitted});}
   msg('CMS-Speicheranfrage erfolgreich beantwortet. Importstatus wird geprüft.');
  }
 }catch(e){
  if(uncertain&&[400,401,403,404,409,413,422,429].includes(e.status)&&!['operation_in_progress','operation_outcome_unknown'].includes(e.code)){
   uncertain=false;clear(PENDING);
  }
  msg((uncertain?'Speicherausgang unklar; bitte nicht erneut senden. ':'Speicherung nicht erfolgt: ')+e.message);
 }finally{busy=false;controls();}
 if(submitted||uncertain)await checkStatus();
};
$('copy').onclick=async()=>{if(!draft||submitted||uncertain)return;try{await navigator.clipboard.writeText(draft.payload);msg('Datenblock kopiert. Im passenden CMS-Feld speichern.');}catch{$('payload').focus();$('payload').select();msg('Bitte den markierten Datenblock manuell kopieren.');}};
async function init(){
 const query=new URLSearchParams(location.search);
 const callback=query.has('code')||query.has('error');
 // Remove the authorization code from the address bar before any further calls.
 if(callback)history.replaceState(null,'',location.pathname);
 try{
  draft=readDraft(sessionStorage.getItem(DRAFT_KEY));target=targetFor(draft.kind);
  $('kind').textContent=target.label;$('payload').value=draft.payload;$('back').href=target.back;
  $('draft-summary').textContent='Geprüfter Datenblock bereit · Branch main';
  const pending=storage(PENDING);
  if(pending?.kind===draft.kind&&pending.payload===draft.payload){
   submitted=commitSha(pending.sha);uncertain=!submitted;
  }
  controls();
  if(callback){
   const auth=storage(OAUTH);clear(OAUTH);
   if(!auth||auth.kind!==draft.kind||auth.state!==query.get('state')||Date.now()-auth.created>15*60*1000||query.has('error')||!query.get('code'))throw Error('OAuth-Anmeldung abgebrochen, abgelaufen oder nicht eindeutig.');
   busy=true;controls();
   const token=await jsonRequest(trustedUrl(auth.tokenEndpoint).href,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:auth.client,code:query.get('code'),redirect_uri:redirectUri,code_verifier:auth.verifier,resource:API})});
   if(String(token.token_type||'').toLowerCase()!=='bearer')throw Error('Kein Bearer-Zugriffstoken erhalten.');
   await connect(token.access_token);
  }
 }catch(e){msg(e.message);}
 finally{busy=false;controls();}
 if(submitted||uncertain)await checkStatus();
}
init();
