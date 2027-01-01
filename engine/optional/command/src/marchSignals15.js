// SPDX-License-Identifier: MIT
// The first 21 bits of a pose already encode action, posture and endurance.
// These signals are private to the current seat. They describe live
// assignments, not the last available slot or a guess from low speed.
export const AT_QUEUE=1<<21,MAKING_ROOM=1<<22,AT_WATCH=1<<23;
const target=(p,to)=>to&&p.tx===to.x&&p.tz===to.z;
export function marchSignal(u,p,now){
 if(p.aiming||p.work||p.help||p.runner||p.avoid||p.cover||p.role||p.relocating)return 0;
 if((p.stepAside?.until>now&&target(p,p.stepAside))||
    (p.post?.givingWay&&!p.post.arrived&&target(p,p.post)))return MAKING_ROOM;
 // The queue slot is still reserved while a walker steers past a hull.
 // No parked/queued pose should override this step's actual action.
 if(p.passing16)return 0;
 if(!p.rejoining&&p.waitPlace&&u.stagingAt!=null&&u.stagingAt===p.waitPlace.at&&
    u.flowing&&u.engage<0&&Math.abs(u.v)<.35&&target(p,p.waitPlace))return AT_QUEUE;
 // Show only a confirmed lookout. A stalled approach, a changed target
 // or a walker displaced by a vehicle must not be counted as on post.
 if(p.post?.arrived&&!p.track&&!p.rejoining&&!p.crawling&&!(p.flash>now)&&
    p.speed<=.2&&target(p,p.post)&&(p.x-p.tx)**2+(p.z-p.tz)**2<.5**2)return AT_WATCH;
 return 0
}
