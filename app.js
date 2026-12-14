import {ARCHIPELAGO,DEFAULT,HZ,DAY} from './world.js?v=4';
import {BODY,INPUTS,OUTPUTS,clamp} from './brain.js';
import {Habitat,chart,brainDiagram,SERIES,number,compact,color,clusterColor,signalTrace} from './render.js?v=4';

const $=(id)=>document.getElementById(id);
const all=s=>[...document.querySelectorAll(s)];
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const safeId=value=>Number.isSafeInteger(Number(value))?Number(value):0;
const fixed=(n,d=0)=>Number(n||0).toFixed(d);
const worker=new Worker(new URL('./worker.js?v=4',import.meta.url),{type:'module'});
const worldMap=new Habitat($('world'),mapPosition,select);
let config=ARCHIPELAGO, speed=1, paused=false, selected=0, statistic=null, layer='habitat';
let inspectTab='body', metric='population', historical=false, toastTimer, lastChart=[];
let lastInspectionKey='', lastClusters='';
const seasons=['Early growing season','Late growing season','Cooling season','Dormant season'];

function send(type,data={}){worker.postMessage({type,...data});}
function buttons(attribute,value) {
  for(const button of all('[data-'+attribute+']')) {
    const active=button.dataset[attribute]===String(value);
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  }
}
function toast(text) {
  clearTimeout(toastTimer);
  $('toast').textContent=text;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,4200);
}
function mapPosition(point) {
  if(point) $('coords').textContent='X '+fixed(point.x)+'   Y '+fixed(point.y);
  const projection=worldMap.projection();
  if(projection.s>0) $('scale').textContent=number(Math.round(38/projection.s));
  $('track').textContent=worldMap.follow?'Following':'Follow';
}
function select(id) {
  selected=safeId(id);worldMap.selected=selected;worldMap.follow=false;worldMap.dirty=true;
  lastInspectionKey='';
  if(!selected) showInspection(null);
  send('inspect',{id:selected});
}
function pause(value) {
  paused=value; send('pause',{paused});updatePlayback();
}
function updatePlayback(){
  const label=paused?'Resume':'Pause';
  $('play').textContent=paused?'▶':'Ⅱ';$('play').title=label+' (Space)';
  $('play').setAttribute('aria-label',label);
  $('step').disabled=!paused||historical;
  $('experiment').textContent=historical?'HISTORICAL RECORDING':paused?'EXPERIMENT PAUSED':
    statistic?.population===0?'POPULATION EXTINCT':speed==='max'?'HEADLESS EXPERIMENT':'LIVE EXPERIMENT';
}
function setSpeed(value,post=true) {
  speed=value;buttons('speed',value);
  $('headless').hidden=value!=='max'||historical;
  $('world').setAttribute('aria-hidden',String(value==='max'&&!historical));
  if(post)send('speed',{speed});
  updatePlayback();
}
function setLayer(value) {
  layer=value;buttons('layer',value);worldMap.layer=layer;worldMap.dirty=true;
  $('legend').innerHTML=({
    habitat:'<span><i class="organism"></i> Organism</span><span><i class="plant"></i> Vegetation</span><span><i class="stone"></i> Stone</span>',
    genetics:'<span>Color indicates estimated genetic cluster</span>',
    signals:'<span>Halo shows strongest local emission</span>',
    density:'<span>Amber indicates organism density</span>',
  })[value];
}
function returnLive() {
  historical=false;worldMap.inspection=statistic?.inspection;worldMap.dirty=true;send('replay',{index:-1});
  $('replay').value=$('replay').max;$('live').disabled=true;$('replay-label').textContent='Live timeline';
  if(statistic?.inspection)showInspection(statistic.inspection,true);
  setSpeed(speed,false);updatePlayback();
}
function showStats(stats) {
  statistic=stats;
  $('population').textContent=number(stats.population);$('clusters').textContent=number(stats.groupCount);
  $('generation').textContent=number(stats.generation);$('day').textContent='Day '+number(Math.floor(stats.tick/DAY)+1);
  $('season').textContent=seasons[Math.floor(stats.tick/DAY/4.5)%4];
  $('population-caption').textContent=stats.population?'Living organisms':'Extinct · ecosystem continues';
  $('rate').textContent=fixed(stats.rate,0)+' ticks/s';
  updatePlayback();

  const labels=[['Births','births'],['Deaths','deaths'],['Contact bites','bites'],['Bonds formed','bonds'],['Grips','grips'],['Seeds dispersed','seeds']];
  $('activity-grid').innerHTML=labels.map(([label,key])=>'<div><strong>'+number(stats.totals[key])+'</strong>'+label+'</div>').join('');
  const clusterKey=JSON.stringify(stats.groups);
  if(lastClusters!==clusterKey) {
    lastClusters=clusterKey;
    $('cluster-list').innerHTML=stats.groups.length?stats.groups.map(({id,count,example})=>'<button class="cluster-row" data-id="'+safeId(example)+'"><span><i class="cluster-dot" style="background:'+clusterColor(id)+'"></i> Cluster '+number(id)+'</span><span>'+number(count)+'</span></button>').join(''):'<p class="heading-note">No living clusters</p>';
  }
  if(stats.inspection?.record.id===selected) showInspection(stats.inspection);
  const samples=stats.recordings;
  $('replay').max=samples.length;$('replay').disabled=!samples.length;
  if(!historical)$('replay').value=samples.length;
  if(stats.history.at(-1)?.tick!==lastChart.at(-1)?.tick || stats.history.length!==lastChart.length) {
    lastChart=stats.history;
    chart($('chart'),lastChart,metric);
  }
}
function reading(name,value,norm) {
  const meter=norm===undefined?'':'<meter min="0" max="1" value="'+clamp(Number(norm)||0)+'"></meter>';
  return '<div class="reading"><span>'+escape(name)+'</span><b>'+escape(value)+'</b>'+meter+'</div>';
}
const units=['Body radius','Muscle efficiency','Plant digestion','Armor','Red pigment','Green pigment','Blue pigment','Visual range','Field of view','Grip strength','Energy capacity','Maturity (ticks)','Offspring investment','Neural plasticity','Mutation rate'];

