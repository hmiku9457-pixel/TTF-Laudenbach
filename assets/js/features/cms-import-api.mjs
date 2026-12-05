export const API='https://app.pagescms.org/api/v1';
export const CMS_ORIGIN='https://app.pagescms.org';
export const GH='https://api.github.com/repos/hmiku9457-pixel/TTF-Laudenbach';
export const BASE=API+'/repositories/1197169736/branches/main';
export const TARGETS=Object.freeze({
 screenshot:Object.freeze({label:'Screenshot-Import',file:'screenshot_import',path:'content/screenshot-import/aktuell.json',workflow:'screenshot-import.yml',back:'screenshot-import.html'}),
 rangliste:Object.freeze({label:'Ranglisten-Import',file:'ranglisten_import',path:'content/ranglisten-import/aktuell.json',workflow:'ranglisten-screenshot-import.yml',back:'ranglisten-import.html'})
});
export function targetFor(kind){return Object.hasOwn(TARGETS,kind)?TARGETS[kind]:null;}
export function readDraft(raw){
 const d=JSON.parse(raw||'null');
 if(!d||!targetFor(d.kind)||typeof d.payload!=='string'||!d.payload.trim()||d.payload.length>250000)throw Error('Kein gültiger geprüfter Datenblock vorhanden.');
 const p=JSON.parse(d.payload);
 if(p.schemaVersion!==1)throw Error('Unbekanntes Importformat.');
 if(d.kind==='screenshot'&&(!Array.isArray(p.matches)||!Array.isArray(p.tables)||!(p.matches.length+p.tables.length)))throw Error('Keine geprüften Änderungen vorhanden.');
 if(d.kind==='rangliste'&&(!Array.isArray(p.reports)||!p.reports.length||p.reports.some(r=>r.confirmed!==true)))throw Error('Keine bestätigten Aufstellungen vorhanden.');
 return d;
}
export function trustedUrl(value){
 const url=new URL(value);
 if(url.origin!==CMS_ORIGIN||url.username||url.password||url.hash)throw Error('OAuth-Endpunkt nicht freigegeben.');
 return url;
}
export function randomUrlSafe(bytes=32){
 const b=crypto.getRandomValues(new Uint8Array(bytes));
 return btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export async function challenge(verifier){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export async function jsonRequest(url,options={},fetcher=fetch){
 let response;
 try{response=await fetcher(url,{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',...options});}
 catch{throw Error('Netzwerkzugriff nicht möglich (möglicherweise fehlende Browserfreigabe/CORS).');}
 let body;
 try{body=await response.json();}catch{throw Error('Keine gültige API-Antwort (HTTP '+response.status+').');}
 if(!response.ok){
  const code=body?.error?.code;
  const e=Error('API-Anfrage fehlgeschlagen (HTTP '+response.status+(typeof code==='string'&&/^[a-z_]+$/.test(code)?' · '+code:'')+').');
  e.status=response.status;e.code=code;throw e;
 }
 return body;
}
export async function oauthMetadata(fetcher=fetch){
 const resource=await jsonRequest(CMS_ORIGIN+'/.well-known/oauth-protected-resource/api/v1',{},fetcher);
 if(resource.resource!==API)throw Error('OAuth-Ressource stimmt nicht mit der CMS-API überein.');
 const issuer=trustedUrl(resource.authorization_servers?.[0]);
 const path=issuer.pathname==='/'?'':issuer.pathname;
 const meta=await jsonRequest(CMS_ORIGIN+'/.well-known/oauth-authorization-server'+path,{},fetcher);
 if(meta.issuer!==resource.authorization_servers[0]||!meta.code_challenge_methods_supported?.includes('S256'))throw Error('OAuth mit PKCE/S256 ist nicht bestätigt.');
 for(const k of ['authorization_endpoint','token_endpoint','registration_endpoint'])trustedUrl(meta[k]);
 if(meta.token_endpoint_auth_methods_supported&&!meta.token_endpoint_auth_methods_supported.includes('none'))throw Error('Öffentliche OAuth-Clients werden nicht unterstützt.');
 return meta;
}
export async function registerClient(meta,redirectUri,fetcher=fetch){
 const result=await jsonRequest(trustedUrl(meta.registration_endpoint).href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:'TTF Laudenbach Redaktion',redirect_uris:[redirectUri],grant_types:['authorization_code'],response_types:['code'],token_endpoint_auth_method:'none',scope:'read write'})},fetcher);
 if(typeof result.client_id!=='string'||!result.client_id||result.client_secret|| (result.token_endpoint_auth_method&&result.token_endpoint_auth_method!=='none'))throw Error('CMS unterstützt hier keinen öffentlichen OAuth-Client.');
 return result.client_id;
}
export function cmsFile(target,token,method='GET',body=null,idempotencyKey=null,fetcher=fetch){
 if(!Object.values(TARGETS).includes(target)||!token)throw Error('Keine gültige CMS-Verbindung.');
 const headers={Authorization:'Bearer '+token,Accept:'application/json'};
 if(method==='PUT'){headers['Content-Type']='application/json';headers['Idempotency-Key']=idempotencyKey;}
 return jsonRequest(BASE+'/files/'+target.file,{method,headers,...(body?{body:JSON.stringify(body)}:{})},fetcher);
}
export function filePayload(file,target){
 if(file.path!==target.path||typeof file.revision!=='string'||!file.revision)throw Error('CMS-Datei oder Revision nicht eindeutig.');
 const value=file.content?.payload??(typeof file.source==='string'?JSON.parse(file.source).payload:undefined);
 if(typeof value!=='string')throw Error('CMS-Datenblock nicht lesbar.');
 return value;
}
export function commitSha(value){
 const sha=typeof value==='string'?value:value?.sha;
 return typeof sha==='string'&&/^[0-9a-f]{40}$/i.test(sha)?sha:null;
}
export async function githubCurrent(target,fetcher=fetch){
 const [file,commits]=await Promise.all([
  jsonRequest(GH+'/contents/'+target.path+'?ref=main',{},fetcher),
  jsonRequest(GH+'/commits?sha=main&path='+encodeURIComponent(target.path)+'&per_page=1',{},fetcher)
 ]);
 if(file.encoding!=='base64'||typeof file.content!=='string')throw Error('GitHub-Datenblock nicht lesbar.');
 const bytes=Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
 const payload=JSON.parse(new TextDecoder().decode(bytes)).payload;
 const sha=commitSha(commits?.[0]?.sha);
 if(typeof payload!=='string'||!sha)throw Error('Letzter Import-Commit nicht eindeutig.');
 return {payload,sha};
}
export async function workflowStatus(target,sha,fetcher=fetch){
 if(!commitSha(sha))throw Error('Unbekannter Import-Commit.');
 const data=await jsonRequest(GH+'/actions/workflows/'+target.workflow+'/runs?head_sha='+sha+'&per_page=10',{},fetcher);
 const run=data.workflow_runs?.find(r=>r.head_sha===sha);
 if(!run)return {status:'not_found',conclusion:null};
 return {status:run.status,conclusion:run.conclusion,id:Number.isSafeInteger(run.id)?run.id:null};
}
export async function preflight(target,token,payload,fetcher=fetch){
 const file=await cmsFile(target,token,'GET',null,null,fetcher);
 const previous=filePayload(file,target);
 if(previous===payload){
  const current=await githubCurrent(target,fetcher);
  if(current.payload!==previous)throw Error('CMS und GitHub sind noch nicht synchron.');
  return {same:true,sha:current.sha};
 }
 if(previous.trim()){
  const current=await githubCurrent(target,fetcher);
  if(current.payload!==previous)throw Error('CMS und GitHub sind noch nicht synchron.');
  const run=await workflowStatus(target,current.sha,fetcher);
  if(run.status!=='completed'||run.conclusion!=='success')throw Error('Der vorherige Datenblock ist noch nicht erfolgreich verarbeitet. Erst Importstatus prüfen.');
 }
 return {same:false,revision:file.revision};
}
