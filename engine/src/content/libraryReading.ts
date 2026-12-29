// SPDX-License-Identifier: MIT
import type {LibraryContacts} from './libraryContactShape'

// Main library, east gallery and reading room 1B. The signed entrance
// floor ends at x=16.80. The tiled finish continues through the open bay
// and turns south into 1B, 17 mm above the structural slab.
export function reading(g:LibraryContacts){
  const tile=8.752,low=8.71,top=12.664
  g.floor(16.79,46.88,-7.646,3.71,tile)
  g.floor(29.707,46.88,3.71,23.04,tile)

  // The west end opens to the hall. Keep the five freestanding piers
  // separate so both sides of the row remain walkable.
  for(const x of [17.984,23.994,30.048,36.082,42.09]){
    g.box(x-.253,x+.253,-6.216,-5.703,low,12.559)
    g.box(x-.274,x+.274,-6.234,-5.685,low,9.168)
  }
  g.box(16.696,47.036,-7.823,-7.614,low,top)
  g.box(46.88,47.036,-7.614,23.04,low,top)
  g.box(29.42,47.036,23.04,23.22,low,top)
  // Continuous sill below the four glazed bays on the west side.
  g.box(29.42,29.708,3.71,23.04,low,12.592)
  g.box(16.70,29.708,3.71,3.94,low,top)
  g.box(29.708,38.484,3.71,3.811,low,top)
  g.box(40.98,46.88,3.71,3.811,low,top)

  // The leaves open into the room. The clear opening between their
  // timber stiles is 2.264 m wide, with 2.446 m below the lintel.
  g.box(38.424,41.036,3.627,3.905,11.198,top)
  g.box(38.424,38.556,3.635,3.919,low,11.198)
  g.box(40.904,41.036,3.635,3.919,low,11.198)
  g.box(38.525,38.598,3.814,4.876,8.771,11.201)
  g.box(40.862,40.935,3.814,4.876,8.771,11.201)

  // Framed exhibition panels stand proud of the south walls.
  for(const x of [17.377,21.832,25.938])
    g.box(x,x+3.074,3.46,3.595,9.356,11.336)
  for(const x of [37.948,39.126,40.305])
    g.box(x,x+1.085,22.8,22.996,9.743,11.133)
}
