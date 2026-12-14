import {clamp,RAYS,INPUTS,HIDDEN,OUTPUTS} from './brain.js';

const TAU=Math.PI*2;
const GRID=96;
export const color=(rgb, alpha=1)=>'rgba('+rgb.map(v=>Math.round(v*255)).join(',')+','+alpha+')';
export const clusterColor=id=>'hsl('+Math.round((id*137.508+66)%360)+' 67% 67%)';
export const compact=n=>new Intl.NumberFormat('en',{notation:n>=1000?'compact':'standard',maximumFractionDigits:1}).format(n);
export const number=n=>new Intl.NumberFormat('en').format(n);
function fitPixels(canvas) {
  const ratio=Math.min(2,window.devicePixelRatio || 1);
  const width=canvas.clientWidth,height=canvas.clientHeight;
  const w=Math.round(width*ratio),h=Math.round(height*ratio);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const ctx=canvas.getContext('2d');
  ctx.setTransform(ratio,0,0,ratio,0,0);
  return {ctx,width,height};
}
function landscape(terrain,archipelago) {
  const n=768, cell=(i,j)=>terrain[j*GRID+i];
  const canvas=document.createElement('canvas');
  canvas.width=n;canvas.height=n;
  const ctx=canvas.getContext('2d');
  const data=ctx.createImageData(n,n);
  const mix=(a,b,t)=>a+(b-a)*t;
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const u=x/n*(GRID-1),v=y/n*(GRID-1), i=Math.floor(u),j=Math.floor(v);
    const s=u-i,t=v-j;
    const field=k=>mix(mix(cell(i,j)[k],cell(i+1,j)[k],s),mix(cell(i,j+1)[k],cell(i+1,j+1)[k],s),t);
    const height=field(0), water=field(1), fert=field(2);
    const ridge=(cell(i+1,j)[0]-cell(i,j)[0])*.65+(cell(i,j+1)[0]-cell(i,j)[0])*.35;
    const grain=(((x*19990303)^(y*1103515245))>>>0)%71/70-.5;
    const contour=Math.abs((height*17)%1-.5)<.029 ? -3.2:0;
    const sheen=Math.sin((x+y*.6)*.18)*Math.sin(y*.13)*2;
    const l=7*grain+contour+ridge*215;
    const shore=clamp((water-.17)/.49);
    const sea=archipelago ? [13+(1-water)*28,33+(1-water)*46,43+(1-water)*45] : [14+water*7,40+water*21,43+water*22];
    const scene=[
      mix(27+fert*37+height*11,sea[0],shore),
      mix(40+fert*43+height*5,sea[1],shore),
      mix(30+fert*18+height*4,sea[2],shore),
    ];
    const k=(y*n+x)*4;
    for(let c=0;c<3;c++) data.data[k+c]=scene[c]+l+sheen;
    data.data[k+3]=255;
  }
  ctx.putImageData(data,0,0);
  return canvas;
}

