const express=require('express'),DB=require('better-sqlite3'),crypto=require('crypto'),path=require('path');
const db=new DB(path.join(process.env.DATA_DIR||__dirname,'natasha.db'));
db.exec(`create table if not exists users(id integer primary key,username text unique,hash text,role text);
create table if not exists items(barcode text primary key,name text,details text,price real,cost real default 0,qty integer default 0,photo text);
create table if not exists sales(id integer primary key,at text,user text,total real,profit real,status text default 'ok',lines text);
create table if not exists log(id integer primary key,at text,user text,barcode text,what text);
create table if not exists sessions(t text primary key,uid integer)`);
db.exec(`create table if not exists customers(id integer primary key,name text,phone text);create table if not exists payments(id integer primary key,at text,user text,cid integer,amount real,method text);create table if not exists returns(id integer primary key,at text,user text,sale integer,barcode text,q integer,cash real,method text);create table if not exists expenses(id integer primary key,at text,title text,amount real);create table if not exists receipts(id integer primary key,at text,user text,barcode text,name text,q integer,cost real,supplier text);create table if not exists closes(id integer primary key,at text,user text,expected real,counted real,diff real);create table if not exists kv(k text primary key,v text)`);
['alter table items add column offer real default 0',"alter table sales add column disc real default 0","alter table sales add column method text default 'cash'",'alter table sales add column cid integer','alter table sales add column cname text',"alter table sales add column paid real default 0"].forEach(x=>{try{db.exec(x)}catch(e){}});
db.exec('update sales set paid=total where cid is null and paid=0');
db.exec(`create table if not exists orders(id integer primary key,code text unique,at text,name text,phone text,address text,delivery integer,note text,lines text,total real,method text,pay text,ref text,status text,seen integer default 0,sale integer);create table if not exists campaigns(id integer primary key,name text,pct real,d1 text default '',d2 text default '',cat text default '',active integer default 1)`);
['alter table items add column pub integer default 1','alter table items add column wm integer default 0','alter table items add column maint text'].forEach(x=>{try{db.exec(x)}catch(e){}});
db.exec(`create table if not exists repairs(id integer primary key,at text,user text,cust text,phone text,device text,fault text,status text,cost real,note text);create table if not exists suppliers(id integer primary key,name text,phone text);create table if not exists sledger(id integer primary key,at text,user text,sid integer,kind text,amount real,note text)`);
['alter table items add column wprice real default 0','alter table items add column cat text',"alter table items add column minq integer default 3"].forEach(x=>{try{db.exec(x)}catch(e){}});
const H=p=>crypto.scryptSync(p,'ntc',32).toString('hex'),now=()=>new Date(Date.now()+3*36e5).toISOString().replace('T',' ').slice(0,19);
if(!db.prepare('select 1 from users').get())db.prepare('insert into users(username,hash,role) values(?,?,?)').run('admin',H(process.env.ADMIN_PASSWORD||'admin123'),'admin');
const app=express();app.set('trust proxy',1);app.use(express.json({limit:'3mb'}));app.use(express.static(path.join(__dirname,'public')));
const log=(u,b,w)=>db.prepare('insert into log(at,user,barcode,what) values(?,?,?,?)').run(now(),u,b,w);
app.post('/api/login',(q,r)=>{const u=db.prepare('select * from users where username=? and hash=?').get(q.body.username,H(q.body.password||''));
 if(!u)return r.status(401).json({error:'اسم المستخدم أو كلمة المرور غلط'});const t=crypto.randomBytes(24).toString('hex');
 db.prepare('insert into sessions values(?,?)').run(t,u.id);r.json({token:t,user:u.username,role:u.role})});

const hits={},tg=t=>{if(process.env.TG_TOKEN&&process.env.TG_CHAT)fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:process.env.TG_CHAT,text:t})}).catch(()=>{})},
 camps=()=>{const d=now().slice(0,10);return db.prepare("select * from campaigns where active=1 and (d1='' or d1<=?) and (d2='' or d2>=?)").all(d,d)},
 disc=(i,C=camps())=>Math.max(i.offer||0,...C.filter(c=>!c.cat||c.cat===i.cat).map(c=>c.pct));
