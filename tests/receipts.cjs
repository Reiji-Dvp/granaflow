const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const scope={ym:s=>s.slice(0,7)};
vm.runInNewContext(fs.readFileSync('js/receipts.js','utf8'),scope);
const {buildLedger,receiptDetails}=scope;
const expense=(id,category,amount,beneficiary='Ana',date='2026-11-01')=>({id,category,amount,beneficiary,date,type:'expense',status:'confirmed'});
const income=(id,amount,detail='')=>({...expense(id,'Recebimento',amount,'Ana','2026-12-03'),type:'income',description:'Recebimento — Ana'+detail+' · Ref. Nov 2026'});
const rows=[expense(1,'Cartão',100),expense(2,'Empréstimo',200),expense(3,'Empréstimo',50),expense(4,'Cartão',100,'Bia'),expense(5,'Cartão',100,'Ana','2026-12-01')];
const tx=[...rows,income(6,120),income(7,179.99,' (Empréstimo)'),income(8,20,' (Empréstimo) · Item #3'),{...income(9,200),description:'Salário'},{...income(10,50),status:'pending'}];
for(const list of [tx,[...tx].reverse()]){
 const ledger=buildLedger(list,'Eu');
 assert.deepEqual(rows.map(t=>ledger.expenses.get(t.id).paid),[10000,19999,2000,0,0]);
 assert.equal(ledger.remaining('Ana','2026-11','Empréstimo',2),1);
 assert.equal(ledger.totals(rows).open,23001);
}
const excess=buildLedger([...rows,income(11,350,' (Empréstimo)')],'Eu');
assert.equal(excess.unused[0].left,10000);
assert.equal(excess.totals(rows).paid,25000);
if(process.argv[2]){
 const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 const payments=data.transactions.filter(t=>t.description?.startsWith('Recebimento — ')&&t.status==='confirmed');
 assert.ok(payments.every(receiptDetails));
 console.log('Recognized',payments.length);
}
console.log('PASS receipts');
