/* Pure model functions. No network calls or framework dependencies. */
(function(root){
  'use strict';

  function pad(n){return String(n).padStart(2,'0');}
  function iso(y,m,d){return `${y}-${pad(m+1)}-${pad(d)}`;}
  function todayIso(){
    const d=new Date();
    return iso(d.getFullYear(),d.getMonth(),d.getDate());
  }
  function defaultPlanDates(){
    const start=new Date();
    const end=new Date(start.getFullYear(),start.getMonth(),start.getDate()+30);
    return {
      start:iso(start.getFullYear(),start.getMonth(),start.getDate()),
      end:iso(end.getFullYear(),end.getMonth(),end.getDate()),
    };
  }

  const dates=defaultPlanDates();

  /** Persistent app defaults — empty clinical/history data. */
  const defaults={
    plan:{start:dates.start,end:dates.end,days:[0,1,2,3],sessions:2,sets:5},
    goals:{volume:5,difficulty:'Moderate'},
    reminder:{on:false,time:'19:00'},
    likes:{},
    saved:{},
    connected:false,
    records:{},
    today:{setsDone:0},
    playStats:{},
  };

  const games=[
    {id:'lake',name:'Lakeside Fishing',minutes:20,rating:'4.8',category:['Hand','Arm'],cover:'cover-lake.png',hero:'hero-lake.png',enabled:true},
    {id:'kitchen',name:'Rhythm Kitchen',minutes:15,rating:'4.7',category:['Hand'],cover:'cover-kitchen.png',hero:'cover-kitchen.png',enabled:false},
    {id:'garden',name:'Garden Moments',minutes:12,rating:'4.9',category:['Mixed'],cover:'cover-garden.png',hero:'cover-garden.png',enabled:false},
    {id:'space',name:'Star Collector',minutes:10,rating:'4.6',category:['Mixed'],cover:'cover-space.png',hero:'cover-space.png',enabled:false},
  ];

  const metrics=[
    {name:'Arm control',icon:'arm',color:'blue',labels:['Direction accuracy','Arm lift target rate','Movement stability rate']},
    {name:'Grip control',icon:'target',color:'teal',labels:['Grip force target rate','Grip force stability','Timely release rate']},
    {name:'Coordination',icon:'nodes',color:'gray',labels:['On-time movement rate','Correct sequence rate','Grip force target rate']},
  ];

  const clone=x=>JSON.parse(JSON.stringify(x));

  function calendar(y,m){
    const offset=(new Date(y,m,1).getDay()+6)%7;
    const count=new Date(y,m+1,0).getDate();
    return Array.from({length:Math.ceil((offset+count)/7)*7},(_,i)=>{
      const date=new Date(y,m,i-offset+1);
      return {date:iso(date.getFullYear(),date.getMonth(),date.getDate()),day:date.getDate(),current:date.getMonth()===m};
    });
  }

  function isRealDate(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const d=new Date(value+'T12:00:00Z');
    return !isNaN(d)&&d.toISOString().slice(0,10)===value;
  }

  function validPlan(p){
    if(!isRealDate(p.start)||!isRealDate(p.end))return 'Choose a start and end date.';
    if(p.start>p.end)return 'Start date must be on or before end date.';
    if(!Number.isInteger(+p.sessions)||+p.sessions<1||+p.sessions>5)return 'Sessions per day must be an integer from 1 to 5.';
    if(!Number.isInteger(+p.sets)||+p.sets<1||+p.sets>8)return 'Sets per session must be an integer from 1 to 8.';
    if(!p.days.length)return 'Choose at least one training day.';
    return '';
  }

  function targets(load){
    const fish={Light:4,Moderate:8,Extra:12}[load]||8;
    return {fish,stages:fish*3};
  }

  function result(records,date){
    return (records&&records[date])||{status:'empty'};
  }

  function monthProgress(records,y,m){
    const prefix=iso(y,m,1).slice(0,7);
    const rows=Object.entries(records||{})
      .filter(([d,r])=>d.startsWith(prefix)&&r.status==='complete')
      .map(([,r])=>typeof r.progress==='number'?r.progress:0);
    return rows.length?Math.round(rows.reduce((a,b)=>a+b,0)/rows.length):null;
  }

  function hasAnyComplete(records){
    return Object.values(records||{}).some(r=>r.status==='complete');
  }

  function isGameEnabled(id){
    const g=games.find(x=>x.id===id);
    return !!(g&&g.enabled);
  }

  function playMinutes(playStats,id){
    return (playStats&&playStats[id]&&playStats[id].minutes)||0;
  }

  root.Rebeat={
    defaults,games,metrics,clone,iso,todayIso,calendar,validPlan,targets,
    result,monthProgress,hasAnyComplete,isGameEnabled,playMinutes,
  };
})(typeof window!=='undefined'?window:globalThis);