function showInspection(information,force=false) {
  $('idle').hidden=!!information;$('organism').hidden=!information;$('clear').hidden=!information;
  if(!information){worldMap.inspection=null;worldMap.dirty=true;return;}
  const {record,live,ancestry,comparison,cluster}=information;
  worldMap.inspection=historical?null:information;worldMap.brain=inspectTab==='brain';worldMap.dirty=true;
  $('specimen-name').textContent='Organism #'+record.id;
  $('specimen-meta').textContent='Generation '+record.generation+' · '+(live?(cluster?'Cluster '+cluster:'Alive'):(record.cause??'Deceased'));
  $('specimen-color').style.background=color(live?.col??[record.genome.body.red,record.genome.body.green,record.genome.body.blue]);
  $('track').disabled=!live||historical;
  const detail=$('specimen-detail');
  const g=record.genome.body;
  const key=record.id+':'+inspectTab+':'+record.died+':'+record.children.length+':'+comparison?.id+':'+historical;
  if(!force && key===lastInspectionKey && (inspectTab==='genome'||inspectTab==='ancestry')) return;
  lastInspectionKey=key;
  const replayNote=historical?'<p class="heading-note">Inspector readings are from the current world.</p>':'';
  if(inspectTab==='body') {
    const age=(record.died??statistic.tick)-record.born;
    const diet=live?.diet??record.diet??[0,0];
    const emission=live?.signals??[0,0,0],reception=live?.received??[0,0,0];
    detail.innerHTML=replayNote+reading('Energy',live?fixed(live.e,1)+' / '+fixed(g.storage):'—',live?.e/g.storage)+
      reading('Health',live?fixed(live.hp*100)+'%':'Deceased',live?.hp??0)+
      reading('Age',fixed(age/HZ,1)+' s')+reading('Biomass',live?fixed(live.mass,1):'—')+
      reading('Energy spent',fixed(live?.spent??record.spent,1))+
      reading('Plant matter consumed',fixed(diet[0],1))+reading('Other organic matter consumed',fixed(diet[1],1))+
      reading('Object interactions',number(live?.interactions??record.interactions??0))+
      reading('Emitted A / B / C',emission.map(n=>fixed(n,2)).join(' / '))+
      reading('Received A / B / C',reception.map(n=>fixed(n,2)).join(' / '))+
      '<p class="heading-note">Recent signals · Solid emitted · Dotted received</p><canvas id="signal-trace" aria-label="Recent signal history"></canvas><div class="trace-key"><span>A</span><span>B</span><span>C</span></div>';
    signalTrace($('signal-trace'),live?.telemetry??record.telemetry??[]);
  }
  if(inspectTab==='brain') {
    if(!$('neural')||force) detail.innerHTML=replayNote+'<canvas id="neural" aria-label="Neural network activity"></canvas><p class="heading-note">72 inputs · Green excitatory · Amber inhibitory</p><div id="outputs"></div>';
    brainDiagram($('neural'),information);
    const sensory=live?.activity?.slice(0,INPUTS);
    const rayHits=sensory?.slice(0,48).filter((value,i)=>i%4===0&&value>0).length;
    $('outputs').innerHTML=reading('Vision ray hits',live?rayHits+' / 12':'—')+
      reading('Contact pressure',live?fixed(sensory[60],2):'—')+reading('Local temperature',live?fixed(sensory[70],2):'—')+
      OUTPUTS.map((name,i)=>reading(name,live?fixed(live.activity[INPUTS+i],2):'—')).join('');
  }
  if(inspectTab==='genome') {
    const changes={};
    for(const entry of record.mutations) changes[entry]=(changes[entry]??0)+1;
    const base=comparison?.genome;
    const ancestryChoices=ancestry.slice(1).map(a=>'<option value="'+safeId(a.id)+'"'+(a.id===comparison?.id?' selected':'')+'>Organism #'+safeId(a.id)+' · Gen '+number(a.generation)+'</option>').join('');
    const delta=(current,previous,digits=0)=>{
      const difference=current-previous;
      return Math.abs(difference)<10**(-digits)/2?'': ' ('+(difference>0?'+':'')+fixed(difference,digits)+')';
    };
    const differences=base ? '<label class="compare-field">Compare with ancestor<select id="compare-genome">'+ancestryChoices+'</select></label><p class="heading-note">Values in parentheses show change from the ancestor.</p>':'';
    detail.innerHTML=differences+reading('Hidden neurons',String(record.genome.nodes.length-OUTPUTS.length)+(base?delta(record.genome.nodes.length,base.nodes.length):''))+
      reading('Synapses',String(record.genome.links.length)+(base?delta(record.genome.links.length,base.links.length):''))+
      '<p class="heading-note">'+(record.parent?'Inherited mutations':'Random founder genome')+'</p>'+
      (Object.entries(changes).map(([name,value])=>reading(name,value)).join('')||(record.parent?'<p class="heading-note">No recorded changes</p>':''))+
      '<p class="heading-note">Body genes</p>'+
      Object.keys(BODY).map((name,i)=>{
        const multiplier=name==='mutation'?100:1, digits=name==='mutation'?1:name==='plasticity'?4:2;
        const value=fixed(g[name]*multiplier,digits)+(name==='mutation'?'%':'');
        return reading(units[i],value+(base?delta(g[name]*multiplier,base.body[name]*multiplier,digits):''));
      }).join('');
    $('compare-genome')?.addEventListener('change',e=>send('compare',{id:safeId(e.target.value)}));
  }
  if(inspectTab==='ancestry') {
    const row=(id,label)=>'<button class="lineage-row" data-id="'+safeId(id)+'">#'+safeId(id)+' <span>'+escape(label)+'</span></button>';
    detail.innerHTML='<p class="heading-note">Ancestral line</p>'+
      ancestry.map((a,i)=>row(a.id,'Gen '+a.generation+(i===0?' · selected':''))).join('')+
      '<p class="heading-note">Direct offspring · '+record.children.length+'</p>'+
      record.children.map(id=>row(id,'Inspect offspring')).join('');
  }
}
function updateChart() {
  $('chart-key').innerHTML=SERIES[metric].map(([,label,col])=>'<span><i style="background:'+col+'"></i>'+label+'</span>').join('');
  chart($('chart'),lastChart,metric);
}
function handleWorld(data) {
  config=data.config;selected=0;lastChart=[];lastClusters='';historical=false;statistic=null;
  worldMap.selected=0;
  $('seed-label').textContent=config.seed;
  $('world-label').textContent=number(config.size)+' × '+number(config.size)+' units'+(config.terrain==='archipelago'?' · Archipelago':'');
  $('live').disabled=true;$('replay-label').textContent='Live timeline';
  worldMap.configure(config.size,data.terrain,config.terrain==='archipelago');
  showInspection(null);
}
worker.addEventListener('message',({data})=>{
  if(data.type==='world')handleWorld(data);
  if(data.type==='frame'){worldMap.frame=data.frame;worldMap.dirty=true;}
  if(data.type==='stats')showStats(data.stats);
  if(data.type==='error')toast(data.message);
  if(data.type==='save')saveWorld(data.target,data.world).catch(error=>toast(error.message));
});
worker.addEventListener('error',event=>toast('Simulation worker stopped: '+event.message));
function animate() { if(speed!=='max'||historical)worldMap.redraw();requestAnimationFrame(animate); }
requestAnimationFrame(animate);
new ResizeObserver(updateChart).observe($('chart'));

