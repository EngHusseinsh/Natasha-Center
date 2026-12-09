const express=require('express'),DB=require('better-sqlite3'),crypto=require('crypto'),path=require('path');
const fs=require('fs'),DD=process.env.DATA_DIR||__dirname,DBF=path.join(DD,'natasha.db'),PEND=path.join(DD,'restore.pending');
if(fs.existsSync(PEND))fs.renameSync(PEND,DBF);
const db=new DB(DBF);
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
db.exec(`create table if not exists inst(id integer primary key,sale integer,cid integer,due text,amount real,paid integer default 0);create table if not exists units(serial text primary key,barcode text,cost real,sid integer,at text,status text,sale integer);create table if not exists coupons(id integer primary key,code text unique,pct real,min real default 0,max_uses integer default 0,used integer default 0,active integer default 1);create table if not exists push(endpoint text primary key,sub text,user text);create table if not exists photos(id integer primary key,barcode text,data text)`);
['alter table items add column specs text','alter table sales add column ref text','alter table orders add column fee real default 0','alter table orders add column cpn text','alter table orders add column dsc real default 0'].forEach(x=>{try{db.exec(x)}catch(e){}});
db.exec('create unique index if not exists sref on sales(ref)');
db.exec(`create table if not exists repairs(id integer primary key,at text,user text,cust text,phone text,device text,fault text,status text,cost real,note text);create table if not exists suppliers(id integer primary key,name text,phone text);create table if not exists sledger(id integer primary key,at text,user text,sid integer,kind text,amount real,note text)`);
['alter table items add column wprice real default 0','alter table items add column cat text',"alter table items add column minq integer default 3"].forEach(x=>{try{db.exec(x)}catch(e){}});
const H=p=>crypto.scryptSync(p,'ntc',32).toString('hex'),now=()=>new Date(Date.now()+3*36e5).toISOString().replace('T',' ').slice(0,19);
if(!db.prepare('select 1 from users').get())db.prepare('insert into users(username,hash,role) values(?,?,?)').run('admin',H(process.env.ADMIN_PASSWORD||'admin123'),'admin');
const app=express();app.set('trust proxy',1);app.use(express.json({limit:'3mb'}));app.use(express.static(path.join(__dirname,'public')));
const log=(u,b,w)=>db.prepare('insert into log(at,user,barcode,what) values(?,?,?,?)').run(now(),u,b,w);
const fails={};
app.post('/api/login',(q,r)=>{const k=q.ip+'|'+String(q.body.username||'').toLowerCase(),f=fails[k]||{n:0,t:0};
 if(f.n>=5&&Date.now()-f.t<6e5)return r.status(429).json({error:'محاولات كثيرة، حاول بعد 10 دقائق'});
 const u=db.prepare('select * from users where username=? and hash=?').get(q.body.username,H(q.body.password||''));
 if(!u){fails[k]={n:(Date.now()-f.t<6e5?f.n:0)+1,t:Date.now()};return r.status(401).json({error:'اسم المستخدم أو كلمة المرور غلط'})}
 delete fails[k];const t=crypto.randomBytes(24).toString('hex');db.prepare('insert into sessions values(?,?)').run(t,u.id);r.json({token:t,user:u.username,role:u.role,weak:u.role==='admin'&&u.hash===H('admin123')})});
const hits={},tg=t=>{if(process.env.TG_TOKEN&&process.env.TG_CHAT)fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:process.env.TG_CHAT,text:t})}).catch(()=>{})},
 camps=()=>{const d=now().slice(0,10);return db.prepare("select * from campaigns where active=1 and (d1='' or d1<=?) and (d2='' or d2>=?)").all(d,d)},
 disc=(i,C=camps())=>Math.max(i.offer||0,...C.filter(c=>!c.cat||c.cat===i.cat).map(c=>c.pct));
