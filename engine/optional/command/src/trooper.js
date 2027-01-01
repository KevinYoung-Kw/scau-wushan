// SPDX-License-Identifier: MIT
// Wushan exercise | original figures. Single skin and shared materials across each fireteam.
// Metres, +Z forward. Shape sections use radii rather than full widths.
import * as T from 'three';
import {legLength as L,bootHeight as ankle,legSolver,ease,stroke,crawlMeters,strideMeters,poseDuration} from './trooperIK.js';
const {sin,cos,PI,abs,max,min,pow}=Math, tau=PI*2;
const V=T.Vector3, sides=[-1,1], cache=new Map(), colours=new Map();
const black=0x202223, charcoal=0x343633, rubber=0x20211e, iron=0x42484a, dust=0x8b816a;
const palettes=[
 {camo:[0x818d71,0x536551,0xaaac91,0x38473f,0x737960],cloth:0x7e866d,tape:0x62654e,hem:0xa8aa8a,web:0x505744,pack:0x6c795c,tag:0x389fdf},
 {camo:[0xa18e6f,0x766747,0xc3b694,0x544a39,0x91805d],cloth:0x937e60,tape:0x807057,hem:0xc4af84,web:0x584e37,pack:0x8b7859,tag:0xe85c3b}
];
// Camo, woven canvas, metal, glass and identification tape share the
// original colour / roughness / metalness atlas pair and a single program.
function uniform(team){
 const k='material'+team;
 if(cache.has(k))return cache.get(k);
 const n=256,texels=n*n*2,rgb=new Uint8Array(texels*4),orm=new Uint8Array(texels*4);
 let state=19571;
 const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296};
 const field=new Float32Array(n*n);
 for(let i=0;i<field.length;i++)field[i]=random();
 const value=(x,z)=>field[(x&255)+((z&255)<<8)];
 const noise=(x,y,q)=>{
   let a=x/q,b=y/q,i=a|0,j=b|0;a-=i;b-=j;
   return (value(i,j)*(1-a)+value(i+1,j)*a)*(1-b)+(value(i,j+1)*(1-a)+value(i+1,j+1)*a)*b
 };
 for(let y=0;y<2*n;y++)for(let x=0;x<n;x++){
  const u=x&~1,v=y&~1,i=(x+y*n)*4;
  let c=0xffffff,r=225,m=0,grit=0;
  if(y<n){
   const f=noise(u,v,32)*.42+noise(u,v,16)*.31+noise(u,v,8)*.16+noise(u,v,4)*.11;
   c=palettes[team].camo[f>.648?3:f>.54?1:f>.451?0:f>.389?4:2];
   const yarn=((x+y*2)&3)-1.5;
   grit=(random()-.51)*14+2.7*yarn;
   r=218+16*noise(x,y,8);
  }else if(y<380){
   // Desaturated fabric wear and a fine weave on the carrier panels.
   const rib=((x+y*3)&7)<3;
   grit=-12*random()-24*noise(x,y,8)-(rib?14:0);
   r=rib?209:226;m=3
  }else if(y<422){r=126+24*noise(x,y,4);m=147}
  else if(y<460){r=63;m=61}
  else{
   // One plain patch and four embroidered variants. Keep the same marks
   // at both skin resolutions without a second surface over the pack.
   const cell=min(4,(x/51)|0),tx=x-cell*51,edge=min(tx,50-tx,y-460,511-y);
   const local=tx-25+.09*(y-486)+(cell-1)*3,index=Math.round(local/6);
   const stripe=abs(y-486)<10&&index>=0&&index<cell&&abs(local-index*6)<1.56;
   const stitch=edge>=3&&edge<5&&((tx+y)%7)<4;
   c=stripe?0xe3e4ce:palettes[team].tag;
   grit=edge<3?-100:stitch?-46:-7*random()-(((x+y)&1)?10:0);
   r=226
  }
  for(let j=0;j<3;j++)rgb[i+j]=min(255,max(0,((c>>(16-j*8))&255)+grit));
  rgb[i+3]=orm[i]=orm[i+3]=255;orm[i+1]=min(255,max(0,r+grit*.35));orm[i+2]=m;
 }
 function texture(buf,srgb){
  const t=new T.DataTexture(buf,n,n*2);
  if(srgb)t.colorSpace=T.SRGBColorSpace;
  t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t
 }
 const aux=texture(orm,false),mat=new T.MeshStandardMaterial({map:texture(rgb,true),vertexColors:true,roughnessMap:aux,metalnessMap:aux,roughness:1,metalness:1});
 cache.set(k,mat);return mat
}
const rest=.944;
const rig=[
 [-1,0,rest,0],          // pelvis
 [0,0,.057,0],           // spine
 [1,.015,.517,.052],        // neck
 [1,0,.45,.035],        // shoulder girdle and weapon
 [0,-.098,0,0],[4,0,-L,0],[5,0,-L,0],
 [0,.098,0,0],[7,0,-L,0],[8,0,-L,0],
 [3,0,0,0],[3,0,0,0]    // elbow offsets, with the hands bound to the weapon
];
const rawCube=new T.BoxGeometry();
function createGeometry(team,low,variant){
 const key=[team,low,variant].join('/');
 if(cache.has(key))return cache.get(key);
 const p=palettes[team],positions=[],idx=[],joints=[],weights=[],rgb=[],uv=[],seams=[];
 const jointsWorld=rig.map(([,x,y,z])=>new V(x,y,z));
 rig.forEach(([parent],i)=>{if(parent>=0)jointsWorld[i].add(jointsWorld[parent])});
 const point=new V(),rot=new T.Quaternion(),mat=new T.Matrix4(),axis=new V(0,1,0);
 const cut=[.966,1.036,.957,1.014][variant];
 let joint=0,offset=jointsWorld[0];
 function bone(j){joint=j;offset=jointsWorld[j]}
 function vertex(x,y,z,c,shade=1,u=.5,v=.62){
  if(joint<2)x*=cut;
  if(c===p.tag){shade*=.97;c=0xffffff}
  positions.push(x+offset.x,y+offset.y,z+offset.z);joints.push(joint,0,0,0);weights.push(1,0,0,0);
  if(!colours.has(c))colours.set(c,new T.Color(c));
  const a=colours.get(c);rgb.push(a.r*shade,a.g*shade,a.b*shade);uv.push(u,v);
 }
 function box(c,x,y,z,w,h,d,rx=0,ry=0,rz=0,v=.94){
  mat.makeRotationFromEuler(new T.Euler(rx,ry,rz,'YXZ')).scale(point.set(w,h,d)).setPosition(x,y,z);
  const a=rawCube.attributes.position,tex=rawCube.attributes.uv,base=positions.length/3;
  const tape=c===p.tag,cloth=v===.94,tab=tape&&joint===1&&z<0?variant+1:0;
  for(let i=0;i<a.count;i++){
   point.fromBufferAttribute(a,i).applyMatrix4(mat);
   const u=tex.getX(i),t=tex.getY(i);
   vertex(point.x,point.y,point.z,c,.85+.23*a.getY(i),
    tape?(51*tab+1.5+48*u)/256:.08+.84*u,tape?.902+.095*t:cloth?.545+.17*t:v)
  }
  for(let k of rawCube.index.array)idx.push(base+k)
 }
 // Superelliptic cross-sections allow tailored silhouettes, gathered cuffs and bevelled webbing.
 // [height, radius X, radius Z, centre Z, occlusion, centre X]
 function form(c,x,y,z,rows,steps=12,e=.88,q=null,pattern=false){
  const start=positions.length/3,N=low?min(steps,pattern?7:6):steps;
  const signed=a=>Math.sign(a)*pow(abs(a),e);
  for(let t=0;t<rows.length;t++){
   const [h,w,d,dz=0,shade=1,dx=0]=rows[t];
   if(!low)seams.push(positions.length/3,positions.length/3+N);
   for(let i=0;i<=N;i++){
    const a=i*tau/N-PI;
    const drape=joint===2?.007:.026;
    const r=pattern?1+drape*(sin(5*a+25*h+joint)+.7*cos(3*a-17*h+variant)):1;
    point.set(dx+signed(sin(a))*w*r,h,dz+signed(cos(a))*d*r);
    if(q)point.applyQuaternion(q);
    let u=.064+.84*i/N, v=.023+.451*t/(rows.length-1);
    if(pattern){
     // Different bias for each cut of fabric keeps motifs from repeating across a seam.
     u+=.043*cos(joint+variant+t*.32);if((joint+variant)&1)u=1-u;
     if((joint+variant)&2)v=.49-v;
    }
    vertex(point.x+x,point.y+y,point.z+z,c,pattern?shade:shade*1.19,u,pattern?v:.565+v*.28);
    if(t&&i){
     const b=start+(t-1)*(N+1)+i-1;
     idx.push(b,b+1,b+N+1,b+1,b+N+2,b+N+1)
    }
   }
  }
  const top=start+(rows.length-1)*(N+1);
  for(let i=1;i<N-1;i++)idx.push(start,start+i+1,start+i,top,top+i,top+i+1)
 }
 const cam=(...args)=>form(0xffffff,...args,null,true);
 function soft(c,x,y,z,w,h,d,bevel=.12){
  const a=w*.5,b=h*.5,m=d*.5,k=min(b,min(m,a))*bevel*2;
  if(low){
   // Smooth corners on small pouches use one shared vertex per corner.
   const base=positions.length/3;
   for(const side of sides)for(let i=0;i<4;i++){
    const q=i<2?-1:1,r=i===1||i===2?1:-1;
    vertex(x+a*q,y+b*side,z+m*r,c,1+side*.18,.5+q*.36,.63+side*.07)
   }
   for(let i=0;i<4;i++){
    const l=base+i,r=base+((i+1)%4);
    idx.push(l,r,l+4,r,r+4,l+4)
   }
   idx.push(base,base+2,base+1,base,base+3,base+2,base+4,base+5,base+6,base+4,base+6,base+7);
   return
  }
  form(c,x,y,z,[[-b,a-k,m-k,0,.56],[k-b,a,m,0,.8],[b-k,a,m],[b,a-k,m-k,0,1.17]],min(w,h,d)<.044?8:10,.44)
 }
 function link(c,a,b,w,w2=w,cloth=false,n=9){
  const p1=new V(...a),p2=new V(...b),dz=p2.sub(p1),l=dz.length();
  rot.setFromUnitVectors(axis,dz.normalize());
  const r=cloth?
   [[-.014,w*.76,w*.76,0,.72],[.018,w,w],[l*.28,w*1.06,w],[l*.59,w*.95,w],[l*.69,w*.91,w*.87,0,.68],[l*.74,w*.97,w*.94],[l*.91,w2,w2],[l+.012,w2*.81,w2*.87,0,.7]]:
   [[0,w,w],[l,w2,w2]];
  form(c,...a,r,low&&!cloth&&w<.055?min(5,n):n,.95,rot,cloth)
 }
 const metal=(c,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>box(c,x,y,z,w,h,d,rx,ry,rz,.782);
 // Belt, tucked shirt, side kit.
 bone(0);
 cam(0,0,0,[[-.116,.118,.085,0,.65],[-.073,.183,.108,-.015,.8],[.028,.182,.122],[.092,.154,.104]],14,.78);
 form(p.web,0,.046,0,[[-.034,.189,.132,0,.62],[.035,.191,.136]],14,.61);
 for(let s of sides){
  soft(p.tape,s*.19,.026,-.034,.083,.14,.132);
  if(!low){
   box(p.hem,s*.229,.054,-.034,.011,.022,.118);
   box(p.web,s*.236,.012,-.035,.012,.05,.035);
   box(p.web,s*.092,.042,.134,.035,.07,.013)
  }
 }
 if(!low){metal(iron,0,.046,.137,.094,.051,.019);box(black,0,.046,.151,.041,.023,.008)}
 // Jacket, front and rear inserts, yoke, cummerbund, pouches.
 bone(1);
 cam(0,0,0,[[.012,.154,.114,0,.6],[.088,.176,.119],[.141,.163,.109,0,.81],[.27,.19,.122],[.385,.213,.113],[.451,.205,.099],[.49,.109,.086]],14,.88);
 form(p.web,0,.09,0,[[0,.18,.133,0,.56],[.052,.196,.142],[.185,.207,.148],[.271,.187,.141],[.355,.126,.119]],14,.5);
 soft(p.pack,0,.276,.136,.3,.293,.052);
 for(let s of sides){
  link(p.tape,[s*.108,.421,.13],[s*.145,.46,-.1],.041,.046);
  box(p.tape,s*.113,.372,.148,.061,.13,.033,-.23,0,-s*.088);
  if(!low){
   metal(charcoal,s*.111,.358,.169,.062,.044,.021,-.21);
   box(p.hem,s*.111,.361,.181,.043,.016,.009,-.21);
   for(let j=0;j<3;j++)box(p.tape,s*.199,.136+j*.044,.018,.017,.023,.193);
   soft(p.tape,s*.169,.188,.128,.063,.131,.077)
  }
 }
 if(!low){
  for(let j=0;j<3;j++)box(p.hem,0,.307+j*.038,.165,.147,.015,.009);
 }
 soft(p.web,0,.354,.17,.116,.054,.016);
 box(p.tag,0,.356,.18,.093,.034,.006);
 for(let i=-1;i<2;i++){
  const x=i*.089;
  soft(p.tape,x,.19,.191,.086,.176,.061);
  if(!low){
   box(black,x,.281,.192,.065,.054,.042);
   soft(p.cloth,x,.236,.22,.083,.057,.018);
   box(p.web,x,.177,.226,.026,.092,.013);
   box(p.hem,x,.159,.235,.027,.021,.008)
  }
 }
 // Tailored bags. The rolls, lids, identification tabs and radio are
 // part of both meshes. Only small buckles, ties and stitching drop out.
 const pack=[p.web,p.tape,p.cloth,p.pack][variant];
 const width=[.285,.308,.275,.304][variant],depth=[.186,.197,.114,.159][variant];
 const top=[.456,.437,.406,.436][variant],back=-.136-depth,tag=top-.068;
 const radio=variant===0?-1:variant===3?1:0;
 const wide=variant===1||variant===3;
 soft(p.web,0,.267,-.147,.312,.374,.075);
 soft(pack,0,(top+.079)*.5,back+depth*.5,width,top-.079,depth,.235);
 const flap=variant===0?p.tape:variant===1?p.pack:variant===2?p.web:p.cloth;
 const panel=tag-.164;
 if(low)soft(flap,0,panel,back,.247,.202,.069);
 else form(flap,0,panel,back,[[-.101,.103,.018,.009,.59],[-.088,.121,.034,.006,.77],
  [-.022,.127,.04],[.042,.123,.037],[.078,.119,.034,.002,.88],[.086,.119,.037],[.101,.108,.025]],14,.48);
 soft(p.tape,0,tag,back+.008,.246,.094,.067);
 soft(charcoal,0,tag,back-.028,.201,.078,.013);
 box(p.tag,0,tag,back-.039,.177,.054,.006);
 for(let s of sides){
  if(wide||s!==radio)soft(pack,s*width*.493,.202,back+depth*.54,.07,.187,.105);
  const x=s*(variant===3?.089:.072);
  if(low)soft(p.web,x,panel,back-.037,.023,.18,.009);
  else{
   box(p.web,x,panel,back-.043,.022,.187,.01,0,0,variant===3?-.097:0);
   box(p.hem,x,panel+.058,back-.049,.027,.029,.007);
   metal(charcoal,x,panel+.015,back-.054,.035,.027,.012);
   metal(iron,x,panel+.016,back-.063,.017,.01,.005);
   if(wide||s!==radio)for(let j=0;j<2;j++)box(p.web,s*(width*.493+.034),.16+j*.082,back+depth*.54,.011,.017,.105);
   link(p.web,[s*.103,top-.016,back+.026],[s*.127,panel+.076,back-.013],.012);
   link(p.tape,[s*.127,panel+.076,back-.013],[s*width*.51,.208,back+.038],.011);
   link(p.web,[x,panel+.003,back-.056],[x*.84,panel-.087,back-.045],.007)
  }
 }
 if(radio){
  const x=radio*(width*.5+.017),z=back+depth*.64;
  soft(charcoal,x,.343,z,.071,.152,.083);
  link(black,[x,.398,z],[x+radio*.031,variant===0?.71:.593,z-.046],.005,.003,false,5);
  if(!low){
   soft(p.web,x,.312,z,.077,.072,.089);
   metal(iron,x,.421,z,.016,.026,.018)
  }
 }
 if(wide||variant===2){
  const y=wide?top-.006:.078,z=back+(wide?.044:.006),w=wide?.153:.121;
  link(wide?p.cloth:p.web,[-w,y,z],[w,y,z],.047);
  if(!low)for(let s of sides)link(p.web,[s*w*.61-.012,y,z],[s*w*.61+.012,y,z],.049)
 }
 if(!low){
  for(let j=0;j<4;j++)box(p.tape,0,panel+.056-j*.039,back-.037,.227,.018,.008);
  for(let j=0;j<3;j++)box(p.hem,0,panel+.043-j*.039,back-.044,.106,.008,.006);
  box(p.tape,0,top-.007,back+depth*.5,.133,.021,.028)
 }
 // Hood and folded collar.
 form(p.tape,0,.458,.024,[[0,.115,.119,0,.53],[.026,.126,.117],[.05,.111,.106,0,.71],[.073,.11,.097],[.084,.087,.086]],13);


 // Balaclava and curved protective lenses. Rear shroud extends below helmet rim.
 bone(2);
 form(charcoal,0,0,0,[[-.046,.066,.068,0,.58],[.044,.074,.083,.009],[.067,.071,.1,.019],[.119,.087,.108,.009],[.184,.088,.101]],14,.82);
 form(p.web,0,.031,0,[[0,.06,.071,.023],[.014,.071,.085,.025],[.042,.084,.092,.03,1.15],[.065,.081,.091,.025,.72]],14,.84);
 if(!low){
  for(let i=0;i<3;i++)box(p.tape,0,.054+i*.009,.117,.072-i*.008,.004,.007);
  for(let s of sides){
   soft(0xaa8060,s*.039,.11,.102,.069,.046,.021);
   box(black,s*.045,.114,.106,.101,.061,.035,.019,s*.33);
   box(0x334852,s*.045,.114,.121,.086,.045,.019,.026,s*.33,0,.85);
   box(0x8da49d,s*.045,.129,.131,.077,.006,.004,0,s*.33,0,.85);
   box(0x49616a,s*.062,.105,.127,.03,.009,.005,0,s*.33,0,.85);
   link(black,[s*.073,.062,.079],[s*.095,.115,-.004],.011);
   soft(p.web,s*.097,.106,-.013,.04,.109,.088);
   soft(p.cloth,s*.114,.106,-.015,.029,.077,.062);
   box(black,s*.127,.1,-.009,.012,.04,.026)
  }
  link(charcoal,[-.105,.092,.023],[-.067,.052,.129],.006,.005,false,6);
  link(black,[-.068,.052,.128],[-.042,.052,.133],.01,.009)
 }else{
  box(0x202e33,0,.112,.09,.18,.054,.057);
  for(const s of sides)soft(p.web,s*.105,.105,-.013,.049,.101,.082)
 }
 form(p.web,0,0,-.006,[[.123,.119,.144,0,.54],[.143,.128,.155,0,.82]],16);
 cam(0,0,-.006,[[.135,.128,.155,0,.73],[.145,.129,.153],[.17,.125,.147],[.199,.114,.132,-.003],[.225,.092,.111,-.005],[.242,.061,.072,-.005],[.25,.022,.027,-.006]],18,.98);
 // Both patches sit above their backing, including on the coarse shell.
 soft(p.web,0,.143,-.145,.157,.056,.038,.24);
 if(!low){
  box(p.web,0,.098,-.142,.107,.027,.018);
  box(black,0,.084,-.148,.067,.007,.012)
 }
 box(p.tag,0,.144,-.166,.12,.031,.005);
 box(p.web,0,.243,-.039,.076,.012,.066,-.235);
 box(p.tag,0,.25,-.04,.062,.005,.051,-.235);
 if(!low){
  // Rails, shroud and IR patch.
  for(let s of sides){
   metal(charcoal,s*.118,.158,.001,.014,.026,.136,-.103);
   box(p.hem,s*.123,.163,-.005,.009,.014,.114,-.103);
   for(let j=-1;j<=1;j++)metal(iron,s*.129,.163+.004*j,-.006-.041*j,.006,.009,.01);
   box(p.web,s*.074,.209,.001,.018,.045,.139,0,0,-s*.68)
  }
  metal(black,0,.165,.134,.059,.063,.02,-.188);
  metal(iron,0,.17,.147,.038,.029,.019,-.188);
 }
 // Shoulders, elbows, wrists, gloves and rifle share a pivot so the grip cannot drift.
 bone(3);
 for(let s of sides){
  const begin=joints.length;
  const a=[s*.194,-.018,-.019],b=s===1?[.264,-.236,.086]:[-.245,-.218,.18],
        c=s===1?[.129,-.068,.286]:[.044,-.036,.493];
  link(0xffffff,a,b,.087,.069,true,11);
  link(0xffffff,b,c,.066,.049,true,10);
  link(p.tape,b,[b[0],b[1]-.034,b[2]-.03],.068,.054);
  const t=s===1?.021:.052,roll=s*(s===1?.29:.2);
  box(p.web,s*.292,-.09,t,.03,.097,.107,-.37,0,roll);
  box(p.tag,s*.309,-.085,t,.006,.067,.089,-.37,0,roll);
  if(!low){
   for(let j=0;j<3;j++)metal(iron,s*.265,-.247-j*.008,b[2]+.001,.061,.011,.019);
   const p1=new V(...c),p0=new V(...b);
   link(black,new V().lerpVectors(p1,p0,.02).toArray(),new V().lerpVectors(p1,p0,.14).toArray(),.051)
  }
  // Weight the sleeve toward its elbow, leaving both grips and shoulders fixed.
  for(let i=begin;i<joints.length;i+=4){
   const j=3*i/4,x=positions[j]-offset.x,y=positions[j+1]-offset.y,z=positions[j+2]-offset.z;
   const d=Math.hypot(x-b[0],y-b[1],z-b[2]);
   const w=Math.round(255*max(0,min(1,(.247-d)/.17)))/255;
   joints[i+1]=s<0?10:11;weights[i]=1-w;weights[i+1]=w
  }
  soft(charcoal,...c,.096,.095,.114,.22);
  if(!low){
   for(let j=0;j<4;j++)soft(p.web,c[0]-.022*s,c[1]+.032-j*.019,c[2]+.044,.081,.017,.024);
   link(p.tape,[c[0],c[1]+.018,c[2]-.03],[c[0]-.018*s,c[1]+.053,c[2]+.034],.019,.016)
  }
 }
 const gx=.098;
 metal(black,gx,.012,.164,.064,.065,.24);
 metal(iron,gx,.012,.33,.065,.076,.239);
 box(charcoal,gx,-.046,.291,.04,.116,.05,.247);
 metal(black,gx,-.071,.382,.049,.159,.076,-.18);
 metal(charcoal,gx,.009,.54,.057,.067,.241);
 link(iron,[gx,.012,.632],[gx,.012,.782],.014,.013);
 link(black,[gx,.012,.752],[gx,.012,.817],.022,.021);
 metal(black,gx,.062,.342,.049,.033,.101);
 link(black,[gx,.089,.29],[gx,.089,.408],.031,.027);
 if(!low){
  for(let s of sides){
   metal(p.web,gx+s*.028,.004,.54,.012,.046,.188);
   for(let j=0;j<6;j++)metal(rubber,gx+s*.035,.006,.478+j*.025,.004,.011,.019)
  }
  for(let j=0;j<8;j++)metal(black,gx,.051,.427+.026*j,.038,.012,.016);
  box(0x425664,gx,.089,.41,.032,.034,.003,0,0,0,.85);
  for(let s of sides){
   metal(charcoal,gx+s*.033,.009,.337,.005,.044,.098);
   metal(iron,gx+s*.036,.018,.337,.007,.012,.061);
   for(let k=0;k<3;k++)metal(iron,gx+s*.027,-.038-.036*k,.39+.006*k,.009,.014,.055,-.18);
   link(iron,[gx+s*.025,.089,.348],[gx+s*.04,.089,.348],.016,.014)
  }
  metal(black,gx,.061,.628,.015,.037,.015);
  metal(iron,gx,.073,.203,.037,.042,.016);
  // Sling.
  link(p.web,[-.127,.03,.035],[-.052,-.118,.215],.013,.011,false,6);
  link(p.web,[-.052,-.118,.215],[.087,-.113,.345],.011,.011,false,6)
 }
 // Reinforced trousers, articulated kneepads, gaiters and boots.
 for(let s of sides){
  const j=s===-1?4:7;
  bone(j);
  cam(0,0,0,[[-.456,.072,.073,0,.57],[-.398,.086,.078],[-.367,.077,.084,.007,.8],[-.328,.091,.093,.009],[-.275,.091,.089,.008,.78],[-.251,.088,.091,.018],[-.15,.102,.107,.011],[-.054,.113,.118,0,.87],[.018,.092,.099,0,.66]],12,.84);
  if(!low){
   soft(p.cloth,s*.094,-.213,-.011,.053,.153,.154);
   soft(p.tape,s*.117,-.165,-.011,.024,.059,.154);
   box(p.hem,s*.129,-.19,-.017,.006,.007,.133);
   box(p.web,s*.132,-.2,-.03,.009,.038,.023)
  }
  form(p.web,0,-.347,.01,[[-.018,.09,.086],[.015,.092,.094]],10);
  bone(j+1);
  cam(0,0,0,[[-.359,.057,.063,0,.76],[-.303,.073,.071],[-.289,.067,.066,0,.66],[-.269,.078,.077],[-.235,.068,.071,-.004,.75],[-.163,.084,.089,-.014],[-.09,.077,.083,-.011,.9],[-.046,.083,.084],[.032,.071,.073,0,.73]],12,.88);
  form(p.tape,0,-.021,.068,[[-.089,.043,.028,-.012,.68],[-.039,.07,.035],[.041,.063,.039],[.088,.045,.027,-.013]],10,.71);
  if(!low){
   soft(charcoal,0,-.016,.103,.095,.116,.033,.32);
   for(let k=-1;k<=1;k++)box(p.tape,0,-.018+k*.025,.122,.079,.008,.008);
   form(p.web,0,-.098,-.005,[[-.016,.082,.089],[.017,.082,.088]],10);
   form(p.tape,0,-.297,0,[[-.029,.073,.077],[-.014,.077,.082],[.011,.072,.076]],10)
  }
  form(p.web,0,-.4,0,[[-.062,.054,.068],[.026,.061,.068],[.097,.069,.075]],10,.74);
  bone(j+2);
  form(rubber,0,0,.047,[[-ankle,.059,.134,0,.69],[-.08,.066,.143],[-.055,.066,.141]],12,.56);
  form(p.web,0,0,.048,[[-.056,.064,.139],[-.026,.063,.132],[.006,.057,.106,-.023],[.036,.054,.077,-.041],[.058,.052,.06,-.047]],12,.73);
  if(!low){
   soft(charcoal,0,-.036,.147,.109,.046,.077);
   for(let k=0;k<6;k++)box(0x171817,0,-.087,-.063+k*.044,.108,.009,.022);
   box(black,0,-.029,-.086,.064,.045,.009);
   box(p.tape,0,.005,-.08,.036,.023,.007);
   for(let i=0;i<3;i++)box(dust,0,-.003+i*.017,.132-i*.016,.084,.01,.009,.57)
  }
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 g.setAttribute('skinIndex',new T.Uint8BufferAttribute(joints,4));
 g.setAttribute('skinWeight',new T.Uint8BufferAttribute(weights.map(w=>Math.round(w*255)),4,true));
 g.setIndex(idx);g.computeVertexNormals();
 // The two ends of each UV seam are the same point on the fabric.
 // Average only those normals. Hard equipment edges remain separate.
 const normal=g.attributes.normal;
 for(let i=0;i<seams.length;i+=2){
  const a=seams[i],b=seams[i+1];
  point.fromBufferAttribute(normal,a).add(axis.fromBufferAttribute(normal,b)).normalize();
  normal.setXYZ(a,point.x,point.y,point.z);normal.setXYZ(b,point.x,point.y,point.z)
 }
 g.computeBoundingSphere();cache.set(key,g);return g
}


// Soft contact under the weight-bearing foot; one blended quad for both boots.
const contactGeometry=new T.PlaneGeometry(1,1);
function contact(){
 if(!cache.has('contact')){
  const n=64,d=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const a=(x+.5)/32-1,b=(y+.5)/32-1;
   const f=max(0,1-a*a-b*b),sole=max(0,1-((abs(a)-.198)**2*16+b*b*3.5));
   d.set([12,14,12,110*f*f+54*sole*sole],4*(x+y*n))
  }
  const map=new T.DataTexture(d,n,n);
  map.magFilter=T.LinearFilter;map.needsUpdate=true;
  cache.set('contact',new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}))
 }
 const shadow=new T.Mesh(contactGeometry,cache.get('contact'));
 shadow.rotation.x=-PI/2;shadow.position.set(0,.019,.035);return shadow
}

