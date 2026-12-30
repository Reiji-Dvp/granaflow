"""Mock API only. Run from project root."""
import sys
exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
db['transactions']=[]
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block',viewport={'width':390,'height':844})
 page.set_default_timeout(6500)
 page.route('**/*',handle)
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.clock.set_fixed_time('2026-12-28T15:00:00Z')
 page.goto('http://localhost/')
 ev=page.evaluate
 ev("async user=>{supa.auth.getSession=async()=>({data:{session:{user}}});await onAuthSuccess(user);navigate('config');await renderConfig()}",user)
 page.click('#acc-cards .accordion-header')
 page.fill('#card-name','Cartão teste')
 page.fill('#card-day','10')
 page.fill('#card-gap','7')
 page.click('#acc-cards button:has-text("Salvar cartão")')
 page.wait_for_selector('#card-list .config-row')
 if len(sys.argv)>1:page.locator('#acc-cards').screenshot(path=Path(sys.argv[1])/'cards.png')
 assert ev("invoiceFor({day:10,gap:7},'2026-12-02').due")=='2026-12-10'
 assert ev("invoiceFor({day:10,gap:7},'2026-12-03').due")=='2027-01-10'
 assert ev("invoiceFor({day:31,gap:7},'2027-01-28').due")=='2027-02-28'
 ev("navigate('form')")
 page.click('#tipo-compra button:has-text("Parcelado")')
 page.fill('#f-date','2026-12-28')
 page.fill('#f-amount','100')
 page.select_option('#f-category','Alimentação')
 page.select_option('#f-card',label='Cartão teste')
 assert page.input_value('#card-first')=='2027-01-10'
 ev("async()=>{await saveTransaction();await syncPendingQueue()}")
 assert sorted(x['due_date'] for x in db['transactions'])==['2027-01-10','2027-02-10']
 assert db['installment_groups'][0]['purchase_date']=='2026-12-28'
 ev("async()=>{window.pw='test-password-long';window.snap=await snapshotVault();window.blob=await sealVault(snap,pw);window.src=await openVault(blob,pw)}")
 assert ev("src.transactions.length===2&&src.cards.length===1")
 assert ev("src.transactions.every(t=>t.status==='pending'&&t.date===t.due_date&&billInfo(t).purchase==='2026-12-28')")
 assert ev("planRestore({...src,transactions:src.transactions.map(t=>({...t,amount:t.amount+1}))},snap).conflicts.length===2")
 assert ev("planRestore(src,snap).conflicts.length===0")
 ev("showStatement('2027-01')")
 page.wait_for_selector('#ext-tbody .confirm')
 assert 'a confirmar' in page.text_content('#totals-bar')
 for width in (320,390,430):
  page.set_viewport_size({'width':width,'height':844})
  assert ev("document.querySelector('#ext-tbody td:nth-child(6)').getBoundingClientRect().right<=innerWidth")
 page.set_viewport_size({'width':390,'height':844})
 assert ev('''()=>{const t={...src.transactions[0],notes:src.transactions[0].notes.replace('2026-12-28','2020-01-01')};
 const orig=window.prompt;
 try{window.prompt=()=>null;if(approveExpense(t))return false;
 window.prompt=()=>today();return approveExpense(t)&&t.date===today()&&t.status==='confirmed'&&!approveExpense(t)}
 finally{window.prompt=orig}}''')
 assert ev("openVault(blob,'invalid-password').then(()=>false,()=>true)")
 assert ev("openVault(blob.slice(0,-1),pw).then(()=>false,()=>true)")
 assert ev("sealVault({...snap,owner:'other'},pw).then(b=>openVault(b,pw)).then(()=>false,()=>true)")
 assert ev("planRestore(src,snap).changes.length")==0
 ev("async()=>{await DB.del('transactions',snap.transactions[0].id);await syncPendingQueue();window.confirm=()=>false}")
 assert 'cancelada' in ev("restoreVault(src)")
 assert len(db['transactions'])==1
 ev("async()=>{window.confirm=()=>true;await restoreVault(src);await syncPendingQueue()}")
 assert len(db['transactions'])==2
 assert 'Nenhum' in ev("restoreVault(src)")
 ev("async()=>{navigate('config');await renderConfig()}")
 page.click('#acc-privacidade .accordion-header')
 if len(sys.argv)>1:page.wait_for_selector('.toast',state='detached')
 if len(sys.argv)>1:page.locator('#acc-privacidade').screenshot(path=Path(sys.argv[1])/'privacidade.png')
 assert ev("document.documentElement.scrollWidth<=390")
 ev("""async()=>{window.showDirectoryPicker=async()=>({name:'Teste',getFileHandle:async()=>({
 createWritable:async()=>({write:async b=>window.saved=b,close:async()=>{}}),getFile:async()=>window.saved})});
 document.querySelector('#vault-password').value=pw;await startFolder()}""")
 assert 'verificada' in page.text_content('#folder-state')
 ev('stopFolder()')
 # Real encrypted fixture, simulated API. Recover only one divergent transaction.
 ev("""async()=>{window.bak=await snapshotVault();const t=bak.transactions[0];
 await DB.put('transactions',{...t,amount:111});await syncPendingQueue();
 window.diff=planRestore(bak,await snapshotVault());
 showComparison(diff,bak)}""")
 assert ev("diff.conflicts.length===1")
 page.locator('#vault-review button').evaluate('b=>b.click()')
 page.wait_for_function("document.querySelector('#vault-result').textContent.includes('recuperado')")
 ev("syncPendingQueue()")
 assert ev("DB.get('transactions',bak.transactions[0].id).then(t=>t.amount===100)")
 # Two outstanding items, another card, an already paid item and another due date.
 ev(r"""async()=>{
 const first=bak.transactions.find(t=>t.installment_num===1);
 window.anchor=first.id;
 const other={...first,id:701,amount:25.39,description:'Farmácia'};
 await DB.write([other,{...other,id:702,notes:other.notes.replace('Cartão teste','Outro')},
 {...other,id:703,status:'confirmed'}].map(data=>({table:'transactions',action:'insert',data})));
 await syncPendingQueue();navigate('dashboard');dashYM='2027-01';await renderDashboard()
 }""")
 assert ev("document.querySelectorAll('.invoice-open').length>=2")
 ev('openInvoice(anchor)')
 assert '125,39' in page.inner_text('.invoice output')
 if len(sys.argv)>1:page.screenshot(path=Path(sys.argv[1])/'fatura.png')
 page.click('.invoice header button')
 assert ev("DB.get('transactions',anchor).then(t=>t.status==='pending')")
 ev("openInvoice(anchor)")
 ev("async()=>{const t=await DB.get('transactions',701);await DB.put('transactions',{...t,amount:30})}")
 page.click('.invoice [type=submit]')
 page.wait_for_function("document.querySelector('.invoice [role=alert]').textContent.length>0")
 assert ev("DB.get('transactions',anchor).then(t=>t.status==='pending')")
 page.click('.invoice header button')
 ev("openInvoice(anchor)")
 assert '130,00' in page.inner_text('.invoice output')
 ev('syncPendingQueue()')
 ev('isOnline=false')
 page.click('.invoice [type=submit]')
 page.wait_for_selector('.invoice',state='detached')
 assert ev("DB.getAll('pending').then(a=>a.length===1&&a[0].kind==='invoice'&&a[0].items.length===2)")
 anchor=ev('anchor')
 other=next(t for t in db['transactions'] if t['id']==anchor)
 other['amount']=117
 assert ev('isOnline=true;syncPendingQueue().then(()=>false,()=>true)')
 assert other['amount']==117 and all(t['status']=='pending' for t in db['transactions'] if t['id'] in (701,anchor))
 assert ev("DB.getSetting('conflictId').then(Boolean)")
 ev("document.querySelector('#review-conflict').click()")
 page.wait_for_function("async()=>!(await DB.getSetting('conflictId'))")
 page.wait_for_function("async()=> (await DB.get('transactions',anchor)).amount===117")
 ev("openInvoice(anchor)")
 assert '147,00' in page.inner_text('.invoice output')
 ev('isOnline=false')
 page.click('.invoice [type=submit]')
 page.wait_for_selector('.invoice',state='detached')
 ev('isOnline=true;syncPendingQueue()')
 assert len([c for c in commits.values() if c['kind']=='invoice'])==1
 assert ev("DB.getSetting('paymentHistory').then(h=>h[0].total===14700&&h[1].discarded)")
 assert ev("""async()=>{const rows=await DB.getAll('transactions');
 return rows.length===5&&rows.filter(t=>t.status==='pending').length===2&&
 rows.every(t=>[anchor,701].includes(t.id)?t.status==='confirmed'&&t.date===today()&&billInfo(t).purchase==='2026-12-28':
 t.id===703?t.status==='confirmed':t.status==='pending')}""")
 print("PASS invoice, cancel, concurrent edits, recovery")

 assert not errors,errors
 print('PASS cards, mobile, vault, restore, repeated import, wrong account, damaged file, folder')
 browser.close()
