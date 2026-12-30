'use strict';
// ─── EXPORT ───────────────────────────────────────────────────────────────────
const selFmts = new Set(['pdf']);
function toggleFmt(fmt) {
  selFmts.clear();
  selFmts.add(fmt);
  ['pdf','png','xlsx'].forEach(f => {
    const el = document.getElementById(`exp-${f}-opt`);
    el?.classList.toggle('selected', f === fmt);
  });
}
async function setupExport() {
  populatePeriodSelects();
  const bens = await DB.getAll('beneficiaries');
  const txs  = await DB.getAll('transactions');
  const owner=await ownerName();
  const names = [...new Set([...bens.map(b=>b.name),...txs.map(t=>beneficiaryName(t,owner))]
    .filter(name=>name&&canonical(name)!==canonical(owner)))].sort();
  document.getElementById('exp-beneficiary').innerHTML = `<option value="">Geral (todos)</option><option value="${escapeText(owner)}">${escapeText(owner)} (você)</option>`+names.map(n=>`<option value="${escapeText(n)}">${escapeText(n)}</option>`).join('');
}
async function getExpTxs() {
  const from = document.getElementById('exp-from').value;
  const to   = document.getElementById('exp-to').value;
  const ben  = document.getElementById('exp-beneficiary').value;
  if(!from||!to||from>to)return [];
  let txs=await DB.byIndex('date',IDBKeyRange.bound(from+'-01',to+'-31'));
  const owner=await ownerName();
  // Only report copies receive the resolved name.
  txs=txs.map(t=>({...t,beneficiary:beneficiaryName(t,owner)}));
  if(ben)txs=txs.filter(t=>t.beneficiary===ben);
  const icons=new Map((await DB.getAll('categories')).map(c=>[c.name,c.emoji]));
  return withPurchaseDates(txs.map(t=>({...t,reportIcon:iconKey(t.category,icons.get(t.category))})));
}
async function previewExport() { const txs=await getExpTxs(); toast(txs.length===0?'Nenhuma transação no período.':`${txs.length} transações encontradas.`,txs.length===0?'warning':'info'); }
async function runExport() {
  const txs=await getExpTxs();
  if(!txs.length){toast('Nenhuma transação no período.','warning');return;}
  const from=document.getElementById('exp-from').value, to=document.getElementById('exp-to').value;
  const ben=document.getElementById('exp-beneficiary').value, zip=document.getElementById('exp-zip').checked;
  if(!await loadExports(selFmts,zip))return;
  const period=from===to?moLabel(from):`${moLabel(from)}_${moLabel(to)}`;
  const fname=(ben||'Geral')+'_'+period.replace(' ','_');
  const ledger=await currentLedger();
  const applied=ledger.totals(txs).paid/100;
  const files=[];
  if(selFmts.has('pdf')){ const b=genPDF(txs,period,ben,applied); if(b) files.push({name:`${fname}.pdf`,blob:b}); }
  if(selFmts.has('png')){ const b=await genPNG(txs,period,ben,applied); if(b) files.push({name:`${fname}.png`,blob:b}); }
  if(selFmts.has('xlsx')){ const b=genXLSX(txs,period,ben,applied); if(b) files.push({name:`${fname}.xlsx`,blob:b}); }
  if(!files.length){toast('Nenhum arquivo gerado.','warning');return;}
  if(zip&&window.JSZip){
    const z=new JSZip(); files.forEach(f=>z.file(f.name,f.blob));
    const zb=await z.generateAsync({type:'blob'});
    dlBlob(zb,`GranaFlow_${period.replace(' ','_')}.zip`); toast(`ZIP com ${files.length} arquivo(s)!`);
  } else { files.forEach(f=>dlBlob(f.blob,f.name)); toast(`${files.length} arquivo(s) exportado(s)!`); }
}

