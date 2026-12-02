/* Rebeat interactive prototype. Hash routes work from file:// and HTTP. */
(function(){
'use strict';
const R=window.Rebeat,$=s=>document.querySelector(s),app=$('#app'),header=$('#header'),bottom=$('#bottom-nav'),dialog=$('#calendar-dialog');
const STORAGE='rebeat-app-v2';
let persisted;try{persisted=JSON.parse(localStorage.getItem(STORAGE)||'null');}catch(_){persisted=null;}
let state=R.clone(R.defaults);
if(persisted&&persisted.version===2){
  for(const k of Object.keys(R.defaults)){if(persisted[k]!=null)state[k]=persisted[k];}
  if(!state.records)state.records={};
  if(!state.today)state.today={setsDone:0};
  if(!state.playStats)state.playStats={};
  if(R.validPlan(state.plan))state.plan=R.clone(R.defaults.plan);
}
const isNative=!!window.RebeatNative;
let deviceBattery=null,deviceCharging=false,deviceBatteryMv=null;
if(isNative){state.connected=false;document.documentElement.classList.add('embedded');document.body&&document.body.classList.add('embedded');}
/** 板端未开分压时 mv 常接近 0，pct 会被算成 0 —— 视为无效读数 */
function batteryReadingOk(){
  return deviceBattery!=null&&deviceBatteryMv!=null&&deviceBatteryMv>=2500;
}
function applyBattery(s){
  if(s&&s.batteryPct!=null&&s.batteryPct>=0&&s.batteryPct<=100)deviceBattery=s.batteryPct;
  if(s&&typeof s.charging==='boolean')deviceCharging=s.charging;
  if(s&&s.batteryMv!=null)deviceBatteryMv=+s.batteryMv;
}
function clearBattery(){deviceBattery=null;deviceCharging=false;deviceBatteryMv=null;}
function collectEntryBtn(){
  return `<button type="button" class="collect-entry" data-action="open-collect">Data collect</button>`;
}
function batteryCard(){
  if(!state.connected){
    return card(`<h2>Battery</h2><span class="value">—</span><p class="muted">Not connected</p>${collectEntryBtn()}`);
  }
  if(deviceBattery==null||deviceBatteryMv==null){
    return card(`<h2>Battery</h2><span class="value">…</span><p class="muted">Reading…</p>${collectEntryBtn()}`);
  }
  if(!batteryReadingOk()){
    return card(`<h2>Battery</h2><span class="value">—</span><p class="muted">No valid voltage (${deviceBatteryMv} mV). Check READ_BATT_ENABLE / BATT_DIV on device.</p>${collectEntryBtn()}`);
  }
  const label=deviceCharging?`${deviceBattery}% · Charging`:`${deviceBattery}%`;
  return card(`<h2>Battery</h2><span class="value">${label}</span>${progress(deviceBattery)}<p class="muted">${deviceBatteryMv} mV</p>${collectEntryBtn()}`);
}
function requestBatteryRefresh(){
  if(isNative&&state.connected){try{window.RebeatNative.requestStatus();}catch(_){}}
}
const _now=new Date();
let draft=null,draftType=null,route='',gameId='lake',category='Featured',config={rest:'60 sec',vibration:'Gentle',load:'Moderate',difficulty:'Easy'},selectedDate=R.todayIso(),resultMonth=[_now.getFullYear(),_now.getMonth()],scanTimer=null,toastTimer=null,resultScroll=0,returnFromAI='home',trainingCount=0,calendarState=null,lastFocus=null;
const COLLECT_PROTOCOLS=[['baseline','Baseline'],['fatigue_mid','Fatigue mid'],['exhaustion','Exhaustion'],['recovery','Recovery'],['free','Free']];
let collectForm={subjectId:'',hand:'R',protocol:'baseline',labelScore:80,notes:'',mvcRef:'',durationSec:10};
let collectLive={recording:false,sessionId:'',startedAt:0,sampleCount:0,forces:[0,0,0,0,0],tickTimer:null,autoStopTimer:null,sessions:[]};
const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const img=(key,cls='icon',alt='')=>`<img class="${cls}" src="assets/icons/${key}.svg" alt="${esc(alt)}">`;
const badge=(key,color='teal')=>`<span class="badge ${color}">${img(key)}</span>`;
const link=(label,to,cls='primary')=>`<a class="${cls}" href="#${to}">${label}</a>`;
const btn=(label,action,cls='primary',attrs='')=>`<button type="button" class="${cls}" data-action="${action}" ${attrs}>${label}</button>`;
const head=(title,action='')=>`<div class="card-head"><h2>${title}</h2>${action}</div>`;
const card=(html,extra='')=>`<section class="card ${extra}">${html}</section>`;
const progress=value=>`<div class="progress" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}"><span style="width:${value}%"></span></div>`;
const dateLabel=(iso,long=false)=>new Date(iso+'T12:00:00').toLocaleDateString('en-US',long?{weekday:'short',month:'short',day:'numeric'}:{month:'short',day:'numeric'});
const currentGame=()=>R.games.find(g=>g.id===gameId)||R.games[0];
function persist(){try{localStorage.setItem(STORAGE,JSON.stringify({...state,version:2}));return true;}catch(_){toast('Saved for this visit only. Browser storage is unavailable.');return false;}}
function toast(s){$('#toast').textContent=s;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),2600);}
function navigate(to){if(location.hash==='#'+to)render();else location.hash=to;}
function initDraft(kind){if(draftType!==kind||!draft){draft=R.clone(state[kind]);draftType=kind;}}
function cancelDraft(to){draft=null;draftType=null;navigate(to);}
function metricCards(values,outer=false){return R.metrics.map((g,i)=>{const body=`<div class="row">${badge(g.icon,g.color)}<h3>${g.name}</h3></div>${g.labels.map((l,j)=>`<div class="metric-line"><span>${l}</span><b>${values[i][j]}%</b></div>`).join('')}`;return outer?card(body):`<section class="metric">${body}</section>`;}).join('');}
function shell(title,back='home',root=false,bottomAlign=false){header.className=root&&route==='home'?'home':'';header.innerHTML=`${root?'':`<a class="back" href="#${back}" aria-label="Back">‹</a>`}<h1>${title}</h1>${route==='home'?`<a class="settings" href="#reminder" aria-label="Settings">${img('settings')}</a>`:''}`;app.className=bottomAlign?'bottom':'';bottom.innerHTML=root?`<a href="#home" ${route==='home'?'aria-current="page"':''}>${img('dumbbell')} Training</a><a href="#device" ${route==='device'?'aria-current="page"':''}>${img('device')} Device</a>`:'';document.title=`${title} · Rebeat`;}
function home(){
  shell('Small steps, a long way together.','',true);
  const setsTarget=Math.max(1,+state.plan.sets||5);
  const setsDone=Math.min(setsTarget,Number((state.today&&state.today.setsDone)||0));
  const hasHistory=R.hasAnyComplete(state.records);
  const todayRec=R.result(state.records,R.todayIso());
  // Stage goals → goals；Today's plan → plan（原先两处链反了）
  const planCard=card(`${head('Stage goals & plan',link('See all ›','goals','link'))}<div class="goal-summary"><div class="row">${badge('layers','blue')}<div><span class="value">${state.goals.volume} <small>sets</small></span><p>Training volume</p></div></div><div class="row">${badge('bars')}<div><span class="value">${state.goals.difficulty}</span><p>Training difficulty</p></div></div></div>`);
  const trainCard=card(`${head('Today’s training plan',link('More ›','plan','link'))}<div class="row">${badge('grip','gold')}<div class="grow"><div class="row between"><h3>Grip training</h3><span class="value">${setsDone}/${setsTarget}</span></div><p class="muted">Sets completed</p><div class="segments" aria-label="${setsDone} of ${setsTarget} sets completed">${Array.from({length:setsTarget},(_,i)=>`<i class="${i<setsDone?'filled':''}"></i>`).join('')}</div></div></div>${link('Continue training','library')}`);
  let resultsCard='';
  if(!hasHistory){
    resultsCard=card(`${head('Today’s results')}<p class="muted">No training results yet. Finish your first session to see progress here.</p>`);
  }else if(todayRec.status==='complete'&&todayRec.values){
    resultsCard=card(`${head('Today’s results',link('See all ›','results','link'))}${metricCards(todayRec.values)}${link('AI suggestions','ai')}`);
  }else if(todayRec.status==='complete'){
    resultsCard=card(`${head('Today’s results',link('See all ›','results','link'))}<p>Session completed today.</p><p class="muted">Detailed metrics will appear when analysis is available.</p>${link('See all results','results','link')}`);
  }else{
    resultsCard=card(`${head('Today’s results',link('See all ›','results','link'))}<p class="muted">No results for today yet.</p>${link('See all results','results','link')}`);
  }
  return planCard+trainCard+resultsCard;
}
function plan(edit=false){if(edit)initDraft('plan');const p=edit?draft:state.plan;shell('Training plan','home',false,true);return `<form id="plan-form" class="card" novalidate>${head('Training plans',edit?btn('Cancel','cancel-plan','text-button'):'')}<p>Training period</p><div class="date-range">${['start','end'].map(k=>edit?`<button type="button" class="date-button" data-action="date-picker" data-field="${k}" aria-label="${k==='start'?'Start':'End'} date">${dateLabel(p[k])}</button>`:`<span>${dateLabel(p[k])}</span>`).join('')}</div><p>Training days</p><div class="weekdays">${days.map((d,i)=>`<button type="button" class="weekday" ${edit?'data-action="weekday"':''} data-day="${i}" aria-pressed="${p.days.includes(i)}" ${edit?'':'disabled'}>${d}</button>`).join('')}</div><div class="divider"></div><div class="two-col"><label class="field">Sessions per day${edit?`<select name="sessions" aria-label="Sessions per day">${[1,2,3,4,5].map(v=>`<option ${+p.sessions===v?'selected':''}>${v}</option>`).join('')}</select>`:`<span class="value">${p.sessions} <small>sessions</small></span>`}</label><label class="field">Sets per session${edit?`<select name="sets" aria-label="Sets per session" aria-describedby="plan-error">${[1,2,3,4,5,6,7,8].map(v=>`<option ${+p.sets===v?'selected':''}>${v}</option>`).join('')}</select>`:`<span class="value">${p.sets} <small>sets</small></span>`}</label></div><p id="plan-error" class="error" role="alert"></p>${edit?'<button type="submit" class="primary">Done</button>':link('Edit plans','plan-edit')}</form>`;}
function goals(edit=false){if(edit)initDraft('goals');const g=edit?draft:state.goals;shell('Stage goals & plan','home',false,true);return `<form id="goals-form" class="card" novalidate>${head('Training goals',edit?btn('Cancel','cancel-goals','text-button'):'')}<p>${dateLabel(state.plan.start)} – ${dateLabel(state.plan.end)}</p><div class="field-row">${badge('layers','blue')}<label for="volume">Training volume</label>${edit?`<label class="field"><select id="volume" name="volume" aria-describedby="goals-error">${[1,2,3,4,5,6,7,8].map(v=>`<option ${+g.volume===v?'selected':''}>${v}</option>`).join('')}</select></label>`:`<span class="value">${g.volume}</span>`}<span class="unit">sets</span></div><div class="divider"></div><div class="field-row">${badge('bars')}<label for="goal-difficulty">Training difficulty</label>${edit?`<label class="field"><select id="goal-difficulty" name="difficulty">${['Easy','Moderate','Hard'].map(v=>`<option ${g.difficulty===v?'selected':''}>${v}</option>`).join('')}</select></label>`:`<span class="value">${g.difficulty}</span>`}</div><p class="error" id="goals-error" role="alert"></p>${edit?'<button class="primary" type="submit">Done</button>':link('Edit goals','goals-edit')}</form>`;}
function reminder(){initDraft('reminder');shell('Reminder settings','home',false,true);return `<form id="reminder-form" class="card"><div class="row between"><div><p>Training reminder</p><p class="muted">${draft.on?'On':'Off'}</p></div><div class="switch-hit"><button type="button" class="switch" role="switch" aria-label="Training reminder" aria-checked="${draft.on}" data-action="toggle-reminder"></button></div></div><label class="field">Reminder time<input type="time" name="time" value="${draft.time}" ${draft.on?'':'disabled'} required></label><button class="primary" type="submit">Save</button>${btn('Close','cancel-reminder','secondary')}</form>`;}
function library(){
  shell('Game library');
  const games=R.games.filter(g=>category==='Featured'||g.category.includes(category));
  const recent=R.games.filter(g=>R.playMinutes(state.playStats,g.id)>0);
  const recentBlock=recent.length
    ?`<div class="recent">${recent.map(g=>g.enabled
      ?`<a href="#game/${g.id}"><img src="assets/${g.cover}" alt="${g.name} cover">${g.name}<p class="muted">${R.playMinutes(state.playStats,g.id)} min</p></a>`
      :`<button type="button" class="recent-locked" data-action="enter-disabled"><img src="assets/${g.cover}" alt="${g.name} cover">${g.name}<p class="muted">${R.playMinutes(state.playStats,g.id)} min</p></button>`
    ).join('')}</div>`
    :`<p class="muted">No play history yet. Start Lakeside Fishing to see it here.</p>`;
  return `${head('Recently played',recent.length?btn('See all ›','recent-all','text-button'):'')}${recentBlock}<h2 id="game-library">Game library</h2><div class="tabs" role="tablist" aria-label="Game category">${['Featured','Hand','Arm','Mixed','Tutorials'].map(c=>`<button role="tab" data-action="category" data-value="${c}" aria-selected="${category===c}">${c}</button>`).join('')}</div>${games.length?games.map(g=>card(`<div class="game-card"><img src="assets/${g.cover}" alt="${g.name} cover"><div class="grow"><h3>${g.name}${g.enabled?'':' <small class="muted">Coming soon</small>'}</h3><p class="muted">Training: ${g.minutes} min · ★ ${g.rating}</p>${g.enabled?link('Enter','game/'+g.id):btn('Enter','enter-disabled','primary')}</div></div>`)).join(''):card(`<h2>No games in this category</h2><p>Choose another category to explore training games.</p>${btn('View Featured','category','primary','data-value="Featured"')}`,'empty')}`;
}
function game(){
  const g=currentGame();
  shell(g.name,'library');
  const playedMin=R.playMinutes(state.playStats,g.id);
  const startCtrl=g.enabled
    ?link('Start training','setup')
    :btn('Start training','start-disabled','primary');
  return `<img class="hero" src="assets/${g.hero}" alt="${g.id==='lake'?'Fishing rod overlooking an alpine lake':g.name+' cover'}">${card(`<h2>${g.name}</h2><p>Follow each cue, one movement at a time.</p><div class="game-tags">${(g.id==='lake'?['Grip control','Arm control','Focus','Relaxed pace']:g.category.concat(['Relaxed pace'])).map(t=>`<span>${t}</span>`).join('')}</div><p class="muted">${g.id==='lake'?'Cast your line and reel in your catch using your rehab ball. Watch the float and follow the on-screen cues to tilt, squeeze, release, and lift.':'Training duration: '+g.minutes+' minutes. Follow the on-screen cues.'} Practice at a pace that feels right for you, and pause whenever you need a break.</p><div class="social">${btn(state.likes[g.id]?'Liked':'Like','like','secondary',`aria-pressed="${!!state.likes[g.id]}"`)}${btn(state.saved[g.id]?'Saved':'Save','save-game','secondary',`aria-pressed="${!!state.saved[g.id]}"`)}</div><div class="row between">${link('Comments','comments','link')}${link('Played '+playedMin+' min','played','link')}</div>${startCtrl}`)}`;
}
function choices(field,label,values,recommended){return `<fieldset><legend>${label}</legend><p class="choice-value">${config[field]}</p><div class="segmented" role="radiogroup" aria-label="${label}">${values.map(v=>`<button type="button" role="radio" aria-checked="${config[field]===v}" data-action="choice" data-field="${field}" data-value="${v}">${v}${config[field]===v?' ✓':''}</button>`).join('')}</div></fieldset>${recommended?`<p class="recommend">Recommended: ${recommended}</p>`:''}`;}
function setup(){shell('Training settings','game/'+gameId,false,true);return card(`<h2>${gameId==='lake'?'Ready to go fishing?':'Ready to start training?'}</h2>${choices('rest',gameId==='lake'?'Rest between catches':'Rest between actions',['30 sec','60 sec','90 sec'],'60 sec')}${choices('vibration','Vibration strength',['Off','Gentle','Standard'],'Gentle')}${link('Start training','load')}${link('Back','game/'+gameId,'secondary')}`);}
function load(){shell('Training load','setup',false,true);return card(`<h2>Choose your training load</h2><p class="muted">This level looks just right.</p>${choices('load','Training load',['Light','Moderate','Extra'],'Moderate')}${link('Confirm','difficulty')}${link('Go back','setup','secondary')}`);}
function difficulty(){shell('Training difficulty','load',false,true);return card(`<h2>Choose your difficulty</h2>${choices('difficulty','Difficulty',['Easy','Medium','Hard'],'Hard')}${link('Confirm','review')}${link('Go back','load','secondary')}`);}
function review(){const t=R.targets(config.load);shell('Your training goals','difficulty',false,true);return card(`<h2>Review your goals</h2><div class="two-col"><div><p>${gameId==='lake'?'Fish to catch':'Actions to complete'}</p><p class="big-number">${t.fish} <small>${gameId==='lake'?'fishes':'actions'}</small></p></div><div><p>Action stages</p><p class="big-number">${t.stages} <small>stages</small></p></div></div><p>Rest: ${config.rest} · Vibration: ${config.vibration}</p><p>Load: ${config.load} · Difficulty: ${config.difficulty}</p>${btn('Confirm and start','start-training')}${link('Go back & edit','load','secondary')}${isNative?'<p class="sim-note">Requires a connected GripRehab device.</p>':''}`);}
function lakePlay(){
  shell('Lakeside Fishing','library');
  header.innerHTML='';bottom.innerHTML='';
  return `<div id="lake-mount" style="flex:1;min-height:100%"></div>`;
}
function calendarMarkup(y,m,picker=false){const selected=picker?draft[calendarState.field]:selectedDate;const month=new Date(y,m,1).toLocaleDateString('en-US',{month:'long',year:'numeric'});return `<div class="calendar-heading">${btn('‹',picker?'picker-prev':'results-prev','text-button','aria-label="Previous month"')}<h3>${month}</h3>${btn('›',picker?'picker-next':'results-next','text-button','aria-label="Next month"')}</div><div class="calendar">${days.map(d=>`<span class="day-name">${d}</span>`).join('')}${R.calendar(y,m).map(d=>{const record=R.result(state.records,d.date),complete=record.status==='complete'||record.completed;return `<button type="button" class="day ${!d.current?'outside':''} ${!picker&&complete?'complete':''} ${selected===d.date?'selected':''}" data-action="${picker?'pick-date':'result-date'}" data-date="${d.date}" aria-label="${dateLabel(d.date,true)}${!picker&&complete?', completed training':''}" aria-pressed="${selected===d.date}">${d.day}</button>`;}).join('')}</div>`;}
function results(){
  shell('Training results');
  const rec=R.result(state.records,selectedDate);
  const percent=R.monthProgress(state.records,...resultMonth);
  const hasHistory=R.hasAnyComplete(state.records);
  let body='';
  if(rec.status==='complete'&&rec.values){body=metricCards(rec.values,true);}
  else if(rec.status==='complete'){body=card(`<h2>Session completed</h2><p>Detailed metrics are not available for this session yet.</p>`);}
  else if(rec.status==='error'){body=card(`<h2>Results could not load</h2><p>A completed record exists, but its details could not be loaded.</p><p class="error" id="retry-message" role="status"></p>${btn('Retry','retry-results')}`);}
  else body=card('<h2>No training data</h2><p>There are no completed training records for this date.</p>','empty');
  const overview=card(`<h2>Overview</h2><div class="row between"><p>Goal progress</p><span class="value">${percent===null?'—':percent+'%'}</span></div>${percent===null?'<p class="muted">No completed records for this month.</p>':progress(percent)}${hasHistory?link('AI suggestions','ai'):''}`);
  return overview+card(`${calendarMarkup(...resultMonth)}<p class="legend">Filled dates have completed training records.</p>`)+`<h2>${dateLabel(selectedDate,true)}</h2>${body}`;
}
function ai(){shell('AI Suggestions',returnFromAI,false,true);const data=[['arm','blue','Arm lift target rate','Watch the height cue and lift your arm smoothly to the target position.'],['target','teal','Timely release target','Release your grip as soon as you see the release cue.'],['nodes','gray','Coordination','Bring your grip force into the target range before moving. Watch the grip force feedback as you move, especially when starting or changing direction.']];return '<h2 class="ai-hi">Hi</h2>'+data.map(([icon,color,title,copy],i)=>card(`<div class="row">${badge(icon,color)}<h3>${title}</h3></div>${i<2?`<div class="row">${progress(90)}<b>90%</b></div>`:''}<p class="muted">${copy}</p>`)).join('');}
function device(){shell('Device','',true);requestBatteryRefresh();return card('<img class="product" src="assets/grip.svg" alt="Light blue grip trainer"><p class="center">Grip trainer</p>')+`<div class="device-grid">${batteryCard()}${btn(state.connected?'Disconnect device':'Connect device','connect','',`aria-label="${state.connected?'Disconnect device':'Connect device'}"`)}</div><p class="sim-note">${state.connected?'Connected':'Disconnected'}${isNative?' · GripRehab BLE':' · Simulated hardware'}</p>${isNative?'':`<details><summary class="text-button">Test device states</summary><p>${link('Device not found','device-error','link')} · ${link('Bluetooth permission','device-permission','link')} · ${link('Connection interrupted','device-interrupted','link')}</p></details>`}`;}
function refreshCollectSessions(){
  if(!isNative||!window.RebeatNative.listRecordings){collectLive.sessions=[];return;}
  try{
    const raw=window.RebeatNative.listRecordings();
    collectLive.sessions=JSON.parse(raw||'[]');
  }catch(_){collectLive.sessions=[];}
}
/** 当前硬件接线：f0…f4 = 小指→无名→中→食→拇指（与旧文档拇指→小指相反）。f4 拇指焊接异常，仍采集供日后标注。 */
const FINGER_LABELS=[
  {ch:'f0',name:'小指'},
  {ch:'f1',name:'无名'},
  {ch:'f2',name:'中指'},
  {ch:'f3',name:'食指'},
  {ch:'f4',name:'拇指',dead:true},
];
function forceBarsHtml(forces){
  return `<div class="force-bars" aria-label="Finger forces">${FINGER_LABELS.map((l,i)=>{
    const v=Math.round(Math.max(0,Math.min(1,+(forces[i]||0)))*100);
    return `<div class="force-bar${l.dead?' dead':''}"><span>${l.name}</span><div class="progress" role="progressbar" aria-valuenow="${v}" aria-valuemin="0" aria-valuemax="100"><span style="width:${v}%"></span></div><b>${v}</b></div>`;
  }).join('')}</div>`;
}
function collectSessionListHtml(){
  if(!collectLive.sessions.length)return '<p class="muted">No recordings yet.</p>';
  return collectLive.sessions.map(s=>{
    const id=esc(s.sessionId||'');
    const meta=[s.subjectId,s.protocol,s.hand].filter(Boolean).join(' · ');
    const n=s.sampleCount!=null?`${s.sampleCount} samples`:'';
    const score=s.labelScore!=null&&s.labelScore!==''?` · label ${s.labelScore}`:'';
    return `<div class="collect-session"><div class="grow"><p><b>${id}</b></p><p class="muted">${esc(meta)}${score}${n?' · '+n:''}</p></div><div class="collect-session-actions">${btn('Share','share-collect','secondary',`data-id="${id}"`)}${btn('Delete','delete-collect','text-button',`data-id="${id}"`)}</div></div>`;
  }).join('');
}
function collect(){
  shell('Data collect','device',false,false);
  const elapsed=collectLive.recording?Math.max(0,Date.now()-collectLive.startedAt):0;
  const elapsedSec=(elapsed/1000).toFixed(1);
  const liveCard=card(`<h2>Live finger forces</h2><p class="muted">Order is hardware wiring: 小指→无名→中指→食指→拇指. Thumb (f4) has no reliable signal (soldering) but is still recorded for later training notes. Squeeze to preview — Start begins saving.</p>${forceBarsHtml(collectLive.forces)}`);
  const recBanner=collectLive.recording
    ? card(`<h2>Recording</h2><p class="value" id="collect-elapsed">${elapsedSec}s</p><p class="muted" id="collect-rec-meta">Native 50 Hz · <span id="collect-sample-count">${collectLive.sampleCount||'…'}</span> samples · ${esc(collectLive.sessionId||'')}</p>${btn('Stop','stop-collect')}`)
    : card(`<h2>Session setup</h2>
      <label class="field">Subject ID<input name="collect-subjectId" value="${esc(collectForm.subjectId)}" placeholder="e.g. A01" autocomplete="off" ${collectLive.recording?'disabled':''}></label>
      <div class="two-col">
        <label class="field">Hand<select name="collect-hand" ${collectLive.recording?'disabled':''}><option value="R" ${collectForm.hand==='R'?'selected':''}>Right</option><option value="L" ${collectForm.hand==='L'?'selected':''}>Left</option></select></label>
        <label class="field">Duration (s)<select name="collect-durationSec" ${collectLive.recording?'disabled':''}>${[5,10,15,20,30].map(v=>`<option value="${v}" ${+collectForm.durationSec===v?'selected':''}>${v}</option>`).join('')}</select></label>
      </div>
      <label class="field">Protocol<select name="collect-protocol" ${collectLive.recording?'disabled':''}>${COLLECT_PROTOCOLS.map(([v,l])=>`<option value="${v}" ${collectForm.protocol===v?'selected':''}>${l}</option>`).join('')}</select></label>
      <label class="field">Ability label (0–100)<input type="range" name="collect-labelScore" min="0" max="100" value="${+collectForm.labelScore}" ${collectLive.recording?'disabled':''}><span class="muted">Current: ${+collectForm.labelScore}</span></label>
      <label class="field">MVC ref (optional)<input name="collect-mvcRef" inputmode="decimal" value="${esc(collectForm.mvcRef)}" placeholder="0–1 peak" ${collectLive.recording?'disabled':''}></label>
      <label class="field">Notes<input name="collect-notes" value="${esc(collectForm.notes)}" placeholder="Optional" ${collectLive.recording?'disabled':''}></label>
      <div class="row collect-actions">${btn('Tare','collect-tare','secondary')}${btn('Start','start-collect')}</div>
      <p class="sim-note">${isNative?(state.connected?'Connected · full 50 Hz samples saved on device':'Connect the grip trainer on Device first'):'Browser demo: Start writes a mock listing only.'}</p>`);
  return liveCard+recBanner+card(`<h2>Saved sessions</h2><p class="muted">Past recordings on this phone — not a live sensor table.</p>${collectSessionListHtml()}<div class="row collect-actions">${btn('Share all','share-all-collect')}${btn('Refresh list','refresh-collect','secondary')}</div><p class="sim-note">Share all packs every session into one zip for Colab.</p>`);
}
function stopCollectTimers(){
  if(collectLive.tickTimer){clearInterval(collectLive.tickTimer);collectLive.tickTimer=null;}
  if(collectLive.autoStopTimer){clearTimeout(collectLive.autoStopTimer);collectLive.autoStopTimer=null;}
}
/** 录制中只改数字/力条，避免整页 render 打掉输入法或闪烁 */
function patchCollectRecordingUi(){
  const elapsed=Math.max(0,Date.now()-collectLive.startedAt);
  const el=$('#collect-elapsed');if(el)el.textContent=(elapsed/1000).toFixed(1)+'s';
  const n=$('#collect-sample-count');if(n)n.textContent=String(collectLive.sampleCount||0);
  const bars=document.querySelector('.force-bars');
  if(bars)bars.outerHTML=forceBarsHtml(collectLive.forces);
}
function setCollectStreaming(on){
  if(!isNative)return;
  try{window.RebeatNative.setSampleStreaming(!!on);}catch(_){}
}
function syncCollectFormFromDom(){
  const g=n=>{const el=document.querySelector(`[name="${n}"]`);return el?el.value:'';};
  collectForm.subjectId=(g('collect-subjectId')||collectForm.subjectId).trim();
  collectForm.hand=g('collect-hand')||collectForm.hand;
  collectForm.protocol=g('collect-protocol')||collectForm.protocol;
  collectForm.notes=g('collect-notes')||'';
  collectForm.mvcRef=(g('collect-mvcRef')||'').trim();
  const dur=+g('collect-durationSec');if(dur)collectForm.durationSec=dur;
  const lab=document.querySelector('[name="collect-labelScore"]');
  if(lab)collectForm.labelScore=+lab.value;
}
function startCollectRecording(){
  syncCollectFormFromDom();
  if(!collectForm.subjectId){toast('Enter a subject ID');return;}
  if(isNative&&!state.connected){toast('Connect your grip trainer first.');navigate('device');return;}
  if(collectLive.recording)return;
  const meta={
    subjectId:collectForm.subjectId,
    hand:collectForm.hand,
    protocol:collectForm.protocol,
    labelScore:+collectForm.labelScore,
    notes:collectForm.notes||'',
  };
  if(collectForm.mvcRef!==''&&!Number.isNaN(+collectForm.mvcRef))meta.mvcRef=+collectForm.mvcRef;
  if(isNative){
    let res;try{res=JSON.parse(window.RebeatNative.startRecording(JSON.stringify(meta)));}catch(e){toast('Start failed');return;}
    if(!res||!res.ok){toast((res&&res.error)||'Start failed');return;}
    collectLive.recording=true;
    collectLive.sessionId=res.sessionId||'';
    collectLive.startedAt=Date.now();
    collectLive.sampleCount=0;
    setCollectStreaming(true);
    stopCollectTimers();
    collectLive.tickTimer=setInterval(()=>{
      if(route!=='collect'||!collectLive.recording)return;
      try{
        const st=JSON.parse(window.RebeatNative.recordingState()||'{}');
        if(st.sampleCount!=null)collectLive.sampleCount=st.sampleCount;
      }catch(_){}
      patchCollectRecordingUi();
    },400);
    const ms=(+collectForm.durationSec||10)*1000;
    collectLive.autoStopTimer=setTimeout(()=>{if(collectLive.recording)stopCollectRecording();},ms);
    render();
  }else{
    collectLive.recording=true;
    collectLive.sessionId='demo_'+Date.now();
    collectLive.startedAt=Date.now();
    collectLive.sampleCount=0;
    stopCollectTimers();
    collectLive.tickTimer=setInterval(()=>{if(route==='collect'&&collectLive.recording){collectLive.sampleCount+=20;collectLive.forces=collectLive.forces.map(()=>Math.random()*0.8);patchCollectRecordingUi();}},400);
    collectLive.autoStopTimer=setTimeout(()=>{if(collectLive.recording)stopCollectRecording();},(+collectForm.durationSec||10)*1000);
    render();
  }
}
function stopCollectRecording(opts){
  const silent=!!(opts&&opts.silent);
  stopCollectTimers();
  if(!collectLive.recording){
    if(!silent)setCollectStreaming(route==='collect');
    return;
  }
  if(isNative){
    let res;try{res=JSON.parse(window.RebeatNative.stopRecording()||'{}');}catch(_){res={};}
    collectLive.recording=false;
    collectLive.sessionId='';
    if(res&&res.ok)toast(`Saved · ${res.sampleCount||0} samples`);
    else toast((res&&res.error)||'Stopped');
    refreshCollectSessions();
  }else{
    collectLive.sessions.unshift({sessionId:collectLive.sessionId,subjectId:collectForm.subjectId,protocol:collectForm.protocol,hand:collectForm.hand,labelScore:collectForm.labelScore,sampleCount:collectLive.sampleCount});
    collectLive.recording=false;
    collectLive.sessionId='';
    toast('Demo session saved locally');
  }
  setCollectStreaming(route==='collect'&&state.connected);
  if(!silent)render();
}
function connection(key){const scanning=key==='search',connected=key==='connected',title=scanning?'Searching':connected?'Connected':key==='device-permission'?'Bluetooth permission':key==='device-interrupted'?'Connection interrupted':'Device not found';shell(title,'device');if(scanning||connected){if(connected)requestBatteryRefresh();const batHtml=connected?(deviceBattery==null||deviceBatteryMv==null?`<p class="muted">Reading battery…</p>`:!batteryReadingOk()?`<p class="muted">Battery unread (${deviceBatteryMv} mV)</p>`:`<div class="connection-batt"><p class="value">${deviceBattery}%${deviceCharging?' · Charging':''}</p>${progress(deviceBattery)}<p class="muted">${deviceBatteryMv} mV</p></div>`):'';return `<section class="connection"><div class="device-orb ${scanning?'scanning':''}">${img('grip')}${connected?'<span class="check">✓</span>':''}</div><h2>${scanning?'Searching for devices…':'Device connected'}</h2><p class="muted">${scanning?'Keep your grip trainer nearby and turned on.':'Your grip trainer is ready to use.'}</p>${batHtml}${scanning?'<span class="spinner" aria-label="Searching"></span>':''}<p class="sim-note">${isNative?(scanning?'Looking for GripRehab over Bluetooth…':'Connected to GripRehab'):'Simulated connection for prototype testing.'}</p>${btn(scanning?'Cancel':'Done',scanning?'cancel-scan':'device-done')}</section>`;}app.className='bottom';return card(`<h2>${title}</h2><p>${key==='device-permission'?'Turn on Bluetooth in your system settings, then try again.':'Keep your grip trainer nearby and turned on.'}</p>${btn('Retry','connect')}${link('Back to Device','device','secondary')}<p class="sim-note">${isNative?'Live Bluetooth':'Demo state. This page does not request real Bluetooth access.'}</p>`);}
function information(key){
  shell(key==='comments'?'Comments':'Recently played','game/'+gameId,false,true);
  const g=currentGame();
  const mins=R.playMinutes(state.playStats,g.id);
  const sessions=(state.playStats[g.id]&&state.playStats[g.id].sessions)||0;
  return card(key==='comments'
    ?`<h2>No comments yet</h2><p>Comments will appear here when available.</p>${link('Back to game','game/'+gameId)}`
    :`<h2>${g.name}</h2><p>${mins} minutes played · ${sessions} session${sessions===1?'':'s'}</p>${link('Back to game','game/'+gameId)}`);
}
const menu=[['home','Training'],['plan','Training plan'],['goals','Stage goals'],['reminder','Reminder settings'],['library','Game library'],['results','Training results'],['ai','AI suggestions'],['device','Device']];
function render(){const prior=route;const parts=(location.hash.slice(1)||'home').split('/');route=parts[0];if(route==='game')gameId=R.games.some(g=>g.id===parts[1])?parts[1]:'lake';if(route==='ai'&&prior!=='ai')returnFromAI=prior==='results'?'results':'home';if(prior==='results'&&route!=='results')resultScroll=app.scrollTop;clearTimeout(scanTimer);scanTimer=null;if(dialog.open)dialog.close();const type=route==='plan-edit'?'plan':route==='goals-edit'?'goals':route==='reminder'?'reminder':null;if(type!==draftType){draft=null;draftType=null;}
if(route==='game'&&!R.isGameEnabled(gameId)){toast('Not available yet.');location.replace('#library');return;}
if(route==='training'||route==='paused'){location.replace('#library');return;}
const trainingRoutes=['setup','load','difficulty','review','lake-play'];
if(trainingRoutes.includes(route)&&!R.isGameEnabled(gameId)){toast('Not available yet.');location.replace('#library');return;}
if(route!=='lake-play'&&window.RebeatLake)try{window.RebeatLake.destroy();}catch(_){}
const views={home,plan:()=>plan(false),'plan-edit':()=>plan(true),goals:()=>goals(false),'goals-edit':()=>goals(true),reminder,library,game,setup,load,difficulty,review,'lake-play':lakePlay,results,ai,device,collect,search:()=>connection('search'),connected:()=>connection('connected'),'device-error':()=>connection('device-error'),'device-permission':()=>connection('device-permission'),'device-interrupted':()=>connection('device-interrupted'),comments:()=>information('comments'),played:()=>information('played')};
if(!views[route]){location.replace('#home');return;}
if(prior==='collect'&&route!=='collect'){
  if(collectLive.recording)stopCollectRecording({silent:true});
  setCollectStreaming(false);
}
if(route==='collect'&&prior!=='collect'&&!collectLive.recording)refreshCollectSessions();
app.innerHTML=views[route]();$('#page-menu').innerHTML=menu.map(([r,label])=>`<a href="#${r}" ${route===r?'aria-current="page"':''}>${label}</a>`).join('');if(prior!==route){app.scrollTop=route==='results'?resultScroll:0;app.focus({preventScroll:true});}if(route==='search'){if(isNative){/* wait for RebeatOnNative */}else{scanTimer=setTimeout(()=>{if(route!=='search')return;state.connected=true;persist();navigate('connected');},2000);}}
if(route==='collect')setCollectStreaming(!!(isNative&&state.connected));
if(route==='lake-play'){
  requestAnimationFrame(()=>{
    const mount=$('#lake-mount');
    if(!mount||!window.RebeatLake)return;
    const t=R.targets(config.load);
    try{
      window.RebeatLake.mount(mount,{
        difficulty:config.difficulty,
        load:config.load,
        fishTarget:t.fish,
        onComplete:(payload)=>{
          const day=R.todayIso();
          state.records[day]={
            status:'complete',
            values:payload.values,
            progress:payload.progress,
            gameId:'lake',
            load:payload.load,
            difficulty:payload.difficulty,
            completedAt:new Date().toISOString(),
            caught:payload.caught,
            durationSec:payload.durationSec,
          };
          const setsTarget=Math.max(1,+state.plan.sets||5);
          state.today={setsDone:Math.min(setsTarget,(state.today.setsDone||0)+1)};
          const prev=state.playStats.lake||{minutes:0,sessions:0};
          const addMin=Math.max(1,Math.round((payload.durationSec||60)/60));
          state.playStats.lake={minutes:prev.minutes+addMin,sessions:prev.sessions+1};
          persist();
          selectedDate=day;
          const d=new Date();
          resultMonth=[d.getFullYear(),d.getMonth()];
          toast('Session saved.');
          navigate('results');
        },
        onAbort:()=>{toast('Session discarded.');navigate('library');},
      });
    }catch(err){
      console.error(err);
      toast('Failed to start fishing session.');
      navigate('library');
    }
  });
}
}
function showCalendar(field){lastFocus=document.activeElement;const [y,m]=draft[field].split('-').map(Number);calendarState={field,y,m:m-1};updateCalendar();dialog.showModal();dialog.querySelector('.selected')?.focus();}
function updateCalendar(){dialog.innerHTML=`<h2 id="calendar-title">${calendarState.field==='start'?'Start date':'End date'}</h2>${calendarMarkup(calendarState.y,calendarState.m,true)}${btn('Cancel','close-calendar','secondary')}`;}
function closeCalendar(){dialog.close();lastFocus?.focus();calendarState=null;}
function shiftMonth(pair,delta){const d=new Date(pair[0],pair[1]+delta,1);return[d.getFullYear(),d.getMonth()];}
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(!el)return;const a=el.dataset.action;
if(a==='cancel-plan')cancelDraft('plan');else if(a==='cancel-goals')cancelDraft('goals');else if(a==='cancel-reminder')cancelDraft('home');
else if(a==='weekday'){const d=+el.dataset.day;draft.days=draft.days.includes(d)?draft.days.filter(x=>x!==d):draft.days.concat(d).sort();render();}
else if(a==='date-picker')showCalendar(el.dataset.field);else if(a==='pick-date'){draft[calendarState.field]=el.dataset.date;closeCalendar();render();}
else if(a==='picker-prev'||a==='picker-next'){[calendarState.y,calendarState.m]=shiftMonth([calendarState.y,calendarState.m],a==='picker-prev'?-1:1);updateCalendar();}
else if(a==='close-calendar')closeCalendar();else if(a==='toggle-reminder'){draft.on=!draft.on;render();}
else if(a==='category'){category=el.dataset.value;render();}else if(a==='recent-all')$('#game-library').scrollIntoView({block:'start',behavior:'smooth'});
else if(a==='like'||a==='save-game'){const target=a==='like'?state.likes:state.saved;target[gameId]=!target[gameId];persist();render();}
else if(a==='choice'){config[el.dataset.field]=el.dataset.value;render();}
else if(a==='start-disabled'||a==='enter-disabled'){toast('Not available yet.');}
else if(a==='start-training'){
  if(!R.isGameEnabled(gameId)){toast('Not available yet.');navigate('game/'+gameId);return;}
  if(isNative&&!state.connected){toast('Connect your grip trainer first.');navigate('device');return;}
  navigate('lake-play');
}
else if(a==='results-prev'||a==='results-next'){resultMonth=shiftMonth(resultMonth,a==='results-prev'?-1:1);selectedDate=R.iso(...resultMonth,1);render();}
else if(a==='result-date'){selectedDate=el.dataset.date;render();}
else if(a==='retry-results'){el.disabled=true;el.textContent='Retrying…';const expected=selectedDate;setTimeout(()=>{if(route!=='results'||selectedDate!==expected)return;el.disabled=false;el.textContent='Retry';$('#retry-message').textContent='This sample record is still unavailable. No other date’s results are shown.';},700);}
else if(a==='connect'){
  if(isNative){
    if(state.connected){try{window.RebeatNative.disconnect();}catch(_){ }state.connected=false;clearBattery();persist();render();}
    else{navigate('search');try{window.RebeatNative.startConnect();}catch(_){navigate('device-error');}}
  }else{state.connected=false;clearBattery();persist();navigate('search');}
}else if(a==='cancel-scan'){clearTimeout(scanTimer);if(isNative){try{window.RebeatNative.cancelConnect();}catch(_){}}navigate('device');}else if(a==='device-done')navigate('device');
else if(a==='open-collect'){
  if(!state.connected&&isNative){toast('Connect your grip trainer first.');return;}
  if(!state.connected&&!isNative){toast('Connect your grip trainer first.');return;}
  navigate('collect');
}
else if(a==='start-collect')startCollectRecording();
else if(a==='stop-collect')stopCollectRecording();
else if(a==='collect-tare'){
  if(isNative){try{window.RebeatNative.tare();toast('Tare sent');}catch(_){toast('Tare failed');}}
  else toast('Tare (demo)');
}
else if(a==='refresh-collect'){refreshCollectSessions();render();}
else if(a==='share-collect'){
  const id=el.dataset.id;if(!id)return;
  if(!isNative){toast('Share requires the Android app');return;}
  try{const res=JSON.parse(window.RebeatNative.shareRecording(id)||'{}');if(!res.ok)toast(res.error||'Share failed');}catch(_){toast('Share failed');}
}
else if(a==='share-all-collect'){
  if(!isNative){toast('Share requires the Android app');return;}
  if(collectLive.recording){toast('Stop recording first');return;}
  if(!collectLive.sessions.length){toast('No recordings');return;}
  toast('Packing all sessions…');
  try{
    const res=JSON.parse(window.RebeatNative.shareAllRecordings()||'{}');
    if(!res.ok)toast(res.error||'Share all failed');
    else toast(`Sharing ${res.sessionCount||collectLive.sessions.length} sessions`);
  }catch(_){toast('Share all failed');}
}
else if(a==='delete-collect'){
  const id=el.dataset.id;if(!id)return;
  if(!confirm('Delete this recording?'))return;
  if(isNative){
    try{const res=JSON.parse(window.RebeatNative.deleteRecording(id)||'{}');if(!res.ok){toast(res.error||'Delete failed');return;}}catch(_){toast('Delete failed');return;}
  }else{
    collectLive.sessions=collectLive.sessions.filter(s=>s.sessionId!==id);
  }
  refreshCollectSessions();render();toast('Deleted');
}
});
window.RebeatOnNative=function(payload){
  let s;try{s=typeof payload==='string'?JSON.parse(payload):payload;}catch(_){return;}
  if(s.type==='ready'){state.connected=true;applyBattery(s);persist();if(route==='search'||route==='device-error'||route==='device-permission'||route==='device-interrupted')navigate('connected');else render();requestBatteryRefresh();}
  else if(s.type==='not_found'){state.connected=false;clearBattery();persist();navigate('device-error');}
  else if(s.type==='permission'){navigate('device-permission');}
  else if(s.type==='bt_off'){navigate('device-permission');}
  else if(s.type==='interrupted'||s.type==='disconnected'){
    state.connected=false;clearBattery();persist();
    if(collectLive.recording){collectLive.recording=false;stopCollectTimers();toast('Recording stopped · device disconnected');}
    if(route==='search')navigate('device-interrupted');
    else if(route==='collect'){setCollectStreaming(false);refreshCollectSessions();render();}
    else if(route==='connected'||route==='device')render();
    else navigate('device');
  }
  else if(s.type==='status'){applyBattery(s);if(route==='device'||route==='connected')render();}
  else if(s.type==='sample'){
    if(route==='collect'&&s.forces){
      collectLive.forces=Array.from(s.forces);
      const bars=document.querySelector('.force-bars');
      if(bars)bars.outerHTML=forceBarsHtml(collectLive.forces);
    }
    if(window.RebeatLakeOnSample)window.RebeatLakeOnSample(s);
  }
  else if(s.type==='recording_stopped'){
    collectLive.recording=false;stopCollectTimers();
    if(route==='collect'){refreshCollectSessions();render();}
    if(s.ok)toast(`Saved · ${s.sampleCount||0} samples`);
  }
  else if(s.type==='error'){toast(s.message||'Bluetooth error');if(route==='search')navigate('device-error');}
};
document.addEventListener('input',e=>{
  if(e.target&&e.target.name&&String(e.target.name).startsWith('collect-')){
    syncCollectFormFromDom();
    if(e.target.name==='collect-labelScore'){
      const hint=e.target.parentElement&&e.target.parentElement.querySelector('.muted');
      if(hint)hint.textContent='Current: '+e.target.value;
    }
    return;
  }
  if(!draft||!e.target.name)return;const n=e.target.name;if(n in draft)draft[n]=['sets','sessions','volume'].includes(n)?e.target.value:e.target.value;
});
document.addEventListener('change',e=>{
  if(e.target&&e.target.name&&String(e.target.name).startsWith('collect-')){syncCollectFormFromDom();return;}
  if(draft&&e.target.name in draft)draft[e.target.name]=e.target.value;
});
document.addEventListener('submit',e=>{e.preventDefault();const form=e.target;if(!['plan-form','goals-form','reminder-form'].includes(form.id))return;let error='';if(form.id==='plan-form'){draft.sessions=+draft.sessions;draft.sets=+draft.sets;error=R.validPlan(draft);}else if(form.id==='goals-form'){draft.volume=+draft.volume;if(!Number.isInteger(draft.volume)||draft.volume<1||draft.volume>8)error='Training volume must be an integer from 1 to 8.';}else if(!/^\d{2}:\d{2}$/.test(draft.time))error='Choose a reminder time.';
if(error){const target=form.querySelector('.error');if(target)target.textContent=error;else toast(error);const input=form.querySelector('input[type=number]');if(input)input.setAttribute('aria-invalid','true');return;}const type=draftType;state[type]=R.clone(draft);const durable=persist();draft=null;draftType=null;toast(durable?'Saved':'Saved for this visit only');navigate(type==='plan'?'plan':type==='goals'?'goals':'home');});
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeCalendar();});
dialog.addEventListener('cancel',()=>{calendarState=null;lastFocus?.focus();});
$('#reset-data').addEventListener('click',()=>{if(!confirm('Reset all saved settings and training history?'))return;state=R.clone(R.defaults);draft=null;draftType=null;config={rest:'60 sec',vibration:'Gentle',load:'Moderate',difficulty:'Easy'};selectedDate=R.todayIso();const n=new Date();resultMonth=[n.getFullYear(),n.getMonth()];persist();navigate('home');toast('Data reset');});
window.addEventListener('hashchange',render);render();
})();