app.get(['/shop','/kiosk'],(q,r)=>r.sendFile(path.join(__dirname,'public','catalog.html')));
app.get('/api/pub/info',(q,r)=>r.json({phone:kv('phone',''),addr:kv('addr',''),payinfo:kv('payinfo','')}));
app.get('/api/pub/offers',(q,r)=>r.json(camps().map(c=>({name:c.name,pct:c.pct,end:c.d2,cat:c.cat}))));
app.get('/api/pub/items',(q,r)=>{const C=camps();r.json(db.prepare('select barcode,name,details,price,qty,minq,cat,wm,maint,offer,length(photo)>0 as hp from items where pub=1 order by name').all().map(i=>{const d=disc(i,C);
 return{barcode:i.barcode,name:i.name,details:i.details,price:i.price,disc:d,final:Math.round(i.price*(1-d/100)),st:i.qty<=0?0:i.qty<=(i.minq??3)?1:2,cat:i.cat,wm:i.wm,maint:i.maint,photo:!!i.hp}}))});
app.get('/api/pub/photo/:b',(q,r)=>{const i=db.prepare('select photo from items where barcode=? and pub=1').get(q.params.b),m=i&&i.photo&&/^data:(.+?);base64,(.*)$/.exec(i.photo);if(!m)return r.status(404).end();r.type(m[1]).set('Cache-Control','public,max-age=600').send(Buffer.from(m[2],'base64'))});
app.post('/api/pub/orders',(q,r)=>{const B=q.body,ip=q.ip,t=Date.now();hits[ip]=(hits[ip]||[]).filter(x=>t-x<36e5);if(hits[ip].length>=10)return r.status(429).json({error:'طلبات كثيرة، حاول لاحقاً'});
 const name=String(B.name||'').trim().slice(0,80),phone=String(B.phone||'').trim().slice(0,20),L=Array.isArray(B.lines)?B.lines.slice(0,30):[],del=B.delivery==='delivery',addr=String(B.address||'').trim().slice(0,300),m=['zaincash','qi'].includes(B.method)?B.method:'zaincash';
 if(!name||phone.replace(/\D/g,'').length<10)return r.status(400).json({error:'اكتب الاسم ورقم هاتف صحيح'});if(!L.length)return r.status(400).json({error:'السلة فاضية'});if(del&&!addr)return r.status(400).json({error:'اكتب العنوان للتوصيل'});
 try{let o;db.transaction(()=>{let total=0;const out=[],C=camps();
  for(const l of L){const n=parseInt(l.q),i=db.prepare('select * from items where barcode=? and pub=1').get(String(l.barcode));if(!i||!(n>0)||n>50)throw new Error('مادة غير صحيحة');if(i.qty<n)throw new Error('الكمية غير متوفرة: '+i.name);
   const p=Math.round(i.price*(1-disc(i,C)/100));db.prepare('update items set qty=qty-? where barcode=?').run(n,i.barcode);total+=p*n;out.push({barcode:i.barcode,name:i.name,price:p,cost:i.cost,q:n,r:0,serial:'',wm:i.wm||0,cat:i.cat||''})}
  const code=crypto.randomBytes(4).toString('hex').toUpperCase(),id=db.prepare("insert into orders(code,at,name,phone,address,delivery,note,lines,total,method,pay,status,seen) values(?,?,?,?,?,?,?,?,?,?,'unpaid','new',0)").run(code,now(),name,phone,addr,del?1:0,String(B.note||'').slice(0,300),JSON.stringify(out),total,m).lastInsertRowid;o={id,code,total,out}})();
  hits[ip].push(t);tg(`🛒 طلب جديد #${o.id}\n${name} — ${phone}\n${del?'توصيل: '+addr:'استلام من المحل'}\n`+o.out.map(l=>`• ${l.name} ×${l.q}`).join('\n')+`\nالمجموع: ${o.total.toLocaleString('en')} د.ع — بانتظار الدفع`);r.json({id:o.id,code:o.code,total:o.total})}catch(e){r.status(400).json({error:e.message})}});