// Export columns: Data · Categoria · Descrição · Beneficiário · Parcela · Valor
// Os relatórios têm fundo branco, mesmo no modo escuro.
function reportInk(){
  const hex=getComputedStyle(document.documentElement).getPropertyValue('--petrol').trim();
  if(!/^#[0-9a-f]{6}$/i.test(hex))return '#0F4550';
  const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16));
  return .299*r+.587*g+.114*b>145?'#263d48':hex;
}
function reportSymbol(t,cache,ink){
  const key=t.reportIcon||iconKey(t.category);
  if(!cache.has(key)){
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=72;
    const ctx=canvas.getContext('2d');
    ctx.scale(3,3);
    ctx.lineCap=ctx.lineJoin='round';
    ctx.lineWidth=1.8;
    ctx.strokeStyle=ink;
    ctx.stroke(new Path2D(categoryIcons[key].path));
    cache.set(key,canvas);
  }
  return cache.get(key);
}
function genPDF(txs, period, ben, applied=buildLedger(txs,ben).totals(txs).paid/100) {
  if(!window.jspdf){toast('jsPDF não disponível.','error');return null;}
  const ink=reportInk(),cache=new Map();
  const {jsPDF}=window.jspdf;
  const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
  const W=doc.internal.pageSize.getWidth();
  const H=doc.internal.pageSize.getHeight();

  // ── Margins — same as autoTable margin ────────────────────────────────────
  const ML=14, MR=14, CW=W-ML-MR;  // content area: x=14, width=CW

  // ── Column widths that sum exactly to CW ─────────────────────────────────
  // Date=22, Cat=34, Desc=auto, Ben=34, Parc=16, Val=28 → fixed=134, auto gets CW-134
  const colW = [22, 34, CW-134, 34, 16, 28];  // must sum to CW

  // ── Calculated totals ─────────────────────────────────────────────────────
  const inc    = txs.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
  const exp    = txs.filter(t=>t.type==='expense'&&t.status==='confirmed').reduce((s,t)=>s+t.amount,0);
    const recv = applied;
  const aPagar = Math.max(0,cents(exp)-cents(recv))/100;
  let statusTxt;
  if(!cents(exp)) statusTxt="Sem despesas";
  else if(recv===0)            statusTxt = 'Em Aberto';
  else if(recv > exp+0.01) statusTxt = 'Recebido a Maior';
  else if(cents(recv) >= cents(exp))     statusTxt = 'Pago';
  else                     statusTxt = 'Parcialmente Pago';

  // ── Header — unified "GranaFlow" brand text, no icon ───────────────
  const hH=18;
  doc.setFillColor(15,69,80); doc.rect(ML, 0, CW, hH, 'F');

  // "GranaFlow" unified — Grana in white, Flow in brand teal, same size/weight/baseline
  doc.setFont('helvetica','bold'); doc.setFontSize(13);
  doc.setTextColor(255,255,255);
  doc.text('Grana', ML+2, 11);
  doc.setTextColor(78,201,160);
  doc.text('Flow', ML+2+doc.getTextWidth('Grana'), 11);

  // Period + beneficiary
  const periodLabel=`${period}${ben?' – '+ben:''}`;
  doc.setFont('helvetica','bold'); doc.setFontSize(8.5);
  doc.setTextColor(210,235,238); doc.text(periodLabel, ML+2, 16);

  // "Gerado em" — same color, inset 4mm from right edge
  doc.setFont('helvetica','normal'); doc.setFontSize(7.5);
  doc.setTextColor(210,235,238);
  doc.text(`Gerado em ${fmtDate(today())}`, ML+CW-4, 16, {align:'right'});

  // ── Table ─────────────────────────────────────────────────────────────────
  doc.autoTable({
    startY: hH+1,
    head:[['Data','Categoria','Descri\u00e7\u00e3o','Benefici\u00e1rio','Parcela','Valor']],
    body:txs.map(t=>[
      fmtDate(t.purchaseDate||t.date), t.category, displayDescription(t)||'\u2014', t.beneficiary||'\u2014',
      t.purchase_type==='installment'?`${t.installment_num}/${t.total_installments}`:t.purchase_type==='fixed'?'Fixo':'\u2014',
      (t.type==='income'?'+':'-')+fmtMoney(t.amount)
    ]),
    headStyles:{fillColor:[15,69,80],textColor:255,fontStyle:'bold',fontSize:8},
    bodyStyles:{fontSize:8,textColor:[43,45,66]},
    didDrawCell(data){
      if(data.section!=='body'||data.column.index!==1)return;
      const t=txs[data.row.index];
      if(t)doc.addImage(reportSymbol(t,cache,ink),'PNG',data.cell.x+1,data.cell.y+(data.cell.height-4)/2,4,4,t.reportIcon||iconKey(t.category));
    },
    didParseCell: function(data) {
      if(data.section==='body' && data.column.index===5) {
        const row=data.row.raw;
        if(row[5]&&row[5].startsWith('+')) { data.cell.styles.textColor=[27,142,55]; data.cell.styles.fontStyle='bold'; }
        else if(row[5]&&row[5].startsWith('-')) { data.cell.styles.textColor=[197,38,46]; data.cell.styles.fontStyle='bold'; }
      }
    },
    alternateRowStyles:{fillColor:[243,247,248]},
    columnStyles:{
      0:{cellWidth:colW[0]},
      1:{cellWidth:colW[1],cellPadding:{left:7,right:1,top:2,bottom:2}},
      2:{cellWidth:colW[2]},
      3:{cellWidth:colW[3]},
      4:{cellWidth:colW[4],halign:'center'},
      5:{cellWidth:colW[5],halign:'right'}
    },
    margin:{left:ML, right:MR}
  });

  // ── Footer — aligned to content area, divided in thirds ───────────────────
  const pgH=H;
  const fY=Math.min(doc.lastAutoTable.finalY+3, pgH-18);
  doc.setFillColor(15,69,80); doc.rect(ML, fY, CW, 15, 'F');

  const col=CW/3;
  const fc1=ML+4, fc2=ML+col+4, fc3=ML+col*2+4;

  doc.setFont('helvetica','normal'); doc.setFontSize(6); doc.setTextColor(160,205,212);
  if(ben) {
    doc.text('DESPESAS',  fc1,fY+5);
    doc.text('ABATIDO', fc2,fY+5);
    doc.text('PENDENTE', fc3,fY+5);
    doc.setFont('helvetica','bold'); doc.setFontSize(8.5);
    doc.setTextColor(230,57,70);  doc.text(fmtMoney(exp),         fc1,fY+12);
    doc.setTextColor(44,198,83);  doc.text(fmtMoney(recv),        fc2,fY+12);
    const pending=Math.max(0,cents(exp)-cents(recv))/100;
    const sc=pending<=0?[44,198,83]:recv>0?[245,196,0]:[230,57,70];
    doc.setTextColor(sc[0],sc[1],sc[2]);
    doc.text(!cents(exp)?'Sem despesas':pending<=0?'Quitado':fmtMoney(pending), fc3,fY+12);
  } else {
    doc.text('ENTRADAS',fc1,fY+5);
    doc.text('DESPESAS',fc2,fY+5);
    doc.text('STATUS',  fc3,fY+5);
    doc.setFont('helvetica','bold'); doc.setFontSize(8.5);
    doc.setTextColor(44,198,83);  doc.text(fmtMoney(inc),fc1,fY+12);
    doc.setTextColor(230,57,70);  doc.text(fmtMoney(exp),fc2,fY+12);
    const sc=recv===0?[245,196,0]:cents(recv)>=cents(exp)?[44,198,83]:[245,196,0];
    doc.setTextColor(sc[0],sc[1],sc[2]); doc.text(statusTxt,fc3,fY+12);
  }

  return doc.output('blob');
}