$('play').onclick=()=>{if(historical)returnLive();pause(!paused);};
$('step').onclick=()=>send('step');
$('zoom-in').onclick=()=>worldMap.zoomAt(1.38);
$('zoom-out').onclick=()=>worldMap.zoomAt(1/1.38);
$('fit').onclick=()=>{worldMap.reset();worldMap.fit='contain';};
$('observe').onclick=()=>setSpeed(1);
$('clear').onclick=()=>select(0);
$('track').onclick=()=>{
  worldMap.follow=!worldMap.follow;worldMap.dirty=true;
  if(worldMap.follow)worldMap.zoom=Math.max(worldMap.zoom,2.4);
  mapPosition();
};
$('pick').onclick=()=>{
  const data=worldMap.frame?.creatures;
  if(!data?.length){toast('No living organisms in this view.');return;}
  const {x,y}=worldMap;
  let best=Infinity,id=0;
  for(let i=0;i<data.length;i+=10){
    const d=(data[i]-x)**2+(data[i+1]-y)**2;
    if(d<best){best=d;id=data[i+7];}
  }
  select(id);
};
for(const button of all('[data-speed]'))button.onclick=()=>setSpeed(button.dataset.speed==='max'?'max':Number(button.dataset.speed));
for(const button of all('[data-layer]'))button.onclick=()=>setLayer(button.dataset.layer);
for(const button of all('[data-chart]'))button.onclick=()=>{metric=button.dataset.chart;buttons('chart',metric);updateChart();};
for(const button of all('[data-inspect]'))button.onclick=()=>{
  inspectTab=button.dataset.inspect;buttons('inspect',inspectTab);
  if(statistic?.inspection?.record.id===selected)showInspection(statistic.inspection,true);
};
for(const id of ['cluster-list','specimen-detail'])$(id).onclick=e=>{
  const button=e.target.closest('button[data-id]');
  if(button)select(button.dataset.id);
};
$('chart').onpointermove=e=>{
  if(!lastChart.length)return;
  const w=$('chart').clientWidth;
  const ratio=clamp((e.offsetX-43)/Math.max(1,w-55));
  const row=lastChart[Math.round(ratio*(lastChart.length-1))];
  const tip=$('chart-tip');
  tip.textContent='Tick '+number(row.tick)+' · '+SERIES[metric].map(([key,label])=>label+' '+compact(row[key])).join(' · ');
  tip.hidden=false;
  tip.style.left=clamp(e.offsetX+12,3,Math.max(3,w-tip.offsetWidth))+'px';
};
$('chart').onpointerleave=()=>$('chart-tip').hidden=true;
$('replay').oninput=e=>{
  const index=Number(e.target.value);
  const records=statistic?.recordings??[];
  if(index>=records.length){returnLive();return;}
  pause(true);historical=true;worldMap.follow=false;worldMap.inspection=null;
  $('live').disabled=false;$('replay-label').textContent='Recorded tick '+number(records[index]);
  if(statistic.inspection)showInspection(statistic.inspection,true);
  setSpeed(speed,false);send('replay',{index});updatePlayback();
};
$('live').onclick=()=>returnLive();
document.addEventListener('keydown',e=>{
  if(e.code!=='Space'||e.repeat||e.target.closest('input,button,select,dialog')||document.querySelector('dialog[open]'))return;
  e.preventDefault();$('play').click();
});

