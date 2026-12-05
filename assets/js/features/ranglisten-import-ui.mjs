import {suggestions,validateSelection,payload,groupFixtures,autoSelection} from './ranglisten-import.mjs?v=3';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,fn,cls='secondary')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
const fmt=s=>s.split('-').reverse().join('.');
let data=null,current=null,selected=new Set(),automatic=new Set(),manual=new Map(),images=[],busy=false;
const queue=new Map();
function renderFixtures(){
 const box=$('fixtures'),metrics=$('metrics');box.replaceChildren();metrics.replaceChildren();
 const rows=data.begegnungen,completed=rows.filter(g=>g.ergebnis);
 for(const [label,value] of [['Abgeschlossene Spiele',completed.length],['Erfasst / im Master',completed.filter(g=>['erfasst','master'].includes(g.status)).length],['Fehlende Berichte',rows.filter(g=>g.status==='fehlt').length]]){
  const m=el('div',undefined,'rank-metric');m.append(el('small',label),el('strong',String(value)));metrics.append(m);
 }
 const filter=$('filter').value,team=$('team').value;
 const groups=groupFixtures(rows,filter,team);
 if(!groups.length)box.append(el('p','Keine Begegnungen in dieser Auswahl.'));
 const roman=['','I','II','III','IV','V'];
 for(const group of groups){
  const block=el('div',undefined,'fixture-group'),head=el('div',undefined,'fixture-group-head');
  const pending=group.fixtures.filter(g=>g.status==='fehlt'&&!queue.has(g.key)).length;
  const staged=group.fixtures.filter(g=>queue.has(g.key)).length;
  const label=filter==='fehlt'?pending+' offen'+(staged?' · '+staged+' vorgemerkt':''):group.fixtures.length+' Begegnung'+(group.fixtures.length===1?'':'en')+(pending?' · '+pending+' offen':'');
  const actions=el('div',undefined,'fixture-group-actions');
  actions.append(el('span',label,'fixture-group-count'));
  const url=data.spielplanLinks?.[String(group.team)];
  if(typeof url==='string'&&url.startsWith('https://www.mytischtennis.de/')){
   const link=el('a','Spielplan ↗','button secondary fixture-plan-link');
   link.href=url;link.target='_blank';link.rel='noopener noreferrer';
   link.setAttribute('aria-label','Spielplan Herren '+roman[group.team]+' auf myTischtennis öffnen (neuer Tab)');
   link.title='Spielplan auf myTischtennis in neuem Tab öffnen';
   actions.append(link);
  }
  head.append(el('h3','Herren '+roman[group.team]),actions);block.append(head);
  for(const g of group.fixtures){
  const row=el('div',undefined,'fixture'),info=el('div');info.append(el('strong',g.heim+' – '+g.gast),el('small',fmt(g.datum)+(g.teams.length>1?' · Vereinsduell Herren '+g.teams.map(n=>roman[n]).join(' / '):'')));row.append(info,el('span',g.ergebnis||'–','score'));
  const action=el('div');
  if(queue.has(g.key))action.append(button('Vorgemerkt · bearbeiten',()=>open(g)));
  else if(g.status==='fehlt'||g.editable)action.append(button(g.editable?'Aufstellung korrigieren':'Importieren',()=>open(g),g.editable?'secondary':''));
  else action.append(el('small',g.status==='master'?'Im Master enthalten':g.status==='erfasst'?'Bereits erfasst':'Ergebnis zuerst importieren',g.status==='ergebnis-fehlt'?'rank-pending':'rank-ready'));
  row.append(action);block.append(row);
  }
  box.append(block);
 }
}
function resetImages(){
 for(const i of images)URL.revokeObjectURL(i.url);
 images=[];$('images').replaceChildren();$('ocr-text').value='';$('suggestions').replaceChildren();$('ocr-status').textContent='';$('recognize').disabled=true;
}
function open(g){
 if(busy)return;
 if(current&&!window.confirm('Aktuellen Entwurf verlassen? Nicht vorgemerkte Eingaben gehen verloren.'))return;
 current=g;selected=new Set(queue.get(g.key)?.players||[]);manual=new Map([...selected].map(n=>[n,true]));automatic=new Set();resetImages();$('confirmed').checked=false;$('search').value='';$('edit-status').textContent='';
 $('current').textContent=g.heim+' – '+g.gast+' · '+fmt(g.datum)+' · '+g.ergebnis;
 if(g.editable&&!queue.has(g.key))$('edit-status').textContent='Korrektur: vollständige Aufstellung erneut auswählen; bisheriger Bericht wird ersetzt, nicht addiert.';
 $('editor').hidden=false;renderPeople();renderSelected();$('editor').scrollIntoView({behavior:'smooth'});
}
function close(){if(busy)return;current=null;selected.clear();automatic.clear();manual.clear();resetImages();$('editor').hidden=true;}
function change(name,on){
 if(busy||!current)return;
 manual.set(name,on);automatic.delete(name);
 if(on)selected.add(name);else selected.delete(name);
 $('confirmed').checked=false;renderPeople();renderSelected();renderSuggestions();
}
function updateConfirmation(){
 const issue=current?validateSelection(current,[...selected],data.spieler,true):'Keine Begegnung ausgewählt.';
 const checked=$('confirmed').checked;
 $('confirmation-card').classList.toggle('is-confirmed',checked&&!issue);
 $('confirmed').disabled=busy||Boolean(issue);
 $('stage').disabled=busy||!checked||Boolean(issue);
 $('confirmation-status').textContent=issue|| (checked?'Aufstellung bestätigt · '+selected.size+' Spieler':'Noch nicht bestätigt · '+selected.size+' Spieler ausgewählt');
}
$('confirmed').onchange=updateConfirmation;
function renderPeople(){
 const box=$('people');box.replaceChildren();const q=$('search').value.trim().toLocaleLowerCase('de');
 const sorted=data.spieler.slice().sort((a,b)=>Number(b.teams.some(t=>current.teams.some(i=>t==='Herren '+i)))-Number(a.teams.some(t=>current.teams.some(i=>t==='Herren '+i)))||a.name.localeCompare(b.name,'de'));
 for(const p of sorted.filter(p=>!q||p.name.toLocaleLowerCase('de').includes(q))){
  const l=el('label',undefined,'person-row'),c=el('input');c.type='checkbox';c.checked=selected.has(p.name);c.disabled=!p.eligible;c.onchange=()=>change(p.name,c.checked);
  const label=el('span',p.name);label.append(el('small',p.eligible?(p.teams.join(', ')||'Historischer Bestand'):'Identität noch nicht eindeutig verifiziert'));l.append(c,label);box.append(l);
 }
}
function renderSelected(){
 $('count').textContent='('+selected.size+')';const box=$('selected');box.replaceChildren();
 if(!selected.size)box.append(el('p','Noch keine Spieler ausgewählt.'));
 for(const name of selected){const row=el('div',undefined,'rank-selected'),info=el('span',name);
  if(automatic.has(name))info.append(el('small','Automatisch erkannt','rank-auto-label'));
  row.append(info,button('Entfernen',()=>change(name,false)));box.append(row);
 }
 updateConfirmation();
}
function renderQueue(){
 const box=$('queue');box.replaceChildren();
 if(!queue.size)box.append(el('p','Noch keine Aufstellungen vorgemerkt.'));
 for(const [key,r] of queue){const g=data.begegnungen.find(g=>g.key===key),row=el('div',undefined,'fixture');const info=el('div');info.append(el('strong',g.heim+' – '+g.gast),el('small',fmt(g.datum)+' · '+r.players.join(', ')));row.append(info,el('span',r.players.length+' Einsätze'),button('Entfernen',()=>{queue.delete(key);renderQueue();renderFixtures();}));box.append(row);}
 $('output').value=queue.size?payload(data.saison,queue):'';$('copy').disabled=!queue.size;$('export-status').textContent='';
}
$('filter').onchange=renderFixtures;$('team').onchange=renderFixtures;$('search').oninput=renderPeople;
$('cancel').onclick=()=>{if(!busy&&window.confirm('Nicht vorgemerkte Eingaben verwerfen?'))close();};
$('stage').onclick=()=>{if(busy)return;const issue=validateSelection(current,[...selected],data.spieler,$('confirmed').checked);if(issue){$('edit-status').textContent=issue;return;}queue.set(current.key,{key:current.key,players:[...selected],confirmed:true,revision:current.revision||null});close();renderQueue();renderFixtures();};
function addFiles(files){
 if(!current||busy)return;let rejected=0;
 for(const f of files){if(images.length>=8||!['image/png','image/jpeg','image/webp'].includes(f.type)||!f.size||f.size>15*1024*1024){rejected++;continue;}const url=URL.createObjectURL(f);images.push({f,url});const fig=el('figure'),img=el('img');img.src=url;img.alt=f.name;fig.append(img,el('figcaption',f.name));$('images').append(fig);}
 $('recognize').disabled=!images.length;$('ocr-status').textContent=images.length+' Bild(er)'+(rejected?' · '+rejected+' abgelehnt':'');
}
$('files').onchange=e=>{addFiles(e.target.files);e.target.value='';};
$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();addFiles(e.dataTransfer.files);};
document.addEventListener('paste',e=>{if(!current||busy)return;const files=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();addFiles(files);}});
$('clear-images').onclick=()=>{if(!busy){resetImages();if(current)showSuggestions();}};
function renderSuggestions(){
 const box=$('suggestions');box.replaceChildren();const names=suggestions($('ocr-text').value,data.spieler);
 box.append(el('p',names.length?automatic.size+' automatisch ausgewählt · '+names.length+' bekannte Namen erkannt. TTF-Zugehörigkeit im Bericht prüfen.':'Keine eindeutigen Namen erkannt. Bitte manuell auswählen.'));
 const row=el('div',undefined,'rank-suggestion');
 for(const name of names){
  const p=data.spieler.find(p=>p.name===name),on=selected.has(name);
  const b=button((on?'✓ ':'+ ')+name,()=>change(name,!on),on?'secondary is-selected':'secondary');
  b.disabled=!p.eligible||busy;b.setAttribute('aria-pressed',String(on));
  if(!p.eligible)b.title='Identität noch nicht eindeutig verifiziert';
  row.append(b);
 }box.append(row);
}
function showSuggestions(){
 if(!current)return;
 const next=autoSelection($('ocr-text').value,data.spieler,manual);
 selected=next.selected;automatic=next.automatic;
 $('confirmed').checked=false;renderPeople();renderSelected();renderSuggestions();
}
$('find-names').onclick=()=>{if(!busy)showSuggestions();};
$('ocr-text').oninput=()=>{if(current&&!busy){$('confirmed').checked=false;updateConfirmation();}};
async function loadOcr(){if(window.Tesseract)return window.Tesseract;await new Promise((resolve,reject)=>{const s=el('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';s.onload=resolve;s.onerror=()=>{s.remove();reject(new Error('OCR-Bibliothek nicht erreichbar'));};document.head.append(s);});return window.Tesseract;}
$('recognize').onclick=async()=>{
 if(!current||busy||!images.length)return;busy=true;$('recognize').disabled=true;$('confirmed').checked=false;updateConfirmation();$('cancel').disabled=true;let worker;
 try{const T=await loadOcr();worker=await T.createWorker('deu+eng',1,{logger:m=>{$('ocr-status').textContent=m.status+(Number.isFinite(m.progress)?' '+Math.round(m.progress*100)+'%':'');}});const texts=[];
  for(const image of images){const img=el('img');img.src=image.url;await img.decode();const factor=Math.min(Math.max(1,1800/img.naturalWidth),3500/img.naturalWidth,4500/img.naturalHeight);const c=el('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*factor));c.height=Math.max(1,Math.round(img.naturalHeight*factor));const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.filter='grayscale(1) contrast(1.2)';ctx.drawImage(img,0,0,c.width,c.height);texts.push((await worker.recognize(c)).data.text);}
  $('ocr-text').value=texts.join('\n\n');showSuggestions();$('ocr-status').textContent='Erkennung abgeschlossen. Namen am Original prüfen.';
 }catch(e){$('ocr-status').textContent='OCR fehlgeschlagen: '+e.message+' – manuelle Auswahl möglich.';}
 finally{try{if(worker)await worker.terminate();}catch{}busy=false;$('recognize').disabled=!images.length;$('cancel').disabled=false;renderSuggestions();updateConfirmation();}
};
$('copy').onclick=async()=>{if(!$('output').value)return;try{await navigator.clipboard.writeText($('output').value);$('export-status').textContent='Kopiert. Im Pages CMS unter Ranglisten-Import speichern.';}catch{$('output').focus();$('output').select();$('export-status').textContent='Bitte markierten Text manuell kopieren.';}};
async function load(){try{const r=await fetch('../assets/data/ranglistenImportStatus.json',{cache:'no-store'});if(!r.ok)throw Error('Abgleichdaten fehlen');data=await r.json();if(data.schemaVersion!==1||!Array.isArray(data.begegnungen)||!Array.isArray(data.spieler))throw Error('Ungültige Abgleichdaten');$('load-status').textContent='Saison '+data.saison+' · Master '+fmt(data.masterStichtag);renderFixtures();renderQueue();}catch(e){$('load-status').textContent='Laden fehlgeschlagen: '+e.message;}}
load();