async function genPNG(txs, period, ben, applied=buildLedger(txs,ben).totals(txs).paid/100) {
  try {
    const ink=reportInk(),cache=new Map();
    const SCALE = 2;  // 2x = ~144 DPI — sharp on Retina / high-density mobile screens
    const cols=[90,110,180,100,70,100], pad=14, rH=26;
    const logW=cols.reduce((a,b)=>a+b)+pad*2;  // logical width
    const hH=48, footH=42;
    const logH=hH + rH*(txs.length+1) + footH;
    const canvas=document.createElement('canvas');
    canvas.width  = logW * SCALE;   // physical pixels
    canvas.height = logH * SCALE;
    const ctx=canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);        // all draw coords in logical px — browser handles scaling

    // White background
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,logW,logH);

    // Header
    ctx.fillStyle='#0F4550'; ctx.fillRect(0,0,logW,hH);
    ctx.font='bold 13px sans-serif';
    ctx.fillStyle='#fff';       ctx.fillText('Grana', pad, 28);
    ctx.fillStyle='#4EC9A0';    ctx.fillText('Flow',  pad + ctx.measureText('Grana').width, 28);
    ctx.fillStyle='#4EC9A0'; ctx.font='10px sans-serif';
    ctx.fillText(`${period}${ben?' · '+ben:''}  ·  ${fmtDate(today())}`,pad+100,28);

    // Column headers
    const hs=['Data','Categoria','Descrição','Beneficiário','Parcela','Valor'];
    ctx.fillStyle='#1A6B7A'; ctx.fillRect(0,hH,logW,rH);
    ctx.fillStyle='#fff'; ctx.font='bold 9px sans-serif';
    let x=pad; hs.forEach((h,i)=>{ ctx.fillText(h,x+3,hH+rH/2+4); x+=cols[i]; });

    // Rows
    txs.forEach((t,ri)=>{
      const y=hH+rH*(ri+1);
      ctx.fillStyle=ri%2===0?'#F4F6F8':'#fff'; ctx.fillRect(0,y,logW,rH);
      ctx.font='10px sans-serif';
      const vs=[
        fmtDate(t.purchaseDate||t.date), t.category, displayDescription(t)||'—', t.beneficiary||'—',
        t.purchase_type==='installment'?`${t.installment_num}/${t.total_installments}`:t.purchase_type==='fixed'?'Fixo':'—',
        (t.type==='income'?'+':'-')+fmtMoney(t.amount)
      ];
      x=pad;
      vs.forEach((v,i)=>{
        ctx.fillStyle = i===5 ? (t.type==='income'?'#2DC653':'#E63946') : '#2B2D42';
        const offset=i===1?21:3;
        if(i===1)ctx.drawImage(reportSymbol(t,cache,ink),x+3,y+rH/2-7,14,14);
        let label=String(v);
        if(ctx.measureText(label).width>cols[i]-offset-4){
          while(label.length&&ctx.measureText(label+'…').width>cols[i]-offset-4)label=label.slice(0,-1);
          label+='…';
        }
        ctx.fillText(label,x+offset,y+rH/2+4);
        x+=cols[i];
      });
      ctx.strokeStyle='#DEE2E6'; ctx.beginPath(); ctx.moveTo(0,y+rH); ctx.lineTo(logW,y+rH); ctx.stroke();
    });

    // Footer — 3 items
    const fy = hH+rH*(txs.length+1);  // logical coords — scale handles physical
    const inc    = txs.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
    const exp    = txs.filter(t=>t.type==='expense'&&t.status==='confirmed').reduce((s,t)=>s+t.amount,0);
    const recv = applied;
    const aPagar = Math.max(0,cents(exp)-cents(recv))/100;

    ctx.fillStyle='#0F4550'; ctx.fillRect(0,fy,logW,footH);

    const fc1=pad, fc2=pad+210, fc3=pad+420;
    ctx.fillStyle='rgba(180,215,220,0.7)'; ctx.font='8px sans-serif';
    ctx.fillText('ENTRADAS',fc1,fy+14); ctx.fillText('A PAGAR',fc2,fy+14); ctx.fillText('STATUS',fc3,fy+14);

    ctx.font='bold 11px sans-serif';
    ctx.fillStyle='#2DC653'; ctx.fillText(fmtMoney(inc),fc1,fy+30);
    ctx.fillStyle='#ff7070'; ctx.fillText(fmtMoney(aPagar),fc2,fy+30);

    let statusTxt;
    if(!cents(exp)) statusTxt="Sem despesas";
  else if(recv===0)       { ctx.fillStyle='#F5A030'; statusTxt='Pendente'; }
    else if(cents(recv)>=cents(exp)) { ctx.fillStyle='#2DC653'; statusTxt='Pago'; }
    else               { ctx.fillStyle='#F5C400'; statusTxt=`Parcial — Restam ${fmtMoney(aPagar)}`; }
    ctx.fillText(statusTxt,fc3,fy+30);

    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if(blob) resolve(blob);
        else reject(new Error('toBlob returned null'));
      }, 'image/png');
    });
  } catch(e) {
    console.error('genPNG error:', e);
    toast('Erro ao gerar PNG.','error');
    return null;
  }
}

