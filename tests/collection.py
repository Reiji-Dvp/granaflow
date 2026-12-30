exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
db['transactions']=[dict(fixture(i),purchase_type='installment',group_id=50,installment_num=i,total_installments=3,status='confirmed' if i==1 else 'pending') for i in range(1,4)]
db['transactions']+=[dict(fixture(4),category='Casa'),fixture(5),dict(fixture(6),beneficiary='Ana')]
with sync_playwright() as e:
 b=e.chromium.launch(channel='msedge')
 p=b.new_page(service_workers='block',viewport={'width':390,'height':844})
 p.set_default_timeout(5000)
 p.route('**/*',handle)
 p.goto('http://localhost/')
 ev=p.evaluate
 ev("async user=>{supa.auth.getSession=async()=>({data:{session:{user}}});await onAuthSuccess(user);navigate('financeiro');await renderFinanceiro()}",user)
 p.select_option('#fin-cat-filter','Alimentação')
 p.wait_for_function("document.querySelector('#fin-collection button').textContent.includes('20,00')")
 p.click('#fin-collection button')
 assert p.input_value('#recv-amount')=='20.00' and p.input_value('#recv-ref')==month
 assert p.locator('#recv-modal li').count()==2
 p.click('#btn-confirm-recv')
 p.wait_for_selector('#recv-modal',state='detached')
 assert ev('async()=>[...(await currentLedger()).expenses.values()].map(r=>r.paid)')==[1000,0,1000,0]
 ev("async()=>{navigate('extrato');await renderExtrato();await deleteTx(2)}")
 p.check('#delete-installments input[value="2"]')
 assert p.is_disabled('#delete-installments button[type=submit]')
 p.check('#delete-installments input[value="1"]')
 p.on('dialog',lambda d:d.accept())
 with p.expect_response(lambda r: '/rpc/gf_commit' in r.url) as response:
  p.click('#delete-installments button[type=submit]')
 assert response.value.ok
 assert ev("async()=> (await DB.getAll('transactions')).filter(t=>t.group_id===50).map(t=>t.id)")==[1]
 assert [t['id'] for t in db['transactions'] if t.get('group_id')==50]==[1]
 print('PASS filtered receipts, protected installments and synced future deletion')


 dbrows=[dict(fixture(i),status='pending') for i in range(20,24)]
 dbrows[2]['category']='Casa'
 dbrows[3].update(due_date=month+'-10',notes='Cartão · Teste\nCompra '+month+'-01 · Fecha '+month+'-05')
 ev("async rows=>{await DB.write(rows.map(t=>({table:'transactions',action:'insert',data:supaRowToLocal(t)})));await renderExtrato()}",dbrows)
 p.select_option('#filter-cat','Alimentação')
 p.wait_for_function("document.querySelector('#ext-confirm-all').textContent.includes('(2)')")
 ev("window.confirm=()=>false")
 p.click('#ext-confirm-all')
 assert ev("DB.get('transactions',20).then(t=>t.status)")=='pending'
 ev("window.confirm=()=>true")
 with p.expect_response(lambda r:'/rpc/gf_commit' in r.url) as response:
  p.click('#ext-confirm-all')
 assert response.value.ok
 assert [t['status'] for t in db['transactions'] if 20<=t['id']<=23]==['confirmed','confirmed','pending','pending']
 print('PASS bulk confirmation, cancellation, filter and invoice exclusion')
