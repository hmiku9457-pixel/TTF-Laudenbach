import {TEAMS,FIELDS,parseGames,parseTables,buildBatch,exportBatch} from './screenshot-import.mjs';
const $=id=>document.getElementById(id);
const schedules={},tables={},items=[];
let ready=false,busy=false,batch=null;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const teamLabel=t=>t.replace(/(\D+)(\d+)/,'$1 $2');
function invalidate(){batch=null;$('review').checked=false;$('review').disabled=true;$('copy').disabled=true;$('output').value='';$('preview').textContent='Bitte Text erneut auswerten.';$('exportStatus').textContent='';}
function buttons(){$('recognize').disabled=!ready||busy||!items.length;$('clear').disabled=busy||!items.length;$('parse').disabled=!ready||busy||!items.some(i=>i.text.value.trim());$('files').disabled=busy;items.forEach(i=>{i.remove.disabled=busy;i.text.disabled=busy;i.team.disabled=busy;i.kind.disabled=busy;});}
function select(label,values){const l=el('label',label),s=el('select');for(const [v,t] of values){const o=el('option',t);o.value=v;s.append(o);}l.append(s);return [l,s];}
function addFiles(files){
 if(busy)return;
 let rejected=0;
 for(const f of files){
  if(items.length>=12||!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>15*1024*1024||!f.size){rejected++;continue;}
  const card=el('article',undefined,'image-card'),left=el('div'),right=el('div'),img=el('img'),url=URL.createObjectURL(f);img.src=url;img.alt='Screenshot '+f.name;left.append(img);
  const title=el('h3',f.name||'Zwischenablage'),remove=el('button','Entfernen','secondary'),controls=el('div',undefined,'controls');
  const [teamLabelNode,team]=select('Mannschaft / Liga',[['auto','Automatisch'],...TEAMS.map(t=>[t,teamLabel(t)])]);
  const [kindLabel,kind]=select('Inhalt',[['auto','Automatisch'],['games','Spielergebnisse'],['tables','Ligatabelle']]);
  controls.append(teamLabelNode,kindLabel,remove);
  const text=el('textarea');text.rows=7;text.placeholder='Erkannter Text; bei Bedarf korrigierbar';text.setAttribute('aria-label','OCR-Text '+f.name);
  const message=el('small','Noch nicht analysiert.');right.append(title,controls,text,message);card.append(left,right);$('images').append(card);
  const item={file:f,card,url,img,team,kind,text,message,remove};items.push(item);
  remove.onclick=()=>{URL.revokeObjectURL(url);items.splice(items.indexOf(item),1);card.remove();invalidate();buttons();};
  for(const input of [team,kind,text])input.addEventListener('input',()=>{invalidate();buttons();});
 }
 invalidate();buttons();$('status').textContent=items.length+' Screenshot(s) hinzugefügt.'+(rejected?' '+rejected+' Datei(en) abgelehnt.':'');
}
$('files').onchange=e=>{addFiles(e.target.files);e.target.value='';};
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('drag');};
$('drop').ondragleave=()=>$('drop').classList.remove('drag');
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');addFiles(e.dataTransfer.files);};
document.addEventListener('paste',e=>{const images=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));if(images.length&&!busy){e.preventDefault();addFiles(images);}});
$('clear').onclick=()=>{for(const i of items)URL.revokeObjectURL(i.url);items.length=0;$('images').replaceChildren();invalidate();buttons();$('status').textContent='Keine Screenshots ausgewählt.';};
async function loadOcr(){
 if(window.Tesseract)return window.Tesseract;
 await new Promise((resolve,reject)=>{const s=el('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';s.onload=resolve;s.onerror=()=>{s.remove();reject(new Error('OCR-Bibliothek konnte nicht geladen werden.'));};document.head.append(s);});
 if(!window.Tesseract)throw new Error('OCR-Bibliothek fehlt.');return window.Tesseract;
}
async function prepare(item){
 await item.img.decode();
 const w=item.img.naturalWidth,h=item.img.naturalHeight;
 if(!w||!h)throw new Error('Ungültiges Bild');
 const factor=Math.min(Math.max(1,1800/w),3500/w,4500/h);
 const canvas=el('canvas');canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
 const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.filter='grayscale(1) contrast(1.15)';ctx.drawImage(item.img,0,0,canvas.width,canvas.height);return canvas;
}
$('recognize').onclick=async()=>{
 if(busy||!ready)return;busy=true;invalidate();buttons();let worker;
 try{
  $('status').textContent='Texterkennung wird initialisiert …';
  const T=await loadOcr();let current=0;
  worker=await T.createWorker('deu+eng',1,{logger:m=>{$('status').textContent='Bild '+Math.max(1,current)+'/'+items.length+': '+m.status+(Number.isFinite(m.progress)?' '+Math.round(m.progress*100)+'%':'');}});
  await worker.setParameters({tessedit_pageseg_mode:T.PSM.SINGLE_BLOCK,preserve_interword_spaces:'1'});
  for(const item of items){
   current++;
   try{const canvas=await prepare(item);const {data}=await worker.recognize(canvas);item.text.value=data.text;item.message.textContent='OCR-Konfidenz: '+Math.round(data.confidence)+' % – bitte Original vergleichen.';}
   catch(e){item.message.textContent='Fehler: '+e.message;}
  }
  $('status').textContent='Texterkennung abgeschlossen. Bitte Vorschau prüfen.';
 }catch(e){$('status').textContent='Texterkennung fehlgeschlagen: '+e.message+' – Text kann auch manuell eingefügt werden.';}
 finally{try{if(worker)await worker.terminate();}catch{}busy=false;buttons();if(items.some(i=>i.text.value.trim()))parse();}
};
function renderTable(headers,rows){
 const wrap=el('div',undefined,'table-wrap'),table=el('table'),thead=el('thead'),tr=el('tr');
 for(const h of headers){const th=el('th',h);th.scope='col';tr.append(th);}thead.append(tr);table.append(thead);
 const body=el('tbody');for(const row of rows){const tr=el('tr');for(const value of row)tr.append(el('td',value));body.append(tr);}table.append(body);wrap.append(table);return wrap;
}
function parse(){
 if(!ready||busy)return;invalidate();
 const results=items.map(i=>{
  const g=i.kind.value!=='tables'?parseGames(i.text.value,schedules,i.team.value):{matches:[],warnings:[]};
  const t=i.kind.value!=='games'?parseTables(i.text.value,tables,i.team.value):{tables:[],warnings:[]};
  if(!g.matches.length&&!t.tables.length)i.message.textContent='Keine eindeutig importierbaren Daten. Bitte Text, Typ und Mannschaft kontrollieren.';
  else i.message.textContent=g.matches.length+' Spiel(e), '+t.tables.length+' Tabelle(n) erkannt. Original vergleichen.';
  return {matches:g.matches,tables:t.tables,warnings:[...g.warnings,...t.warnings]};
 });
 batch=buildBatch(results);const p=$('preview');p.replaceChildren();
 p.append(el('p',batch.matches.length+' neue Ergebnisse · '+batch.tables.length+' geänderte Tabellen','metric'));
 if(batch.warnings.length){const warn=el('div',undefined,'warning');warn.append(el('strong','Nicht übernommen / zu prüfen'));const ul=el('ul');for(const w of batch.warnings)ul.append(el('li',w));warn.append(ul);p.append(warn);}
 if(batch.matches.length)p.append(renderTable(['Mannschaft','Datum','Heim','Gast','Bisher','Neu'],batch.matches.map(g=>[teamLabel(g.team),g.datum,g.heim,g.gast,g.old||'–',g.ergebnis])));
 for(const t of batch.tables){p.append(el('h3','Ligatabelle '+teamLabel(t.team)+(t.team==='Herren2'?' / Herren 3':'')));p.append(renderTable(['Rang','Mannschaft','Partien','S','U','N','Spiele','Diff.','Punkte'],t.rows.map(r=>FIELDS.map(k=>r[k]))));}
 if(!batch.matches.length&&!batch.tables.length)p.append(el('p','Keine neuen, eindeutig zugeordneten Änderungen.'));
 $('review').disabled=!batch.matches.length&&!batch.tables.length;
}
$('parse').onclick=parse;
$('review').onchange=()=>{const valid=Boolean(batch&&$('review').checked&&(batch.matches.length||batch.tables.length));$('copy').disabled=!valid;$('output').value=valid?exportBatch(batch):'';$('exportStatus').textContent='';};
$('copy').onclick=async()=>{if(!$('output').value)return;try{await navigator.clipboard.writeText($('output').value);$('exportStatus').textContent='Kopiert. Jetzt im CMS einfügen und speichern.';}catch{$('output').focus();$('output').select();$('exportStatus').textContent='Automatisches Kopieren nicht verfügbar. Bitte den markierten Text manuell kopieren.';}};
async function load(){
 try{await Promise.all(TEAMS.map(async t=>{for(const [prefix,target] of [['spiele',schedules],['tabelle',tables]]){const r=await fetch('../assets/data/'+prefix+t+'.json',{cache:'no-store'});if(!r.ok)throw new Error(prefix+t+' nicht verfügbar');const data=await r.json();if(!Array.isArray(data))throw new Error('Ungültige Daten');target[t]=data;}}));ready=true;$('status').textContent='Spielpläne und Tabellen geladen. Screenshots auswählen.';buttons();}
 catch(e){$('status').textContent='Daten konnten nicht geladen werden: '+e.message+' – Seite neu laden.';}
}
load();