const ordBy=c=>db.prepare('select * from orders where code=?').get(String(c).toUpperCase());
app.get('/api/pub/orders/:code',(q,r)=>{const o=ordBy(q.params.code);if(!o)return r.status(404).json({error:'رقم الطلب غير صحيح'});r.json({id:o.id,at:o.at,total:o.total,status:o.status,pay:o.pay,delivery:o.delivery,lines:JSON.parse(o.lines).map(l=>({name:l.name,q:l.q,price:l.price}))})});
app.post('/api/pub/orders/:code/pay',(q,r)=>{const o=ordBy(q.params.code),ref=String(q.body.ref||'').trim().slice(0,60);if(!o||o.pay!=='unpaid'||o.status==='cancelled')return r.status(400).json({error:'لا يمكن تسجيل الدفع لهذا الطلب'});if(!ref)return r.status(400).json({error:'اكتب رقم العملية'});
 db.prepare("update orders set pay='submitted',ref=?,seen=0 where id=?").run(ref,o.id);tg(`💳 رقم عملية دفع للطلب #${o.id}: ${ref}\nالمبلغ: ${o.total.toLocaleString('en')} د.ع — ${o.name} ${o.phone}`);r.json({ok:1})});
app.use('/api',(q,r,n)=>{const u=db.prepare('select u.* from sessions s join users u on u.id=s.uid where s.t=?').get(q.get('x-token'));
 if(!u)return r.status(401).json({error:'سجّل الدخول'});q.u=u;n()});
const admin=(q,r,n)=>q.u.role==='admin'?n():r.status(403).json({error:'للمشرف فقط'});
const strip=(q,i)=>{if(q.u.role!=='admin')delete i.cost;return i};
app.put('/api/items/:b',(q,r)=>{const b=q.params.b,n=q.body,o=db.prepare('select * from items where barcode=?').get(b);
 if(!n.name)return r.status(400).json({error:'اكتب اسم المادة'});
 const cost=q.u.role==='admin'?+n.cost||0:(o?o.cost:0);
 db.prepare(`insert into items(barcode,name,details,price,cost,qty,photo,offer,wprice,cat,minq,wm,maint,pub) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?) on conflict(barcode) do update set name=excluded.name,details=excluded.details,price=excluded.price,cost=excluded.cost,qty=excluded.qty,photo=coalesce(excluded.photo,photo),offer=excluded.offer,wprice=excluded.wprice,cat=excluded.cat,minq=excluded.minq,wm=excluded.wm,maint=excluded.maint,pub=excluded.pub`)
  .run(b,n.name,n.details||'',+n.price||0,cost,parseInt(n.qty)||0,n.photo||null,Math.min(100,Math.max(0,+n.offer||0)),+n.wprice||0,String(n.cat||'').trim(),n.minq===''||n.minq==null?3:parseInt(n.minq),parseInt(n.wm)||0,String(n.maint||'').trim(),n.pub===false||n.pub==='0'?0:1);
 if(!o)log(q.u.username,b,'إضافة مادة: '+n.name);else{
  if(o.price!=n.price)log(q.u.username,b,`السعر ${o.price} ← ${n.price}`);
  if(o.qty!=n.qty)log(q.u.username,b,`الكمية ${o.qty} ← ${n.qty}`)}
 r.json({ok:1})});
app.get('/api/sales',(q,r)=>{const f=q.query.from||now().slice(0,10),t=q.query.to||f;
 const rows=db.prepare("select * from sales where substr(at,1,10) between ? and ? order by id desc").all(f,t).map(s=>({...s,lines:JSON.parse(s.lines)}));
 r.json(rows.map(s=>{if(q.u.role!=='admin'){delete s.profit;s.lines.forEach(l=>delete l.cost)}return s}))});
