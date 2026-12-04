const expiry = 86400000 * 7;
const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const codegen=()=>Array.from({length:10},()=>alphabet[randomInt(alphabet.length)]).join('');
const token=()=>crypto.randomUUID();

async function api(req,db,path) {
  if(req.method!=='POST') return json({error:'Метод недоступен'},405);
  if(!db) return json({error:'Хранилище столов недоступно'},503);
  if(Number(req.headers.get('content-length'))>2048) return json({error:'Запрос слишком длинный'},413);
  const raw=await req.text();
  if(raw.length>2048) return json({error:'Запрос слишком длинный'},413);
  let body;
  try {body=JSON.parse(raw);} catch {return json({error:'Неверный запрос'},400);}
  if(!body || typeof body!=='object') return json({error:'Неверный запрос'},400);
  const name=typeof body.name==='string' ? body.name.trim().replace(/\s+/g,' ').slice(0,20) : '';
  if(path==='create') {
    if(!name) return json({error:'Введи имя'},400);
    let rules;
    try {rules=settings(body.rules);} catch(error) {return json({error:error.message},400);}
    const me=token(), code=codegen();
    const t={rules,players:[player(name,me,false,rules.chips)],board:[],result:[],stage:0,turn:-1,dealer:-1,hand:0,deadline:0};
    await db.prepare('INSERT INTO rooms VALUES (?, ?, 0, ?)').bind(code,JSON.stringify(t),Date.now()).run();
    if(randomInt(100)===0) await db.prepare('DELETE FROM rooms WHERE touched < ?').bind(Date.now()-expiry).run();
    return json({token:me,code,table:view(t,t.players[0])});
  }
  const code=body.code;
  if(typeof code!=='string' || !/^[A-Z2-9]{10}$/.test(code)) return json({error:'Проверь код стола'},400);
  for(let tries=0;tries<6;tries++) {
    const row=await db.prepare('SELECT state, rev, touched FROM rooms WHERE code = ?').bind(code).first();
    if(!row || row.touched<Date.now()-expiry) return json({error:'Стол не найден или уже закрыт'},404);
    const t=JSON.parse(row.state);
    let me=t.players.find(p=>p.id===body.token);
    if(path!=='join' && !me) return json({error:'Войди за стол заново'},401);
    let changed=false, joined=false;
    if(path==='join' && !me) {
      if(!name) return json({error:'Введи имя'},400);
      if(t.players.length>=6) return json({error:'За столом нет свободных мест'},409);
      me=player(name,token(),false,rules(t).chips);
      t.players.push(me);
      changed=joined=true;
    }
    const expired=tick(t);
    try {
      if(path==='start') {
        if(me!==t.players[0]) throw Error('Раздачу начинает создатель стола');
        if(body.hand!==t.hand) throw Error('Раздача уже обновилась');
        start(t);
        t.hand++;
        changed=true;
      }
      if(path==='move') {
        if(expired || body.deadline!==t.deadline || body.hand!==t.hand || !active(t) || t.players[t.turn]!==me)
          throw Error('Ход уже изменился');
        move(t,body.action,body.to);
        changed=true;
      }
    } catch(error) {return json({error:error.message},409);}
    if(changed || expired) {
      const result=await db.prepare('UPDATE rooms SET state=?, rev=rev+1, touched=? WHERE code=? AND rev=?')
        .bind(JSON.stringify(t),Date.now(),code,row.rev).run();
      if(!result.meta.changes) continue;
    }
    return json({code,token:joined ? me.id : undefined,table:view(t,me)});
  }
  return json({error:'Стол обновляется, попробуй ещё раз'},409);
}

export default {
  async fetch(req,env) {
    const path=new URL(req.url).pathname;
    if(path==='/') return new Response(page,{headers:{'Content-Type':'text/html; charset=utf-8'}});
    if(path==='/game.js') return new Response(client,{headers:{'Content-Type':'text/javascript; charset=utf-8'}});
    const route=path.slice(5);
    if(path.startsWith('/api/') && ['create','join','state','start','move'].includes(route)) {
      try {return await api(req,env.DB,route);}
      catch(error){console.error(error);return json({error:'Сервер стола временно недоступен'},500);}
    }
    return new Response('Not found',{status:404});
  }
};
