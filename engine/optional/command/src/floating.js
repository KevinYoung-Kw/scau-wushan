// All coordinates are relative to the surface that owns the overlay.
export function movable(node,handle,key){
 let pos=null,drag=null;
 try{pos=JSON.parse(localStorage.getItem(key))}catch{}
 function save(){try{localStorage.setItem(key,JSON.stringify(pos))}catch{}}
 function clamp(x,y){
  const r=node.getBoundingClientRect(),w=node.offsetParent?.clientWidth||innerWidth,h=node.offsetParent?.clientHeight||innerHeight;
  if(!r.width||!r.height)return;
  pos=[Math.max(5,Math.min(w-r.width-6,x)),Math.max(5,Math.min(h-r.height-6,y))];
  Object.assign(node.style,{left:pos[0]+'px',top:pos[1]+'px',right:'auto',bottom:'auto'})
 }
 const restore=()=>{if(pos&&pos.every?.(Number.isFinite))clamp(...pos)};
 const ro=new ResizeObserver(restore);ro.observe(node);ro.observe(node.ownerDocument.documentElement);
 node.addEventListener('pointerdown',e=>{
  if(e.button!==0||e.target.closest('button,input')||!e.target.closest(handle))return;
  const box=node.getBoundingClientRect(),parent=node.offsetParent?.getBoundingClientRect();
  drag={id:e.pointerId,x:box.left-(parent?.left||0)-e.clientX,y:box.top-(parent?.top||0)-e.clientY};
  node.setPointerCapture(e.pointerId);e.stopPropagation();e.preventDefault()
 });
 node.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  clamp(drag.x+e.clientX,drag.y+e.clientY);e.stopPropagation()
 });
 node.addEventListener('lostpointercapture',()=>{if(drag)save();drag=null});
 node.addEventListener('dblclick',e=>{
  if(e.target.closest('button')||!e.target.closest(handle)&&e.target!==node)return;
  pos=null;save();for(const k of ['top','left','right','bottom'])node.style[k]=''
 });
 return ()=>ro.disconnect()
}
export function missionPanel(card,hud){
 const make=(id,text,title,parent)=>{
  const el=document.createElement('button');el.id=id;el.textContent=text;el.title=title;el.setAttribute('aria-label',title);parent.append(el);return el
 };
 const controls=document.createElement('div');controls.className='panel11tools';card.prepend(controls);
 const fold=make('fold11','−','折叠或展开任务',controls),exit=make('exit11','×','关闭任务面板',controls);
 const open=make('open11','任务','重新打开任务、编制和工事',hud);
 const caption=card.querySelector('.mTitle');caption.title='拖动标题移动 · 双击复位';
 const stop=movable(card,'.mTitle','ws11-mission');
 let closed=false,hidden=false;
 function view(hide=hidden){hidden=hide;card.hidden=hide||closed;open.hidden=hide||!closed}
 function shrink(v){card.classList.toggle('fold11',v);fold.textContent=v?'＋':'−';fold.setAttribute('aria-expanded',String(!v))}
 fold.onclick=()=>shrink(!card.classList.contains('fold11'));
 exit.onclick=()=>{closed=true;view()};
 open.onclick=()=>{closed=false;shrink(false);view()};
 view();return {view,stop}
}