export class Habitat {
  constructor(canvas, positionChanged, picked) {
    this.canvas=canvas; this.positionChanged=positionChanged;this.picked=picked;
    this.zoom=1; this.layer='habitat'; this.selected=0; this.follow=false; this.dirty=true;
    this.pointers=new Map();
    new ResizeObserver(()=>{this.dirty=true;}).observe(canvas);
    canvas.addEventListener('pointerdown',e=>this.down(e));
    canvas.addEventListener('pointermove',e=>this.move(e));
    canvas.addEventListener('pointerup',e=>this.up(e));
    canvas.addEventListener('pointercancel',e=>{this.pointers.delete(e.pointerId);this.canvas.classList.remove('dragging');});
    canvas.addEventListener('wheel',e=>{
      if(!this.frame) return;
      e.preventDefault();
      this.zoomAt(Math.exp(-e.deltaY*.0012),e.offsetX,e.offsetY);
    },{passive:false});
  }
  configure(size,terrain,archipelago) {
    this.size=size;this.archipelago=archipelago;this.terrain=landscape(terrain,archipelago);
    this.frame=null;this.inspection=null;this.reset();
  }
  reset() {
    this.zoom=1;this.x=this.size/2;this.y=this.size/2;
    this.follow=false;this.fit=this.archipelago?'contain':'cover';this.dirty=true;
  }
  projection(){
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    const base=(this.fit==='contain'?Math.min(w,h):Math.max(w,h))/this.size;
    return {w,h,s:base*this.zoom};
  }
  point(x,y) {
    const {w,h,s}=this.projection();
    return {x:(x-w/2)/s+this.x,y:(y-h/2)/s+this.y};
  }
  zoomAt(factor,x=this.canvas.clientWidth/2,y=this.canvas.clientHeight/2) {
    if(!this.size) return;
    const first=this.point(x,y);
    this.zoom=clamp(this.zoom*factor,.48,18);
    const after=this.point(x,y);
    this.x+=first.x-after.x;this.y+=first.y-after.y;
    this.follow=false;this.dirty=true;this.positionChanged();
  }
  down(e) {
    if(!this.frame||e.button!==0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId,[e.offsetX,e.offsetY]);
    this.drag=0;
  }
  move(e) {
    if(!this.size) return;
    const old=this.pointers.get(e.pointerId);
    if(!old) {this.positionChanged(this.point(e.offsetX,e.offsetY));return;}
    const {s}=this.projection();
    const [x,y]=old;
    const dx=e.offsetX-x,dy=e.offsetY-y;
    this.pointers.set(e.pointerId,[e.offsetX,e.offsetY]);
    if(this.pointers.size===2) {
      const other=[...this.pointers].find(([id])=>id!==e.pointerId)[1];
      const distance=Math.hypot(x-other[0],y-other[1]);
      if(distance>5) this.zoomAt(Math.hypot(e.offsetX-other[0],e.offsetY-other[1])/distance,(e.offsetX+other[0])/2,(e.offsetY+other[1])/2);
      this.drag=8;
    } else {
      this.x=clamp(this.x-dx/s,0,this.size);this.y=clamp(this.y-dy/s,0,this.size);
      this.drag+=Math.hypot(dx,dy);
    }
    this.canvas.classList.add('dragging');
    this.follow=false;this.dirty=true;this.positionChanged(this.point(e.offsetX,e.offsetY));
  }
  up(e) {
    if(!this.pointers.delete(e.pointerId)) return;
    this.canvas.classList.remove('dragging');
    if(this.drag>5 || this.pointers.size || !this.frame) return;
    const point=this.point(e.offsetX,e.offsetY);
    const creatures=this.frame.creatures;
    let id=0,best=24/this.projection().s;
    for(let i=0;i<creatures.length;i+=10) {
      const d=Math.hypot(creatures[i]-point.x,creatures[i+1]-point.y);
      if(d<best){best=d;id=creatures[i+7];}
    }
    if(id) this.picked(id);
  }
  redraw() {
    if(!this.dirty||!this.frame||!this.terrain) return;
    this.dirty=false;
    const {ctx,width,height}=fitPixels(this.canvas);
    const {s}=this.projection();
    const {creatures,plants,objects,bonds,sun}=this.frame;
    if(this.follow) for(let i=0;i<creatures.length;i+=10) {
      if(creatures[i+7]===this.selected) {this.x=creatures[i];this.y=creatures[i+1];break;}
    }
    const tx=width/2-this.x*s,ty=height/2-this.y*s;
    ctx.fillStyle='#101815'; ctx.fillRect(0,0,width,height);
    ctx.save();ctx.translate(tx,ty);ctx.scale(s,s);
    ctx.drawImage(this.terrain,0,0,this.size,this.size);
    ctx.beginPath();ctx.rect(0,0,this.size,this.size);ctx.clip();
    ctx.fillStyle='rgba(6,14,24,'+((1-sun[0])*.37)+')';
    ctx.fillRect(0,0,this.size,this.size);
    const left=-tx/s-25, right=(width-tx)/s+25, top=-ty/s-25,bottom=(height-ty)/s+25;
    const visible=(x,y)=>x>=left&&x<=right&&y>=top&&y<=bottom;
    const spacing=128;
    ctx.strokeStyle='#c1e0ad20';ctx.lineWidth=1/s;ctx.beginPath();
    for(let x=Math.max(0,Math.ceil(left/spacing)*spacing);x<Math.min(right,this.size);x+=spacing){ctx.moveTo(x,Math.max(0,top));ctx.lineTo(x,Math.min(bottom,this.size));}
    for(let y=Math.max(0,Math.ceil(top/spacing)*spacing);y<Math.min(bottom,this.size);y+=spacing){ctx.moveTo(Math.max(0,left),y);ctx.lineTo(Math.min(right,this.size),y);}
    ctx.stroke();
    if(this.layer==='density') {
      ctx.fillStyle='#10181765';ctx.fillRect(0,0,this.size,this.size);
      ctx.globalCompositeOperation='screen';
      for(let i=0;i<creatures.length;i+=10){
        const x=creatures[i],y=creatures[i+1];
        const halo=ctx.createRadialGradient(x,y,0,x,y,47);
        halo.addColorStop(0,'#e5a54545');halo.addColorStop(1,'#e5a54500');
        ctx.fillStyle=halo;ctx.fillRect(x-47,y-47,94,94);
      }
      ctx.globalCompositeOperation='source-over';
    }
    ctx.globalAlpha=this.layer==='habitat'?1:.63;
    for(let i=0;i<plants.length;i+=5) {
      const [x,y,r,p,kind]=plants.subarray(i,i+5);
      if(p<.02||!visible(x,y)) continue;
      const radius=r*Math.sqrt(p);
      const leaf=kind===0?'#99bd74':'#b4b969';
      ctx.fillStyle=kind===0?'#68975544':'#b0a45240';ctx.beginPath();ctx.arc(x,y,radius*1.52,0,TAU);ctx.fill();
      ctx.fillStyle=leaf;ctx.beginPath();ctx.arc(x,y,Math.max(radius*.48,.6/s),0,TAU);ctx.fill();
      if(s>.72){ctx.fillStyle='#d3e39d80';ctx.fillRect(x+.6,y-radius*.5,1.3,1.7);}
    }
    const objectMap=new Map();
    for(let i=0;i<objects.length;i+=6) objectMap.set(objects[i+4],i);
    ctx.strokeStyle='#c7b59abb';ctx.lineWidth=Math.max(2,1/s);ctx.beginPath();
    for(const [a,b] of bonds) {
      const i=objectMap.get(a),j=objectMap.get(b);
      if(i===undefined||j===undefined) continue;
      ctx.moveTo(objects[i],objects[i+1]);ctx.lineTo(objects[j],objects[j+1]);
    }
    ctx.stroke();
    for(let i=0;i<objects.length;i+=6) {
      const [x,y,r,kind,id]=objects.subarray(i,i+5);
      if(!visible(x,y)) continue;
      ctx.fillStyle=kind===2?'#9b9683':kind===3?'#af645b':'#d6bd75';
      ctx.beginPath();
      for(let j=0;j<6;j++){
        const a=id+j*TAU/6,rr=r*(.83+.14*Math.cos(j*2.7+id));
        const xx=x+Math.cos(a)*rr,yy=y+Math.sin(a)*rr;
        if(!j)ctx.moveTo(xx,yy);else ctx.lineTo(xx,yy);
      }
      ctx.closePath();ctx.fill();
      if(kind===2){ctx.strokeStyle='#d6cbb470';ctx.lineWidth=1/s;ctx.stroke();}
    }
    ctx.globalAlpha=1;
    const tracked=this.inspection?.live;
    if(tracked&&this.inspection.record.id===this.selected&&this.layer!=='density'){
      ctx.lineWidth=1.3/s;ctx.strokeStyle='#dbf4a8a0';ctx.beginPath();
      tracked.trail.forEach(([x,y],i)=>{if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});ctx.lineTo(tracked.x,tracked.y);ctx.stroke();
      if(this.brain&&s>.34) {
        const {angle,activity,x,y}=tracked;
        const {sight,fov}=this.inspection.record.genome.body;
        for(let i=0;i<RAYS;i++) {
          const a=angle+((i+.5)/RAYS-.5)*fov,d=sight*(1-activity[i*4]);
          ctx.strokeStyle=activity[i*4]>.03?'#d7f0a0a0':'#e5f7c23b';
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(a)*d,y+Math.sin(a)*d);ctx.stroke();
        }
      }
    }
    for(let i=0;i<creatures.length;i+=10) {
      const x=creatures[i],y=creatures[i+1],r=creatures[i+2],a=creatures[i+3];
      const id=creatures[i+7],signal=creatures[i+8],cluster=creatures[i+9];
      if(!visible(x,y)) continue;
      const c=this.layer==='genetics'?clusterColor(cluster):color([creatures[i+4],creatures[i+5],creatures[i+6]]);
      const radius=Math.max(2.2/s,r);
      if(this.layer==='signals'&&signal>.07){
        ctx.fillStyle='rgba(146,218,191,'+(signal*.27)+')';ctx.beginPath();ctx.arc(x,y,r+10+signal*26,0,TAU);ctx.fill();
        ctx.strokeStyle='rgba(203,248,213,'+(signal*.8)+')';ctx.lineWidth=1/s;ctx.stroke();
      }
      ctx.fillStyle='#101910a8';ctx.beginPath();ctx.arc(x+1.6,y+1.6,radius+1.4/s,0,TAU);ctx.fill();
      ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,radius,0,TAU);ctx.fill();
      if(s>.30) {
        ctx.strokeStyle='#f6f7ce9d';ctx.lineWidth=.85/s;
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(a)*(radius+2/s),y+Math.sin(a)*(radius+2/s));ctx.stroke();
      }
      if(id===this.selected){
        ctx.strokeStyle='#e2f8bd';ctx.lineWidth=1.4/s;ctx.beginPath();ctx.arc(x,y,radius+5/s,0,TAU);ctx.stroke();
        ctx.strokeStyle='#e2f8bd85';ctx.beginPath();ctx.arc(x,y,radius+11/s,0,TAU);ctx.stroke();
      }
    }
    ctx.restore();
    this.positionChanged();
  }
}