app.get('/api/users',admin,(q,r)=>r.json(db.prepare('select id,username,role from users').all()));
app.post('/api/users',admin,(q,r)=>{try{db.prepare('insert into users(username,hash,role) values(?,?,?)').run(q.body.username,H(q.body.password),'staff');r.json({ok:1})}catch(e){r.status(400).json({error:'الاسم مستخدم'})}});
app.delete('/api/users/:id',admin,(q,r)=>{db.prepare("delete from users where id=? and role='staff'").run(q.params.id);r.json({ok:1})});
app.get('/api/export',admin,(q,r)=>{const c=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 r.type('text/csv').send('\ufeff'+['الباركود,الاسم,السعر,سعر الشراء,الكمية',...db.prepare('select * from items').all().map(i=>[i.barcode,i.name,i.price,i.cost,i.qty].map(c).join(','))].join('\n'))});

const kv=(k,d)=>{const x=db.prepare('select v from kv where k=?').get(k);return x?JSON.parse(x.v):d},setkv=(k,v)=>db.prepare('insert into kv values(?,?) on conflict(k) do update set v=excluded.v').run(k,JSON.stringify(v)),day=()=>now().slice(0,10);
app.get('/api/settings',(q,r)=>r.json({rate:kv('rate',1500),phone:kv('phone',''),addr:kv('addr',''),payinfo:kv('payinfo','')}));
app.put('/api/settings',admin,(q,r)=>{['rate','phone','addr','payinfo'].forEach(k=>q.body[k]!==undefined&&setkv(k,k==='rate'?+q.body[k]:q.body[k]));r.json({ok:1})});
app.post('/api/genbarcode',(q,r)=>{const n=kv('bc',0)+1;setkv('bc',n);r.json({barcode:'NTC'+String(n).padStart(6,'0')})});
app.post('/api/sales',(q,r)=>{const B=q.body,L=B.lines||[];if(!L.length)return r.status(400).json({error:'السلة فاضية'});
 try{db.transaction(()=>{let sub=0,cost=0;const out=[];
  for(const l of L){const i=db.prepare('select * from items where barcode=?').get(l.barcode);
   if(!i||i.qty<l.q)throw new Error('الكمية غير كافية: '+(i?i.name:l.barcode));
   const pr=B.wholesale&&i.wprice>0?i.wprice:Math.round(i.price*(1-disc(i)/100));db.prepare('update items set qty=qty-? where barcode=?').run(l.q,l.barcode);
   sub+=pr*l.q;cost+=i.cost*l.q;out.push({barcode:i.barcode,name:i.name,price:pr,cost:i.cost,q:l.q,r:0,serial:String(l.serial||'').trim(),wm:+l.wm||0,cat:i.cat||''})}
  const d=Math.min(100,Math.max(0,+B.discount||0)),total=Math.round(sub*(1-d/100)),m=B.method||'cash',
   cu=B.customer?db.prepare('select * from customers where id=?').get(B.customer):null,paid=cu?Math.min(total,Math.max(0,+B.paid||0)):total,at=now();
  const id=db.prepare('insert into sales(at,user,total,profit,lines,disc,method,cid,cname,paid) values(?,?,?,?,?,?,?,?,?,?)').run(at,q.u.username,total,total-cost,JSON.stringify(out),d,m,cu?cu.id:null,cu?cu.name:'',paid).lastInsertRowid;
  r.json({id,total,paid,at,lines:out,disc:d,cname:cu?cu.name:'',method:m})})()}catch(e){r.status(400).json({error:e.message})}});
app.post('/api/sales/:id/cancel',(q,r)=>{const s=db.prepare("select * from sales where id=? and status='ok'").get(q.params.id);
 if(!s)return r.status(404).json({error:'الوصل غير موجود أو ملغي'});
 db.transaction(()=>{JSON.parse(s.lines).forEach(l=>db.prepare('update items set qty=qty+? where barcode=?').run(l.q-(l.r||0),l.barcode));
  db.prepare("update sales set status='cancelled' where id=?").run(s.id);log(q.u.username,'','إلغاء وصل رقم '+s.id)})();r.json({ok:1})});
