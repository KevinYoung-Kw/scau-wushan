// SPDX-License-Identifier: MIT
import {fieldStreet} from './fieldStreet.js';
import {byWatch} from './watchTime15.js';
// All states use the same local spring ephemeris, light sources and
// lake sky. Keep exposure and the host's clock, weather and traction intact.
// The command camera already lifts the hemisphere and adds fill. A clear
// sky needs a directional key and cool shade, including on a paused frame.
const profile={hour:10.4,cloud:.105,mist:.014,key:1.183,sky:.948,fill:.011};
const deck={
 clear:profile,
 watchStorm:{hour:17/60,cloud:.924,mist:.117,wet:.93,rain:.82,key:1.26,sky:1.96,fill:.274},
 watchRain:{hour:166/60,cloud:.69,mist:.077,wet:.82,rain:.40,key:1.24,sky:1.92,fill:.263},
 watchFirst:{hour:332/60,cloud:.33,mist:.048,wet:.63,key:1.19,sky:1.71,fill:.237},
 overcast:{hour:profile.hour,cloud:.849,mist:.078,key:.78,sky:1.138,fill:.161},
 dusk:{hour:17.96,cloud:.192,mist:.032,key:1.01,sky:1.171,fill:.114},
 afterrain:{hour:10.14,cloud:.31,mist:.031,wet:.54,key:1.183,sky:1.137,fill:.122},
 rain:{hour:11.31,cloud:.817,mist:.067,wet:.81,rain:.42,key:.97,sky:1.184,fill:.175},
 dawn:{hour:7.82,cloud:.123,mist:.036,wet:.126,key:1.085,sky:1.196,fill:.147}
};
const keys=['hour','cloud','mist','key','sky','fill','wet','rain'];

// Reuse the host's world-space rain lattice and roof tests, never the
// player's location. Wet paving, crowns, lake and streaks share one clock.
function precipitation(view,P,state){
 const host=view?.weather,u=host?.uniforms,paint=view?.landscape?.woods?.paint;
 const rain=host?.rain,update=host?.update,wind=paint?.update;
 const point=[0,0,0];
 const canRain=!!(P?.height&&view?.camera?.position&&u?.rainfall&&u.wetness&&u.skyTint&&u.weatherTime&&rain&&update&&host.updateGrid);
 const ownRain=canRain&&Object.hasOwn(host,'update');
 function drops(color){
  const eye=view.camera.position;
  if(!state.active)return update.call(this,color);
  this.queries=0;
  u.skyTint.value.copy(color);
  u.weatherTime.value=state.time;u.wetness.value=state.wet;
  u.rainfall.value=state.rain;
  rain.visible=false;
  if(state.wet<.001&&state.rain<.001)return;
  const floor=P.height(eye.x,eye.z);
  // The visible lattice fades out before its grid stops following the
  // camera. Keep distant wet surfaces active at command altitude.
  const fade=Math.min(1,Math.max(0,(28-eye.y+floor)/13));
  u.rainfall.value=state.rain*fade*fade*(3-2*fade);
  if(fade<=0)return;
  rain.visible=u.rainfall.value>.001;
  point[0]=eye.x;point[1]=Math.min(eye.y,floor+1.45);point[2]=eye.z;
  this.updateGrid(point)
 }
 function sway(time,...args){
  return wind.call(this,state.active?state.time:time,...args)
 }
 if(canRain)host.update=drops;
 if(wind)paint.update=sway;
 return ()=>{
  if(canRain&&host.update===drops){
   if(ownRain)host.update=update;else delete host.update;
   host.update(view.sky.fog.color)
  }
  if(wind&&paint.update===sway)paint.update=wind
 }
}

export function fieldSky(sky,finish,view,P){
 const previous=sky.update,state={season:'spring',active:false,time:0,wet:0,rain:0};
 const release=precipitation(view,P,state),start={};
 let next=null,elapsed=0,duration=0,lights,lit=false;
 function update(game,dt){
  const target=Object.hasOwn(deck,game.weather)?deck[game.weather]:null;
  state.time=game.s.time;state.name=game.weather;state.active=!!target;
  if(!target){if(lit)lights?.day();lit=false;next=null;return}
  if(next!==target){
   for(const key of keys)start[key]=state[key]??0;
   // Never spin through midday while transferring between two watches.
   duration=next&&!byWatch(game.weather)&&!Object.keys(deck).some(k=>byWatch(k)&&deck[k]===next)?1.12+.194*Math.abs(start.hour-target.hour):0;
   next=target;elapsed=0
  }else if(elapsed>=duration)return
  if(!duration||game.big||elapsed>=duration){
   elapsed=duration;
   for(const key of keys)state[key]=target[key]??0;
   return
  }
  elapsed=Math.min(duration,elapsed+Math.max(0,Math.min(dt,.05)));
  const phase=elapsed/duration,k=phase*phase*(3-2*phase);
  for(const key of keys)state[key]=k===1?(target[key]??0):start[key]+((target[key]??0)-start[key])*k
 }
 sky.update=function(t,h,eye,interior,weather,...rest){
  if(!state.active)return previous.call(this,t,h,eye,interior,weather,...rest);
  const watch=byWatch(state.name);
  const hour=state.hour+(watch?Math.floor(state.time/5)*5/3600:0)-(rest[0]?.longitude!=null?0:.46);
  const result=previous.call(this,state.time,hour,eye,interior,state,...rest);
  if(sky.day<.68){
   if(!lit)lights??=fieldStreet(view);
   lights?.update();lit=true
  }else if(lit){lights?.day();lit=false}
  // The host refreshes each power every frame. Preserve the shelter ratio.
  sky.sun.intensity*=state.key;
  sky.outdoorSun*=state.key;
  sky.sky.intensity*=state.sky;
  sky.fill.intensity+=state.fill;
  return result
 };
 return {update,dispose(){lights?.dispose();release();sky.update=previous}}
}
