import {World,HZ,DEFAULT} from './world.js';

let world=new World(DEFAULT);
let running=true, speed=1, selected=0, layer='habitat', replay=-1;
let last=performance.now(), lastFrame=0, lastStats=0, balance=0;
let rateAt=last, rateTick=0, rate=0;
let lastGood=world;

function sendFrame() {
  const historical=world.recordings[replay];
  const frame=historical ? {...historical,
    creatures:Float32Array.from(historical.creatures),plants:Float32Array.from(historical.plants),objects:Float32Array.from(historical.objects),
  } : world.frame();
  postMessage({type:'frame',frame},[frame.creatures.buffer,frame.plants.buffer,frame.objects.buffer]);
}
function sendStats() {
  postMessage({type:'stats',stats:{
    tick:world.tick,population:world.creatures.length,generation:world.epoch,rate,
    history:world.history,totals:world.totals,groups:world.analysis.groups.slice(0,20),
    groupCount:world.analysis.groups.length,events:world.events.slice(-10),
    recordings:world.recordings.map(f=>f.tick), inspection:selected?world.inspect(selected):null,
  }});
}
function announce() {
  lastGood=world;
  replay=-1; balance=0; last=performance.now(); rateAt=last; rateTick=world.tick;rate=0;
  postMessage({type:'world',config:world.config,terrain:world.terrain.map(t=>[t.height,t.wet,t.fert])});
  sendFrame(); sendStats();
}

self.onmessage=({data})=>{
  try {
    switch(data.type) {
      case 'reset': world=new World(data.config); running=true; speed=data.speed; selected=0; announce(); break;
      case 'load': world=World.restore(data.world); world.frame(); running=false; selected=0; announce(); break;
      case 'save': postMessage({type:'save',target:data.target,world:world.save()}); break;
      case 'pause': running=!data.paused; balance=0; break;
      case 'speed': speed=data.speed; balance=0; if(speed!=='max') sendFrame(); break;
      case 'layer': layer=data.layer; if(layer!=='headless') sendFrame(); break;
      case 'inspect': selected=data.id; sendStats(); break;
      case 'step': if(!running&&replay<0) {world.step(); sendFrame(); sendStats();} break;
      case 'replay': replay=Number(data.index); if(replay>=0) running=false; sendFrame(); break;
    }
  } catch(error) {
    world=lastGood;
    postMessage({type:'error',message:error.message});
  }
};

announce();
setInterval(()=>{
  const now=performance.now();
  if (running&&replay<0) {
    const target=speed==='max'?Infinity:HZ*speed;
    balance=Math.min(target,balance+(now-last)*target/1000);
    const deadline=now+11;
    while(balance>=1 && performance.now()<deadline) {world.step(); balance--;}
  }
  last=now;
  if(now-rateAt>=1000) {rate=(world.tick-rateTick)*1000/(now-rateAt);rateTick=world.tick;rateAt=now;}
  if(running&&replay<0&&speed!=='max'&&layer!=='headless'&&now-lastFrame>=40) {sendFrame();lastFrame=now;}
  if(now-lastStats>=550){sendStats();lastStats=now;}
},12);
