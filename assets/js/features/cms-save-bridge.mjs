// Only reviewed payloads are passed to the save page. No credentials here.
export const DRAFT_KEY='ttf-cms-save-draft-v1';
export function connectSaveButton(kind){
 const output=document.getElementById('output'),button=document.getElementById('cms-save');
 if(!output||!button)return;
 const sync=()=>{button.disabled=!output.value.trim();};
 // Existing import modules update the textarea programmatically.
 const observer=new MutationObserver(sync);
 observer.observe(document.getElementById('copy'),{attributes:true,attributeFilter:['disabled']});
 document.addEventListener('input',sync);document.addEventListener('change',sync);sync();
 button.addEventListener('click',()=>{
  try{
   if(!output.value.trim())return;
   sessionStorage.setItem(DRAFT_KEY,JSON.stringify({kind,payload:output.value}));
   location.assign('/pages/cms-import-speichern.html');
  }catch{document.getElementById('exportStatus')?.replaceChildren('Speicherweiterleitung nicht möglich. Bitte Datenblock kopieren.');document.getElementById('export-status')?.replaceChildren('Speicherweiterleitung nicht möglich. Bitte Datenblock kopieren.');}
 });
}
