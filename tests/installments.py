"""Chrome with mock API only. Optional screenshot path as first argument."""
exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
import sys
db['transactions']=[]
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block')
 page.set_default_timeout(5000)
 page.route('**/*',handle)
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto('http://localhost/')
 ev=page.evaluate
 ev("async user=>{supa.auth.getSession=async()=>({data:{session:{user}}});await onAuthSuccess(user);navigate('form')}",user)
 page.click('#tipo-compra button:has-text("Parcelado")')
 page.fill('#f-date','2026-10-04')
 page.fill('#f-amount','100')
 page.select_option('#f-category','Alimentação')
 page.fill('#f-description','Compra de outubro')
 assert '200,00' in page.inner_text('#inst-preview')
 if len(sys.argv)>1:page.screenshot(path=sys.argv[1])
 page.check('#f-total-mode')
 assert float(page.input_value('#f-amount'))==200
 page.uncheck('#f-total-mode')
 assert float(page.input_value('#f-amount'))==100
 ev("async()=>{await saveTransaction();await syncPendingQueue()}")
 g=db['installment_groups'][0]
 assert g['purchase_date']=='2026-10-04' and g['total_amount']==200
 rows=sorted(db['transactions'],key=lambda t:t['installment_num'])
 assert [t['amount'] for t in rows]==[100,100]
 assert [t['date'] for t in rows]==['2026-10-04','2026-11-04']
 for n,m in enumerate(['10','11'],1):
  ev("async m=>{curYM='2026-'+m;await renderExtrato()}",m)
  display=page.inner_text('#ext-tbody')
  assert '04/10/2026' in display and str(n)+'/2' in display,display
 i=rows[1]['id']
 ev("i=>openEditModal(i)",i)
 assert page.input_value('#ed-date')=='2026-10-04'
 ev("i=>saveEdit(i,true)",i)
 assert ev("i=>DB.get('transactions',i).then(t=>t.date)",i)=='2026-11-04'
 assert ev("async()=>{await setupExport();document.querySelector('#exp-from').value=document.querySelector('#exp-to').value='2026-11';return (await getExpTxs())[0].purchaseDate}")=='2026-10-04'
 assert not errors,errors
 print('PASS installment entry, monthly statement, edit and export')
 browser.close()
