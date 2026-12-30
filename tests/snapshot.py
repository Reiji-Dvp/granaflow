"""Read-only consistency check. Pass a private public.json export outside this repo."""
import sys
from decimal import Decimal
# Reuse the same intercept-only REST fixture. No Supabase credentials are needed.
exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
original=json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))
count=0
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 for profile in original['profiles']:
  uid=profile['id']
  db={k:[dict(r) for r in rows if r.get('user_id',r['id'])==uid] for k,rows in original.items()}
  db['profiles']=[dict(id=uid,name='Conta')]
  ctx=browser.new_context(service_workers='block')
  page=ctx.new_page()
  page.route('**/*',handle)
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  print("Opening synthetic origin")
  page.set_default_timeout(15000)
  page.goto('http://localhost/')
  print("Validating account")
  data=page.evaluate("""async ([id,name])=>{
   currentUser={id,email:'test@example.org'};
   supa.auth.getSession=async()=>({data:{session:{user:currentUser}}});
   await DB.open();
   await syncFromSupabase();
   // Mirror the display name resolved by onAuthSuccess without writing settings.
   const read=DB.getSetting.bind(DB);
   DB.getSetting=async (key,fallback)=>key==='user_name'&&name?name:read(key,fallback);
   await renderDashboard();
   await renderExtrato();
   await renderFinanceiro();
   const snap=await snapshotVault();
   const secret=crypto.randomUUID();
   const copy=await openVault(await sealVault(snap,secret),secret);
   const empty=Object.fromEntries(tables.map(k=>[k,[]]));
   const plan=planRestore(copy,{owner:id,...empty});
   if(plan.changes.length!==tables.reduce((n,k)=>n+snap[k].length,0)||planRestore(copy,snap).changes.length)
     throw Error('Backup coverage mismatch');
   return (await DB.getAll('transactions')).map(t=>[t.id,t.date,t.amount,t.status,t.group_id]);
  }""",[uid,profile.get("name")])
  print('Review count',page.locator('#receipt-review button[onclick^="openEditModal"]').count())
  assert not errors
  assert sorted(data)==sorted([x['id'],x['date'],x['amount'],x['status'],x['group_id']] for x in db['transactions'])
  count+=len(data)
  print("Checked")
  ctx.close()
 browser.close()
assert count==len(original['transactions'])
assert all(m=='GET' or t=='gf_pull' for t,m in calls)
print('PASS: all accounts, ids, dates, amounts, statuses and group ids match',count)