export const SERIES={
  population:[['pop','Population','#bde798'],['groups','Clusters','#86c9ce']],
  energy:[['plant','Vegetation','#a9ce7a'],['energy','Organisms','#efb88b']],
  signals:[['signals','Combined local emission','#97d4b8']],
};
export function chart(canvas,history,metric) {
  const {ctx,width:w,height:h}=fitPixels(canvas);
  const series=SERIES[metric];
  const left=43, right=w-12, top=8,bottom=h-23;
  const last=history.at(-1)?.tick ?? 1, start=history[0]?.tick ?? 0;
  const ceiling=Math.max(1,...history.flatMap(p=>series.map(([key])=>p[key])));
  const magnitude=10**Math.floor(Math.log10(ceiling));
  const max=Math.ceil(ceiling/magnitude*2)*magnitude/2;
  const x=p=>left+(p.tick-start)/Math.max(1,last-start)*(right-left);
  const y=(p,key)=>bottom-(p[key]/max)*(bottom-top);
  ctx.clearRect(0,0,w,h);
  ctx.font='10px ui-monospace, monospace';ctx.fillStyle='#90a095';ctx.strokeStyle='#314035';
  for(let i=0;i<4;i++){
    const py=top+(bottom-top)*i/3;
    ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(right,py);ctx.stroke();
    ctx.fillText(compact(max*(1-i/3)),3,py+4);
  }
  for(let i=0;i<4;i++){
    const label='D'+compact((start+(last-start)*i/3)/600+1);
    const px=left+(right-left)*i/3;
    ctx.fillText(label,Math.max(left-3,px-ctx.measureText(label).width*(i===3?1:.5)),h-4);
  }
  series.forEach(([key,,c],i)=>{
    if(!history.length) return;
    if(i===0&&history.length>1){
      const fill=ctx.createLinearGradient(0,top,0,bottom);
      fill.addColorStop(0,c+'41');fill.addColorStop(1,c+'03');
      ctx.beginPath();ctx.moveTo(x(history[0]),bottom);history.forEach(p=>ctx.lineTo(x(p),y(p,key)));
      ctx.lineTo(x(history.at(-1)),bottom);ctx.closePath();ctx.fillStyle=fill;ctx.fill();
    }
    ctx.strokeStyle=c;ctx.lineWidth=1.65;ctx.beginPath();
    history.forEach((p,j)=>{if(j)ctx.lineTo(x(p),y(p,key));else ctx.moveTo(x(p),y(p,key));});ctx.stroke();
    const p=history.at(-1);ctx.fillStyle=c;ctx.beginPath();ctx.arc(x(p),y(p,key),2.6,0,TAU);ctx.fill();
  });
}

