import {RAYS, INPUTS, OUTPUTS, BODY, clamp, founder, inherit, think} from './brain.js';

export const DEFAULT = {seed:'GENESIS-01', size:2048, population:500, hidden:8, mutation:.05, food:.45, terrain:'classic'};
export const ARCHIPELAGO = {...DEFAULT,seed:'GENESIS-ISLANDS',size:4096,food:.35,terrain:'archipelago'};
const ISLANDS = [[.25,.25,.225,.213],[.74,.26,.220,.213],[.25,.74,.217,.227],[.74,.75,.223,.207]];
const BANKS = [[0,1],[0,2],[1,3],[2,3]];
const PLANT_DENSITY = .82;
const PLANT_REGEN = .78;
const ROOT_PATCH_SIZE = 48;
const PLANT_MAINTENANCE = .0006;
const PLANT_RESPIRATION = .00017;
export const HZ = 20;
export const DAY = 600;
const TAU = Math.PI*2;
const CELL = 64;
const GRID = 96;
const VISION = 145;
const COLORS = [[.38,.71,.37],[.74,.69,.32],[.55,.47,.35],[.89,.38,.35],[.67,.82,.39]];
const dist2 = (a,b) => (a.x-b.x)**2+(a.y-b.y)**2;
const lerp = (a,b,t) => a+(b-a)*t;
const positive = (activity,i) => Math.max(0,activity[INPUTS+i]);

export function configuration(input={}) {
  const defaults=input.terrain==='archipelago'?ARCHIPELAGO:DEFAULT;
  const number = (name,a,b) => {
    const x = Number(input[name] ?? defaults[name]);
    return clamp(Number.isFinite(x) ? x : defaults[name],a,b);
  };
  return {
    seed:String(input.seed || defaults.seed).slice(0,80),
    size:[1024,2048,4096].includes(Number(input.size)) ? Number(input.size) : defaults.size,
    population:Math.round(number('population',0,2000)), hidden:Math.round(number('hidden',0,24)),
    mutation:number('mutation',.005,.25), food:number('food',0,1), terrain:defaults.terrain,
  };
}
class SpatialGrid {
  constructor(size) { this.width = Math.ceil(size/CELL); this.cells = Array.from({length:this.width**2},()=>[]); }
  clear() { for (const cell of this.cells) cell.length=0; }
  add(item) {
    const col = clamp(Math.floor(item.x/CELL),0,this.width-1);
    const row = clamp(Math.floor(item.y/CELL),0,this.width-1);
    this.cells[row*this.width+col].push(item);
  }
  nearby(x,y,range,targets) {
    targets.length=0;
    const minX=Math.max(0,Math.floor((x-range)/CELL)), maxX=Math.min(this.width-1,Math.floor((x+range)/CELL));
    const minY=Math.max(0,Math.floor((y-range)/CELL)), maxY=Math.min(this.width-1,Math.floor((y+range)/CELL));
    for (let row=minY;row<=maxY;row++) for (let col=minX;col<=maxX;col++) {
      for (const e of this.cells[row*this.width+col]) targets.push(e);
    }
    return targets;
  }
}

function brainState(genome) {
  return {activity:new Float32Array(INPUTS+genome.nodes.length), memory:new Float32Array(genome.links.length), sums:new Float32Array(genome.nodes.length)};
}