function dlBlob(blob, name) {
  const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}


// Keep values numeric. Excel renders the decimal separator using its locale.
const excelBRL='"R$" #,##0.00;-"R$" #,##0.00;"R$" 0.00';
function formatMoneyCells(sheet,columns,first,last){
  for(let row=first;row<=last;row++){
    for(const column of columns){
      const cell=sheet[column+row];
      if(cell?.t==='n')cell.z=excelBRL;
    }
  }
}
function excelAmount(t){
  const value=cents(t.amount);
  if(!Number.isSafeInteger(value))throw new Error('Valor inválido no extrato.');
  return (t.type==='income'?value:-value)/100;
}

function genXLSX(txs, period, ben, applied=buildLedger(txs,ben).totals(txs).paid/100) {
  if(!window.XLSX){ toast('SheetJS não disponível.','error'); return null; }

  // ── Sheet 1: Extrato ──────────────────────────────────────────────────────
  const headers = ['Data','Categoria','Tipo','Descrição','Beneficiário','Parcela','Valor (R$)','Status'];
  const rows = txs.map(t => [
    t.purchaseDate||t.date,
    t.category,
    t.type==='income' ? 'Entrada' : 'Despesa',
    displayDescription(t) || '',
    t.beneficiary || '',
    t.purchase_type==='installment' ? `${t.installment_num}/${t.total_installments}` : t.purchase_type==='fixed' ? 'Fixo' : 'À Vista',
    excelAmount(t),
    t.status==='confirmed' ? 'Confirmado' : 'Pendente'
  ]);

  const wsData = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(wsData);

  formatMoneyCells(ws,'G',2,rows.length+1);
  ws['!autofilter']={ref:ws['!ref']};

  // Column widths
  ws['!cols'] = [
    {wch:12},{wch:18},{wch:10},{wch:36},{wch:20},{wch:10},{wch:21},{wch:15}
  ];

  // Style header row (bold) — basic formatting
  const headerRange = XLSX.utils.decode_range(ws['!ref']);
  for(let C = headerRange.s.c; C <= headerRange.e.c; C++) {
    const cell = ws[XLSX.utils.encode_cell({r:0, c:C})];
    if(cell) cell.s = { fill:{fgColor:{rgb:'0F4550'}}, font:{color:{rgb:'FFFFFF'},bold:true} };
  }

  // ── Sheet 2: Resumo ───────────────────────────────────────────────────────
  const inc   = txs.filter(t=>t.type==='income').reduce((s,t)=>s+cents(t.amount),0)/100;
  const exp   = txs.filter(t=>t.type==='expense'&&t.status==='confirmed').reduce((s,t)=>s+cents(t.amount),0)/100;
  const recv = applied;
  const pend  = txs.filter(t=>t.status==='pending').length;
  const conf  = txs.filter(t=>t.status==='confirmed').length;
  const pending_val = Math.max(0,cents(exp)-cents(recv))/100;

  const resumoRows = ben ? [
    ['Resumo por Beneficiário — ' + ben],
    [],
    ['Período',           period],
    ['Beneficiário',      ben],
    ['Gerado em',         new Date().toLocaleDateString('pt-BR')],
    [],
    ['DESPESAS CONFIRMADAS', exp],
    ['ABATIDO',                 recv],
    ['SALDO PENDENTE',           pending_val],
    ['% Pendente',               exp>0 ? pending_val/exp : 0],
    [],
    ['Status', !cents(exp)?'SEM DESPESAS':recv > exp+0.01 ? 'RECEBIDO A MAIOR' : pending_val<=0 ? 'PAGO' : recv>0 ? 'PARCIALMENTE PAGO' : 'EM ABERTO'],
    [],
    ['Lançamentos confirmados', conf],
    ['Lançamentos pendentes',   pend],
    ['Total de registros',      txs.length],
  ] : [
    ['Resumo do Extrato'],
    [],
    ['Período',           period],
    ['Gerado em',         new Date().toLocaleDateString('pt-BR')],
    [],
    ['Entradas totais',   inc],
    ['Despesas confirmadas', exp],
    ['Saldo',             (cents(inc)-cents(exp))/100],
    [],
    ['Lançamentos confirmados', conf],
    ['Lançamentos pendentes',   pend],
    ['Total de registros',      txs.length],
  ];

  const wsResumo = XLSX.utils.aoa_to_sheet(resumoRows);
  formatMoneyCells(wsResumo,'B',ben?7:6,ben?9:8);
  if(ben)wsResumo.B10.z='0%';
  wsResumo['!cols'] = [{wch:26},{wch:20}];

  // ── Workbook ──────────────────────────────────────────────────────────────
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws,      'Extrato');
  XLSX.utils.book_append_sheet(wb, wsResumo,'Resumo');

  const wbOut = XLSX.write(wb, {bookType:'xlsx', type:'array'});
  return new Blob([wbOut], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

// ─── CATEGORY BUILDER ─────────────────────────────────────────────────────────