const stature=[1,.974,1.026,.993];
const carry=[-.113,.072,.126,-.051];
const spread=[-.037,.032,-.066,.013],stagger=[.032,-.041,-.017,.044];
export const kitScale=style=>stature[style];
export function makeTrooper(team=0,batched=false,style=0){
 let variant=style,personal=0;
 const root=new T.Group(),phase0=.21*variant+team*.065;
 let low=createGeometry(team,true,variant),high=createGeometry(team,false,variant);
 const skin=new T.SkinnedMesh(high,uniform(team));
 skin.name='Infantry';skin.castShadow=skin.receiveShadow=true;
 const parts=rig.map(([,x,y,z])=>{const b=new T.Bone();b.position.set(x,y,z);return b});
 rig.forEach(([parent],i)=>(parent<0?skin:parts[parent]).add(parts[i]));
 skin.bind(new T.Skeleton(parts));skin.boundingSphere=new T.Sphere(new V(0,.8,0),1.7);
 // Geometry belongs to the soldier's kit. A pooled skeleton can serve a
 // different person next frame without inheriting its previous uniform.
 function setStyle(next,member=next){
  // Use the permanent roster slot, never the rig index or camera order.
  personal=(Math.imul((member+1)^(team*31337),0x85ebca6b)>>>0)/4294967296;
  if(variant!==next){
   const coarse=skin.geometry===low;
   variant=next;
   low=createGeometry(team,true,next);high=createGeometry(team,false,next);
   skin.geometry=coarse?low:high
  }
  root.name='Patrol '+(team?'R':'B')+(next+1);
  skin.scale.setScalar(kitScale(next))
 }
 setStyle(variant);
 const [hip,spine,head,arms]=parts;
 const muzzle=new T.Group();
 muzzle.position.set(.098,.012,.817);arms.add(muzzle);
 const shade=batched?null:contact();root.add(skin);if(shade)root.add(shade);
 const solve=legSolver(parts,skin,root);
 const elbow=new V(),pivot=new V(),rotation=new T.Quaternion(),unwind=new T.Quaternion();
 // The hands remain bound to the shared grip. Plant the weighted sleeve
 // pads in alternation, working back from the ground through the arm pivot.
 function brace(pull,ground){
  const weight=ease((prone-.75)/.25),scale=skin.scale.x;
  if(!weight){
   parts[10].position.set(0,0,0);parts[11].position.set(0,0,0);return
  }
  const sn=sin(root.rotation.y),cs=cos(root.rotation.y);
  pivot.copy(arms.position).applyQuaternion(spine.quaternion).add(spine.position)
   .applyQuaternion(hip.quaternion).add(hip.position);
  rotation.copy(hip.quaternion).multiply(spine.quaternion).multiply(arms.quaternion).invert();
  unwind.copy(root.quaternion).invert();
  for(let j=0;j<2;j++){
   const offset=parts[10+j].position;
   const f=(phase+.5*(1-j))%1,raise=sin(PI*max(0,(f-.51)/.49))**2;
   const x=(j?1:-1)*((j?.29:.25)+.035*raise*pull+(variant-1.5)*.008);
   const z=(j?.57:.645)+crawlMeters*stroke(f,.51)*pull/scale;
   const X=x*cs+z*sn,Z=z*cs-x*sn;
   const raw=ground?(ground(root.position.x+X*scale,root.position.z+Z*scale)-root.position.y)/scale:0;
   elbow.set(X,.005+.077*raise*pull+max(-.2,min(.2,raw)),Z);
   elbow.applyQuaternion(unwind).sub(pivot).applyQuaternion(rotation);
   offset.set(j?.264:-.245,j?-.306:-.288,j?.096:.19);
   offset.subVectors(elbow,offset).multiplyScalar(weight)
  }
 }
 let phase=phase0,gait=0,crawl=0,previous=null,crouch=0,shoulder=0,knee=0,prone=0,move=0,tuck=0,close=0;
 let targetPose=0,startKnee=0,startProne=0,elapsed=0,duration=.36,feet;
 let beltTurn=0,previousX=0,previousZ=0;
 function update(dt=0,speed=0,gunAngle=0,flash=0,clock=0,distance=0,strideClock,pose=0,snap=false,creep=false,ground,impact=0,room=0,carryIn=0){
  if(snap)skin.geometry=distance>22.5?low:high;
  else if(distance>24)skin.geometry=low;
  else if(distance<21)skin.geometry=high;
  if(shade)shade.visible=distance<58;
  skin.castShadow=distance<49;
  // Advance by simulation time for paused games and accelerated playback.
  snap=snap||previous===null||clock<previous||clock-previous>.46;
  const delta=previous===null?dt:max(0,min(.35,clock-previous));
  previous=clock;
  const detail=ease((29-distance)/12),offset=personal*tau;
  const v=abs(speed),want=pose>=3?0:min(1,v/2.75);
  const breath=sin(clock*(2.37+.35*personal)+offset);
  const downPose=pose>=3?pose:0;
  if(snap||targetPose!==downPose){
   startKnee=knee;startProne=prone;elapsed=0;
   duration=poseDuration(targetPose,downPose);targetPose=downPose
  }
  elapsed=snap?duration:min(duration,elapsed+delta);
  const progress=ease(elapsed/duration);
  knee=startKnee+(+(downPose===3)-startKnee)*progress;
  prone=startProne+(+(downPose===4)-startProne)*progress;
  const rate=snap?1:1-Math.exp(-delta*13);
  gait+=(want-gait)*rate;
  tuck+=snap?room-tuck:max(-delta*5,min(delta*5,(room-tuck)*rate));
  move+=((pose>=3?0:ease((v-.045)/.44))-move)*rate;
  if(strideClock!=null)phase=strideClock/tau%1;
  else if(v>.01)phase=(phase+delta*v/(creep?crawlMeters:strideMeters(v)))%1;
  shoulder+=((pose===1||pose>=3||flash?1:0)-shoulder)*(snap?1:1-Math.exp(-delta*17));
  const wantLow=(pose===2?1:pose===1?.34+.068*variant:0)*(1-move);
  crouch+=(wantLow-crouch)*rate;
  // A supported pull starts only after both elbows are near the ground.
  const effort=creep&&pose===4?min(1,v/.56):0;
  crawl+=(effort-crawl)*rate;
  const pull=ease((prone-.69)/.31)*crawl;
  const lowered=knee+prone,lean=.169*knee+1.29*prone;
  // Bring the stock in while lowering or getting up. The back foot and
  // the two sleeve pads take the load in sequence. Keep a firing line.
  const fold=(flash?0:1)*4*prone*(1-prone),braceForImpact=(flash?0:impact)*detail;
  const run=ease((v-.95)/2.45);
  const shift=sin(phase*tau),sway=cos(phase*tau);
  const ready=flash?0:(1-shoulder)*(1-lowered);
  if(carryIn<0||flash)close=0;
  else close+=(carryIn-close)*(snap?1:1-Math.exp(-delta*11));
  const glance=sin(clock*(.64+.18*personal)+offset),watch=detail*ready*(1-.56*gait);
  const bearing=watch*(glance*(.24-.066*glance*glance)+(personal-.5)*.19);
  const settle=watch*(1-move)*(.6*breath+.8*personal-.4);
  const bob=cos((phase-(.565-.225*run)*.5)*tau*2);
  const liftBody=pull*(.014+.009*bob);
  const fall=.389*knee+.782*prone-.24*prone*(1-prone);
  const flex=move*(.024+.012*bob)+gait*(.063+.017*bob);
  hip.position.set(-.029*move*shift+.036*shift*pull+.013*settle,rest+liftBody-(flex+crouch*.245)*(1-lowered)-fall,.019*pull*bob);
  // Individual rigs already have a bounded torso arc. Legacy formations
  // use the group heading and can still turn to face a target behind them.
  // Let the pelvis follow the path as the rifle changes direction.
  // Use the closer of a forward step and a backwards step. Preserve
  // the observed aim by unwinding the same angle at the shoulders.
  const dx=root.position.x-previousX,dz=root.position.z-previousZ;
  previousX=root.position.x;previousZ=root.position.z;
  let steering=0;
  if(detail&&batched&&move>.1&&!snap&&dx*dx+dz*dz>1e-7){
   const angle=Math.atan2(dx,dz)-root.rotation.y;
   steering=.60*sin(2*angle)*move*(1-lowered)*detail
  }
  beltTurn+=snap?-beltTurn:max(-delta*3.4,min(delta*3.4,(steering-beltTurn)*rate));
  const yaw=batched?beltTurn:gunAngle*(1-gait);
  hip.rotation.y=yaw-.082*pull*sway;
  spine.rotation.set(.058+.135*gait-.068*flash+.16*crouch+lean,gunAngle-yaw-.06*shift*gait+.120*pull*sway,.026*sway*gait+.065*pull*shift,'YXZ');
  spine.position.y=.057+.0035*breath;
  spine.rotation.z+=.025*settle;
  spine.rotation.y+=.20*bearing;
  hip.position.y-=.078*braceForImpact*(1-lowered);
  spine.rotation.x+=.126*braceForImpact*(1-prone);
  head.rotation.set(-.022-.102*gait-.13*crouch-lean+.18*prone+.014*breath+.036*flash,.104*sin(clock*.82+variant)*(1-gait)*(1-shoulder),-.04-.023*sway*gait);
  head.rotation.y+=bearing;head.rotation.x+=watch*.022*breath+.087*fold+.173*braceForImpact;
  head.position.z=.052-.046*prone;
  head.position.x=.015-.034*prone+.014*flash+.009*shift*gait;
  arms.rotation.set(.022+.34*(1-shoulder)+.048*gait*shift+.006*breath-.16*crouch-lean-.027*knee-.171*prone-.106*flash,.03*gait*shift,.023*gait*sway);
  arms.position.z=.035-.035*flash+.008*prone+.006*pull-.05*fold;
  arms.position.y=.45+.012*pull*(1-bob);
  arms.rotation.x+=ready*carry[variant]+watch*(personal-.5)*.082+.155*fold+.102*braceForImpact*(1-prone);
  arms.rotation.y+=.28*bearing-.023*pull*sway;
  arms.rotation.z+=.043*watch*glance-.06*settle;
  // Hands, stock and muzzle move as one. Never offset an aimed shot.
  const tuckRifle=close*ready;
  arms.rotation.x+=-.82*tuckRifle+.24*close*fold;
  arms.rotation.y+=.24*tuckRifle-.46*close*fold;
  arms.position.z-=.018*tuckRifle;
  const bias=(personal-.5)*detail;
  feet=solve(delta,phase,v,move,run,knee,prone,crouch,pull,snap,ground,
   spread[variant]+.036*bias,stagger[variant]-.019*bias,tuck);
  brace(pull,ground);
  if(shade)shade.scale.set(1.05+.46*prone,1.02+gait*.36+1.6*prone+.46*knee,1)
 }
 update();
 return {root,muzzle,update,setStyle,get feet(){return feet},get prone(){return prone},get knee(){return knee}}
}

// A brigade-only match keeps every rig in the crowd pool, outside the
// vehicle hierarchy. Retire its shared textures when the field is closed.
export function releaseTrooperAssets(){
 for(const asset of cache.values()){
  asset.map?.dispose();asset.roughnessMap?.dispose();asset.dispose()
 }
 cache.clear();colours.clear();
 contactGeometry.dispose()
}