app.get(['/shop','/kiosk'],(q,r)=>r.sendFile(path.join(__dirname,'public','catalog.html')));
app.get('/api/pub/info',(q,r)=>r.json({phone:kv('phone',''),addr:kv('addr',''),payinfo:kv('payinfo',''),minorder:kv('minorder',0),zones:kv('zones','').split('\n').map(x=>x.split('=')).filter(x=>x[0].trim()).map(x=>({name:x[0].trim(),fee:+x[1]||0}))}));
app.post('/api/pub/coupon',(q,r)=>{const c=db.prepare('select * from coupons where code=? and active=1').get(String(q.body.code||'').trim().toUpperCase());if(!c||(c.max_uses&&c.used>=c.max_uses))return r.status(400).json({error:'كود الخصم غير صالح'});r.json({pct:c.pct,min:c.min})});
app.get('/api/pub/pphoto/:id',(q,r)=>{const p=db.prepare('select p.data from photos p join items i on i.barcode=p.barcode where p.id=? and i.pub=1').get(q.params.id),m=p&&/^data:(.+?);base64,(.*)$/.exec(p.data);if(!m)return r.status(404).end();r.type(m[1]).set('Cache-Control','public,max-age=600').send(Buffer.from(m[2],'base64'))});
app.get('/api/pub/offers',(q,r)=>r.json(camps().map(c=>({name:c.name,pct:c.pct,end:c.d2,cat:c.cat}))));
app.get('/api/pub/items',(q,r)=>{const C=camps(),PH={};db.prepare('select id,barcode from photos').all().forEach(x=>(PH[x.barcode]=PH[x.barcode]||[]).push(x.id));r.json(db.prepare('select barcode,name,details,price,qty,minq,cat,wm,maint,specs,offer,length(photo)>0 as hp from items where pub=1 order by name').all().map(i=>{const d=disc(i,C);
 return{barcode:i.barcode,name:i.name,details:i.details,price:i.price,disc:d,final:Math.round(i.price*(1-d/100)),st:i.qty<=0?0:i.qty<=(i.minq??3)?1:2,cat:i.cat,wm:i.wm,maint:i.maint,photo:!!i.hp,specs:String(i.specs||'').split('\n').map(x=>{const k=x.indexOf(':');return k<0?[]:[x.slice(0,k).trim(),x.slice(k+1).trim()]}).filter(x=>x[0]&&x[1]),ph:PH[i.barcode]||[]}}))});
app.get('/api/pub/photo/:b',(q,r)=>{const i=db.prepare('select photo from items where barcode=? and pub=1').get(q.params.b),m=i&&i.photo&&/^data:(.+?);base64,(.*)$/.exec(i.photo);if(!m)return r.status(404).end();r.type(m[1]).set('Cache-Control','public,max-age=600').send(Buffer.from(m[2],'base64'))});
app.post('/api/pub/orders',(q,r)=>{const B=q.body,ip=q.ip,t=Date.now();hits[ip]=(hits[ip]||[]).filter(x=>t-x<36e5);if(hits[ip].length>=10)return r.status(429).json({error:'طلبات كثيرة، حاول لاحقاً'});
 const name=String(B.name||'').trim().slice(0,80),phone=String(B.phone||'').trim().slice(0,20),L=Array.isArray(B.lines)?B.lines.slice(0,30):[],del=B.delivery==='delivery',addr=String(B.address||'').trim().slice(0,300),m=['zaincash','qi'].includes(B.method)?B.method:'zaincash';
 if(!name||phone.replace(/\D/g,'').length<10)return r.status(400).json({error:'اكتب الاسم ورقم هاتف صحيح'});if(!L.length)return r.status(400).json({error:'السلة فاضية'});if(del&&!addr)return r.status(400).json({error:'اكتب العنوان للتوصيل'});
 try{let o;db.transaction(()=>{let total=0;const out=[],C=camps();
  for(const l of L){const n=parseInt(l.q),i=db.prepare('select * from items where barcode=? and pub=1').get(String(l.barcode));if(!i||!(n>0)||n>50)throw new Error('مادة غير صحيحة');if(i.qty<n)throw new Error('الكمية غير متوفرة: '+i.name);
   const p=Math.round(i.price*(1-disc(i,C)/100));db.prepare('update items set qty=qty-? where barcode=?').run(n,i.barcode);total+=p*n;out.push({barcode:i.barcode,name:i.name,price:p,cost:i.cost,q:n,r:0,serial:'',wm:i.wm||0,cat:i.cat||''})}
  let dsc=0,cp=null;if(B.coupon){cp=db.prepare('select * from coupons where code=? and active=1').get(String(B.coupon).trim().toUpperCase());if(!cp||(cp.min&&total<cp.min)||(cp.max_uses&&cp.used>=cp.max_uses))throw new Error('كود الخصم غير صالح لهذا الطلب');dsc=Math.round(total*cp.pct/100)}
  const mo=kv('minorder',0);if(mo&&total<mo)throw new Error('الحد الأدنى للطلب '+mo.toLocaleString('en')+' د.ع');
  const zl=kv('zones','').split('\n').map(x=>x.split('=')).filter(x=>x[0].trim()),zn=del&&zl.length?zl.find(x=>x[0].trim()===String(B.zone||'').trim()):null;if(del&&zl.length&&!zn)throw new Error('اختر منطقة التوصيل');
  const fee=zn?+zn[1]||0:0;total=total-dsc+fee;
  const code=crypto.randomBytes(4).toString('hex').toUpperCase(),id=db.prepare("insert into orders(code,at,name,phone,address,delivery,note,lines,total,method,pay,status,seen,fee,cpn,dsc) values(?,?,?,?,?,?,?,?,?,?,'unpaid','new',0,?,?,?)").run(code,now(),name,phone,addr,del?1:0,String(B.note||'').slice(0,300),JSON.stringify(out),total,m,fee,cp?cp.code:'',dsc).lastInsertRowid;if(cp)db.prepare('update coupons set used=used+1 where id=?').run(cp.id);o={id,code,total,out}})();
  hits[ip].push(t);notify(`🛒 طلب جديد #${o.id}\n${name} — ${phone}\n${del?'توصيل: '+addr:'استلام من المحل'}\n`+o.out.map(l=>`• ${l.name} ×${l.q}`).join('\n')+`\nالمجموع: ${o.total.toLocaleString('en')} د.ع — بانتظار الدفع`);r.json({id:o.id,code:o.code,total:o.total})}catch(e){r.status(400).json({error:e.message})}});
