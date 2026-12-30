// SPDX-License-Identifier: MIT
'use strict';
const assert=require('node:assert/strict');
const T=require('three');
const {photographic,shotDistrict,canopyGround}=require('./optics.js');
const {fieldSky}=require('./fieldSky.js');
{
 const samples=[];
 class Field{update(p,season){samples.push([p.x,p.y,p.z,season]);return this}}
 const shade=new Field(),view={landscape:{woods:{shade}},commandFocus:[23,2.2,34]};
 const release=canopyGround(view);
 const eye=new T.Vector3(12,142,40);
 assert.equal(shade.update(eye,'spring'),shade);
 assert.deepEqual(samples[0],[12,2.2,40,'spring']);
 assert.equal(eye.y,142);
 view.commandFocus=null;shade.update(eye,'fall');
 assert.equal(samples[1][1],142);
 release();assert(!Object.hasOwn(shade,'update'));
 const off=canopyGround(view),other=shade.update=()=>1;
 off();assert.equal(other,shade.update)
}
{
 const calls=[];
 class Stream{focus(x,z){calls.push([x,z,this===s]);return 'linked'}}
 const s=new Stream(),stage=shotDistrict(s);
 stage(true);s.focus(0,0);assert.equal(calls.length,0);
 stage({x:20,z:13});assert.equal(s.focus(3,4),'linked');
 stage({x:NaN,z:1});s.focus(4,10);
 assert.deepEqual(calls,[[20,13,true],[4,10,true]]);
 assert(!Object.hasOwn(s,'focus'));
 const skip=shotDistrict();skip(true);skip()
}
{
 const eye=new T.Vector3(10,5,1),targets=[];
 const lens=new T.OrthographicCamera(-26,26,26,-26,1,118);
 const sky={sun:{shadow:{camera:lens}},sky:{groundColor:new T.Color()},fill:{},fog:{density:.1},outdoorFog:.1,
  shadowGrid:{follow(_,p){targets.push(p.clone())}},
  update(t,h,p,w,s){this.day=1;this.lastHour=h;this.sun.intensity=this.outdoorSun=3;this.sky.intensity=1.4;this.fill.intensity=.1}};
 const renderer={toneMappingExposure:1};
 const view={renderer,sky,detail:true,scale:1,resize(){},commandFocus:[0,1,0]};
 const raw=sky.update,run=photographic(view),weather=fieldSky(sky,null,view);
 run({quality:'high'},0);weather.update({s:{time:1},weather:'clear'},.016);
 for(let i=0;i<10;i++)sky.update(0,23,eye,0,{}, {longitude:113});
 assert.equal(sky.lastHour,10.4);assert(sky.fill.intensity<.34&&sky.sky.intensity<1.57);
 assert.equal(lens.zoom,1);
 for(const d of [12,17,29,42,58,90,140]){
  const prev=lens.zoom;run.subject(d);sky.update(1,12,eye,0,{}, {longitude:113});
  assert(lens.zoom<=prev&&lens.zoom>.47)
 }
 assert.deepEqual(targets.at(-1).toArray(),view.commandFocus);
 run({quality:'low'},0);sky.update(1,12,eye,0,{}, {longitude:113});assert.equal(lens.zoom,1);
 run({quality:'high'},0);sky.update(1,12,eye,0,{}, {longitude:113});assert(lens.zoom<.5);
 weather.dispose();run.dispose();
 assert.equal(lens.zoom,1);assert.equal(view.scale,1);assert.equal(renderer.toneMappingExposure,1);assert.equal(sky.update,raw)
}
console.log('PASS daylight ratios, shadow tracking, canopy height and host restoration')
