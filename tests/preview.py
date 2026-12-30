"""Generate local screenshots with invented data only."""
exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
import sys
out=Path(sys.argv[1])
out.mkdir(exist_ok=True)
db['transactions']=[]
for i,(name,cat,amount) in enumerate([
 ('Salário mensal','Salário',6850),('Aluguel','Moradia',1840),('Mercado da semana','Alimentação',283.91),
 ('Plano de internet','Serviços',99.9),('Farmácia','Saúde',68),('Café da manhã','Alimentação',32.5),
 ('Metrô','Transporte',12.8),('Cinema','Lazer',54),('Supermercado','Alimentação',124.32)]):
 t=fixture(i+1)
 t.update(date=month+'-'+str(i+1).zfill(2),category=cat,description=name,amount=amount,type='expense' if i else 'income')
 db['transactions'].append(t)
for i,(name,amount) in enumerate([('Empréstimo pessoal',650),('Recebimento — Lucas (Empréstimo)',250),('Internet',99.90),('Seguro do carro',230),('Academia',119)]):
 t=fixture(10+i)
 t.update(description=name,amount=amount,date=month+'-'+str([12,15,25,27,29][i]),category='Empréstimo' if not i else 'Recebimento' if i==1 else 'Serviços',beneficiary='Lucas' if i<2 else None,type='income' if i==1 else 'expense',status='confirmed' if i<2 else 'pending',created_at='2026-01-02T00:00:00Z' if i<2 else '2025-12-01T00:00:00Z')
 db['transactions'].append(t)
db['profiles'][0]['name']='Marina'
db['categories']=[dict(id=i+1,name=c,emoji=e,user_id=uid,type='income' if i==0 else 'expense',color=color,font_color='#ffffff') for i,(c,e,color) in enumerate([('Salário','💰','#336946'),('Moradia','🏠','#315A74'),('Alimentação','🍽️','#247D6B'),('Serviços','💡','#985C24'),('Saúde','💊','#84445A'),('Transporte','🚇','#375A9A'),('Lazer','🎬','#734AA0')])]
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block',viewport={'width':1380,'height':910})
 page.route('**/*',handle)
 page.goto('http://localhost/')
 page.evaluate("async user=>{supa.auth.getSession=async()=>({data:{session:{user}}});await onAuthSuccess(user);await document.fonts.ready}",user)
 page.wait_for_timeout(400)
 page.screenshot(path=out/'painel.png')
 page.set_viewport_size({'width':390,'height':844})
 page.evaluate("setThemePref('dark',null,false);applyBrandColor('#6B21A8',false)")
 page.wait_for_timeout(450)
 page.screenshot(path=out/'celular.png')
 page.evaluate('openRecvModalById(10)')
 assert page.input_value('#recv-amount')=='400.00'
 page.fill('#recv-amount','125')
 page.screenshot(path=out/'receber.png')
 assert 'Quitado' not in page.inner_text('#recent-list')
 assert page.input_value('#recv-ref')==month
 page.click('#btn-confirm-recv')
 page.wait_for_selector('#recv-modal',state='detached')
 assert page.evaluate("currentLedger().then(l=>l.expenses.get(10).paid)")==37500
 page.evaluate('openEditModal(11)')
 assert page.input_value('#ed-target')=='Empréstimo'
 page.select_option('#ed-target','')
 page.evaluate('saveEdit(11,false)')
 assert page.evaluate("DB.get('transactions',11).then(t=>receiptDetails(t).category)") is None
 browser.close()
 print('PASS receipt dialog, partial payment and reassignment')
