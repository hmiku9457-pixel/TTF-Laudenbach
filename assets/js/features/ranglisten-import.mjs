// Names are suggestions, never automatically counted as appearances.
const normalize=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim();
export function suggestions(text,people){
 const hay=' '+normalize(text)+' ';
 const hits=[];
 for(const p of people){
  const words=normalize(p.name.replace(/\s*\(.*?\)\s*/g,'')).split(' ');
  if(words.length<2)continue;
  const variants=[words.join(' '),[words.at(-1),...words.slice(0,-1)].join(' ')];
  if(variants.some(s=>hay.includes(' '+s+' ')))hits.push(p.name);
 }
 return [...new Set(hits)];
}
export function validateSelection(fixture,names,people,confirmed){
 if(!fixture||!(fixture.status==='fehlt'||fixture.editable))return 'Keine bearbeitbare Begegnung ausgewählt.';
 if(!confirmed)return 'Vollständige tatsächliche TTF-Aufstellung bestätigen.';
 const internal=[fixture.heim,fixture.gast].every(n=>n.toLowerCase().startsWith('ttf laudenbach'));
 if(names.length<3||names.length>(internal?12:6))return 'Für diese Begegnung 3–'+(internal?12:6)+' Spieler auswählen. Sonderfälle separat prüfen.';
 if(new Set(names).size!==names.length||names.some(n=>!people.some(p=>p.name===n&&p.eligible)))return 'Spieler nicht eindeutig zugeordnet.';
 return '';
}
export function payload(season,reports){
 return JSON.stringify({schemaVersion:1,saison:season,reports:[...reports.values()]},null,2);
}