app.post('/api/sales/:id/return',(q,r)=>{const s=db.prepare("select * from sales where id=? and status='ok'").get(q.params.id);if(!s)return r.status(404).json({error:'الوصل غير موجود'});
 const L=JSON.parse(s.lines),l=L.find(x=>x.barcode===q.body.barcode),n=parseInt(q.body.q)||0;
 if(!l||n<1||n>l.q-(l.r||0))return r.status(400).json({error:'كمية الإرجاع غير صحيحة'});
 const refund=Math.round(l.price*n*(1-s.disc/100)),total=s.total-refund,paid=Math.min(s.paid,total);l.r=(l.r||0)+n;
 db.transaction(()=>{db.prepare('update items set qty=qty+? where barcode=?').run(n,l.barcode);
  db.prepare('update sales set lines=?,total=?,paid=?,profit=profit-? where id=?').run(JSON.stringify(L),total,paid,refund-l.cost*n,s.id);
  db.prepare('insert into returns(at,user,sale,barcode,q,cash,method) values(?,?,?,?,?,?,?)').run(now(),q.u.username,s.id,l.barcode,n,s.paid-paid,s.method);
  log(q.u.username,l.barcode,`إرجاع ${n} من وصل ${s.id}`)})();r.json({ok:1,refund})});
app.get('/api/customers',(q,r)=>{const s=db.prepare("select cid,sum(total-paid) d from sales where status='ok' and cid is not null group by cid").all(),p=db.prepare('select cid,sum(amount) a from payments group by cid').all();
 r.json(db.prepare('select * from customers order by name').all().map(c=>({...c,bal:(s.find(x=>x.cid===c.id)||{d:0}).d-(p.find(x=>x.cid===c.id)||{a:0}).a})))});
app.post('/api/customers',(q,r)=>{if(!q.body.name)return r.status(400).json({error:'اكتب الاسم'});r.json({id:db.prepare('insert into customers(name,phone) values(?,?)').run(q.body.name,q.body.phone||'').lastInsertRowid})});
app.post('/api/customers/:id/pay',(q,r)=>{const a=+q.body.amount;if(!(a>0))return r.status(400).json({error:'اكتب المبلغ'});db.prepare('insert into payments(at,user,cid,amount,method) values(?,?,?,?,?)').run(now(),q.u.username,q.params.id,a,'cash');r.json({ok:1})});
app.get('/api/customers/:id',(q,r)=>r.json({sales:db.prepare("select id,at,total,paid from sales where cid=? and status='ok' order by id desc").all(q.params.id),pay:db.prepare('select at,amount from payments where cid=? order by id desc').all(q.params.id)}));
app.get('/api/receipts',(q,r)=>r.json(db.prepare('select * from receipts order by id desc limit 200').all().map(x=>strip(q,x))));
app.post('/api/import',admin,(q,r)=>{let n=0;db.transaction(()=>{for(const x of q.body.rows||[]){const b=String(x.barcode||'').trim();if(!b||!x.name)continue;
 db.prepare('insert into items(barcode,name,price,cost,qty) values(?,?,?,?,?) on conflict(barcode) do update set name=excluded.name,price=excluded.price,cost=excluded.cost,qty=excluded.qty').run(b,String(x.name),+x.price||0,+x.cost||0,parseInt(x.qty)||0);n++}log(q.u.username,'','استيراد '+n+' مادة')})();r.json({n})});
app.post('/api/stocktake',(q,r)=>{let n=0;db.transaction(()=>{for(const c of q.body.counts||[]){const i=db.prepare('select * from items where barcode=?').get(c.barcode),v=parseInt(c.qty);
 if(i&&!isNaN(v)&&v!==i.qty){db.prepare('update items set qty=? where barcode=?').run(v,c.barcode);log(q.u.username,c.barcode,`جرد: الكمية ${i.qty} ← ${v}`);n++}}})();r.json({n})});
