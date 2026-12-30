"""Run from project root: python tests/regression.py. Isolated Chrome, fake API only."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, mimetypes, urllib.parse as url
from datetime import date
from collections import Counter
root=Path.cwd()
uid='11111111-1111-1111-1111-111111111111'
user=dict(id=uid,email='example@example.org',user_metadata={})
month=date.today().strftime('%Y-%m')
def fixture(i):
 return dict(id=i,user_id=uid,category='Alimentação',type='expense',purchase_type='cash',date=month+'-01',status='confirmed',amount=10,description='Teste <b>literal</b>',created_at='2026-01-01T00:00:00Z')
db={'profiles':[{'id':uid,'name':'Conta teste'}],'categories':[dict(id=1,name='Alimentação',type='expense',user_id=uid,color='#123456'),dict(id=2,name='Salário',type='income',user_id=uid)],'transactions':[fixture(i) for i in range(1,1502)],'installment_groups':[],'beneficiaries':[],'settings':[]}
bad=''
journal=[]
commits={}
calls=Counter()
def handle(route):
 r=route.request
 u=url.urlparse(r.url)
 if u.hostname=='localhost':
  path=root/(u.path[1:] or 'index.html')
  return route.fulfill(path=path,content_type=('application/javascript' if path.suffix=='.js' else mimetypes.guess_type(path)[0] or 'application/octet-stream')) if path.is_file() else route.abort()
 if not u.path.startswith('/rest/v1/'):return route.abort()
 name=u.path.split('/')[-1]
 query=url.parse_qs(u.query)
 headers={'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Content-Range','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS'}
 if r.method=='OPTIONS':return route.fulfill(status=204,headers=headers)
 calls[(name,r.method)]+=1
 if bad==name:return route.fulfill(status=400,json={'message':'synthetic failure'},headers=headers)
 if name=='gf_commit':
  body=r.post_data_json
  key=body['request_id']
  if key not in commits:
   rows=[dict(t) for t in db['transactions']]
   for change in body['items']:
    before,after=change['before'],change['after']
    live=next((x for x in rows if x['id']==before['id'] and x['user_id']==uid),None)
    if not live or any((live.get(k) if live.get(k)!=None else {'description':'','beneficiary':'','notes':'','installment_num':1,'total_installments':1}.get(k))!=v for k,v in before.items()):
     return route.fulfill(status=400,json={'message':'GF_CONFLICT'},headers=headers)
    if after:live.update(after)
    else:rows.remove(live)
   db['transactions']=rows
   commits[key]=body
  return route.fulfill(json=key,headers=headers)
 if name=='gf_pull':
  since=r.post_data_json['since_rev']
  changes=[c for c in journal if since is not None and c['rev']>since]
  return route.fulfill(json=dict(head=len(journal),uid=uid,full=since is None,changes=changes),headers=headers)
 rows=db[name]
 if r.method=='GET':
  start=int(query.get('offset',[0])[0])
  end=start+int(query.get('limit',[500])[0])
  headers['Content-Range']=f'{start}-{min(len(rows),end)-1}/{len(rows)}'
  result=rows[0] if name=='profiles' else rows[start:end]
 elif r.method=='POST':
  data=r.post_data_json
  result=data if isinstance(data,list) else [data]
  for item in result:
   assert item.get('user_id')==uid
   item.setdefault('id',len(rows)+1)
   assert not any(x['id']==item['id'] for x in rows)
   rows.append(item)
 else:
  assert query['user_id']==['eq.'+uid]
  result=[x for x in rows if x['id']==int(query['id'][0][3:])]
  for item in result:
   if r.method=='PATCH':item.update(r.post_data_json)
   else:rows.remove(item)
 route.fulfill(json=result,headers=headers)
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block',timezone_id='America/Sao_Paulo')
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.on('console',lambda m:print(m.text[:150]) if m.type=='error' else None)
 page.route('**/*',handle)
 page.goto('http://localhost/')
 ev=page.evaluate
 print('start',errors)
 ev("""async user=>{
  supa.auth.getSession=async()=>({data:{session:{user}}});
  await onAuthSuccess(user);
 }""",user)
 print('initial',errors,calls)
 assert ev("DB.getAll('transactions').then(a=>a.length)")==1501
 assert ev("addMo('2026-01-31',1)")=='2026-02-28'
 assert ev("addMo('2024-01-31',1)")=='2024-02-29'
 assert ev("addMo('2026-01-31',2)")=='2026-03-31'
 assert ev("splitAmount(100,3)")==[33.33,33.34]
 assert ev("splitAmount(0.29,2)")==[0.14,0.15]
 assert ev("document.querySelectorAll('.tx-desc b').length")==0
 for view in ['dashboard','extrato','config','financeiro','profile','export','form']:
  ev('v=>navigate(v)',view)
  page.wait_for_timeout(120)
  assert page.locator('#view-'+view).is_visible(),view
 print('views',errors)
 assert ev("loadExports(new Set(['pdf','xlsx']),true)")
 assert ev("""async()=>{
   const txs=(await DB.getAll('transactions')).slice(0,8);
   const files=[genPDF(txs,'Teste',''),genXLSX(txs,'Teste',''),await genPNG(txs,'Teste','')];
   const zip=new JSZip();files.forEach((f,i)=>zip.file('file'+i,f));
   return files.every(f=>f?.size>200) && (await zip.generateAsync({type:'blob'})).size>500;
 }""")
 assert ev("""async()=>{
   let changed=false;
   supa.auth.updateUser=async data=>{changed=data.current_password==='original'&&data.password==='new-demo';return {error:null}};
   document.querySelector('#prof-pw-old').value='original';
   document.querySelector('#prof-pw-new').value=document.querySelector('#prof-pw-confirm').value='new-demo';
   await savePassword();
   return changed&&!await DB.getSetting('user_password');
 }""")
 assert ev("typeof XLSX==='object' && !!window.jspdf && !!window.JSZip")
 ev("""async()=>{
  document.querySelector('#f-amount').value=35;
  document.querySelector('#f-date').value='2028-01-31';
  document.querySelector('#f-category').value='Alimentação';
  tipoComp='fixed';
  await saveTransaction();
  await syncPendingQueue();
 }""")
 assert calls['transactions','POST']==calls['installment_groups','POST']==1,calls
 assert len(db['transactions'])==1519
 assert db['transactions'][-17]['date']=='2028-02-29'
 assert ev("DB.getAll('pending').then(a=>a.length)") == 0
 ev("""async id=>{
   await openEditModal(id);
   document.querySelector('input[name="ed-scope"][value="future"]').checked=true;
   document.querySelector('#ed-amount').value='42';
   await saveEdit(id,true);
   await syncPendingQueue()
 }""",db['transactions'][-18]['id'])
 assert len(db['transactions'])==1519 and all(t['amount']==42 and t['total_installments']==0 for t in db['transactions'][-18:])
 # Initial page, then remote changes without another history download.
 initial=calls['transactions','GET']
 def delta(item):
  journal.append(dict(rev=len(journal)+1,entity='transactions',row_id=80000,item=item))
 delta(fixture(80000))
 ev("syncFromSupabase()")
 assert ev("DB.get('transactions',80000).then(t=>t.amount)")==10
 delta(dict(fixture(80000),amount=23))
 ev("syncFromSupabase()")
 assert ev("DB.get('transactions',80000).then(t=>t.amount)")==23
 delta(None)
 ev("syncFromSupabase()")
 assert ev("DB.get('transactions',80000).then(t=>!t)")
 ev("syncFromSupabase()")
 assert calls['transactions','GET']==initial
 delta(dict(fixture(80000),user_id='other'))
 assert ev("syncFromSupabase().then(()=>false,()=>true)")
 assert ev("DB.getSetting('gfRevision1')")==3
 journal.pop()
 ev("DB.setSetting('gfRevision1',null)")
 bad='categories'
 assert ev("syncFromSupabase().then(()=>false,()=>true)")
 assert ev("DB.getAll('transactions').then(a=>a.length)")==1519
 bad='transactions'
 ev("DB.add('transactions',{...supaRowToLocal("+json.dumps(fixture(99998))+"),id:99998})")
 assert ev("syncPendingQueue().then(()=>false,()=>true)")
 assert ev("DB.getAll('pending').then(a=>a.length)")==1
 assert ev("DB.replace({}).then(()=>false,()=>true)")
 assert ev("DB.getAll('transactions').then(a=>a.length)")==1520
 bad=''
 assert ev("""async()=>{const u=currentUser;currentUser={id:'B'};try{await syncPendingQueue();return false}catch{return true}finally{currentUser=u}}""")
 ev("syncPendingQueue()")
 assert len(db['transactions'])==1520
 ev("DB.del('transactions',99998)")
 ev("syncPendingQueue()")
 assert len(db['transactions'])==1519
 ev("setThemePref('dark',null);applyBrandColor('#6B21A8',true)")
 page.wait_for_timeout(350)
 ev("syncFromSupabase()")
 assert ev("localStorage.gf_theme==='dark' && localStorage.gf_brand_color.toLowerCase()==='#6b21a8'")
 page.set_viewport_size({'width':390,'height':844})
 ev("navigate('dashboard')")
 page.wait_for_timeout(250)
 assert ev("document.documentElement.scrollWidth<=390")
 bad='gf_pull'
 ev("window.confirm=()=>true;clearAllData()")
 assert calls['transactions','DELETE']==0 and calls['gf_commit','POST']>0
 assert len(db["transactions"])==1519
 assert not errors,errors
 print('PASS',calls)
 browser.close()