export class World {
  constructor(config) {
    this.config = configuration(config);
    this.size = this.config.size;
    this.tick = 0; this.epoch = 0; this.nextId = 1;
    this.state = 2166136261;
    for (const char of this.config.seed) this.state = Math.imul(this.state ^ char.codePointAt(0),16777619) >>> 0;
    this.state ||= 1;
    this.random = () => {
      let x = this.state;
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      this.state = x >>> 0;
      return this.state / 4294967296;
    };
    this.creatures=[]; this.plants=[]; this.stones=[]; this.matter=[]; this.bonds=[];
    this.archive={}; this.history=[]; this.events=[]; this.recordings=[]; this.spawns=[];
    this.totals={births:0,deaths:0,bites:0,plant:0,organics:0,grips:0,bonds:0,seeds:0};
    this.senseGrid=new SpatialGrid(this.size); this.contactGrid=new SpatialGrid(this.size);
    this.candidates=[]; this.contacts=[];
    this.rayX=new Float64Array(RAYS); this.rayY=new Float64Array(RAYS);
    this.terrain=this.makeTerrain();
    this.rootPatchWidth=Math.ceil(this.size/ROOT_PATCH_SIZE);
    this.rootCounts=new Uint32Array(this.rootPatchWidth**2);
    const scale=this.size/2048;
    const islands=this.config.terrain==='archipelago';
    for (let i=0;i<Math.round(2650*scale**2*(islands?PLANT_DENSITY:1));i++) {
      const x=this.random()*this.size, y=this.random()*this.size;
      const t=this.cell(x,y);
      const kind=t.fert>.56 ? 0 : 1;
      if (t.wet<.65 && (!islands || t.island) && this.random()< .33+t.fert*.67) {
        const cap=(kind===0 ? 21:29)*(.65+t.fert);
        this.plants.push({kind,x,y,r:5+this.random()*7,e:cap*this.config.food*(.2+this.random()*1.35),cap,c:COLORS[kind]});
      }
    }
    for (let i=0;i<Math.round(148*scale**2);i++) {
      const x=this.random()*this.size, y=this.random()*this.size;
      if(islands ? this.cell(x,y).island : this.cell(x,y).wet<.72) this.stones.push(this.object(2,x,y,5+this.random()*9,0));
    }
    for (let i=0;i<this.config.population;i++) {
      const [x,y]=islands?this.islandSpawn(i%ISLANDS.length):
        [this.random()*(this.size-30)+15,this.random()*(this.size-30)+15];
      const genome=founder(this.random,this.config);
      this.spawn(x,y,genome,null,[],genome.body.storage*(.48+this.random()*.42));
    }
    this.sample();
  }

  islandSpawn(index) {
    const [cx,cy,rx,ry]=ISLANDS[index];
    const radius=.83*Math.sqrt(this.random());
    const angle=this.random()*TAU;
    return [(cx+radius*rx*Math.cos(angle))*this.size,(cy+radius*ry*Math.sin(angle))*this.size];
  }

