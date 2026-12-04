const apiOrigin="";
const START = 1000;
const defaults = {small:10,big:20,chips:START};
function settings(input=defaults) {
  if (!input || typeof input !== 'object') throw Error('Проверь настройки стола');
  const {small,big,chips}=input;
  if (![small,big,chips].every(Number.isSafeInteger) || small<1 || big<=small || chips<big || chips>1000000) {
    throw Error('Укажи целые числа: 1 ≤ малый < большой ≤ стек ≤ 1 000 000');
  }
  return {small,big,chips};
}
const rules = t => t.rules ?? defaults;
const labels = ['Старшая карта','Пара','Две пары','Тройка','Стрит','Флеш','Фулл-хаус','Каре','Стрит-флеш'];

function randomInt(max) {
  const sample = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % max);
  do crypto.getRandomValues(sample); while (sample[0] >= limit);
  return sample[0] % max;
}

function deck() {
  const cards = Array.from({length:52}, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function five(cards) {
  const ranks = cards.map(c => c % 13 + 2).sort((a,b) => b-a);
  const groups = [...new Set(ranks)].map(r => [ranks.filter(x => x === r).length,r])
    .sort((a,b) => b[0]-a[0] || b[1]-a[1]);
  const flush = cards.every(c => Math.floor(c / 13) === Math.floor(cards[0] / 13));
  const straight = groups.length === 5 && (ranks[0] - ranks[4] === 4 ? ranks[0] :
    ranks.join() === '14,5,4,3,2' ? 5 : 0);
  const [[n, high], [m, low]] = groups;
  if (flush && straight) return [8,straight];
  if (n === 4) return [7,high,low];
  if (n === 3 && m === 2) return [6,high,low];
  if (flush) return [5,...ranks];
  if (straight) return [4,straight];
  const order = groups.map(g => g[1]);
  if (n === 3) return [3,...order];
  if (n === 2) return [m === 2 ? 2 : 1,...order];
  return [0,...order];
}

function compare(a,b) {
  for (let i=0; i<a.length; i++) if (a[i] !== b[i]) return a[i]-b[i];
  return 0;
}

function best(cards) {
  if (cards.length === 5) return five(cards);
  if (cards.length === 6) return cards.map((_,i)=>five(cards.filter((_,j)=>i!==j))).sort((a,b)=>compare(b,a))[0];
  let score = [-1];
  for (let a=0; a<cards.length-1; a++) for (let b=a+1; b<cards.length; b++) {
    const candidate = five(cards.filter((_, i) => i!==a && i!==b));
    if (compare(candidate,score)>0) score = candidate;
  }
  return score;
}

const player = (name,id,bot=false,stack=START) => ({name,id,bot,stack,total:0,bet:0,cards:[],folded:false,acted:null,last:''});
const alive = t => t.players.filter(p => p.cards.length && !p.folded);
const active = t => t.stage > 0 && t.stage < 5;
function next(t, after, eligible) {
  for (let d=1; d<=t.players.length; d++) {
    const i = (after+d+t.players.length)%t.players.length;
    if (eligible(t.players[i])) return i;
  }
  return -1;
}

function pay(p,amount) {
  p.stack -= amount;
  p.total += amount;
  p.bet += amount;
}

function settle(t) {
  const contenders = alive(t);
  const scores = new Map(contenders.map(p => [p, contenders.length === 1 ? [0] : best([...p.cards,...t.board])]));
  const awards = new Map();
  let prev = 0;
  const levels = [...new Set(t.players.map(p => p.total))].filter(Boolean).sort((a,b)=>a-b);
  t.finalPot = t.players.reduce((sum,p)=>sum+p.total,0);
  for (const level of levels) {
    const paid = t.players.filter(p => p.total >= level);
    const chips = (level-prev)*paid.length;
    prev = level;
    const eligible = paid.filter(p => scores.has(p));
    if (paid.length === 1 || !eligible.length) {
      t.finalPot -= chips;
      paid.forEach(p => {p.stack += chips/paid.length;});
      continue;
    }
    eligible.sort((a,b)=>compare(scores.get(b),scores.get(a)));
    const winners = eligible.filter(p=>compare(scores.get(p),scores.get(eligible[0]))===0);
    const ordered = Array.from({length:t.players.length},(_,i)=>t.players[(t.dealer+i+1)%t.players.length])
      .filter(p=>winners.includes(p));
    ordered.forEach((p,i)=>{
      const amount = Math.floor(chips/ordered.length)+(i<chips%ordered.length ? 1 : 0);
      p.stack += amount;
      awards.set(p,(awards.get(p)||0)+amount);
    });
  }
  t.result = [...awards].map(([p,amount])=>({name:p.name,amount,hand:contenders.length>1 ? labels[scores.get(p)[0]] : ''}));
  t.showdown = contenders.length>1;
  t.stage = 5;
  t.turn = -1;
  t.deadline = 0;
}

function advance(t, after) {
  const remaining = alive(t);
  if (remaining.length === 1) return settle(t);
  const able = remaining.filter(p=>p.stack>0).length;
  const i = next(t, after, p => p.cards.length && !p.folded && p.stack &&
    (p.bet < t.current || (able > 1 && p.acted === null)));
  if (i !== -1) {
    t.turn = i;
    t.deadline = Date.now() + (t.players[i].bot ? 800 : 45000);
    return;
  }
  if (t.stage === 4) return settle(t);
  t.stage++;
  t.deck.pop();
  const count = t.stage === 2 ? 3 : 1;
  for (let j=0;j<count;j++) t.board.push(t.deck.pop());
  t.current = 0;
  t.minRaise = rules(t).big;
  t.players.forEach(p=>{p.bet=0;p.acted=null;p.last='';});
  advance(t,t.dealer);
}

function start(t) {
  if (active(t)) throw Error('Раздача уже идёт');
  if (t.players.filter(p=>p.stack>0).length < 2) throw Error('Нужно хотя бы два игрока с фишками');
  t.dealer = next(t,t.dealer,p=>p.stack>0);
  t.deck = deck();
  t.board = [];
  t.result = [];
  t.stage = 1;
  t.minRaise = rules(t).big;
  t.current = rules(t).big;
  for (const p of t.players) Object.assign(p,{total:0,bet:0,cards:[],folded:false,acted:null,last:''});
  const seated = t.players.filter(p=>p.stack>0);
  for(let pass=0;pass<2;pass++) {
    let seat = t.dealer;
    for(let i=0;i<seated.length;i++) {
      seat = next(t,seat,p=>p.stack>0);
      t.players[seat].cards.push(t.deck.pop());
    }
  }
  const sb = seated.length===2 ? t.dealer : next(t,t.dealer,p=>p.cards.length);
  const bb = next(t,sb,p=>p.cards.length);
  pay(t.players[sb],Math.min(rules(t).small,t.players[sb].stack));
  pay(t.players[bb],Math.min(rules(t).big,t.players[bb].stack));
  t.players[sb].last='Малый блайнд';
  t.players[bb].last='Большой блайнд';
  if (seated.filter(p=>p.stack>0).length < 2) t.current = Math.max(...seated.map(p=>p.bet));
  advance(t,bb);
}

function options(t,p) {
  const canRaise = alive(t).some(other=>other!==p && other.stack>0) &&
    (p.acted === null || t.current-p.acted >= t.minRaise) && p.bet+p.stack > t.current;
  return {call:Math.min(p.stack,t.current-p.bet),min:Math.min(p.bet+p.stack,t.current+t.minRaise),max:p.bet+p.stack,canRaise};
}

function move(t,action,to) {
  const p = t.players[t.turn];
  const o = options(t,p);
  if (action==='fold') {p.folded=true;p.last='Пас';}
  else if (action==='call') {
    pay(p,o.call);
    p.last = o.call ? 'Колл '+o.call : 'Чек';
  } else if (action==='raise' && o.canRaise && Number.isSafeInteger(to) && to>=o.min && to<=o.max) {
    const increase = to-t.current;
    if (increase>=t.minRaise) t.minRaise=increase;
    t.current=to;
    pay(p,to-p.bet);
    p.last=p.stack ? 'Рейз до '+to : 'Олл-ин';
  } else throw Error('Ход недоступен');
  p.acted=t.current;
  advance(t,t.turn);
}

function equity(t,p) {
  const known = new Set([...p.cards,...t.board]);
  const pool = Array.from({length:52},(_,i)=>i).filter(c=>!known.has(c));
  const opponents=alive(t).length-1;
  let wins=0;
  for(let trial=0;trial<36;trial++) {
    const sample=pool.slice();
    const count=5-t.board.length+opponents*2;
    for(let i=0;i<count;i++) {
      const j=i+randomInt(sample.length-i);
      [sample[i],sample[j]]=[sample[j],sample[i]];
    }
    const board=[...t.board,...sample.slice(0,5-t.board.length)];
    const score=best([...board,...p.cards]);
    let ties=1;
    for(let i=5-t.board.length;i<count;i+=2) {
      const result=compare(score,best([...board,sample[i],sample[i+1]]));
      if(result<0){ties=0;break;}
      if(result===0)ties++;
    }
    if(ties)wins+=1/ties;
  }
  return wins/36;
}

function botMove(t,p,o) {
  const chance=randomInt(100);
  if(t.difficulty==='easy') {
    if(o.canRaise && chance<9) return move(t,'raise',o.min);
    return move(t,o.call && chance>73 ? 'fold' : 'call');
  }
  if(t.difficulty==='hard') {
    const pot=t.players.reduce((sum,player)=>sum+player.total,0);
    const strength=equity(t,p);
    const price=o.call/(pot+o.call || 1);
    if(o.canRaise && (strength>0.6 && chance<70 || strength>0.28 && !o.call && chance<13)) {
      return move(t,'raise',Math.min(o.max,Math.max(o.min,t.current+Math.floor(pot*0.55))));
    }
    return move(t,o.call && strength<price+0.04 ? 'fold' : 'call');
  }
  const ranks=p.cards.map(c=>c%13+2);
  const quality=t.board.length ? best([...p.cards,...t.board])[0] :
    ranks[0]===ranks[1] ? 2 : Math.max(...ranks)>=12 ? 1 : 0;
  if(o.canRaise && chance < (quality>=2 ? 35 : 8)) return move(t,'raise',o.min);
  return move(t,o.call && chance > (quality>=1 ? 93 : o.call>3*rules(t).big ? 45 : 76) ? 'fold' : 'call');
}

function tick(t) {
  if (!active(t) || Date.now()<t.deadline) return false;
  const p=t.players[t.turn], o=options(t,p);
  if(p.bot) botMove(t,p,o);
  else move(t,o.call ? 'fold' : 'call');
  return true;
}

function view(t,who) {
  const seat=t.players.indexOf(who);
  return {rules:rules(t),stage:t.stage,hand:t.hand,turn:t.turn,dealer:t.dealer,deadline:t.deadline,board:t.board,
    result:t.result, seat, owner:seat===0, pot:t.stage===5 ? t.finalPot : t.players.reduce((sum,p)=>sum+p.total,0),
    options:active(t)&&t.turn===seat ? options(t,who) : null,
    players:t.players.map(p=>({name:p.name,bot:p.bot,stack:p.stack,bet:p.bet,folded:p.folded,last:p.last,
      cards:p===who || (t.stage===5 && t.showdown && !p.folded) ? p.cards : p.cards.map(()=>null)}))};
}

const $=id=>document.getElementById(id);
const el=(tag,cls,value)=>{const e=document.createElement(tag);e.className=cls;e.textContent=value;return e;};
const stages=['Ожидание игроков','Префлоп','Флоп','Тёрн','Ривер','Раздача завершена'];
const invite=new URL(location.href).searchParams.get('table');
let room='',session='',local=null,table=null,busy=false,polling=false,generation=0,raiseKey='';
$('name').value=localStorage.getItem('river:name')||'';
if(invite) $('code').value=invite;
const difficultyNames={easy:'Лёгкая',normal:'Средняя',hard:'Сложная'};
let gameRules=defaults;
try {gameRules=settings(JSON.parse(localStorage.getItem('river:rules')||'null')??defaults);} catch {}
function showRules(){
  $('rulesSummary').textContent='Блайнды '+gameRules.small+' / '+gameRules.big+' · '+gameRules.chips.toLocaleString('ru-RU')+' фишек';
}
showRules();
function mode(bots){
  $('friends').hidden=bots;
  $('botLobby').hidden=!bots;
  $('friendsMode').classList.toggle('primary',!bots);
  $('botsMode').classList.toggle('primary',bots);
  $('friendsMode').setAttribute('aria-pressed',String(!bots));
  $('botsMode').setAttribute('aria-pressed',String(bots));
}
$('friendsMode').onclick=()=>mode(false);
$('botsMode').onclick=()=>mode(true);
document.querySelectorAll('.settingsButton').forEach(button=>{
  button.onclick=()=>{
    for(const key of ['small','big','chips']) $(key).value=gameRules[key];
    $('settingsError').hidden=true;
    $('settingsDialog').showModal();
  };
});
$('cancelSettings').onclick=()=>$('settingsDialog').close();
$('settingsForm').onsubmit=event=>{
  event.preventDefault();
  try {
    gameRules=settings(Object.fromEntries(['small','big','chips'].map(key=>[key,$(key).valueAsNumber])));
    localStorage.setItem('river:rules',JSON.stringify(gameRules));
    showRules();
    $('settingsDialog').close();
  } catch(error) {
    $('settingsError').textContent=error.message;
    $('settingsError').hidden=false;
  }
};
const fail=message=>{$('error').textContent=message;};
function card(c,slot=false){
  if(slot) return el('span','card slot','');
  if(c===null) return el('span','card back','♦');
  const suit=Math.floor(c/13),rank='23456789TJQKA'[c%13];
  return el('span','card'+(suit===1||suit===2?' red':''),(rank==='T'?'10':rank)+'♠♥♦♣'[suit]);
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let lastFrame=null;
const seats=Array.from({length:6},(_,index)=>{
  const box=el('div','seat',''),name=el('strong','',''),info=el('small','',''),hole=el('div','hole','');
  box.append(name,info,hole);
  $(index<3?'top':'bottom').append(box);
  return {box,name,info,hole};
});
function updateCards(container,values,count,hand,delay){
  while(container.children.length>count) container.lastElementChild.remove();
  for(let i=0;i<count;i++){
    const slot=i>=values.length,c=values[i];
    const current=container.children[i];
    const key=hand+':'+(slot?'slot':String(c));
    if(current?.dataset.card===key) continue;
    const next=card(c,slot);
    next.dataset.card=key;
    if(!slot) {
      next.classList.add(current?.classList.contains('back')&&lastFrame?.hand===hand?'card-flip':'card-dealt');
      next.style.setProperty('--card-delay',Math.max(0,delay(i))+'ms');
    }
    if(current) current.replaceWith(next);
    else container.append(next);
  }
}
function drawClock(){
  $('clock').textContent=table?.deadline && !table.players[table.turn].bot ? Math.max(0,Math.ceil((table.deadline-Date.now())/1000))+' с' : '';
}
function render(){
  const t=table;
  $('lobby').hidden=!!t;
  $('game').hidden=!t;
  if(!t)return;
  $('tableTitle').textContent=local?'Стол с ботами':'Стол '+room;
  $('tableMeta').textContent=(t.hand?'Раздача №'+t.hand+' · ':'')+'Блайнды '+t.rules.small+' / '+t.rules.big+(local?' · '+difficultyNames[local.difficulty]:'');
  $('copy').hidden=!!local;
  const layout=[3,4,5,0,1,2];
  layout.forEach((offset,index)=>{
    const i=(t.seat+offset)%6,p=t.players[i];
    const seat=seats[index];
    seat.box.classList.toggle('empty',!p);
    seat.box.classList.toggle('current',!!p&&i===t.turn);
    seat.box.classList.toggle('folded',!!p&&p.folded);
    seat.name.textContent=p ? p.name+(i===t.seat?' (ты)':'')+(t.hand&&i===t.dealer?' · D':'') : 'Свободно';
    seat.info.textContent=p ? p.stack+' фишек'+(p.bet&&t.stage<5?' · '+p.bet:'')+(p.last&&t.stage<5?' · '+p.last:'') : '';
    seat.info.hidden=!p;
    seat.hole.hidden=!p?.cards.length;
    updateCards(seat.hole,p?.cards??[],p?.cards.length??0,t.hand,(j)=>j*110+index*26);
  });
  $('stage').textContent=stages[t.stage];
  updateCards($('board'),t.board,5,t.hand,j=>(j-(lastFrame?.hand===t.hand ? lastFrame.boardLength : 0))*95);
  const pot=$('pot');
  pot.textContent='Банк '+t.pot;
  if(lastFrame && lastFrame.pot!==t.pot && !reducedMotion.matches) {
    pot.animate([{transform:'scale(1.09)',color:'#ffdf9a'},{transform:'scale(1)'}],{duration:280,easing:'ease-out'});
  }
  if(!lastFrame || lastFrame.hand!==t.hand || lastFrame.stage!==t.stage) {
    $('winners').replaceChildren(...t.result.map(r=>el('div','win-appear',r.name+' +'+r.amount+(r.hand?' · '+r.hand:''))));
  }
  lastFrame={hand:t.hand,stage:t.stage,pot:t.pot,boardLength:t.board.length};
  const canStart=t.players.filter(p=>p.stack>0).length>=2;
  const waiting=t.stage===0||t.stage===5;
  $('start').hidden=!waiting||!t.owner||!canStart;
  $('start').textContent=t.hand?'Следующая раздача':'Раздать карты';
  $('status').textContent=waiting ? (!canStart ? (t.stage===0?'Пригласи ещё игрока':'В игре остался один игрок с фишками') : t.owner?'Можно начинать раздачу':'Ждём создателя стола') :
    t.turn===t.seat?'Твой ход':'Ходит '+t.players[t.turn].name;
  $('moves').hidden=!t.options;
  if(t.options){
    const o=t.options;
    $('call').textContent=o.call?'Колл '+o.call:'Чек';
    $('raise').hidden=$('raiseLabel').hidden=!o.canRaise;
    const key=[t.deadline,o.min,o.max].join();
    if(key!==raiseKey) {
      $('raiseTo').min=o.min;
      $('raiseTo').max=o.max;
      $('raiseTo').value=o.min;
      raiseKey=key;
    }
  }
  drawClock();
}
async function request(path,data){
  if(!apiOrigin) throw Error('Для игры с друзьями пока не подключён сервер стола');
  const res=await fetch(apiOrigin+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result=await res.json();
  if(!res.ok) throw Error(result.error);
  return result;
}
function nickname(required=true){
  const name=$('name').value.trim();
  if(!name&&required) throw Error('Введи свой ник');
  if(name) localStorage.setItem('river:name',name);
  return name;
}
async function action(fn){
  if(busy)return;
  busy=true;
  const buttons=['create','join','solo','start','fold','call','raise'];
  buttons.forEach(id=>{$(id).disabled=true;});
  fail('');
  try{await fn();render();}
  catch(error){fail(error.message);}
  finally{busy=false;buttons.forEach(id=>{$(id).disabled=false;});}
}
function connect(path){
  return action(async()=>{
    const code=$('code').value.trim().toUpperCase();
    const saved=path==='join'&&sessionStorage.getItem('river:'+code);
    const result=await request(path,{name:nickname(!saved),code,token:saved||undefined,rules:path==='create'?gameRules:undefined});
    room=result.code;session=result.token||saved;table=result.table;generation++;
    sessionStorage.setItem('river:'+room,session);
    history.replaceState(null,'','?table='+room);
  });
}
$('create').onclick=()=>connect('create');
$('join').onclick=()=>connect('join');
$('solo').onclick=()=>action(()=>{
  const name=nickname(false)||'Игрок';
  local={rules:gameRules,difficulty:$('difficulty').value,players:[player(name,'you',false,gameRules.chips),...['Лиса','Север','Ника','Искра','Туз'].slice(0,Number($('bots').value)).map((n,i)=>player(n,'bot'+i,true,gameRules.chips))],
    board:[],result:[],stage:0,turn:-1,dealer:-1,hand:1,deadline:0};
  start(local);table=view(local,local.players[0]);generation++;
});
$('exit').onclick=()=>{
  if(busy)return;
  generation++;table=null;local=null;room='';session='';lastFrame=null;
  for(const seat of seats) seat.hole.replaceChildren();
  $('board').replaceChildren();
  fail('');
  history.replaceState(null,'',location.pathname);render();
};
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(location.href);fail('Ссылка скопирована');}
  catch{fail('Скопируй ссылку из адресной строки · Код стола '+room);}
};
async function play(path,actionName){
  return action(async()=>{
    const to=Number($('raiseTo').value);
    if(local){
      if(path==='start'){start(local);local.hand++;}
      else if(local.turn===0) move(local,actionName,to);
      table=view(local,local.players[0]);
    } else {
      const result=await request(path,{code:room,token:session,hand:table.hand,deadline:table.deadline,action:actionName,to});
      table=result.table;
    }
  });
}
$('start').onclick=()=>play('start');
['fold','call','raise'].forEach(id=>{$(id).onclick=()=>play('move',id);});
setInterval(()=>{
  if(!local||busy)return;
  if(tick(local)){table=view(local,local.players[0]);render();}
  else drawClock();
},200);
let connectionLost=false;
setInterval(async()=>{
  if(!room||busy||polling)return;
  drawClock();
  polling=true;
  const current=generation,previous=table;
  try {
    const next=await request('state',{code:room,token:session});
    if(current===generation&&previous===table&&!busy) {
      table=next.table;render();
      if(connectionLost) {fail('');connectionLost=false;}
    }
  } catch(error){if(current===generation){connectionLost=true;fail(error.message);}}
  finally{polling=false;}
},1100);
if(invite && sessionStorage.getItem('river:'+invite)) connect('join');
