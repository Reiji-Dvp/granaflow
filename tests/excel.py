"""Round-trip XLSX exports with synthetic data and an isolated browser."""
import base64,sys,tempfile,zipfile,xml.etree.ElementTree as ET
from decimal import Decimal
exec(open('tests/regression.py',encoding='utf8').read().split('with sync_playwright()')[0])
out=Path(sys.argv[1]) if len(sys.argv)>1 else Path(tempfile.mkdtemp())
out.mkdir(exist_ok=True,parents=True)
rows=[dict(fixture(i),description='Compra '+str(i),beneficiary='Lucas',amount=0.10) for i in range(1,22)]
rows[0].update(type='income',amount=100.25,category='Salário',description='Entrada')
rows[1].update(status='pending',amount=7.35)
rows[-1].update(amount=42.75,category='Drogaria HML',description='Teste de ícone')
db['transactions']=rows
def cells(file,number):
 with zipfile.ZipFile(out/file) as z:
  assert not z.testzip()
  rootNode=ET.fromstring(z.read('xl/worksheets/sheet%d.xml'%number))
  return {c.get('r'):c for c in rootNode.findall('.//{*}c')}
def number(c):
 assert c.get('t','n')=='n' and c.get('s','0')!='0',c.attrib
 return Decimal(c.findtext('{*}v'))
with sync_playwright() as engine:
 browser=engine.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block')
 page.route('**/*',handle)
 page.goto('http://localhost/')
 ev=page.evaluate
 ev("async user=>{supa.auth.getSession=async()=>({data:{session:{user}}});await onAuthSuccess(user)}",user)
 assert ev("loadExports(new Set(['xlsx']))")
 for file,ben in [('Geral.xlsx',''),('Lucas.xlsx','Lucas')]:
  data=ev("""async ([rows,ben])=>{const b=genXLSX(rows,'Teste',ben,10.25);
    const buf=await b.arrayBuffer(),wb=XLSX.read(buf,{type:'array',cellNF:true});
    const g=wb.Sheets.Extrato.G22;
    if(g.t!=='n'||g.v!==-42.75||!g.z.includes('R$')) throw Error('G22');
    return new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(b)})}""",[rows,ben])
  (out/file).write_bytes(base64.b64decode(data))
  tab=cells(file,1)
  assert number(tab['G22'])==Decimal('-42.75')
  assert sum(number(tab['G'+str(i)]) for i in range(2,23))==Decimal('48.35')
  summary=cells(file,2)
  if ben:
   assert [number(summary['B'+str(i)]) for i in [7,8,9]]==list(map(Decimal,['44.55','10.25','34.30']))
   assert abs(float(number(summary['B10']))-34.30/44.55)<1e-10
  else:
   assert [number(summary['B'+str(i)]) for i in [6,7,8]]==list(map(Decimal,['100.25','44.55','55.70']))
  print('PASS',file,'G22 numeric -42.75, sum 48.35 incl pending and summary')
 with page.expect_download() as dl:ev('exportBackup()')
 dl.value.save_as(out/'Completo.xlsx')
 tab=cells('Completo.xlsx',1)
 assert sum(number(tab['G'+str(i)]) for i in range(2,23))==Decimal('48.35')
 summary=cells('Completo.xlsx',2)
 assert [number(summary[k]) for k in ['B2','C2','D2']]==list(map(Decimal,['100.25','44.55','55.70']))
 print('PASS complete export and monthly summary')
 browser.close()
