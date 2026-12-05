// Conservative OCR parsers. Never infer a score or invent a fixture.
export const TEAMS = ['Herren1','Herren2','Herren3','Herren4','Herren5','Jugend1','Jugend2'];
export const FIELDS = ['rang','mannschaft','partien','siege','unentschieden','niederlagen','spiele','spieleDifferenz','punkte'];
export const norm = s => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[|]/g,' ').replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export const isoDate = s => { const m=String(s).match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/); return m ? m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0') : String(s).slice(0,10); };
export const matchKey = g => [isoDate(g.datum),norm(g.heim),norm(g.gast)].join('|');
export const canonical = t => t==='Herren3'?'Herren2':t;
const validScore = s => /^\d{1,2}:\d{1,2}$/.test(s) && s.split(':').map(Number).every(n=>n<=20) && s!=='0:0';
const signature = rows => rows.map(r=>norm(r.mannschaft)).sort().join('|');
const lines = text => String(text).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
const today = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };
function dateMatches(iso,m) {
  if(!m) return false;
  const [year,month,day]=iso.split('-');
  return Number(day)===Number(m[1]) && Number(month)===Number(m[2]) && (!m[3] || year.endsWith(m[3]));
}
export function parseGames(text,schedules,scope='auto',now=today()) {
  const fixtures=TEAMS.filter(t=>scope==='auto'||scope===t).flatMap(team=>(schedules[team]||[]).map(g=>({...g,team})));
  const matches=[], warnings=[];
  let date=null;
  for(const raw of lines(text)){
    const line=norm(raw);
    const explicit=line.match(/(?:^|\s)(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4}|\d{2})?(?=\s|$)/);
    if(explicit) date=explicit;
    if(!date || !/\d\s*:\s*\d/.test(line)) continue;
    const candidates=[];
    for(const g of fixtures){
      if(!dateMatches(isoDate(g.datum),date) || isoDate(g.datum)>now) continue;
      const pattern=new RegExp('(?:^| )'+esc(norm(g.heim))+' (?:- )?'+esc(norm(g.gast))+' (\\d{1,2})\\s*:\\s*(\\d{1,2})(?=\\s|$)');
      const m=line.match(pattern);
      if(!m) continue;
      const ergebnis=Number(m[1])+':'+Number(m[2]);
      if(validScore(ergebnis)) candidates.push({team:g.team,datum:isoDate(g.datum),heim:g.heim,gast:g.gast,ergebnis,old:g.ergebnis||''});
    }
    const unique=[...new Map(candidates.map(g=>[canonical(g.team)+'|'+matchKey(g),g])).values()];
    if(unique.length===1) matches.push(unique[0]);
    else if(unique.length>1) warnings.push('Mehrdeutige Begegnung: '+raw);
    else if(line.includes('ttf laudenbach') && /\d{1,2}\s*:\s*\d{1,2}\s*$/.test(line)) warnings.push('Nicht sicher zugeordnet: '+raw);
  }
  return {matches,warnings};
}
export function validateTable(rows,previous){
  if(!previous?.length || rows.length!==previous.length || signature(rows)!==signature(previous)) return 'Unvollständige oder abweichende Mannschaftsliste';
  const ranks=new Set(), names=new Set(), old=new Map(previous.map(r=>[norm(r.mannschaft),r]));
  for(const r of rows){
    if(!FIELDS.every(k=>typeof r[k]==='string'&&r[k].trim())) return 'Fehlende Tabellenwerte';
    const rank=Number(r.rang), name=norm(r.mannschaft);
    if(!/^\d+$/.test(r.rang)||rank<1||rank>rows.length||ranks.has(rank)||names.has(name)) return 'Doppelte oder ungültige Platzierung';
    ranks.add(rank);names.add(name);
    if(!['partien','siege','unentschieden','niederlagen'].every(k=>/^\d{1,2}$/.test(r[k]))) return 'Ungültige Anzahl Partien';
    if(Number(r.partien)!==Number(r.siege)+Number(r.unentschieden)+Number(r.niederlagen)) return 'Partien stimmen nicht mit S/U/N überein';
    if(!/^\d{1,3}:\d{1,3}$/.test(r.spiele)||!/^\d{1,3}:\d{1,3}$/.test(r.punkte)||!(/^[+-]?\d{1,3}$/).test(r.spieleDifferenz)) return 'Ungültige Spiele, Differenz oder Punkte';
    const [a,b]=r.spiele.split(':').map(Number);
    if(a-b!==Number(r.spieleDifferenz)) return 'Spieledifferenz stimmt nicht';
    const p=old.get(name);
    if(['partien','siege','unentschieden','niederlagen'].some(k=>Number(r[k])<Number(p[k]))) return 'Älterer oder widersprüchlicher Tabellenstand';
    const [pa,pb]=p.spiele.split(':').map(Number);
    if(a<pa||b<pb) return 'Älterer oder widersprüchlicher Spielestand';
  }
  return '';
}
export function parseTables(text,tables,scope='auto'){
  const rawRows=[];
  for(const raw of lines(text)){
    // click-TT: Rang, Name, Partien, S, U, N, Spiele, Differenz, Punkte.
    const m=raw.replace(/[–—−]/g,'-').replace(/\s*:\s*/g,':').match(/^(\d{1,2})[.)]?\s+(.+?)\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,3}:\d{1,3})\s+([+-]?\s*\d{1,3})\s+(\d{1,3}:\d{1,3})\s*$/);
    if(!m) continue;
    const [,rang,mannschaft,partien,siege,unentschieden,niederlagen,spiele,diff,punkte]=m;
    const n=Number(diff.replace(/\s/g,''));
    rawRows.push({rang,mannschaft,partien,siege,unentschieden,niederlagen,spiele,spieleDifferenz:n>0?'+'+n:String(n),punkte});
  }
  if(!rawRows.length) return {tables:[],warnings:[]};
  const candidates=[], problems=[];
  for(const team of TEAMS.filter(t=>scope==='auto'||scope===t)){
    const previous=tables[team]||[];
    const names=new Map(previous.map(r=>[norm(r.mannschaft),r.mannschaft]));
    const relevant=rawRows.filter(r=>names.has(norm(r.mannschaft)));
    const rows=relevant.map(r=>({...r,mannschaft:names.get(norm(r.mannschaft))})).sort((a,b)=>Number(a.rang)-Number(b.rang));
    const problem=validateTable(rows,previous);
    if(!problem && relevant.length===rawRows.length) candidates.push({team:canonical(team),rows,old:previous});
    else if(relevant.length) problems.push({team,count:relevant.length,total:previous.length,problem:problem||'Weitere Tabellenzeilen erkannt'});
  }
  const unique=[...new Map(candidates.map(t=>[t.team,t])).values()];
  if(unique.length===1) return {tables:unique,warnings:[]};
  const best=problems.sort((a,b)=>b.count-a.count)[0];
  return {tables:[],warnings:[unique.length>1?'Tabellenzuordnung mehrdeutig':best?best.team+': '+best.count+'/'+best.total+' Zeilen – '+best.problem:'Keine Tabelle zu den bekannten Mannschaften passend']};
}
export function buildBatch(results){
  const m=new Map(),t=new Map(),badM=new Set(),badT=new Set(),warnings=results.flatMap(r=>r.warnings||[]);
  for(const result of results){
    for(const g of result.matches||[]){
      const k=canonical(g.team)+'|'+matchKey(g);
      if(g.old && g.old!==g.ergebnis){badM.add(k);warnings.push('Vorhandenes Ergebnis weicht ab: '+g.heim+' – '+g.gast);continue;}
      if(m.has(k)&&m.get(k).ergebnis!==g.ergebnis){badM.add(k);warnings.push('Widersprüchliche Screenshots: '+g.heim+' – '+g.gast);}
      m.set(k,g);
    }
    for(const row of result.tables||[]){
      const k=canonical(row.team);
      if(t.has(k)&&JSON.stringify(t.get(k).rows)!==JSON.stringify(row.rows)){badT.add(k);warnings.push('Widersprüchliche Tabellen: '+k);}
      t.set(k,row);
    }
  }
  const matches=[...m].filter(([k,g])=>!badM.has(k)&&g.old!==g.ergebnis).map(([,g])=>g);
  const tables=[...t].filter(([k,row])=>!badT.has(k)&&JSON.stringify(row.rows)!==JSON.stringify(row.old)).map(([,row])=>row);
  return {matches,tables,warnings:[...new Set(warnings)],unchanged:m.size+t.size-matches.length-tables.length-badM.size-badT.size};
}
export function exportBatch(batch){
  return JSON.stringify({schemaVersion:1,matches:batch.matches.map(({team,datum,heim,gast,ergebnis})=>({team,datum,heim,gast,ergebnis})),tables:batch.tables.map(({team,rows})=>({team,rows}))},null,2);
}