const form=$('config-form');
function formConfig(){
  const result=Object.fromEntries(new FormData(form));
  return {seed:result.seed,terrain:result.terrain,size:Number(result.size),population:Number(result.population),hidden:Number(result.hidden),
    mutation:Number(result.mutation)/100,food:Number(result.food)/100,speed:result.speed==='max'?'max':Number(result.speed)};
}
function formSummary(){
  const c=formConfig();
  $('config-neurons').textContent=number(c.population*c.hidden)+' initial hidden neurons';
  $('config-density').textContent=fixed(c.population*10000/c.size**2,2)+' organisms per 10,000 units²';
}
$('new').onclick=()=>{
  const values={terrain:'classic',...config,mutation:fixed(config.mutation*100,1),food:fixed(config.food*100),speed};
  for(const [name,value] of Object.entries(values))form.elements.namedItem(name).value=value;
  formSummary();$('new-dialog').showModal();
};
$('random-seed').onclick=()=>{form.elements.seed.value='EXP-'+crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase();};
form.elements.terrain.addEventListener('change',()=>{
  const preset=form.elements.terrain.value==='archipelago'?ARCHIPELAGO:DEFAULT;
  form.elements.size.value=preset.size;
  form.elements.food.value=fixed(preset.food*100);
  formSummary();
});
form.oninput=formSummary;
form.onsubmit=e=>{
  e.preventDefault();
  const next=formConfig();
  paused=false;historical=false;setSpeed(next.speed,false);
  send('reset',{config:next,speed:next.speed});$('new-dialog').close();
};
$('copy-config').onclick=async()=>{
  if(!form.reportValidity())return;
  try {await navigator.clipboard.writeText(JSON.stringify(formConfig(),null,2));toast('Experiment configuration copied.');}
  catch {toast('Clipboard access is unavailable in this browser.');}
};
$('saves').onclick=()=>$('files-dialog').showModal();
for(const button of all('.close-dialog'))button.onclick=()=>button.closest('dialog').close();
$('save-local').onclick=()=>send('save',{target:'local'});
$('download').onclick=()=>send('save',{target:'file'});
$('upload').onclick=()=>$('file').click();

