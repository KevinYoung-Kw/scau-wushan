// SPDX-License-Identifier: MIT
import type {LibraryContacts} from './libraryContactShape'
import type {SurfaceData} from './surface'

const archivesModel='173e379b5b18124d106c36250190dacd4a9438e59d0c60c60e106235ed213faf'
const infoModel='ba513e6c13879ebee535df74a4d3e479f76c265066e9537656d72c4f7c9ea825'

export function archives(g:LibraryContacts,s:SurfaceData){
  const sites=s.layers?.cuts?.sites
  if(sites?.some(o=>o.asset==='archives'&&o.site==='center-archives'&&o.sha256===archivesModel)){
    // The two glazed bays on each side of the accessible hall have a
    // sill and lintel in the shell, but the glazing between them is absent.
    // Follow each aluminium frame, clear of the west door and balcony.
    for(const [low,high] of [[6.03,8.16],[9.93,12.01],[13.78,15.91]]){
      g.worldWall(-473.72826,-82.18378,-470.04336,-82.94152,low,high)
      g.worldWall(-469.27935,-83.09863,-465.59445,-83.85637,low,high)
    }
    for(const [low,high] of [[6.28,8.16],[10.18,12.01],[14.03,15.91]]){
      g.worldWall(-477.01375,-104.01955,-473.71673,-104.69752,low,high)
      g.worldWall(-472.95272,-104.85463,-469.65570,-105.53261,low,high)
    }
  }
  if(sites?.some(o=>o.asset==='infobldg'&&o.site==='center-info-building'&&o.sha256===infoModel)){
    // West wing corner brickwork. The window backing already blocks
    // the middle of each run. Match the inside and outside of each pier.
    for(const [low,high] of [[5.52,7.62],[9.22,11.32]]){
      g.worldWall(-561.79414,31.34129,-561.48967,32.81007,low,high)
      g.worldWall(-562.20540,31.42655,-561.90093,32.89532,low,high)
      g.worldWall(-558.04714,49.41701,-557.74267,50.88579,low,high)
      g.worldWall(-558.45839,49.50226,-558.15392,50.97104,low,high)
    }
    // The third floor steps back 1.75 m. Keep these faces on the brick
    // piers, leaving the outer rail and south balcony clear.
    g.worldWall(-560.08057,30.98608,-559.77610,32.45485,12.92,15.32)
    g.worldWall(-560.49183,31.07133,-560.18736,32.54011,12.92,15.32)
    g.worldWall(-556.71923,47.20135,-556.41476,48.67012,12.92,15.32)
    g.worldWall(-557.13048,47.28660,-556.82602,48.75538,12.92,15.32)
    // Two short returns on the south face of the west wing, level one.
    g.worldWall(-558.23918,50.55978,-557.11312,50.32635,5.52,7.62)
    g.worldWall(-558.15392,50.97104,-557.02786,50.73761,5.52,7.62)
    g.worldWall(-546.31273,48.08749,-545.43146,47.90481,5.52,7.62)
    g.worldWall(-546.22748,48.49875,-545.34621,48.31606,5.52,7.62)
  }
}