const ordBy=c=>db.prepare('select * from orders where code=?').get(String(c).toUpperCase());
app.get('/api/pub/orders/:code',(q,r)=>{const o=ordBy(q.params.code);if(!o)return r.status(404).json({error:'رقم الطلب غير صحيح'});r.json({id:o.id,at:o.at,total:o.total,status:o.status,pay:o.pay,delivery:o.delivery,lines:JSON.parse(o.lines).map(l=>({name:l.name,q:l.q,price:l.price}))})});
app.post('/api/pub/orders/:code/pay',(q,r)=>{const o=ordBy(q.params.code),ref=String(q.body.ref||'').trim().slice(0,60);if(!o||o.pay!=='unpaid'||o.status==='cancelled')return r.status(400).json({error:'لا يمكن تسجيل الدفع لهذا الطلب'});if(!ref)return r.status(400).json({error:'اكتب رقم العملية'});
 db.prepare("update orders set pay='submitted',ref=?,seen=0 where id=?").run(ref,o.id);notify(`💳 رقم عملية دفع للطلب #${o.id}: ${ref}\nالمبلغ: ${o.total.toLocaleString('en')} د.ع — ${o.name} ${o.phone}`);r.json({ok:1})});
app.use('/api',(q,r,n)=>{const u=db.prepare('select u.* from sessions s join users u on u.id=s.uid where s.t=?').get(q.get('x-token'));
 if(!u)return r.status(401).json({error:'سجّل الدخول'});q.u=u;n()});