function database() {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('genesis-observatory',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('worlds');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
async function checkpoint(mode,world) {
  const db=await database();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('worlds',mode);
      const store=tx.objectStore('worlds');
      const req=world?store.put(world,'checkpoint'):store.get('checkpoint');
      tx.oncomplete=()=>resolve(req.result);
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}
async function saveWorld(target,data) {
  if(target==='local') {
    await checkpoint('readwrite',data);toast('Checkpoint saved.');return;
  }
  const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;
  link.download='genesis-'+String(data.config.seed).replace(/[^a-zA-Z0-9_-]+/g,'-')+'-tick-'+data.tick+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  toast('World exported.');
}
function loadWorld(world) {
  if(world?.format!=='genesis-world'||world.version!==1)throw new Error('Choose a valid GENESIS world file (format 1).');
  loadPending=true; send('load',{world});
}
let loadPending=false;
worker.addEventListener('message',({data})=>{
  if(!loadPending)return;
  if(data.type==='error')loadPending=false;
  if(data.type!=='world')return;
  loadPending=false;paused=true;setSpeed(1);updatePlayback();
  $('files-dialog').close();toast('World loaded and paused.');
});
$('load-local').onclick=async()=>{
  try {
    const world=await checkpoint('readonly');
    if(!world){toast('There is no saved checkpoint yet.');return;}
    loadWorld(world);
  } catch(error){toast(error.message);}
};
$('file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file)return;
  try {loadWorld(JSON.parse(await file.text()));}
  catch(error){toast(error instanceof SyntaxError?'The selected file is not valid JSON.':error.message);}
};
setLayer('habitat');buttons('speed',1);buttons('inspect','body');buttons('chart',metric);updatePlayback();
