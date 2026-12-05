// Runtime smoke test of actual UI event handlers with a minimal DOM double.
import assert from 'node:assert/strict';
class Element {
  constructor(tag='div'){
    this.tagName=tag;this.children=[];this.value='';this.textContent='';this.disabled=false;
    this.listeners={};this.dataset={};
    this.classList={add(){},remove(){},toggle(){}};
  }
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(){}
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
const fetchMock=async()=>{await waiting;return {ok:true,json:async()=>[]};};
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