app.get('/api/expenses',admin,(q,r)=>r.json(db.prepare('select * from expenses order by id desc limit 300').all()));
app.post('/api/expenses',admin,(q,r)=>{if(!q.body.title||!(+q.body.amount>0))return r.status(400).json({error:'اكتب النوع والمبلغ'});db.prepare('insert into expenses(at,title,amount) values(?,?,?)').run(q.body.date||day(),q.body.title,+q.body.amount);r.json({ok:1})});
app.delete('/api/expenses/:id',admin,(q,r)=>{db.prepare('delete from expenses where id=?').run(q.params.id);r.json({ok:1})});
const cashNow=()=>{const d=day()+'%',g=(t,c)=>db.prepare(`select coalesce(sum(${c}),0) s from ${t} where method='cash' and at like ?`+(t==='sales'?" and status='ok'":'')).get(d).s;return g('sales','paid')+g('payments','amount')-g('returns','cash')};
app.get('/api/close',(q,r)=>r.json({expected:cashNow(),history:db.prepare('select * from closes order by id desc limit 14').all()}));
app.post('/api/close',(q,r)=>{const e=cashNow(),c=+q.body.counted;if(isNaN(c))return r.status(400).json({error:'اكتب النقد الموجود'});db.prepare('insert into closes(at,user,expected,counted,diff) values(?,?,?,?,?)').run(now(),q.u.username,e,c,c-e);r.json({ok:1})});
app.get('/api/reports',admin,(q,r)=>{const t=day(),f=q.query.from||t.slice(0,8)+'01',to=q.query.to||t,top={},cats={},emp={},days={},months={},met={};let rev=0,pr=0;
 db.prepare("select * from sales where status='ok' and substr(at,1,10) between ? and ?").all(f,to).forEach(s=>{rev+=s.total;pr+=s.profit;emp[s.user]=(emp[s.user]||0)+s.total;
  days[s.at.slice(0,10)]=(days[s.at.slice(0,10)]||0)+s.total;months[s.at.slice(0,7)]=(months[s.at.slice(0,7)]||0)+s.total;met[s.method]=(met[s.method]||0)+s.paid;
  JSON.parse(s.lines).forEach(l=>{const n=l.q-(l.r||0),x=top[l.name]=top[l.name]||{q:0,v:0};x.q+=n;x.v+=n*l.price;const c=l.cat||'بدون قسم';cats[c]=(cats[c]||0)+n*l.price})});
 const ex=db.prepare('select coalesce(sum(amount),0) s from expenses where at between ? and ?').get(f,to).s,since=new Date(Date.now()-30*864e5).toISOString().slice(0,10),sold=new Set();
 db.prepare("select lines from sales where status='ok' and substr(at,1,10)>=?").all(since).forEach(s=>JSON.parse(s.lines).forEach(l=>sold.add(l.barcode)));
 r.json({rev,pr,ex,net:pr-ex,cats,top:Object.entries(top).sort((a,b)=>b[1].q-a[1].q).slice(0,10),emp,days,months,met,slow:db.prepare('select barcode,name,qty from items where qty>0').all().filter(i=>!sold.has(i.barcode)).slice(0,30)})});

app.get('/api/items',(q,r)=>{const t=now().slice(0,10),D=n=>new Date(Date.now()+3*36e5-n*864e5).toISOString().slice(0,10),d7=D(6),s0={},s7={},s30={};
 db.prepare("select at,lines from sales where status='ok' and substr(at,1,10)>=?").all(D(29)).forEach(s=>{const a=s.at.slice(0,10);JSON.parse(s.lines).forEach(l=>{const n=l.q-(l.r||0);s30[l.barcode]=(s30[l.barcode]||0)+n;if(a>=d7)s7[l.barcode]=(s7[l.barcode]||0)+n;if(a===t)s0[l.barcode]=(s0[l.barcode]||0)+n})});
 const C=camps();r.json(db.prepare('select * from items order by name').all().map(i=>strip(q,{...i,disc:disc(i,C),soldToday:s0[i.barcode]||0,sold7:s7[i.barcode]||0,sold30:s30[i.barcode]||0})))});
