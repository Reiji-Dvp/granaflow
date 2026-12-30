"""Run against the mock API only."""
exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
from datetime import timedelta
prev=(date.today().replace(day=1)-timedelta(days=1)).strftime('%Y-%m')
db['transactions']=[dict(fixture(i),beneficiary=n,amount=100) for i,n in enumerate(['Ana','Bia','Caio','Dan','Eva'],1)]
db['transactions'].append(dict(fixture(6),date=prev+'-10',beneficiary='Eva',amount=50))
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block')
 page.set_default_timeout(5000)
 page.route('**/*',handle)
 ev=page.evaluate
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto('http://localhost/')
 ev("async user=>{supa.auth.getSession=async()=>({data:{session:{user}}});await onAuthSuccess(user);window.confirm=()=>true;await renderConfig()}",user)
 assert 'Ana' in page.text_content('#ben-list')
 ev("deleteBeneficiary('Ana')")
 assert 'Ana' not in page.text_content('#ben-list')
 assert ev("DB.get('transactions',1).then(t=>t.beneficiary)")=='Ana'
 ev("async()=>{await changeBeneficiary('Ana',true);await DB.setSetting('monthCredit',true);await renderDashboard()}")
 ev("openRecvModal('Eva',100,null,'',ym(today()))")
 assert page.input_value('#recv-ref')==prev
 ev("document.querySelector('dialog').close()")
 for i,v in [(1,'100'),(2,'40'),(3,'110')]:
  ev('i=>openRecvModalById(i)',i)
  page.fill('#recv-amount',v)
  page.click('#btn-confirm-recv')
  page.wait_for_selector('#recv-modal',state='detached')
 ev('renderDashboard()')
 assert sorted(page.locator('#resumo-dash summary .balance-state').all_text_contents())==sorted(['Quitado','Parcial','Crédito','Em aberto','Em aberto'])
 assert ev("DB.getSetting('receiptHistory').then(a=>a.length)")==3
 ev("async()=>{window.confirm=()=>false;await openRecvModalById(2)}")
 page.fill('#recv-amount','40')
 page.click('#btn-confirm-recv')
 page.wait_for_function("!document.querySelector('#btn-confirm-recv').disabled")
 assert ev("DB.getAll('transactions').then(a=>a.length)")==9
 ev("document.querySelector('#recv-modal').close()")
 assert '28/02/2027' in ev("calendarLabel('2027-01',{close:31,due:31})")
 assert '10/01/2027' in ev("calendarLabel('2026-12',{close:28,due:10})")
 assert ev("calendarLabel('2026-12',{})")==''
 ev("async()=>{await DB.add('transactions',{date:today(),description:receiptDescription('Dan','',null,ym(today())),beneficiary:'Dan',type:'income',amount:100.15,status:'confirmed',category:'Recebimento',purchase_type:'cash'});await renderDashboard()}")
 btn='#receipt-review button[onclick^="toggleRounding"]'
 ev("document.querySelector('#receipt-review details').open=true")
 page.click(btn)
 assert not ev("DB.getSetting('rounding',[])")
 ev("window.confirm=()=>true")
 page.click(btn)
 page.wait_for_function("document.querySelector('#receipt-review').textContent.includes('Desfazer')")
 assert len(ev("DB.getSetting('rounding',[])"))==1
 ev("document.querySelector('#receipt-review details').open=true")
 page.click(btn)
 page.wait_for_function("document.querySelector('#receipt-review').textContent.includes('Confirmar arredondamento')")
 assert not ev("DB.getSetting('rounding',[])")
 ev('''async()=>{for(const [id,amount] of [[91001,350.60],[91002,685.78]]){
 await DB.add('transactions',{id,date:today(),type:'expense',purchase_type:'cash',status:'confirmed',
 category:'Empréstimo',beneficiary:'Teste parcelas',amount})}
 await openRecvModal('Teste parcelas',1036.38,null,'Empréstimo',ym(today()))}''')
 page.select_option('#recv-item','91002')
 page.wait_for_function("document.querySelector('#recv-amount').value==='685.78'")
 page.click('#btn-confirm-recv')
 page.wait_for_selector('#recv-modal',state='detached')
 assert ev("currentLedger().then(l=>l.expenses.get(91002).paid===68578&&l.expenses.get(91001).paid===0)")
 assert not errors,errors
 print('PASS closing, statuses, credit, history, duplicate protection and contacts')
 browser.close()