  islandTile(x,y,noise) {
    const coast=(noise(x,y,1)-.5)*.24+(noise(x,y,2)-.5)*.12;
    let score=-Infinity, island=0;
    for(let i=0;i<ISLANDS.length;i++){
      const [cx,cy,rx,ry]=ISLANDS[i];
      const distance=Math.hypot((x-cx)/rx,(y-cy)/ry);
      if(1-distance>score) {score=1-distance;island=i+1;}
    }
    const land=score+coast;
    let bank=0;
    for(const [a,b] of BANKS){
      const [ax,ay]=ISLANDS[a], [bx,by]=ISLANDS[b];
      const dx=bx-ax,dy=by-ay;
      const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy));
      const distance=Math.hypot(x-ax-t*dx,y-ay-t*dy);
      bank=Math.max(bank,clamp(1-distance/.072));
    }
    const height=clamp(.24+land*.53+noise(x,y,2)*.12);
    const wet=land>=0 ? clamp(.34-land*2.4,0,.34) :
      clamp(.52-land*4.8-bank*.29,.49,1);
    // Different patches favour different plant types and regeneration rates.
    const fert=land>=0 ? clamp(.26+noise(x,y,1)*.43+noise(x,y,3)*.22
      +(island===1?.06:island===4?-.07:0)+land*.10) : 0;
    return {height,wet,fert,nutrient:fert*.65,island:land>=0?island:0};
  }

  makeTerrain() {
    const octaves=[5,11,23,47].map(n=>({n,values:Array.from({length:n*n},this.random)}));
    const noise=(x,y,k) => {
      const {n,values}=octaves[k];
      const u=x*(n-1), v=y*(n-1), i=Math.min(n-2,Math.floor(u)), j=Math.min(n-2,Math.floor(v));
      const a=u-i,b=v-j, s=a*a*(3-2*a),t=b*b*(3-2*b);
      return lerp(lerp(values[j*n+i],values[j*n+i+1],s),lerp(values[(j+1)*n+i],values[(j+1)*n+i+1],s),t);
    };
    const cells=[];
    for (let j=0;j<GRID;j++) for(let i=0;i<GRID;i++) {
      const x=i/(GRID-1),y=j/(GRID-1);
      if(this.config.terrain==='archipelago'){cells.push(this.islandTile(x,y,noise));continue;}
      const ridge=.50 + .14*Math.sin(y*7+1.6) + .075*Math.sin(y*16);
      const height=.50*noise(x,y,0)+.29*noise(x,y,1)+.14*noise(x,y,2)+.07*noise(x,y,3);
      const wet=clamp(1-Math.abs(x-ridge)/(.026+noise(x,y,1)*.025))*.83+clamp((.36-height)*3)*.65;
      const fert=clamp(.19+noise(x,y,1)*.42+noise(x,y,2)*.24+wet*.28);
      cells.push({height,wet:clamp(wet),fert,nutrient:fert*.65});
    }
    return cells;
  }

  cell(x,y) {
    return this.terrain[clamp(Math.floor(y/this.size*GRID),0,GRID-1)*GRID+clamp(Math.floor(x/this.size*GRID),0,GRID-1)];
  }

  sun() {
    const day = this.tick/DAY;
    return [.68+.32*Math.sin((day%1)*TAU+.9), .72+.28*Math.sin(day*TAU/18)];
  }

  object(kind,x,y,r,e) {
    return {id:this.nextId++,kind,x,y,r,e,c:COLORS[kind],vx:0,vy:0,carrier:0};
  }

  spawn(x,y,genome,parent,mutations,energy,biomass) {
    const {size,red,green,blue}=genome.body;
    const id=this.nextId++;
    const generation=parent ? parent.generation+1:0;
    const creature={
      id,kind:5,x,y,r:size,vx:0,vy:0,angle:this.random()*TAU,
      e:energy,hp:1,pain:0,touch:0,mass:biomass ?? size*2.7,
      held:0,c:[red,green,blue],signals:[0,0,0],emitted:[0,0,0],received:[0,0,0],
      generation,genome,trail:[],telemetry:[],diet:[0,0],spent:0,interactions:0,
      ...brainState(genome),
    };
    creature.r=Math.min(size,Math.sqrt(creature.mass)*1.65);
    this.archive[id]={id,parent:parent?.id ?? 0, children:[],generation,born:this.tick,died:null,genome,mutations};
    if (parent) {
      this.archive[parent.id].children.push(id);
      this.totals.births++; this.epoch=Math.max(this.epoch,generation);
    }
    this.creatures.push(creature);
    return creature;
  }

  climate(x,y,tile,insulation) {
    const [light,season]=this.sun();
    return clamp(.21+(1-y/this.size)*.47+season*.21+light*.21-tile.height*.2-tile.wet*.2+insulation*.13);
  }

  sense(a) {
    const g=a.genome.body, v=a.activity;
    const tile=this.cell(a.x,a.y);
    v.fill(0,0,INPUTS);
    for (let i=0;i<RAYS;i++) {
      const heading = a.angle + ((i+.5)/RAYS-.5)*g.fov;
      this.rayX[i]=Math.cos(heading); this.rayY[i]=Math.sin(heading);
    }
    const smell=[0,0,0], grad=[0,0,0], side=[0,0,0], hearing=[0,0,0];
    const cosine=Math.cos(a.angle), sine=Math.sin(a.angle);
    let stones=0;
    for (const b of this.senseGrid.nearby(a.x,a.y,Math.max(g.sight,VISION),this.candidates)) {
      if (a===b || b.dead || (b.kind<2&&b.e<.9)) continue;
      const dx=b.x-a.x,dy=b.y-a.y,d2=dx*dx+dy*dy;
      if (d2>VISION**2 || d2<.000001) continue;
      const d=Math.sqrt(d2);
      const falloff=1/(1+d2*.0018);
      const forward=(dx*cosine+dy*sine)/d, lateral=(-dx*sine+dy*cosine)/d;
      if (b.kind<2 || b.kind===3 || b.kind===4) {
        const index=b.kind<2 || b.kind===4 ? 0:1;
        const value=Math.min(1,b.e/12)*falloff;
        smell[index]+=value; grad[index]+=value*forward; side[index]+=value*lateral;
      }
      if (b.kind===2 && d<40) stones+=falloff;
      if (b.kind===5) {
        for(let i=0;i<3;i++) hearing[i]+=b.signals[i]*falloff;
        const value=(b.signals[0]+b.signals[1]+b.signals[2])*falloff;
        smell[2]+=value; grad[2]+=value*forward; side[2]+=value*lateral;
      }
      if (d-b.r>g.sight) continue;
      const radius = b.kind<2 ? b.r*clamp(b.e/b.cap,.18,1):b.r;
      const circle=d2-radius*radius;
      for(let i=0;i<RAYS;i++) {
        const dot=this.rayX[i]*dx+this.rayY[i]*dy;
        const discriminant=dot*dot-circle;
        if(dot<=0 || discriminant<0) continue;
        const strength=1-Math.max(0,dot-Math.sqrt(discriminant))/g.sight;
        const at=i*4;
        if(strength<=v[at]) continue;
        v[at]=strength; v[at+1]=b.c[0]; v[at+2]=b.c[1]; v[at+3]=b.c[2];
      }
    }
    for(let i=0;i<3;i++) {
      v[48+i]=1-Math.exp(-smell[i]);
      v[51+i]=Math.tanh(grad[i]); v[54+i]=Math.tanh(side[i]);
      a.received[i]=v[57+i]=1-Math.exp(-hearing[i]);
    }
    const record=this.archive[a.id];
    v[60]=a.touch; v[61]=1-a.e/g.storage; v[62]=a.pain;
    v[63]=Math.tanh(a.vx*cosine+a.vy*sine);
    v[64]=Math.tanh(-a.vx*sine+a.vy*cosine); v[65]=a.turn ?? 0;
    v[66]=clamp((this.tick-record.born)/6000); v[67]=a.hp;
    v[68]=a.held ? clamp((this.objects.get(a.held)?.r ?? 0)/16):0;
    v[69]=tile.wet; v[70]=this.climate(a.x,a.y,tile,clamp(stones/2));
    v[71]=Math.abs(v[INPUTS]);
  }

  move(a) {
    const v=a.activity, b=a.genome.body;
    const thrust=v[INPUTS], turn=v[INPUTS+1]*.19;
    const wet=this.cell(a.x,a.y).wet;
    a.turn=v[INPUTS+1]; a.angle=(a.angle+turn+TAU)%TAU;
    const impulse=thrust*b.muscle*.58*(1-b.armor*.38)*(1-wet*.65)*(a.held?.65:1);
    a.vx=(a.vx+Math.cos(a.angle)*impulse)*(.81-wet*.28);
    a.vy=(a.vy+Math.sin(a.angle)*impulse)*(.81-wet*.28);
    a.x=clamp(a.x+a.vx,a.r,this.size-a.r); a.y=clamp(a.y+a.vy,a.r,this.size-a.r);
    for(let i=0;i<3;i++) {
      a.emitted[i]=positive(v,6+i);
      a.c[i]=clamp([b.red,b.green,b.blue][i]+v[INPUTS+9+i]*.28,.12,1);
    }
    const age=this.tick-this.archive[a.id].born;
    const temp=v[70], stress=Math.max(0,Math.abs(temp-.58)-.18);
    const cost=.007+a.mass*.00087+b.sight*.000036+a.genome.links.length*.000095+
      Math.abs(thrust)*(.031/b.muscle)+Math.abs(turn)*.028+
      (positive(v,2)+positive(v,3))*.014+a.emitted.reduce((s,n)=>s+n,0)*.010+
      (a.held?.019:0)+stress*.13+Math.max(0,age-4800)*.000016;
    a.e-=cost; a.spent+=cost;
    a.touch=0; a.pain*=.83;
    if (a.e>10 && a.hp<1) { a.hp=Math.min(1,a.hp+.0012); a.e-=.009; }
  }

  interact(a) {
    const v=a.activity, g=a.genome.body;
    const mouth=positive(v,2), force=positive(v,3), grip=v[INPUTS+4], bond=v[INPUTS+5];
    const dx=Math.cos(a.angle),dy=Math.sin(a.angle);
    const reach = {x:a.x+dx*a.r,y:a.y+dy*a.r};
    let grabbed=null, food=null, pressure=null, animal=null;
    let grabNear=Infinity, foodNear=Infinity, pressureNear=Infinity, animalNear=Infinity;
    const local=this.contactGrid.nearby(a.x,a.y,a.r+35,this.contacts);
    for (const b of local) {
      if (b===a || b.dead || b.carrier===a.id) continue;
      const distance2=dist2(a,b);
      const radii=a.r+b.r;
      if (distance2<radii*radii && (b.kind===5 || b.kind===2)) {
        const d=Math.sqrt(distance2);
        const nx=d>.001 ? (a.x-b.x)/d:dx,ny=d>.001 ? (a.y-b.y)/d:dy;
        const penetration=radii-d;
        const share=b.kind===2 ? .72:.51;
        a.x+=nx*penetration*share; a.y+=ny*penetration*share;
        b.x-=nx*penetration*(1-share); b.y-=ny*penetration*(1-share);
        a.touch=clamp(a.touch+penetration*.15);
      }
      const d=dist2(reach,b);
      if (d>(b.r+5.5)**2) continue;
      if (b.kind>=2 && b.kind<=4 && !b.carrier && d<grabNear) {grabNear=d; grabbed=b;}
      if (b.kind!==2 && b.kind!==5 && b.e>0 && d<foodNear) {foodNear=d; food=b;}
      if (b.kind>=2 && d<pressureNear) {pressureNear=d; pressure=b;}
      if (b.kind===5 && d<animalNear) {animalNear=d; animal=b;}
    }

    let held=this.objects.get(a.held);
    if (held && (grip<-.10 || held.dead)) { held.carrier=0; a.held=0; held=null; }
    if (!held && grip>.38 && grabbed && grabbed.r<g.grip*12+a.r*.5) {
      a.held=grabbed.id; grabbed.carrier=a.id; held=grabbed;
      this.totals.grips++; a.interactions++;
    }
    if (held) {
      const reach=a.r+held.r*.78;
      held.vx+=(a.x+dx*reach-held.x)*.22*g.grip;
      held.vy+=(a.y+dy*reach-held.y)*.22*g.grip;
      if(held.kind!==2 && held.e>0) food=held;
    }
    if (food && mouth>.06) {
      const plant=food.kind<2 || food.kind===4;
      const eaten=Math.min(food.e,mouth*1.4,Math.max(0,g.storage-a.e)*1.5);
      const efficiency=plant ? .25+.73*g.digestion : .24+.74*(1-g.digestion);
      food.e-=eaten;
      a.e=Math.min(g.storage,a.e+eaten*efficiency);
      a.mass=Math.min(g.size*3.4,a.mass+eaten*.26);
      a.diet[plant?0:1]+=eaten;
      this.totals[plant?'plant':'organics']+=eaten;
    }
    let impactSource=held ?? a;
    if(held && force>.24) {
      const target=local.find(b=>b!==a&&b!==held&&!b.dead&&b.kind>=2&&dist2(held,b)<(held.r+b.r+3)**2);
      if(target) pressure=target;
    }
    if (pressure && force>.24) {
      const reachFactor=impactSource===a?1:1+impactSource.r*.035;
      if (pressure.kind===5) {
        const damage=force*.040*g.muscle*reachFactor*(1-pressure.genome.body.armor);
        pressure.hp-=damage; pressure.pain=clamp(pressure.pain+damage*5);
      }
      pressure.vx+=dx*force*.72*reachFactor; pressure.vy+=dy*force*.72*reachFactor;
    }
    if (animal && mouth>.35 && force>.12) {
      const damage=mouth*.021*(1-animal.genome.body.armor);
      animal.hp-=damage; animal.pain=clamp(animal.pain+damage*7);
      this.totals.bites++;
    }
    if (held && grabbed && held!==grabbed && bond>.40 && dist2(held,grabbed)<(held.r+grabbed.r+7)**2) {
      if (!this.bonds.some(b=>(b.a===held.id&&b.b===grabbed.id)||(b.b===held.id&&b.a===grabbed.id))) {
        this.bonds.push({a:held.id,b:grabbed.id,length:Math.max(held.r+grabbed.r,Math.sqrt(dist2(held,grabbed))),strength:.38+bond*.27});
        this.totals.bonds++; a.interactions++; a.e-=.35;
        this.log('Bond',a.id);
      }
    }
    if (bond<-.45 && (held || grabbed)) {
      const obj=held ?? grabbed;
      this.bonds=this.bonds.filter(b=>b.a!==obj.id&&b.b!==obj.id);
    }

    const record=this.archive[a.id], juvenileMass=g.size*1.5;
    if (v[INPUTS+12]>.04 && this.tick-record.born>=g.maturity &&
        this.tick-(a.lastBirth ?? -1000)>g.maturity*.62 &&
        a.e>g.investment+g.storage*.31 && a.mass>=juvenileMass+g.size*.88) {
      const child=inherit(a.genome,this.random);
      a.e-=g.investment; a.mass-=juvenileMass; a.lastBirth=this.tick;
      this.spawns.push([clamp(a.x-dx*a.r*2.6,15,this.size-15),clamp(a.y-dy*a.r*2.6,15,this.size-15),
        child.genome,a,child.mutations,g.investment,juvenileMass]);
    }
    a.r=clamp(Math.sqrt(a.mass)*1.65,2.5,g.size);
  }

  log(type,id) {
    this.events.push({tick:this.tick,type,id});
    if(this.events.length>80) this.events.shift();
  }

  rootPatch(x,y) {
    return Math.min(this.rootPatchWidth-1,Math.floor(y/ROOT_PATCH_SIZE))*this.rootPatchWidth+
      Math.min(this.rootPatchWidth-1,Math.floor(x/ROOT_PATCH_SIZE));
  }

  dynamics() {
    for(let pass=0;pass<2;pass++) {
      this.bonds=this.bonds.filter(link=>{
        const a=this.objects.get(link.a),b=this.objects.get(link.b);
        if (!a || !b || a.dead || b.dead) return false;
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
        if (d>link.length*2.4 || d===0) return d===0;
        const force=(d-link.length)/d*link.strength;
        a.vx+=dx*force; a.vy+=dy*force; b.vx-=dx*force; b.vy-=dy*force;
        return true;
      });
    }
    for(const o of this.objects.values()) {
      if(o.kind!==2 && o.e<=.02) {o.dead=true;continue;}
      o.x=clamp(o.x+o.vx,o.r,this.size-o.r); o.y=clamp(o.y+o.vy,o.r,this.size-o.r);
      o.vx*=.68; o.vy*=.68;
      if(o.kind===3) {
        const tile=this.cell(o.x,o.y);
        const decay=Math.min(o.e,.024+o.e*.0008);
        o.e-=decay; tile.nutrient=Math.min(1,tile.nutrient+decay*.007);
      }
      if(o.kind===4 && !o.carrier && o.e>2 && this.tick>=o.germinate) {
        const tile=this.cell(o.x,o.y);
        const islands=this.config.terrain==='archipelago';
        const rootPatch=this.rootPatch(o.x,o.y);
        const rootSpace=tile.fert>.67?2:1;
        if(tile.wet<.6 && (!islands || (tile.island && this.rootCounts[rootPatch]<rootSpace)) &&
           tile.nutrient>.25 && !this.senseGrid.nearby(o.x,o.y,15,this.candidates).some(p=>p.kind<2&&dist2(p,o)<120)) {
          const kind=o.variant;
          const seedling={kind,x:o.x,y:o.y,r:7,e:o.e,c:COLORS[kind],cap:22+tile.fert*14};
          this.plants.push(seedling);
          if(islands){this.rootCounts[rootPatch]++;this.senseGrid.add(seedling);}
          o.dead=true; tile.nutrient-=.08;
        } else if(this.tick-o.germinate>1300) o.kind=3;
      }
    }
    this.matter=this.matter.filter(o=>!o.dead);
  }

  step() {
    this.tick++;
    const [light,season]=this.sun();
    const islands=this.config.terrain==='archipelago';
    const regeneration=islands?PLANT_REGEN:1;
    if(islands){
      this.rootCounts.fill(0);
      for(const p of this.plants)this.rootCounts[this.rootPatch(p.x,p.y)]++;
    }
    this.objects=new Map([...this.stones,...this.matter].map(o=>[o.id,o]));
    this.senseGrid.clear(); this.contactGrid.clear();
    const seedThreshold=islands?.70:.86;
    const seedProbability=islands?.0012:.0019;
    let survivingPlants=0;
    for(const p of this.plants) {
      const tile=this.cell(p.x,p.y);
      const neighbours=islands?this.rootCounts[this.rootPatch(p.x,p.y)]-1:0;
      const crowding=1+neighbours*.16;
      const growth=regeneration*(p.kind===0?.066:.050)*light*(p.kind===0?season:1.13-season*.35)*
        (.36+tile.nutrient)*tile.fert*Math.max(0,1-p.e/p.cap)/crowding;
      const maintenance=islands?(PLANT_MAINTENANCE+p.e*PLANT_RESPIRATION*clamp((p.e/p.cap-.30)/.45)):0;
      p.e=Math.max(0,p.e+growth-maintenance);
      tile.nutrient=clamp(tile.nutrient+(tile.fert*.62-tile.nutrient)*.00034-growth*.001);
      if(islands && p.e<=.02 && growth<maintenance)continue;
      this.plants[survivingPlants++]=p;
      if(p.e>p.cap*seedThreshold && this.tick%25===0 && this.random()<seedProbability) {
        const angle=this.random()*TAU, reach=14+this.random()*30;
        const seed=this.object(4,clamp(p.x+Math.cos(angle)*reach,3,this.size-3),clamp(p.y+Math.sin(angle)*reach,3,this.size-3),3.7,3.8);
        seed.germinate=this.tick+300+this.random()*650; seed.variant=p.kind;
        p.e-=seed.e;
        this.matter.push(seed); this.totals.seeds++;
      }
      this.senseGrid.add(p); this.contactGrid.add(p);
    }
    this.plants.length=survivingPlants;
    for(const o of this.objects.values()) { this.senseGrid.add(o); this.contactGrid.add(o); }
    for(const a of this.creatures) this.senseGrid.add(a);
    for(const a of this.creatures) { this.sense(a); think(a); }
    for(const a of this.creatures) {
      this.move(a); this.contactGrid.add(a); a.signals=[...a.emitted];
    }
    this.spawns.length=0;
    // Rotate encounter order to avoid giving old IDs permanent priority.
    const count=this.creatures.length;
    for(let i=0;i<count;i++) {
      const a=this.creatures[(i+this.tick)%count];
      if(a.hp>0) this.interact(a);
    }
    this.dynamics();
    this.creatures=this.creatures.filter(a=>{
      a.x=clamp(a.x,a.r,this.size-a.r); a.y=clamp(a.y,a.r,this.size-a.r);
      if(this.tick%8===0) {
        a.trail.push([a.x,a.y]);
        if(a.trail.length>80) a.trail.shift();
        a.telemetry ??= [];
        a.telemetry.push([this.tick,...a.emitted,...a.received,a.activity[INPUTS],a.activity[INPUTS+1]]);
        if(a.telemetry.length>80) a.telemetry.shift();
      }
      if(a.hp>0 && a.e>0) return true;
      const record=this.archive[a.id];
      record.died=this.tick; record.cause=a.hp<=0?'Injury':'Energy depleted';
      record.diet=a.diet; record.spent=a.spent; record.interactions=a.interactions; record.telemetry=a.telemetry;
      const held=this.objects.get(a.held);
      if(held) held.carrier=0;
      this.matter.push(this.object(3,a.x,a.y,a.r*.86,a.mass*.82+Math.max(0,a.e)*.83));
      this.totals.deaths++;
      return false;
    });
    for(const args of this.spawns) this.spawn(...args);
    if(this.tick%60===0) this.sample();
    if(this.tick%240===0) this.record();
  }

  clusters() {
    // Phenotypic and architectural distance only informs the observatory.
    const centers=[];
    const features=a=>{
      const b=a.genome.body;
      const body=['size','digestion','armor','sight','fov','grip','storage','maturity'].map(k=>(b[k]-BODY[k][0])/(BODY[k][1]-BODY[k][0]));
      const profile=[0,0,0,0,0];
      for(const [from,to,weight] of a.genome.links) {
        profile[from<48?0:from<60?1:from<INPUTS?2:3]+=Math.abs(weight)/120;
        if(to===INPUTS+12) profile[4]+=weight/12;
      }
      return [...body,...profile,(a.genome.nodes.length-OUTPUTS.length)/24];
    };
    const membership={};
    for(const a of this.creatures){
      const f=features(a);
      let nearest=null,best=.56;
      for(const c of centers){
        let diff=0;
        for(let i=0;i<f.length;i++) diff+=(f[i]-c.mean[i])**2;
        if(diff<best){nearest=c;best=diff;}
      }
      if(!nearest){nearest={id:centers.length+1,mean:f,count:0,example:a.id};centers.push(nearest);}
      nearest.count++;
      for(let i=0;i<f.length;i++) nearest.mean[i]+=(f[i]-nearest.mean[i])/nearest.count;
      membership[a.id]=nearest.id;
    }
    return {groups:centers.sort((a,b)=>b.count-a.count).map(({id,count,example})=>({id,count,example})),membership};
  }

  sample() {
    this.analysis=this.clusters();
    let signals=0, energy=0;
    for(const a of this.creatures) {
      energy+=a.e;
      signals+=a.signals[0]+a.signals[1]+a.signals[2];
    }
    const point={tick:this.tick,pop:this.creatures.length,b:this.totals.births,d:this.totals.deaths,
      generation:this.epoch,groups:this.analysis.groups.length,signals,
      energy,plant:Math.round(this.plants.reduce((s,p)=>s+p.e,0))};
    const last=this.history.at(-1);
    if(last?.tick===point.tick) this.history[this.history.length-1]=point;
    else this.history.push(point);
    if(this.history.length>2400) this.history.shift();
    return point;
  }

  frame() {
    const creatures=new Float32Array(this.creatures.length*10);
    const plants=new Float32Array(this.plants.length*5);
    const objects=new Float32Array((this.stones.length+this.matter.length)*6);
    this.creatures.forEach((a,i)=>creatures.set([a.x,a.y,a.r,a.angle,...a.c,a.id,Math.max(...a.signals),this.analysis.membership[a.id]??0],i*10));
    this.plants.forEach((p,i)=>plants.set([p.x,p.y,p.r,p.e/p.cap,p.kind],i*5));
    [...this.stones,...this.matter].forEach((a,i)=>objects.set([a.x,a.y,a.r,a.kind,a.id,a.e],i*6));
    return {creatures,plants,objects,bonds:this.bonds.map(({a,b})=>[a,b]),tick:this.tick,sun:this.sun()};
  }

  record() {
    const frame=this.frame();
    this.recordings.push({...frame,creatures:[...frame.creatures],plants:[...frame.plants],objects:[...frame.objects]});
    if(this.recordings.length>48) this.recordings.shift();
  }

  inspect(id, compareId=0) {
    const record=this.archive[id];
    if(!record) return null;
    const a=this.creatures.find(a=>a.id===id);
    const ancestry=[];
    let next=record;
    while(next&&ancestry.length<256) {
      ancestry.push({id:next.id,generation:next.generation,born:next.born,died:next.died});
      next=this.archive[next.parent];
    }
    const ancestor=ancestry.find(a=>a.id===compareId || (!compareId&&a.id===record.parent));
    const comparison=ancestor ? this.archive[ancestor.id]:null;
    return {record,ancestry,comparison,cluster:this.analysis.membership[id]??0,live:a?{
      x:a.x,y:a.y,r:a.r,angle:a.angle,e:a.e,hp:a.hp,mass:a.mass,col:a.c,trail:a.trail,
      activity:[...a.activity],memory:[...a.memory],signals:a.emitted,received:a.received,
      diet:a.diet,spent:a.spent,interactions:a.interactions,held:a.held,telemetry:a.telemetry,
    }:null};
  }

  save() {
    const values=['config','size','tick','epoch','nextId','state','plants','stones','matter','bonds','archive','history','events','recordings','totals','terrain'];
    return {format:'genesis-world',version:1,...Object.fromEntries(values.map(key=>[key,this[key]])),
      creatures:this.creatures.map(a=>{
        const {genome,sums,activity,memory,...body}=a;
        return {...body,activity:[...activity],memory:[...memory]};
      })};
  }

  static restore(data) {
    if(data?.format!=='genesis-world'||data.version!==1||!Array.isArray(data.creatures)||
       !data.archive||data.terrain?.length!==GRID**2||![1024,2048,4096].includes(data.size)||
       !Number.isSafeInteger(data.tick)||data.tick<0||!Number.isInteger(data.state)||data.state<1) {
      throw new Error('Choose a valid GENESIS world file (format 1).');
    }
    const world=new World({...data.config,size:data.size,population:0,food:0});
    for(const key of ['config','size','tick','epoch','nextId','state','plants','stones','matter','bonds','archive','history','events','recordings','totals','terrain']) world[key]=data[key];
    world.senseGrid=new SpatialGrid(world.size); world.contactGrid=new SpatialGrid(world.size);
    world.creatures=data.creatures.map(a=>{
      const genome=world.archive[a.id].genome;
      return {...a,genome,...brainState(genome),activity:Float32Array.from(a.activity),memory:Float32Array.from(a.memory)};
    });
    world.analysis=world.clusters();
    return world;
  }
}
