// SPDX-License-Identifier: MIT
import type {LibraryContacts} from './libraryContactShape'

// R60 side ledges and R78 center-lib-west in the same entrance frame.
// Keep the existing plinth contacts and open passage underneath the terrace.
export function terrace(g:LibraryContacts){
  const top=8.872
  // Return strips on either side of the old 8.75 m landing. The west
  // sill steps up to the paved terrace. The exposed east end has no rail.
  g.floor(13.91,15,15.31,17.46,8.73)
  g.floor(13.91,14.655,17.46,17.745,8.73)
  g.floor(14.9,16.9,14.6,17.8,8.74)
  g.floor(-16.9,-13.91,15.572,17.118,top)
  g.floor(-16.9,-14.9,17.118,17.8,8.74)
  // The first tile continues past the raised sill, under the rail ends.
  g.floor(-15,-13.91,17.118,17.46,8.73)
  g.floor(-14.655,-13.91,17.46,17.745,8.73)
  g.floor(-16.9,-14.9,14.6,15.572,8.74)
  g.floor(-15,-13.91,15.31,15.572,8.73)

  // The brick stringers have one more cap than the flight has treads.
  // Follow their faces between the two rails without filling the space below.
  for(const [left,right] of [[-14.915,-13.885],[13.885,14.915]]){
    g.wall(left,17.156,right,17.156,8.243,9.092)
    for(let i=0;i<33;i++){
      const start=17.156+.512*i,end=start+.52
      const y=i===0?9.092:9.1-.146*i
      g.floor(left,right,start,end,y)
      g.wall(left,end,right,end,y-(i===32?.857:.16),y)
      for(const u of [left,right])g.wall(u,start,u,end,y-.857,y)
    }
  }

  // The old brick facade at D=-3.69 is still visible and solid. Only
  // extend the slab up to it, leaving the tree well open to the ground.
  g.floor(-51.42,-45.66,-3.85,5.48,top)
  g.floor(-45.66,-40.6,-3.85,-1.87,top)
  g.floor(-45.66,-40.6,3.17,5.48,top)
  g.floor(-40.6,-17.024,-3.85,5.48,top)
  g.floor(-27.55,-17.024,5.48,13.85,top)
  g.floor(-27.55,-16.899,13.85,17.136,top)
  // R78 rail runs. Meet the next post at each mitre.
  g.wall(-51.34,-3.539,-51.34,5.405,top-.03,top+.987)
  g.wall(-51.34,5.405,-27.482,5.405,top-.03,top+.987)
  g.wall(-27.482,5.405,-27.482,17.05,top-.03,top+.987)
  g.wall(-27.482,17.05,-15.258,17.05,top-.03,top+.987)
  for(const sign of [-1,1]){
    const x=-43.13+sign*2.583,d=.65+sign*2.573
    g.box(x-.1065,x+.1065,-2.005,3.305,top-.06,top+1.052)
    g.box(-45.606,-40.654,d-.1045,d+.1045,top-.06,top+1.052)
  }
  for(let i=0;i<6;i++){
    const x=-49.145+3.44*i
    g.box(x-1.694,x+1.694,4.504,5.308,top-.01,top+.438)
    const post=Math.max(-51.216,Math.min(-17.395,-51.483+6.871*i))
    g.box(post-.293,post+.293,-4.12,-3.403,top-.02,11.845)
  }
}
