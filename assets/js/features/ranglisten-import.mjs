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

export function groupFixtures(rows,filter='fehlt',team='all'){
 const groups=new Map();
 for(const g of rows){
  if(filter!=='all'&&g.status!==filter)continue;
  if(team!=='all'&&!g.teams.includes(Number(team)))continue;
  // A club derby is one encounter. In the all-team view list it once,
  // under the lower team number; a team filter can find it on either side.
  const owner=team==='all'?Math.min(...g.teams):Number(team);
  if(!groups.has(owner))groups.set(owner,[]);
  groups.get(owner).push(g);
 }
 return [...groups].sort(([a],[b])=>a-b).map(([team,fixtures])=>({team,fixtures:fixtures.sort((a,b)=>a.datum.localeCompare(b.datum)||a.heim.localeCompare(b.heim,'de')||a.gast.localeCompare(b.gast,'de'))}));
}
