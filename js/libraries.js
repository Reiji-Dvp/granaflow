'use strict';
const libraryLoads=new Map();
function loadLibrary(file){
  if(!libraryLoads.has(file)){
    libraryLoads.set(file,new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='./vendor/'+file;
      script.onload=resolve;
      script.onerror=()=>{libraryLoads.delete(file);reject(Error(file))};
      document.head.appendChild(script);
    }));
  }
  return libraryLoads.get(file);
}
async function loadExports(formats,zip=false){
  try{
    if(formats.has('pdf')){
      await loadLibrary('jspdf.umd.min.js');
      await loadLibrary('jspdf.plugin.autotable.min.js');
    }
    if(formats.has('xlsx')) await loadLibrary('xlsx.full.min.js');
    if(zip) await loadLibrary('jszip.min.js');
    return true;
  }catch{toast('Falha ao carregar exportação. Tente novamente.','error');return false}
}
