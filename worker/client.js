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
  ['top','bottom'].forEach(id=>$(id).replaceChildren());
  const layout=[3,4,5,0,1,2];
  layout.forEach((offset,index)=>{
    const i=(t.seat+offset)%6,p=t.players[i];
    const seat=el('div','seat'+(!p?' empty':i===t.turn?' current':p.folded?' folded':''),p?'':'Свободно');
    if(p){
      seat.append(el('strong','',p.name+(i===t.seat?' (ты)':'')+(t.hand&&i===t.dealer?' · D':'')));
      seat.append(el('small','',p.stack+' фишек'+(p.bet&&t.stage<5?' · '+p.bet:'')+(p.last&&t.stage<5?' · '+p.last:'')));
      const cards=el('div','hole','');
      cards.append(...p.cards.map(c=>card(c)));seat.append(cards);
    }
    $(index<3?'top':'bottom').append(seat);
  });
  $('stage').textContent=stages[t.stage];
  $('board').replaceChildren(...Array.from({length:5},(_,i)=>card(t.board[i],i>=t.board.length)));
  $('pot').textContent='Банк '+t.pot;
  $('winners').replaceChildren(...t.result.map(r=>el('div','',r.name+' +'+r.amount+(r.hand?' · '+r.hand:''))));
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
  generation++;table=null;local=null;room='';session='';fail('');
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
