// Runtime smoke test of actual UI event handlers with a minimal DOM double.
import assert from 'node:assert/strict';
class Element {
  constructor(tag='div'){
    this.tagName=tag;this.children=[];this.value='';this.textContent='';this.disabled=false;
    this.listeners={};this.dataset={};this.attrs={};this.checked=false;
    this.classList={add(){},remove(){},toggle(){}};
  }
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
  querySelectorAll(){return [];}
  remove(){}
}
const ids=['review','copy','output','preview','exportStatus','recognize','clear','parse','files','status','images','drop'];
const nodes=Object.fromEntries(ids.map(id=>[id,new Element()]));
const listeners={};
const doc={
  getElementById:id=>nodes[id],
  createElement:tag=>new Element(tag),
  addEventListener:(type,fn)=>{listeners[type]=fn;}
};
let release;
const waiting=new Promise(resolve=>{release=resolve;});
const fixture={datum:'Fr., 20.11.2026',heim:'TTF Laudenbach II',gast:'SC Buchenbach III',ergebnis:null};
const fetchMock=async url=>{await waiting;return {ok:true,json:async()=>url.endsWith('spieleHerren2.json')?[fixture]:[]};};
globalThis.document=doc;
globalThis.fetch=fetchMock;
globalThis.URL.createObjectURL=()=> 'blob:test';
globalThis.URL.revokeObjectURL=()=>{};
await import('../assets/js/features/screenshot-import-ui.mjs');
const file={name:'table.png',type:'image/png',size:100};
const selectFile=()=>nodes.files.onchange({target:{files:[file],value:'test'}});
selectFile();
assert.equal(nodes.images.children.length,1);
assert.equal(nodes.recognize.disabled,true,'Before data load OCR must be disabled');
release();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(nodes.recognize.disabled,false,'Selected image must enable OCR after data load');
assert.match(nodes.status.textContent,/bereit/);
nodes.clear.onclick();
assert.equal(nodes.images.children.length,0);
assert.equal(nodes.recognize.disabled,true);
selectFile();
assert.equal(nodes.recognize.disabled,false,'File picker must enable OCR');
nodes.clear.onclick();
nodes.drop.ondrop({preventDefault(){},dataTransfer:{files:[file]}});
assert.equal(nodes.recognize.disabled,false,'Drag and drop must enable OCR');
nodes.clear.onclick();
listeners.paste({preventDefault(){},clipboardData:{files:[file]}});
assert.equal(nodes.recognize.disabled,false,'Clipboard paste must enable OCR');
nodes.clear.onclick();
nodes.files.onchange({target:{files:[{...file,type:'text/plain'}],value:'test'}});
assert.equal(nodes.recognize.disabled,true,'Unsupported file must not enable OCR');
assert.match(nodes.status.textContent,/abgelehnt/);
console.log('Screenshot UI: upload, readiness, clear, drop and paste passed');

function all(node,predicate){return [ ...(predicate(node)?[node]:[]),...node.children.flatMap(n=>all(n,predicate)) ];}
selectFile();
const card=nodes.images.children[0];
const [team,kind]=all(card,n=>n.tagName==='select');team.value='Herren2';kind.value='games';
const ocr=all(card,n=>n.tagName==='textarea')[0];
ocr.value='Mo. 30.11.26 20:00 (v) 1 TTF Laudenbach II SC Buchenbach III a Z9 vv';
nodes.parse.onclick();
const input=all(card,n=>n.tagName==='input'&&n.type==='text')[0];
const confirm=all(card,n=>n.tagName==='input'&&n.type==='checkbox')[0];
const status=all(card,n=>n.className==='game-status')[0];
assert.ok(input&&confirm&&status);
assert.equal(status.textContent,'Ergebnis prüfen');
input.value='7:9';input.listeners.input[0]();
assert.equal(status.textContent,'Termin offen');
assert.equal(input.attrs['aria-invalid'],undefined);
assert.equal(nodes.review.disabled,true);
confirm.checked=true;confirm.listeners.change[0]();
assert.equal(status.textContent,'Importbereit');
nodes.parse.onclick();
assert.equal(nodes.review.disabled,false);
nodes.review.checked=true;nodes.review.onchange();
const match=JSON.parse(nodes.output.value).matches[0];
assert.equal(match.previousDatum,'2026-11-20');
assert.equal(match.datum,'2026-11-30');
assert.equal(match.ergebnis,'7:9');
const confirmAfter=all(card,n=>n.tagName==='input'&&n.type==='checkbox')[0];
assert.equal(confirmAfter.checked,true);
confirmAfter.checked=false;confirmAfter.listeners.change[0]();nodes.parse.onclick();
assert.equal(nodes.review.disabled,true);
console.log('Screenshot UI: date confirmation, live status and export passed');
