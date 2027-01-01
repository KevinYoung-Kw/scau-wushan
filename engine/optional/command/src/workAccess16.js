// SPDX-License-Identifier: MIT
// Shared footprint and approach contract. The path planner and the
// construction tick agree on whether an anchor can service this project.
export const gap=(b,x,z)=>Math.hypot(Math.max(0,Math.abs(b.x-x)-b.dx),Math.max(0,Math.abs(b.z-z)-b.dz));
export function workReach(P,s,b,x,z){
 const d=gap(b,x,z);
 return d<6.6&&d>.64&&!P.hit(x,P.height(x,z)+1,z,b.x,b.y+1,b.z,s.damage)
}