app.get('/api/log',admin,(q,r)=>{const s='%'+(q.query.q||'')+'%';r.json(db.prepare('select * from log where at>=? and at<=? and user like ? and (what like ? or barcode like ?) order by id desc limit 1000').all(q.query.from||'0000',(q.query.to||'9999')+' 99','%'+(q.query.user||'')+'%',s,s))});
app.post('/api/receive',(q,r)=>{const B=q.body,n=parseInt(B.q),i=db.prepare('select * from items where barcode=?').get(B.barcode);
 if(!i||!(n>0))return r.status(400).json({error:'مادة أو كمية غير صحيحة'});const A=q.u.role==='admin';
 const cost=A&&+B.cost?(B.usd?B.cost*kv('rate',1500):+B.cost):i.cost,sp=A&&B.sid?db.prepare('select * from suppliers where id=?').get(B.sid):null,L=db.prepare('insert into sledger(at,user,sid,kind,amount,note) values(?,?,?,?,?,?)');
 db.transaction(()=>{db.prepare('update items set qty=qty+?,cost=? where barcode=?').run(n,cost,B.barcode);
  db.prepare('insert into receipts(at,user,barcode,name,q,cost,supplier) values(?,?,?,?,?,?,?)').run(now(),q.u.username,B.barcode,i.name,n,cost,sp?sp.name:(B.supplier||''));
  if(sp){L.run(now(),q.u.username,sp.id,'buy',Math.round(cost*n),i.name+' ×'+n);if(+B.paid>0)L.run(now(),q.u.username,sp.id,'pay',+B.paid,'دفعة مع الاستلام')}
  log(q.u.username,B.barcode,`استلام ${n} من ${sp?sp.name:(B.supplier||'-')}`)})();r.json({ok:1})});
app.get('/api/warranty',(q,r)=>{const t=String(q.query.q||'').trim().toLowerCase();if(!t)return r.json([]);const out=[],today=day();
 db.prepare("select s.*,c.phone from sales s left join customers c on c.id=s.cid where s.status='ok' order by s.id desc").all().forEach(s=>JSON.parse(s.lines).forEach(l=>{
  if(!(l.serial||l.wm)||![l.serial,l.name,s.cname,s.phone,String(s.id)].some(x=>String(x||'').toLowerCase().includes(t)))return;
  const u=new Date(s.at.slice(0,10));u.setUTCMonth(u.getUTCMonth()+(+l.wm||0));const until=u.toISOString().slice(0,10);
  out.push({sale:s.id,at:s.at,name:l.name,serial:l.serial||'',wm:l.wm||0,until,active:l.wm>0&&until>=today,cname:s.cname,phone:s.phone||''})}));r.json(out.slice(0,60))});
app.get('/api/repairs',(q,r)=>r.json(db.prepare("select * from repairs order by status='مسلّم',id desc limit 300").all()));
app.post('/api/repairs',(q,r)=>{const B=q.body;if(!B.device||!B.cust)return r.status(400).json({error:'اكتب الزبون والجهاز'});
 const id=db.prepare("insert into repairs(at,user,cust,phone,device,fault,status,cost) values(?,?,?,?,?,?,'مستلم',?)").run(now(),q.u.username,B.cust,B.phone||'',B.device,B.fault||'',+B.cost||0).lastInsertRowid;log(q.u.username,'','صيانة جديدة #'+id+': '+B.device);r.json({id})});
app.put('/api/repairs/:id',(q,r)=>{const B=q.body,o=db.prepare('select * from repairs where id=?').get(q.params.id);if(!o)return r.status(404).json({error:'غير موجود'});
 db.prepare('update repairs set status=?,cost=? where id=?').run(B.status||o.status,B.cost===undefined?o.cost:+B.cost||0,o.id);if(B.status&&B.status!==o.status)log(q.u.username,'',`صيانة #${o.id}: ${B.status}`);r.json({ok:1})});