export function brainDiagram(canvas, inspection) {
  const {ctx,width:w,height:h}=fitPixels(canvas);
  const {genome}=inspection.record;
  const v=inspection.live?.activity ?? [];
  ctx.clearRect(0,0,w,h);
  const coords=i=>{
    if(i<INPUTS) return [14+(i%3)*10,10+Math.floor(i/3)*(h-20)/23];
    if(i<HIDDEN) return [w-15,10+(i-INPUTS)*(h-20)/(OUTPUTS.length-1)];
    const j=i-HIDDEN;
    return [w*.43+(j%3)*w*.082,13+Math.floor(j/3)*(h-26)/Math.max(1,Math.ceil((genome.nodes.length-OUTPUTS.length)/3)-1)];
  };
  genome.links.forEach(([from,to,weight],i)=>{
    const [ax,ay]=coords(from),[bx,by]=coords(to);
    const gain=weight+(inspection.live?.memory[i]??0);
    ctx.strokeStyle=gain>=0?'#a6d795':'#dd947c';ctx.globalAlpha=.16+Math.min(.6,Math.abs((v[from]??.36)*gain)*.38);
    ctx.beginPath();ctx.moveTo(ax,ay);
    ctx.bezierCurveTo((ax+bx)/2,ay,(ax+bx)/2,by,bx,by);ctx.stroke();
  });
  for(let i=0;i<INPUTS+genome.nodes.length;i++){
    const [x,y]=coords(i);
    ctx.globalAlpha=.4+Math.abs(v[i]??.24)*.6;
    ctx.fillStyle=i<INPUTS?'#91bcbc':i<HIDDEN?'#e7bb8b':'#c4e797';
    ctx.beginPath();ctx.arc(x,y,i<INPUTS?1.55:2.7,0,TAU);ctx.fill();
  }
  ctx.globalAlpha=1;
}

export function signalTrace(canvas,samples) {
  const {ctx,width,height}=fitPixels(canvas);
  ctx.clearRect(0,0,width,height);
  ctx.fillStyle='#111814';ctx.fillRect(0,0,width,height);
  ctx.strokeStyle='#354237';ctx.beginPath();
  for(const fraction of [.1,.5,.9]){
    ctx.moveTo(6,height*fraction);ctx.lineTo(width-6,height*fraction);
  }
  ctx.stroke();
  if(samples.length<2)return;
  ['#addd9a','#86c9ce','#efb88b'].forEach((col,channel)=>{
    for(let received=0;received<2;received++){
      ctx.strokeStyle=col;ctx.lineWidth=1.2;ctx.setLineDash(received?[2,3]:[]);
      ctx.beginPath();
      samples.forEach((s,i)=>{
        const x=6+(width-12)*i/(samples.length-1);
        const y=height*.9-clamp(s[1+channel+received*3])*height*.8;
        if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      });
      ctx.stroke();
    }
  });
  ctx.setLineDash([]);
}
