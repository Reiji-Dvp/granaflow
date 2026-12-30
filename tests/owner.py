"""Verify display-only beneficiary assignment against the isolated API."""
exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
db['profiles'][0]['name']='Ana & Luiz'
db['transactions']=[dict(fixture(i),beneficiary=name,description='Teste '+str(i)) for i,name in enumerate([None,'  ','ANA & LUIZ','Lucas',None],1)]
db['transactions'][-1]['type']='income'
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block')
 page.route('**/*',handle)
 page.goto('http://localhost/')
 ev=page.evaluate
 ev("async user=>{supa.auth.getSession=async()=>({data:{session:{user}}});await onAuthSuccess(user);await renderDashboard();await renderExtrato()}",user)
 name='Ana & Luiz'
 assert page.text_content('#recent-list').count(name)==3
 assert page.text_content('#ext-tbody').count(name)==3
 assert 'Lucas' in page.text_content('#ext-tbody')
 ev("async()=>{document.querySelector('#filter-ben').value='__pessoal__';await renderExtrato()}")
 assert page.locator('#ext-tbody tr').count()==3
 ev("async()=>{await setupExport();await populateBenDatalist();await openEditModal(1)}")
 for selector in ['#ed-beneficiary','#f-beneficiary']:
  assert page.get_attribute(selector,'placeholder')==name and not page.input_value(selector)
 ev("""m=>{for(const id of ['exp-from','exp-to'])document.getElementById(id).value=m}""",month)
 assert sorted(ev("getExpTxs().then(a=>a.map(t=>t.beneficiary))"))==['',name,name,name,'Lucas']
 ev("name=>document.getElementById('exp-beneficiary').value=name",name)
 assert ev("getExpTxs().then(a=>a.length)")==3
 assert ev("DB.get('transactions',1).then(t=>t.beneficiary)") is None
 assert not calls['transactions','PATCH'] and not calls['transactions','POST']
 print('PASS personal beneficiary, filters, report and unchanged records')
 browser.close()
