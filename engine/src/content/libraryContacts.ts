// SPDX-License-Identifier: MIT
import type {ContactPage,ContactRow,SurfaceData} from './surface'
import {LibraryContacts} from './libraryContactShape'
import {archives} from './libraryArchives'
import {entrance} from './libraryEntrance'
import {reading} from './libraryReading'
import {terrace} from './libraryTerrace'
import {furnishings} from './libraryFurnishings'

export function mountLibrary(s:SurfaceData,attach:(bounds:ContactRow,page:ContactPage)=>void){
  const g=new LibraryContacts(s.shape.tile)
  // R60 entrance and 1B are registered to this exact survey of the stairs.
  const flight=s.layers?.source('surface.ascent-library.-16.0')
  if(flight?.sha256==='93b164a63a869ebf8b4309fea223880696769fe100a4f11634ee266e33cdfd32'){
    // The marble apron extends past both ends of the recessed doorway.
    g.floor(10.67,15,13.30,15.45,8.73)
    g.floor(-15,-10.67,13.30,15.45,8.73)
    entrance(g)
    reading(g)
    terrace(g)
    furnishings(g)
  }
  archives(g,s)
  g.mount(s,attach)
}
