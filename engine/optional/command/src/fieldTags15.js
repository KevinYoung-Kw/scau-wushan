// SPDX-License-Identifier: MIT
// Screen-space labels for the far campus view. World targets and unit coordinates
// never move. Clicks use the same centre as the painted label, in CSS pixels.
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
const offsets=[
 [0,-22],[0,22],[1,0],[-1,0],[1,-29],[-1,-29],[1,29],[-1,29],
 [0,-54],[0,54],[1,-60],[-1,-60],[1,60],[-1,60],
 [2,0],[-2,0],[2,-32],[-2,-32],[2,32],[-2,32],
 [0,-86],[0,86],[1,-92],[-1,-92],[1,92],[-1,92],
 [2,-64],[-2,-64],[2,64],[-2,64],[0,-118],[0,118]
];
// A very short, heavily occupied display may need every free row. Keep the
// target badges and unit labels together, placing wider warnings last.
function smallRows(items,{width,height,blocks}){
 const taken=blocks.slice(),placed=[];
 const top=Math.max(0,...blocks.filter(b=>b.rx>=width*.45&&b.y<=b.ry).map(b=>b.y+b.ry));
 const ordered=items.slice().sort((a,b)=>a.w-b.w);
 for(const tag of ordered){
  const {ax,ay,w}=tag,rx=Math.max(w/2,tag.zone?31:0),ry=11.5;
  if(ax<0||ax>width||ay<0||ay>height)continue;
  for(let y=top+13.5;y<height-ry;y+=25){
   let x=rx+5,b;
   while((b=taken.find(p=>Math.abs(p.y-y)<p.ry+ry+1.99&&Math.abs(p.x-x)<p.rx+rx+4.99)))x=b.x+b.rx+rx+5;
   if(x+rx>width-5)continue;
   const p={x,y,rx,ry,tag};
   taken.push(p);placed.push(p);break
  }
 }
 // Exchange equal-sized slots if that shortens the combined leaders.
 for(let pass=0;pass<3;pass++)for(const p of placed)for(const q of placed){
  const a=p.tag,b=q.tag;
  if(a.w===b.w&&(p.x-q.x)*(a.ax-b.ax)+(p.y-q.y)*(a.ay-b.ay)<-64){p.tag=b;q.tag=a}
 }
 for(const p of placed){
  const {ax,ay,w}=p.tag;
  p.tx=clamp(ax,p.x-w/2,p.x+w/2);p.ty=clamp(ay,p.y-10,p.y+10)
 }
 return placed
}
// Allow space for the tag and the thin capture bar. The click centre follows
// the label. The dots and line anchors still use their original positions.
export function arrangeTags15(items,dots,frame,previous){
 const {width,height,blocks}=frame;
 const taken=blocks.slice(),placed=[],next=new Map();
 const compact=height<=370&&width<650;
 const lettersOnly=compact&&items.filter(t=>t.zone).length>2;
 items.sort((a,b)=>a.priority-b.priority);
 for(const tag of items){
  if(lettersOnly&&tag.zone){tag.w=26;tag.text=tag.text?.slice(0,1)}
  const {ax,ay,w}=tag,rx=Math.max(w/2,tag.zone?(lettersOnly?31:43):tag.group?33:0),ry=compact?11.5:14;
  if(ax<0||ax>width||ay<0||ay>height||width<2*rx+10||height<40)continue;
  const side=(ax<width/2?-1:1)*(tag.group?1:-1);
  const last=previous.get(tag.key);
  let best=Infinity,choice;
  function tryAt(dx,dy,reuse=false,fallback=false){
   const x=clamp(ax+dx,rx+5,width-rx-5),y=clamp(ay+dy,ry+5,height-ry-5);
   // Length to the closest edge, not to the centre of a wide box.
   const tx=clamp(ax,x-w/2,x+w/2),ty=clamp(ay,y-10,y+10);
   const sx=tx-ax,sy=ty-ay,span=sx*sx+sy*sy;
   if((span<30&&!fallback)||span>(fallback?(compact?width*width:245*245):180*180))return;
   let score=span+Math.abs(x-ax)*.8+(reuse?-390:0);
   if(!tag.zone&&Math.abs(x-ax)<w/2)score+=340;
   if(score>=best)return;
   for(const b of taken){
    if(Math.abs(x-b.x)<rx+b.rx+5&&Math.abs(y-b.y)<ry+b.ry+2)return;
    // A leader should not cross an existing plaque.
    const k=clamp(((b.x-ax)*sx+(b.y-ay)*sy)/Math.max(1,span),0,1);
    if(Math.abs(ax+k*sx-b.x)<b.rx+2&&Math.abs(ay+k*sy-b.y)<b.ry)score+=36000
   }
   if(score>=best)return;
   for(const p of items){
    if(p!==tag&&Math.abs(x-p.ax)<rx+5&&Math.abs(y-p.ay)<ry+4)score+=1450
   }
   for(const p of dots){
    if(Math.abs(x-p.x)<rx+5&&Math.abs(y-p.y)<ry+3)score+=p.chosen?1400:450;
    if(score>=best)return
   }
   if(score<best){best=score;choice={x,y,rx,ry,tx,ty}}
  }
  if(last)tryAt(last.dx,last.dy,true);
  if(best>0)for(const [column,dy] of offsets){
   tryAt(side*column*(rx+12),dy);
   if(best<=0)break
  }
  // Search the remaining space before giving up a caption on a short display.
  if(!choice||best>=30000){
   const xs=[rx+5,width-rx-5],ys=[ry+5,height-ry-5];
   for(const b of taken){
    xs.push(b.x-b.rx-rx-5,b.x+b.rx+rx+5);
    ys.push(b.y-b.ry-ry-2,b.y+b.ry+ry+2)
   }
   for(const y of ys)for(const x of xs)tryAt(x-ax,y-ay,false,true)
  }
  if(!choice)continue;
  placed.push(Object.assign(choice,{tag}));
  taken.push(choice);
  next.set(tag.key,{dx:choice.x-ax,dy:choice.y-ay})
 }
 if(lettersOnly&&placed.length<items.length){
  const dense=smallRows(items,frame);
  if(dense.length===items.length)return {placed:dense,next:new Map()}
 }
 return {placed,next}
}
export function createFieldTags15({$,box,line,ring,colors}){
 let frame,expires=0,memory=new Map(),items=[],dots=[];
 function begin(width,height){
  const now=performance.now();
  if(!frame||frame.width!==width||frame.height!==height||now>=expires){
   if(!frame||frame.width!==width||frame.height!==height||now-expires>600)memory.clear();
   frame={width,height,blocks:[]};expires=now+240;
   // Avoid walking the DOM for each unit. The optional app uses a ShadowRoot.
   const fixed=[$('hud')?.querySelector(':scope > header'),$('hoiDeck'),$('log13'),$('director'),$('hq'),$('frontDesk'),$('plaMission'),$('tac'),$('observer15'),$('viewing15')];
   for(const el of fixed){
    if(!el||el.hidden||el.id==='tac'&&el.classList.contains('big'))continue;
    const b=el.getBoundingClientRect();
    if(!b.width||!b.height||b.width>width*.92&&b.height>height*.92)continue;
    frame.blocks.push({x:b.left+b.width/2,y:b.top+b.height/2,rx:b.width/2,ry:b.height/2})
   }
  }
  items=[];dots=[];
  return api
 }
 function objective(x,y,z,text,color){
  items.push({key:'z'+z.i,priority:0,zone:z,ax:x,ay:y,text,color,w:84})
 }
 function barrage(p,b,text,color){
  items.push({key:'b'+b.t+'/'+b.x+'/'+b.z+'/'+b.impactAt,priority:2,barrage:true,ax:p[0],ay:p[1],text,color,w:128})
 }
 function air(x,y,a,text,color){
  items.push({key:'a'+a.t+'/'+a.k,priority:3,ax:x,ay:y,text,color,w:116})
 }
 function dot(p,u,chosen){
  dots.push({x:p[0],y:p[1],color:colors[u.t],chosen})
 }
 function draw(c,g,groups,pins){
  for(const [army,list] of groups){
   const [unit,p]=list.find(([,p])=>p[0]>=0&&p[0]<=frame.width&&p[1]<=frame.height)||list[0];
   const members=list.map(([u])=>u.i);
   const chosen=members.some(i=>g.selected.includes(i));
   const text='第 '+(army+1)+(g.s.rules.pace==='realism'?' 营  ·  ':' 连  ·  ')+members.length;
   items.push({key:'g'+army,priority:chosen?1:4,ax:p[0],ay:p[1],color:colors[g.team],w:80,text,chosen,
    group:{i:unit.i,army,cluster:true,px:p[0],py:p[1],worldX:unit.x,worldZ:unit.z,members}})
  }
  if(frame.height<=370&&frame.width<650)for(const tag of items){
   if(tag.group){tag.w=68;tag.text=tag.text.replaceAll(' ','')}
   else if(tag.barrage){tag.w=88;tag.text=tag.text.replace(' · 155　',' 155 ').replace(' s','s')}
   else if(!tag.zone)tag.w=84
  }
  const {placed,next}=arrangeTags15(items,dots,frame,memory);memory=next;
  c.save();
  for(const p of dots)ring(c,p.x,p.y,p.chosen?4:3,p.chosen?'#f4d187':p.color,1.4,'#18241a');
  for(const {tag:t,tx,ty} of placed){
   const from=[t.ax,t.ay],end=[tx,ty];
   line(c,from,end,'#071719b8',3);line(c,from,end,t.color,1.2);
   if(!t.group)ring(c,t.ax,t.ay,t.zone?3.5:3,t.color,1.4,'#172221')
  }
  for(const {x,y,tag:t} of placed){
   const ink=t.barrage?'#301e19f5':t.zone?'#1b241ff4':'#11272bf2';
   box(c,x,y,t.w,21,t.text,t.color,ink,t.group?12:11);
   if(t.zone){
    const z=t.zone;
    const half=t.w/2-4;
    if(z.bar)line(c,[x-half,y+12],[x-half+2*half*Math.min(1,Math.abs(z.bar)),y+12],colors[z.bar>0?0:1],2);
    pins.unshift({x,y,z})
   }else if(t.group){
    if(t.chosen)line(c,[x-t.w/2+1,y-8],[x-t.w/2+1,y+8],'#f7d278',2);
    pins.unshift({x,y,...t.group})
   }
  }
  c.restore()
 }
 const api={begin,objective,barrage,air,dot,draw};
 return api
}
