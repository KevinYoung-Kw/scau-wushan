// SPDX-License-Identifier: MIT
import type {LibraryContacts} from './libraryContactShape'

// The entrance model measures depth north from the foot of the stairs.
// Convert to the building's south-positive coordinate only at the boundary.
export function entrance(g:LibraryContacts){
  const block=(left:number,right:number,front:number,back:number,top:number,base=8.72)=>
    g.box(left,right,33.8-back,33.8-front,base,top)
  const pair=(inner:number,outer:number,front:number,back:number,top:number,base=8.72)=>{
    block(-outer,-inner,front,back,top,base)
    block(inner,outer,front,back,top,base)
  }

  // Canopy, lintel and recessed sliding doors. Only the centre bay is open.
  block(-11.55,11.55,14.35,18.29,12.51,11.776)
  pair(5.72,6.18,14.32,18.24,11.88,11.626)
  pair(10.54,11,14.32,18.24,11.88,11.626)
  block(-10.66,10.66,18.17,18.42,11.81,11.182)
  block(-10.59,10.59,18.29,20.55,11.94,11.808)
  pair(1.395,10.575,18.31,18.417,11.226)
  pair(1.369,2.699,18.415,18.534,11.226)
  block(9.043,10.319,17.518,18.314,10.726)
  pair(5.59,6.37,17.779,20.373,12.006)
  pair(5.614,6.626,20.426,21.051,20.912)
  pair(10.519,11.481,17.78,18.726,27)
  pair(10.55,10.86,18.159,20.641,12.064)
  pair(13.125,13.735,18.215,18.786,23.603)
  pair(15.275,16.325,18.215,18.786,23.603)
  pair(11.73,16.451,18.73,19.24,12.095)
  pair(10.559,16,19.389,20.01,12.14)
  pair(10.574,16.901,20.328,20.669,21.03)

  // Leave the east passage into 1B open between the two wall ends.
  block(-16.811,-16.563,20.4,50.762,20.974)
  block(16.563,16.8,20.45,30.074,20.974)
  block(16.563,16.8,41.375,50.931,21.28)
  block(-16.796,16.796,50.616,50.794,21.168)
  for(const front of [22.517,27.89,33.425,39.373,45.222]){
    pair(12.25,13.057,front,front+.805,20.89)
  }
  pair(10.08,10.9,44.834,45.625,20.94)
  pair(11.914,16.657,20.521,43.947,12.91,12.522)
  pair(11.787,12.035,20.525,43.947,12.91,12.402)

  // Glazed rails flank six card readers with five clear lanes.
  pair(3.576,11.304,22.61,22.63,9.732)
  for(const x of [.67,2.01,3.35])pair(x-.13,x+.13,21.858,23.302,9.762)
  block(9.12,10.312,23.676,29.046,9.984)
  block(9.292,9.777,29.399,30.297,9.66)
  block(15.49,16.305,23.421,28.987,9.745)
  block(-16.194,-14.678,25.691,28.77,10.966)
  block(-7.82,-7.68,30.479,34.56,10.896)
  block(-5.482,-5.258,30.479,34.56,10.896)
  block(-2.074,2.074,33.77,34.196,10.052)
  pair(.237,1.91,32.984,33.77,10.403)

  // Handrails flank the 27.83 m wide south stair treads.
  // The cylindrical rails rise 4.79 m along the 16.80 m flight.
  for(const side of [-1,1]){
    g.rail(side*14.398,34.052,17.164,5.26,10.076,.045)
    for(const u of [13.93,14.87]){
      g.rail(side*u,34.03,17.23,5.40,10.19,.036)
      for(const y of [4.588,4.79,4.999,5.204])g.rail(side*u,34.03,17.23,y,y+4.79,.018)
    }
  }

  // The inner lintel spans the room above the vestibule, with the
  // 19 individual upper window bays visible from the card readers.
  block(-10.636,10.636,19.067,20.677,12.668,11.89)
  block(-10.636,10.636,19.071,20.674,13.502,12.982)
  for(let i=-9;i<=9;i++){
    const u=Math.abs(i)<=5?i*12.8/11:Math.sign(i)*(6.93+(Math.abs(i)-6)*1.06)
    const half=Math.abs(i)<=5?.582:.53
    block(u-half,u-.074,19.072,20.673,16.142,13.506)
    block(u+.074,u+half,19.072,20.673,16.142,13.506)
  }
  // Upper glazing over the two outer brick bays and the blue sign.
  pair(11.451,16.31,18.78,18.794,22.41,12.074)
  for(const u of [11.44,12.03,12.62,13.21,13.66,14.227,14.794,15.36]){
    pair(u-.038,u+.038,18.534,18.76,22.436,12.054)
  }
  block(9.382,9.514,23.974,28.75,11.666,11.138)

  // The original hall floor ends at the foot of these three risers.
  const tread=(front:number,back:number,y:number)=>g.floor(-16.8,16.8,33.8-back,33.8-front,y)
  tread(41.436,41.804,8.904)
  tread(41.796,42.154,9.056)
  tread(42.146,50.8,9.208)
  block(-.577,1.541,46.826,46.928,11.314,9.208)
  block(-11.706,-7.254,47.968,48.106,11.361,9.208)
  block(-6.611,-1.877,46.981,47.118,11.361,9.208)
  block(5.841,10.333,47.129,47.266,11.361,9.208)
  block(-.446,4.351,48.339,48.476,11.361,9.208)
}