app.get('/api/suppliers',admin,(q,r)=>r.json(db.prepare("select s.*,coalesce((select sum(case kind when 'buy' then amount else -amount end) from sledger where sid=s.id),0) bal from suppliers s order by name").all()));
app.post('/api/suppliers',admin,(q,r)=>{if(!q.body.name)return r.status(400).json({error:'اكتب الاسم'});r.json({id:db.prepare('insert into suppliers(name,phone) values(?,?)').run(q.body.name,q.body.phone||'').lastInsertRowid})});
app.post('/api/suppliers/:id/pay',admin,(q,r)=>{const a=+q.body.amount;if(!(a>0))return r.status(400).json({error:'اكتب المبلغ'});db.prepare("insert into sledger(at,user,sid,kind,amount,note) values(?,?,?,'pay',?,'دفعة')").run(now(),q.u.username,q.params.id,a);r.json({ok:1})});
app.get('/api/suppliers/:id',admin,(q,r)=>r.json(db.prepare('select * from sledger where sid=? order by id desc').all(q.params.id)));
app.get('/api/backup',admin,(q,r)=>r.type('application/octet-stream').send(db.serialize()));

const oL=(q,o)=>({...o,lines:JSON.parse(o.lines).map(l=>{const x={...l};if(q.u.role!=='admin')delete x.cost;return x})});
app.get('/api/orders',(q,r)=>r.json(db.prepare('select * from orders order by id desc limit 200').all().map(o=>oL(q,o))));
app.get('/api/orders/count',(q,r)=>r.json(db.prepare("select count(*) n,coalesce(sum(case when seen=0 then 1 else 0 end),0) fresh from orders where status in ('new','confirmed','ready')").get()));
app.post('/api/orders/seen',(q,r)=>{db.prepare('update orders set seen=1').run();r.json({ok:1})});
app.put('/api/orders/:id',(q,r)=>{const o=db.prepare('select * from orders where id=?').get(q.params.id);if(!o)return r.status(404).json({error:'الطلب غير موجود'});
 const st=q.body.status||o.status,pay=q.body.pay||o.pay;if(o.status==='cancelled'&&st!=='cancelled')return r.status(400).json({error:'الطلب ملغي ولا يمكن إعادته'});
 db.transaction(()=>{const L=JSON.parse(o.lines);let sale=o.sale;
  if(st==='cancelled'&&o.status!=='cancelled'){L.forEach(l=>db.prepare('update items set qty=qty+? where barcode=?').run(l.q,l.barcode));if(sale)db.prepare("update sales set status='cancelled' where id=?").run(sale)}
  if(pay==='paid'&&!sale&&st!=='cancelled')sale=db.prepare('insert into sales(at,user,total,profit,lines,disc,method,cid,cname,paid) values(?,?,?,?,?,?,?,?,?,?)').run(now(),'online',o.total,o.total-L.reduce((a,l)=>a+l.cost*l.q,0),o.lines,0,o.method,null,o.name,o.total).lastInsertRowid;
  db.prepare('update orders set status=?,pay=?,sale=? where id=?').run(st,pay,sale||null,o.id);log(q.u.username,'',`طلب أونلاين #${o.id}: ${st} / ${pay}`)})();r.json({ok:1})});
app.get('/api/campaigns',admin,(q,r)=>r.json(db.prepare('select * from campaigns order by id desc').all()));
app.post('/api/campaigns',admin,(q,r)=>{const B=q.body,p=+B.pct;if(!B.name||!(p>0&&p<=90))return r.status(400).json({error:'اكتب اسم العرض ونسبة بين 1 و 90'});
 db.prepare('insert into campaigns(name,pct,d1,d2,cat) values(?,?,?,?,?)').run(B.name,p,B.d1||'',B.d2||'',B.cat||'');r.json({ok:1})});
app.put('/api/campaigns/:id',admin,(q,r)=>{db.prepare('update campaigns set active=? where id=?').run(q.body.active?1:0,q.params.id);r.json({ok:1})});
app.delete('/api/campaigns/:id',admin,(q,r)=>{db.prepare('delete from campaigns where id=?').run(q.params.id);r.json({ok:1})});
app.listen(process.env.PORT||3000);
