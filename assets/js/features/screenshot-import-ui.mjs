import {TEAMS,FIELDS,parseGames,parseTables,buildBatch,exportBatch,applyDraftEdits,scoreDifference,applyGameEdits} from './screenshot-import.mjs?v=8';
const $=id=>document.getElementById(id);
const schedules={},tables={},items=[];
let ready=false,busy=false,batch=null;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const teamLabel=t=>t.replace(/(\D+)(\d+)/,'$1 $2');
function invalidate(){batch=null;$('review').checked=false;$('review').disabled=true;$('copy').disabled=true;$('output').value='';$('preview').textContent='Änderungen noch nicht geprüft. Bitte „Änderungen prüfen“ wählen.';$('exportStatus').textContent='';}
function buttons(){$('recognize').disabled=!ready||busy||!items.length;$('recognize').title=busy?'Texterkennung läuft':!ready?'Spielpläne und Tabellen sind noch nicht geladen':!items.length?'Zuerst mindestens einen Screenshot hinzufügen':'';$('clear').disabled=busy||!items.length;$('parse').disabled=!ready||busy||!items.some(i=>i.text.value.trim());$('files').disabled=busy;items.forEach(i=>{i.remove.disabled=busy;i.text.disabled=busy;i.team.disabled=busy;i.kind.disabled=busy;i.draftBox.querySelectorAll('input,button').forEach(e=>e.disabled=busy);});}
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
  const message=el('small','Noch nicht analysiert.');const draftBox=el('div',undefined,'draft-box');right.append(title,controls,text,message);card.append(left,right,draftBox);$('images').append(card);
  const item={file:f,card,url,img,team,kind,text,message,remove,draftBox,edits:new Map(),gameEdits:Object.create(null),confirmedDates:Object.create(null)};items.push(item);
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
async function prepare(item,strong=false){
 await item.img.decode();
 const w=item.img.naturalWidth,h=item.img.naturalHeight;
 if(!w||!h)throw new Error('Ungültiges Bild');
 const factor=Math.min(Math.max(1,1800/w),3500/w,4500/h);
 const canvas=el('canvas');canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
 const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.filter=strong?'none':'grayscale(1) contrast(1.15)';ctx.drawImage(item.img,0,0,canvas.width,canvas.height);
 if(strong){
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),d=pixels.data;
  // Darken faint grey/blue text on near-white screenshots without thresholding thin strokes.
  for(let i=0;i<d.length;i+=4){const gray=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];const v=Math.round(Math.max(0,Math.min(255,(gray-100)*255/145)));d[i]=d[i+1]=d[i+2]=v;}
  ctx.putImageData(pixels,0,0);
 }
 return canvas;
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
   try{
    const canvas=await prepare(item);const {data}=await worker.recognize(canvas);
    let chosen=data;
    const first=item.kind.value==='games'?null:parseTables(data.text,tables,item.team.value);
    if(first?.draft?.problem || (item.kind.value==='tables'&&!first?.tables.length) || (item.kind.value==='auto'&&!first?.tables.length&&/mannschaft.*(?:spiele|punkte)/i.test(data.text))){
      const enhanced=await prepare(item,true);
      try{
        const second=(await worker.recognize(enhanced)).data;
        const assess=d=>{
          const p=parseTables(d.text,tables,item.team.value);
          if(p.tables.length)return 10000-(p.repairs?.length||0);
          if(!p.draft)return 0;
          return p.draft.recognizedCount*100-p.draft.rows.reduce((n,r)=>n+FIELDS.filter(k=>!r[k]).length*10,0)-(p.repairs?.length||0);
        };
        if(assess(second)>assess(data))chosen=second;
      }catch(e){/* Retain the successful first pass if enhancement fails. */}
    }
    item.text.value=chosen.text;item.message.textContent='OCR-Konfidenz: '+Math.round(chosen.confidence)+' % – bitte Original vergleichen.';
   }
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
const headers=['Rang','Mannschaft','Beg.','S','U','N','Spiele','+/-','Punkte'];
function renderDraft(item,draft){
 const box=item.draftBox;box.replaceChildren();if(!draft)return;
 let manual=item.edits.get(draft.team);
 if(!manual){manual=Object.create(null);item.edits.set(draft.team,manual);}
 box.append(el('h3','Tabellenentwurf · '+teamLabel(draft.team)));
 box.append(el('p','Eingaben bleiben bei erneutem Prüfen erhalten. Gelbe Felder sind unlesbar, rote Felder müssen korrigiert werden. Die Spieledifferenz wird immer automatisch aus dem Spielverhältnis berechnet.'));
 if(draft.issues?.length){
  const notice=el('div',undefined,'warning');notice.append(el('strong','Bitte korrigieren:'));
  const ul=el('ul');for(const issue of draft.issues)ul.append(el('li',(issue.team?issue.team+': ':'')+issue.message));notice.append(ul);box.append(notice);
 }
 const wrap=el('div',undefined,'draft-table-wrap'),table=el('table',undefined,'draft-table'),thead=el('thead'),tr=el('tr');
 for(const h of headers){const th=el('th',h);th.scope='col';tr.append(th);}
 thead.append(tr);table.append(thead);const body=el('tbody');
 for(const entry of draft.entries){
  const row=entry.row,line=el('tr'),inputs={};
  if(entry.repairs.length)line.classList.add('draft-review');
  for(const [index,k] of FIELDS.entries()){
   const td=el('td');td.dataset.label=headers[index];td.dataset.field=k;
   if(k==='mannschaft'){
    td.append(el('span',row[k],'draft-team'));
    if(entry.repairs.length){
      const note=el('details',undefined,'draft-note');note.append(el('summary','OCR-Hinweise'),el('span',entry.repairs.join(' · ')));
      td.append(note);if(entry.raw)td.title=entry.raw;
    }
   }else {
    const input=el('input');input.type='text';input.value=row[k]||'';input.setAttribute('aria-label',row.mannschaft+' – '+k);input.className='draft-input';input.maxLength=10;
    input.autocomplete='off';input.spellcheck=false;input.inputMode=['spiele','punkte','spieleDifferenz'].includes(k)?'text':'numeric';
    if(!row[k])input.classList.add('draft-missing');
    const problems=(draft.issues||[]).filter(issue=>issue.team===row.mannschaft&&issue.fields.includes(k));
    if(problems.length){input.classList.add('draft-invalid');input.setAttribute('aria-invalid','true');input.title=problems.map(issue=>issue.message).join(' · ');}
    if(k==='spieleDifferenz'){input.readOnly=true;input.tabIndex=-1;input.classList.add('draft-derived');input.title='Automatisch berechnet: gewonnene minus verlorene Spiele';}
    if(k!=='spieleDifferenz'&&Object.hasOwn(manual[row.mannschaft]||{},k))input.classList.add('draft-edited');
    if(k!=='spieleDifferenz')input.addEventListener('input',()=>{
     const changed=manual[row.mannschaft]||(manual[row.mannschaft]=Object.create(null));
     changed[k]=input.value;
     input.classList.toggle('draft-missing',!input.value.trim());input.classList.add('draft-edited');
     input.classList.remove('draft-invalid');input.removeAttribute('aria-invalid');
     if(k==='spiele'){
      const value=scoreDifference(input.value),field=inputs.spieleDifferenz;
      field.value=value;field.classList.toggle('draft-missing',!value);
      field.classList.remove('draft-invalid');field.removeAttribute('aria-invalid');
     }
     invalidate();
    });
    inputs[k]=input;td.append(input);
   }
   line.append(td);
  }
  body.append(line);
 }
 table.append(body);wrap.append(table);box.append(wrap);
 const actions=el('div',undefined,'actions'),apply=el('button','Änderungen prüfen','secondary'),reset=el('button','Manuelle Korrekturen zurücksetzen','secondary');
 apply.type=reset.type='button';apply.onclick=()=>parse();
 reset.onclick=()=>{if(Object.keys(manual).length&&!window.confirm('Manuelle Korrekturen dieser Tabelle verwerfen?'))return;item.edits.delete(draft.team);parse();};
 actions.append(apply,reset);box.append(actions);
}
const displayDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('.'):value;
function renderGames(item,games){
 if(!games?.length)return;
 const box=item.draftBox;
 box.append(el('h3','Erkannte Begegnungen · '+games.length));
 box.append(el('p','Unvollständige Ergebnisse ergänzen. Terminänderungen direkt in der Datumsspalte bestätigen. Eingaben bleiben beim erneuten Prüfen erhalten.'));
 const wrap=el('div',undefined,'draft-table-wrap'),table=el('table',undefined,'draft-table game-draft-table'),thead=el('thead'),tr=el('tr');
 const labels=['Datum','Heim','Gast','Bisher','OCR / Ergebnis','Status'];
 for(const h of labels){const th=el('th',h);th.scope='col';tr.append(th);}
 thead.append(tr);table.append(thead);const body=el('tbody');
 for(const g of games){
  const line=el('tr');
  const dateCell=el('td',undefined,'game-date-cell');dateCell.dataset.label=labels[0];
  let dateCheck=null,dateLabel=null,dateChange=null;
  if(g.previousDatum){
    dateChange=el('div',undefined,'game-date-change');
    const before=el('span',displayDate(g.previousDatum),'game-date-old');
    before.title='Bisheriger Termin';
    const after=el('strong',displayDate(g.datum),'game-date-new');after.title='Termin laut Screenshot';
    const dates=el('div',undefined,'game-date-pair');
    const arrow=el('span','→','game-date-arrow');arrow.setAttribute('aria-hidden','true');
    dates.append(before,arrow,after);
    const label=el('label',undefined,'date-confirm');dateCheck=el('input');dateCheck.type='checkbox';dateCheck.checked=g.dateConfirmed;
    dateCheck.setAttribute('aria-label',g.heim+' – '+g.gast+': Terminänderung von '+displayDate(g.previousDatum)+' auf '+displayDate(g.datum)+' bestätigen');
    dateLabel=el('span');label.append(dateCheck,dateLabel);dateChange.append(dates,label);dateCell.append(dateChange);
  }else dateCell.textContent=displayDate(g.datum);
  line.append(dateCell);
  for(const [index,value] of [g.heim,g.gast,g.old||'–'].entries()){
   const td=el('td',value);td.dataset.label=labels[index+1];line.append(td);
  }
  const td=el('td');td.dataset.label=labels[4];
  const input=el('input');input.type='text';input.value=g.value||'';input.className='draft-input';input.placeholder='9:1';input.maxLength=10;input.setAttribute('aria-label',g.heim+' – '+g.gast+' Ergebnis');
  td.append(input);line.append(td);
  const status=el('td');status.dataset.label=labels[5];
  const statusText=el('span',undefined,'game-status');statusText.setAttribute('aria-live','polite');status.append(statusText);line.append(status);
  function refresh(){
    const next=applyGameEdits({drafts:[g],warnings:[]},item.gameEdits,item.confirmedDates).drafts[0];
    line.classList.toggle('draft-review',Boolean(next.issue));
    input.classList.toggle('draft-invalid',Boolean(next.scoreIssue));
    input.classList.toggle('draft-edited',next.manual&&!next.scoreIssue);
    if(next.scoreIssue)input.setAttribute('aria-invalid','true');else input.removeAttribute('aria-invalid');
    if(dateCheck){
      dateCheck.checked=next.dateConfirmed;
      dateChange.classList.toggle('date-confirmed',next.dateConfirmed);
      dateLabel.textContent=next.dateConfirmed?'Bestätigt':'Termin bestätigen';
    }
    const label=next.scoreIssue?(next.ergebnis?'Ergebnis abweichend':'Ergebnis prüfen'):next.dateIssue?'Termin offen':next.old?'Bereits vorhanden':'Importbereit';
    statusText.textContent=label;
    statusText.classList.toggle('game-status-error',Boolean(next.scoreIssue));
    statusText.classList.toggle('game-status-pending',!next.scoreIssue&&Boolean(next.dateIssue));
    statusText.classList.toggle('game-status-ready',!next.issue&&!next.old);
    statusText.title=next.issue||next.note||label;
  }
  input.addEventListener('input',()=>{item.gameEdits[g.id]=input.value;refresh();invalidate();});
  if(dateCheck)dateCheck.addEventListener('change',()=>{if(dateCheck.checked)item.confirmedDates[g.id]=g.previousDatum;else delete item.confirmedDates[g.id];refresh();invalidate();});
  refresh();body.append(line);
 }
 table.append(body);wrap.append(table);box.append(wrap);
 const actions=el('div',undefined,'actions'),check=el('button','Änderungen prüfen','secondary'),reset=el('button','Spielkorrekturen zurücksetzen','secondary');
 check.onclick=()=>parse();reset.onclick=()=>{if((Object.keys(item.gameEdits).length||Object.keys(item.confirmedDates).length)&&!window.confirm('Manuelle Spielkorrekturen verwerfen?'))return;item.gameEdits=Object.create(null);item.confirmedDates=Object.create(null);parse();};actions.append(check,reset);box.append(actions);
}
function tableWithEdits(item,parsed){
 const base=parsed.draft || (parsed.tables.length===1 ? {
   ...parsed.tables[0],entries:parsed.tables[0].rows.map(row=>({row,repairs:[],raw:''})),
   recognizedCount:parsed.tables[0].rows.length,problem:''
 } : null);
 if(!base)return parsed;
 const draft=applyDraftEdits(base,item.edits.get(base.team)||{});
 const notes=draft.entries.flatMap(e=>e.repairs.map(msg=>e.row.mannschaft+': '+msg));
 return {draft,repairs:notes,
   tables:draft.problem?[]:[{team:draft.team,rows:draft.rows.slice().sort((a,b)=>Number(a.rang)-Number(b.rang)),old:draft.old}],
   warnings:draft.problem?[draft.team+': '+draft.recognizedCount+'/'+draft.rows.length+' Mannschaften erkannt – '+draft.problem]:[]};
}
function parse(){
 if(!ready||busy)return;invalidate();
 const results=items.map(i=>{
  const g=i.kind.value!=='tables'?applyGameEdits(parseGames(i.text.value,schedules,i.team.value),i.gameEdits,i.confirmedDates):{matches:[],drafts:[],warnings:[]};
  const t=i.kind.value!=='games'?tableWithEdits(i,parseTables(i.text.value,tables,i.team.value)):{tables:[],warnings:[]};
  renderDraft(i,t.draft);renderGames(i,g.drafts);if(g.drafts?.some(d=>d.issue))i.message.textContent=g.drafts.length+' Begegnungen erkannt – bitte markierte Ergebnisse prüfen.';else if(t.draft?.problem)i.message.textContent=t.draft.recognizedCount+'/'+t.draft.rows.length+' Mannschaften erkannt – bitte Tabellenentwurf vervollständigen.';else if(!g.matches.length&&!t.tables.length)i.message.textContent='Keine eindeutig importierbaren Daten. Bitte Text, Typ und Mannschaft kontrollieren.';
  else i.message.textContent=g.matches.length+' Spiel(e), '+t.tables.length+' Tabelle(n) erkannt. Original vergleichen.';
  return {matches:g.matches,tables:t.tables,warnings:[...g.warnings,...t.warnings],repairs:t.repairs||[],gameDrafts:g.drafts||[],tableDraft:t.draft};
 });
 batch=buildBatch(results);const p=$('preview');p.replaceChildren();
 p.append(el('p',batch.matches.length+' neue Ergebnisse · '+batch.tables.length+' geänderte Tabellen','metric'));
 const overview=el('div',undefined,'import-overview');
 results.forEach((result,index)=>{
  const item=items[index],card=el('div',undefined,'import-summary');
  const pending=result.warnings.length,readyGames=result.matches.filter(g=>g.old!==g.ergebnis).length;
  card.append(el('strong','Screenshot '+(index+1)+' · '+(item.file.name||'Zwischenablage')));
  card.append(el('p',pending?'Noch '+pending+' Hinweis(e) prüfen':readyGames||result.tables.length?'Importbereit (vorbehaltlich Gesamtprüfung)':'Keine neuen Daten erkannt',pending?'summary-pending':'summary-ready'));
  card.append(el('small',result.gameDrafts.length+' Begegnungen · '+readyGames+' neue Ergebnisse · '+result.tables.length+' gültige Tabelle(n)'));
  if(pending){
    const ul=el('ul');for(const w of result.warnings)ul.append(el('li',w));card.append(ul);
  }
  const jump=el('button',pending?'Zum Screenshot / Fehler':'Zum Screenshot','secondary');jump.onclick=()=>{const target=item.draftBox.querySelector('.draft-invalid')||item.draftBox.querySelector('.game-date-change:not(.date-confirmed)')||item.card;target.scrollIntoView({behavior:'smooth',block:'center'});};card.append(jump);
  if(result.repairs.length){const d=el('details',undefined,'summary-repairs');d.append(el('summary',result.repairs.length+' automatische OCR-Korrekturen / Hinweise anzeigen'));const ul=el('ul');for(const r of result.repairs)ul.append(el('li',r));d.append(ul);card.append(d);}
  overview.append(card);
 });
 p.append(overview);
 const localWarnings=new Set(results.flatMap(r=>r.warnings));
 const globalWarnings=batch.warnings.filter(w=>!localWarnings.has(w));
 if(globalWarnings.length){const warn=el('div',undefined,'warning');warn.append(el('strong','Konflikte zwischen Screenshots'));const ul=el('ul');for(const w of globalWarnings)ul.append(el('li',w));warn.append(ul);p.append(warn);}
 if(batch.warnings.length&&(batch.matches.length||batch.tables.length))p.append(el('p','Nur die unten aufgelisteten gültigen Änderungen werden übernommen. Offene Hinweise werden nicht importiert.','warning'));
 if(batch.matches.length)p.append(renderTable(['Mannschaft','Datum','Heim','Gast','Bisher','Neu'],batch.matches.map(g=>[teamLabel(g.team),g.previousDatum?displayDate(g.previousDatum)+' → '+displayDate(g.datum):displayDate(g.datum),g.heim,g.gast,g.old||'–',g.ergebnis])));
 for(const t of batch.tables){p.append(el('h3','Ligatabelle '+teamLabel(t.team)+(t.team==='Herren2'?' / Herren 3':'')));p.append(renderTable(['Rang','Mannschaft','Partien','S','U','N','Spiele','Diff.','Punkte'],t.rows.map(r=>FIELDS.map(k=>r[k]))));}
 if(!batch.matches.length&&!batch.tables.length)p.append(el('p','Keine neuen, eindeutig zugeordneten Änderungen.'));
 $('review').disabled=!batch.matches.length&&!batch.tables.length;
}
$('parse').onclick=parse;
$('review').onchange=()=>{const valid=Boolean(batch&&$('review').checked&&(batch.matches.length||batch.tables.length));$('copy').disabled=!valid;$('output').value=valid?exportBatch(batch):'';$('exportStatus').textContent='';};
$('copy').onclick=async()=>{if(!$('output').value)return;try{await navigator.clipboard.writeText($('output').value);$('exportStatus').textContent='Kopiert. Jetzt im CMS einfügen und speichern.';}catch{$('output').focus();$('output').select();$('exportStatus').textContent='Automatisches Kopieren nicht verfügbar. Bitte den markierten Text manuell kopieren.';}};
async function load(){
 try{await Promise.all(TEAMS.map(async t=>{for(const [prefix,target] of [['spiele',schedules],['tabelle',tables]]){const r=await fetch('../assets/data/'+prefix+t+'.json',{cache:'no-store'});if(!r.ok)throw new Error(prefix+t+' nicht verfügbar');const data=await r.json();if(!Array.isArray(data))throw new Error('Ungültige Daten');target[t]=data;}}));ready=true;$('status').textContent=items.length?items.length+' Screenshot(s) bereit. Texterkennung starten.':'Spielpläne und Tabellen geladen. Screenshots auswählen.';buttons();}
 catch(e){$('status').textContent='Daten konnten nicht geladen werden: '+e.message+' – Seite neu laden.';buttons();}
}
load();
