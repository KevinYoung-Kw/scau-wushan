// SPDX-License-Identifier: MIT
import type {LibraryContacts} from './libraryContactShape'

// R60 library 1B. Envelopes of the installed L0 caps and L1 uprights,
// in metres east and south of the main entrance axis. Keep the centre
// aisle and the narrow passage to the window tables open end to end.
export function furnishings(g:LibraryContacts){
  const base=8.72
  for(const d of [5.619,7.903,10.303,12.587,14.987,17.271,19.671,21.954]){
    g.box(32.241,38.713,d-.3,d+.3,base,10.902)
    g.box(40.944,46.507,d-.3,d+.3,base,10.902)
  }

  for(const d of [7.157,11.767,16.466,21.172])
    g.box(29.828,31.224,d-.364,d+.364,base,9.501)
  // The third table has just one seat. Use each seat's actual extent
  // rather than a continuous obstacle along the windows.
  for(const [left,right,front,back] of [
    [30.299,30.751,6.262,6.7],[30.259,30.708,7.626,8.063],
    [30.291,30.761,10.862,11.318],[30.244,30.723,12.224,12.688],
    [30.299,30.751,15.57,16.007],
    [30.287,30.762,20.262,20.72],[30.222,30.745,21.598,22.117]
  ])g.box(left,right,front,back,base,9.209)

  // Three low trays at the south end of the stacks.
  g.box(39.774,40.734,21.755,22.465,base,9.659)
}
