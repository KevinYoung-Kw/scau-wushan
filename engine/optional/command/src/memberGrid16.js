// SPDX-License-Identifier: MIT
// Simulation-local spatial bins shared by movement, observation and
// placement. The owning step rebuilds the linked lists from live people.
// This module deliberately owns no actors, visibility or matching rules.
export const cell=(x,z)=>Math.floor(x/4.65)*4096+Math.floor(z/4.65);
export const neighbours=Object.freeze([0,1,-1,4096,4095,4097,-4096,-4095,-4097]);