const admin=(q,r,n)=>q.u.role==='admin'?n():r.status(403).json({error:'للمشرف فقط'});
const strip=(q,i)=>{if(q.u.role!=='admin')delete i.cost;return i};
app.put('/api/items/:b',(q,r)=>{const b=q.params.b,n=q.body,o=db.prepare('select * from items where barcode=?').get(b);
 if(!n.name)return r.status(400).json({error:'اكتب اسم المادة'});
 const cost=q.u.role==='admin'?+n.cost||0:(o?o.cost:0);
 db.prepare(`insert into items(barcode,name,details,price,cost,qty,photo,offer,wprice,cat,minq,wm,maint,pub,specs) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) on conflict(barcode) do update set name=excluded.name,details=excluded.details,price=excluded.price,cost=excluded.cost,qty=excluded.qty,photo=coalesce(excluded.photo,photo),offer=excluded.offer,wprice=excluded.wprice,cat=excluded.cat,minq=excluded.minq,wm=excluded.wm,maint=excluded.maint,pub=excluded.pub,specs=excluded.specs`)
  .run(b,n.name,n.details||'',+n.price||0,cost,parseInt(n.qty)||0,n.photo||null,Math.min(100,Math.max(0,+n.offer||0)),+n.wprice||0,String(n.cat||'').trim(),n.minq===''||n.minq==null?3:parseInt(n.minq),parseInt(n.wm)||0,String(n.maint||'').trim(),n.pub===false||n.pub==='0'?0:1,String(n.specs||'').trim());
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
app.get('/api/settings',(q,r)=>r.json({rate:kv('rate',1500),phone:kv('phone',''),addr:kv('addr',''),payinfo:kv('payinfo',''),maxdisc:kv('maxdisc',10),minorder:kv('minorder',0),zones:kv('zones','')}));
app.put('/api/settings',admin,(q,r)=>{['rate','phone','addr','payinfo','maxdisc','minorder','zones'].forEach(k=>q.body[k]!==undefined&&setkv(k,['rate','maxdisc','minorder'].includes(k)?+q.body[k]:q.body[k]));r.json({ok:1})});
app.post('/api/genbarcode',(q,r)=>{const n=kv('bc',0)+1;setkv('bc',n);r.json({barcode:'NTC'+String(n).padStart(6,'0')})});
app.post('/api/sales',(q,r)=>{const B=q.body,L=B.lines||[];if(!L.length)return r.status(400).json({error:'السلة فاضية'});
 if(B.ref){const e=db.prepare('select * from sales where ref=?').get(B.ref);if(e)return r.json({id:e.id,total:e.total,paid:e.paid,at:e.at,lines:JSON.parse(e.lines),disc:e.disc,cname:e.cname,method:e.method,dup:1})}
 if((+B.discount||0)>kv('maxdisc',10)&&!ok(q))return r.status(403).json({error:'الخصم أعلى من المسموح، يحتاج موافقة المشرف',need:1});
 try{db.transaction(()=>{let sub=0,cost=0;const out=[];
  for(const l of L){const i=db.prepare('select * from items where barcode=?').get(l.barcode);
   if(!i||i.qty<l.q)throw new Error('الكمية غير كافية: '+(i?i.name:l.barcode));
   const sn=String(l.serial||'').trim();if(sn){const u=db.prepare('select * from units where serial=?').get(sn);if(u&&(u.status!=='in'||u.barcode!==l.barcode))throw new Error('السيريال غير متاح: '+sn)}
   const pr=B.wholesale&&i.wprice>0?i.wprice:Math.round(i.price*(1-disc(i)/100));db.prepare('update items set qty=qty-? where barcode=?').run(l.q,l.barcode);
   sub+=pr*l.q;cost+=i.cost*l.q;out.push({barcode:i.barcode,name:i.name,price:pr,cost:i.cost,q:l.q,r:0,serial:sn,wm:+l.wm||0,cat:i.cat||''})}
  const d=Math.min(100,Math.max(0,+B.discount||0)),total=Math.round(sub*(1-d/100)),m=B.method||'cash',cu=B.customer?db.prepare('select * from customers where id=?').get(B.customer):null,at=now();
  if(B.plan&&!cu)throw new Error('اختر الزبون للتقسيط');
  const pl=B.plan?{months:Math.min(36,Math.max(1,parseInt(B.plan.months)||1)),down:Math.min(total,Math.max(0,+B.plan.down||0))}:null,paid=pl?pl.down:cu?Math.min(total,Math.max(0,+B.paid||0)):total;
  const id=db.prepare('insert into sales(at,user,total,profit,lines,disc,method,cid,cname,paid,ref) values(?,?,?,?,?,?,?,?,?,?,?)').run(at,q.u.username,total,total-cost,JSON.stringify(out),d,m,cu?cu.id:null,cu?cu.name:'',paid,B.ref||null).lastInsertRowid;
  out.forEach(l=>l.serial&&db.prepare("update units set status='sold',sale=? where serial=? and status='in'").run(id,l.serial));
  if(pl&&total-paid>0){const rest=total-paid,per=Math.floor(rest/pl.months);for(let k=1;k<=pl.months;k++){const dt=new Date(Date.UTC(+at.slice(0,4),+at.slice(5,7)-1+k,Math.min(+at.slice(8,10),28)));
   db.prepare('insert into inst(sale,cid,due,amount,paid) values(?,?,?,?,0)').run(id,cu.id,dt.toISOString().slice(0,10),k===pl.months?rest-per*(pl.months-1):per)}}
  r.json({id,total,paid,at,lines:out,disc:d,cname:cu?cu.name:'',method:m})})()}catch(e){r.status(400).json({error:e.message})}});
app.post('/api/sales/:id/cancel',(q,r)=>{if(!ok(q))return r.status(403).json({error:'إلغاء الوصل يحتاج موافقة المشرف',need:1});const s=db.prepare("select * from sales where id=? and status='ok'").get(q.params.id);
 if(!s)return r.status(404).json({error:'الوصل غير موجود أو ملغي'});
 db.transaction(()=>{JSON.parse(s.lines).forEach(l=>db.prepare('update items set qty=qty+? where barcode=?').run(l.q-(l.r||0),l.barcode));
  db.prepare("update sales set status='cancelled' where id=?").run(s.id);db.prepare("update units set status='in',sale=null where sale=?").run(s.id);db.prepare('delete from inst where sale=? and paid=0').run(s.id);log(q.u.username,'','إلغاء وصل رقم '+s.id)})();r.json({ok:1})});
app.post('/api/sales/:id/return',(q,r)=>{if(!ok(q))return r.status(403).json({error:'الإرجاع يحتاج موافقة المشرف',need:1});const s=db.prepare("select * from sales where id=? and status='ok'").get(q.params.id);if(!s)return r.status(404).json({error:'الوصل غير موجود'});
 const L=JSON.parse(s.lines),l=L.find(x=>x.barcode===q.body.barcode),n=parseInt(q.body.q)||0;
 if(!l||n<1||n>l.q-(l.r||0))return r.status(400).json({error:'كمية الإرجاع غير صحيحة'});
 const refund=Math.round(l.price*n*(1-s.disc/100)),total=s.total-refund,paid=Math.min(s.paid,total);l.r=(l.r||0)+n;
 db.transaction(()=>{db.prepare('update items set qty=qty+? where barcode=?').run(n,l.barcode);
  db.prepare('update sales set lines=?,total=?,paid=?,profit=profit-? where id=?').run(JSON.stringify(L),total,paid,refund-l.cost*n,s.id);
  db.prepare('insert into returns(at,user,sale,barcode,q,cash,method) values(?,?,?,?,?,?,?)').run(now(),q.u.username,s.id,l.barcode,n,s.paid-paid,s.method);
  if(l.serial)db.prepare("update units set status='in',sale=null where serial=?").run(l.serial);log(q.u.username,l.barcode,`إرجاع ${n} من وصل ${s.id}`)})();r.json({ok:1,refund})});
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
app.get('/api/reports',admin,(q,r)=>{const t=day(),f=q.query.from||t.slice(0,8)+'01',to=q.query.to||t,top={},cats={},uc={},emp={},days={},months={},met={};let rev=0,pr=0;
 db.prepare("select * from sales where status='ok' and substr(at,1,10) between ? and ?").all(f,to).forEach(s=>{rev+=s.total;pr+=s.profit;emp[s.user]=(emp[s.user]||0)+s.total;
  days[s.at.slice(0,10)]=(days[s.at.slice(0,10)]||0)+s.total;months[s.at.slice(0,7)]=(months[s.at.slice(0,7)]||0)+s.total;met[s.method]=(met[s.method]||0)+s.paid;{const x=uc[s.user]=uc[s.user]||{};x[s.method]=(x[s.method]||0)+s.paid}
  JSON.parse(s.lines).forEach(l=>{const n=l.q-(l.r||0),x=top[l.name]=top[l.name]||{q:0,v:0};x.q+=n;x.v+=n*l.price;const c=l.cat||'بدون قسم';cats[c]=(cats[c]||0)+n*l.price})});
 const ex=db.prepare('select coalesce(sum(amount),0) s from expenses where at between ? and ?').get(f,to).s,since=new Date(Date.now()-30*864e5).toISOString().slice(0,10),sold=new Set();
 db.prepare("select lines from sales where status='ok' and substr(at,1,10)>=?").all(since).forEach(s=>JSON.parse(s.lines).forEach(l=>sold.add(l.barcode)));
 r.json({rev,pr,ex,net:pr-ex,cats,uc,top:Object.entries(top).sort((a,b)=>b[1].q-a[1].q).slice(0,10),emp,days,months,met,slow:db.prepare('select barcode,name,qty from items where qty>0').all().filter(i=>!sold.has(i.barcode)).slice(0,30)})});

app.get('/api/items',(q,r)=>{const t=now().slice(0,10),D=n=>new Date(Date.now()+3*36e5-n*864e5).toISOString().slice(0,10),d7=D(6),s0={},s7={},s30={};
 db.prepare("select at,lines from sales where status='ok' and substr(at,1,10)>=?").all(D(29)).forEach(s=>{const a=s.at.slice(0,10);JSON.parse(s.lines).forEach(l=>{const n=l.q-(l.r||0);s30[l.barcode]=(s30[l.barcode]||0)+n;if(a>=d7)s7[l.barcode]=(s7[l.barcode]||0)+n;if(a===t)s0[l.barcode]=(s0[l.barcode]||0)+n})});
 const C=camps();r.json(db.prepare('select * from items order by name').all().map(i=>strip(q,{...i,disc:disc(i,C),soldToday:s0[i.barcode]||0,sold7:s7[i.barcode]||0,sold30:s30[i.barcode]||0})))});
app.get('/api/log',admin,(q,r)=>{const s='%'+(q.query.q||'')+'%';r.json(db.prepare('select * from log where at>=? and at<=? and user like ? and (what like ? or barcode like ?) order by id desc limit 1000').all(q.query.from||'0000',(q.query.to||'9999')+' 99','%'+(q.query.user||'')+'%',s,s))});
app.post('/api/receive',(q,r)=>{const B=q.body,n=parseInt(B.q),i=db.prepare('select * from items where barcode=?').get(B.barcode);
 if(!i||!(n>0))return r.status(400).json({error:'مادة أو كمية غير صحيحة'});const A=q.u.role==='admin';
 const SN=String(B.serials||'').split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean),dup=SN.find((x,k)=>SN.indexOf(x)!==k||db.prepare('select 1 from units where serial=?').get(x));if(dup)return r.status(400).json({error:'السيريال مكرر: '+dup});if(SN.length>n)return r.status(400).json({error:'عدد السيريالات أكبر من الكمية'});
 const cost=A&&+B.cost?(B.usd?B.cost*kv('rate',1500):+B.cost):i.cost,sp=A&&B.sid?db.prepare('select * from suppliers where id=?').get(B.sid):null,L=db.prepare('insert into sledger(at,user,sid,kind,amount,note) values(?,?,?,?,?,?)');
 db.transaction(()=>{db.prepare('update items set qty=qty+?,cost=? where barcode=?').run(n,cost,B.barcode);SN.forEach(x=>db.prepare("insert into units(serial,barcode,cost,sid,at,status) values(?,?,?,?,?,'in')").run(x,B.barcode,cost,sp?sp.id:null,now()));
  db.prepare('insert into receipts(at,user,barcode,name,q,cost,supplier) values(?,?,?,?,?,?,?)').run(now(),q.u.username,B.barcode,i.name,n,cost,sp?sp.name:(B.supplier||''));
  if(sp){L.run(now(),q.u.username,sp.id,'buy',Math.round(cost*n),i.name+' ×'+n);if(+B.paid>0)L.run(now(),q.u.username,sp.id,'pay',+B.paid,'دفعة مع الاستلام')}
  log(q.u.username,B.barcode,`استلام ${n} من ${sp?sp.name:(B.supplier||'-')}`)})();r.json({ok:1})});
app.get('/api/warranty',(q,r)=>{const t=String(q.query.q||'').trim().toLowerCase();if(!t)return r.json([]);const out=[],today=day();
 db.prepare("select s.*,c.phone from sales s left join customers c on c.id=s.cid where s.status='ok' order by s.id desc").all().forEach(s=>JSON.parse(s.lines).forEach(l=>{
  if(!(l.serial||l.wm)||![l.serial,l.name,s.cname,s.phone,String(s.id)].some(x=>String(x||'').toLowerCase().includes(t)))return;
  const u=new Date(s.at.slice(0,10));u.setUTCMonth(u.getUTCMonth()+(+l.wm||0));const until=u.toISOString().slice(0,10);
  out.push({sale:s.id,at:s.at,name:l.name,serial:l.serial||'',wm:l.wm||0,until,active:l.wm>0&&until>=today,cname:s.cname,phone:s.phone||''})}));db.prepare("select u.*,i.name,s.name sn from units u join items i on i.barcode=u.barcode left join suppliers s on s.id=u.sid where u.status='in' and (u.serial like ? or i.name like ?) limit 20").all('%'+t+'%','%'+t+'%').forEach(u=>out.push({sale:0,at:u.at,name:u.name,serial:u.serial,wm:0,until:'',active:false,cname:'بالمخزن'+(u.sn?' · '+u.sn:''),phone:'',stock:1}));r.json(out.slice(0,60))});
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

const ok=q=>{if(q.u.role==='admin')return true;let p='__';try{p=decodeURIComponent(q.get('x-approve')||'')||'__'}catch(e){}return !!db.prepare("select 1 from users where role='admin' and hash=?").get(H(p))};
const WP=require('web-push');let vk=kv('vapid',null);if(!vk){vk=WP.generateVAPIDKeys();setkv('vapid',vk)}WP.setVapidDetails('mailto:admin@natasha.app',vk.publicKey,vk.privateKey);
const pushAll=(title,body)=>db.prepare('select * from push').all().forEach(p=>WP.sendNotification(JSON.parse(p.sub),JSON.stringify({title,body})).catch(e=>{if(e.statusCode===404||e.statusCode===410)db.prepare('delete from push where endpoint=?').run(p.endpoint)})),notify=t=>{tg(t);pushAll('مركز نتاشا',t)};
app.get('/api/push/key',(q,r)=>r.json({key:vk.publicKey}));
app.post('/api/push/sub',(q,r)=>{const x=q.body.sub;if(!x||!x.endpoint)return r.status(400).json({error:'اشتراك غير صالح'});db.prepare('insert into push(endpoint,sub,user) values(?,?,?) on conflict(endpoint) do update set sub=excluded.sub,user=excluded.user').run(x.endpoint,JSON.stringify(x),q.u.username);r.json({ok:1})});
app.post('/api/password',(q,r)=>{const B=q.body;if(String(B.new||'').length<6)return r.status(400).json({error:'كلمة المرور الجديدة 6 أحرف على الأقل'});if(H(B.old||'')!==q.u.hash)return r.status(400).json({error:'كلمة المرور الحالية غلط'});
 db.prepare('update users set hash=? where id=?').run(H(B.new),q.u.id);db.prepare('delete from sessions where uid=? and t!=?').run(q.u.id,q.get('x-token'));r.json({ok:1})});
app.post('/api/users/:id/password',admin,(q,r)=>{if(String(q.body.password||'').length<6)return r.status(400).json({error:'كلمة المرور 6 أحرف على الأقل'});db.prepare('update users set hash=? where id=?').run(H(q.body.password),q.params.id);db.prepare('delete from sessions where uid=?').run(q.params.id);r.json({ok:1})});
app.get('/api/dashboard',(q,r)=>{const t=day(),A=q.u.role==='admin',g=(s,...a)=>db.prepare(s).get(...a),D=n=>new Date(Date.now()+3*36e5+n*864e5).toISOString().slice(0,10),w=D(7);
 const sl=g("select coalesce(sum(total),0) s,count(*) n,coalesce(sum(profit),0) p from sales where status='ok' and at like ?",t+'%');
 const owed=g("select coalesce(sum(total-paid),0) s from sales where status='ok' and cid is not null").s-g('select coalesce(sum(amount),0) s from payments').s;
 let wexp=0;db.prepare("select at,lines from sales where status='ok' and at>=?").all(D(-1100)).forEach(s=>JSON.parse(s.lines).forEach(l=>{if(l.wm>0){const u=new Date(s.at.slice(0,10));u.setUTCMonth(u.getUTCMonth()+(+l.wm));const d=u.toISOString().slice(0,10);if(d>=t&&d<=w)wexp++}}));
 r.json({sales:sl.s,n:sl.n,profit:A?sl.p:null,fresh:g('select count(*) n from orders where seen=0').n,low:db.prepare('select name,qty from items where qty<=coalesce(minq,3) order by qty limit 8').all(),lowN:g('select count(*) n from items where qty<=coalesce(minq,3)').n,owed,
  sup:A?g("select coalesce(sum(case kind when 'buy' then amount else -amount end),0) s from sledger").s:null,instLate:g('select count(*) n,coalesce(sum(amount),0) a from inst where paid=0 and due<?',t),instWeek:g('select count(*) n from inst where paid=0 and due>=? and due<=?',t,w).n,wexp,
  fix:db.prepare("select status,count(*) n from repairs where status!='مسلّم' group by status").all()})});
app.get('/api/inst',(q,r)=>r.json(db.prepare('select i.*,c.name,c.phone from inst i join customers c on c.id=i.cid where i.paid=0 order by i.due limit 300').all()));
app.post('/api/inst/:id/pay',(q,r)=>{const i=db.prepare('select * from inst where id=? and paid=0').get(q.params.id);if(!i)return r.status(404).json({error:'القسط غير موجود أو مدفوع'});
 db.transaction(()=>{db.prepare('update inst set paid=1 where id=?').run(i.id);db.prepare("insert into payments(at,user,cid,amount,method) values(?,?,?,?,'cash')").run(now(),q.u.username,i.cid,i.amount);log(q.u.username,'',`قسط وصل ${i.sale}: ${i.amount}`)})();r.json({ok:1})});
app.get('/api/units/:b',(q,r)=>r.json(db.prepare("select serial from units where barcode=? and status='in' order by at limit 100").all(q.params.b).map(x=>x.serial)));
app.get('/api/coupons',admin,(q,r)=>r.json(db.prepare('select * from coupons order by id desc').all()));
app.post('/api/coupons',admin,(q,r)=>{const B=q.body,p=+B.pct,c=String(B.code||'').trim().toUpperCase();if(!c||!(p>0&&p<=90))return r.status(400).json({error:'اكتب الكود ونسبة بين 1 و 90'});
 try{db.prepare('insert into coupons(code,pct,min,max_uses) values(?,?,?,?)').run(c,p,+B.min||0,parseInt(B.max)||0);r.json({ok:1})}catch(e){r.status(400).json({error:'الكود موجود مسبقاً'})}});
app.put('/api/coupons/:id',admin,(q,r)=>{db.prepare('update coupons set active=? where id=?').run(q.body.active?1:0,q.params.id);r.json({ok:1})});
app.delete('/api/coupons/:id',admin,(q,r)=>{db.prepare('delete from coupons where id=?').run(q.params.id);r.json({ok:1})});
app.get('/api/items/:b/photos',(q,r)=>r.json(db.prepare('select id from photos where barcode=?').all(q.params.b).map(x=>x.id)));
app.post('/api/items/:b/photos',(q,r)=>{if(db.prepare('select count(*) n from photos where barcode=?').get(q.params.b).n>=5)return r.status(400).json({error:'الحد الأقصى 5 صور إضافية'});const p=String(q.body.photo||'');if(!p.startsWith('data:image/'))return r.status(400).json({error:'صورة غير صالحة'});db.prepare('insert into photos(barcode,data) values(?,?)').run(q.params.b,p);r.json({ok:1})});
app.delete('/api/photos/:id',(q,r)=>{db.prepare('delete from photos where id=?').run(q.params.id);r.json({ok:1})});
async function backupNow(){const buf=db.serialize(),name='natasha-backup-'+day()+'.db',dir=path.join(DD,'backups');
 try{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,name),buf);fs.readdirSync(dir).sort().slice(0,-8).forEach(f=>fs.unlinkSync(path.join(dir,f)))}catch(e){}
 if(process.env.TG_TOKEN&&process.env.TG_CHAT){try{const fd=new FormData();fd.append('chat_id',process.env.TG_CHAT);fd.append('document',new Blob([buf]),name);fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendDocument`,{method:'POST',body:fd}).catch(()=>{})}catch(e){}}
 setkv('lastbk',Date.now())}
const bkDue=()=>Date.now()-kv('lastbk',0)>6048e5;setInterval(()=>{if(bkDue())backupNow()},36e5);setTimeout(()=>{if(bkDue())backupNow()},2e4);
app.get('/api/backup/status',admin,(q,r)=>r.json({last:kv('lastbk',0),tg:!!(process.env.TG_TOKEN&&process.env.TG_CHAT)}));
app.post('/api/backup/now',admin,async(q,r)=>{await backupNow();r.json({ok:1})});
app.post('/api/restore',admin,express.raw({type:()=>true,limit:'300mb'}),(q,r)=>{const b=q.body;if(!Buffer.isBuffer(b)||b.slice(0,15).toString()!=='SQLite format 3')return r.status(400).json({error:'الملف ليس نسخة احتياطية صحيحة'});
 const tmp=path.join(DD,'restore.tmp');try{fs.writeFileSync(tmp,b);const t=new DB(tmp,{readonly:true});t.prepare('select count(*) from users').get();t.prepare('select count(*) from items').get();t.close();fs.renameSync(tmp,PEND)}catch(e){try{fs.unlinkSync(tmp)}catch(_){}return r.status(400).json({error:'الملف تالف أو ليس من هذا البرنامج'})}
 backupNow();r.json({ok:1});setTimeout(()=>process.exit(0),1500)});
app.listen(process.env.PORT||3000);
