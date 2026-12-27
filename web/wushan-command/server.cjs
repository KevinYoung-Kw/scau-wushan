'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const gzip=require('node:util').promisify(require('node:zlib').gzip);
const { randomInt, randomBytes } = require('node:crypto');

const shared=require('./base.cjs');
shared.open();
const market=process.env.WUSHAN_MARKET_ENGINE&&path.resolve(process.env.WUSHAN_MARKET_ENGINE);
const campus=market&&path.join(market,'dist/worlds/campus');
const catalog=market&&path.join(market,'local/market/v1');
let known,mtime;
function allowed(name){
 const meta=path.join(campus,'meta.json');
 const stamp=fs.statSync(meta).mtimeMs;
 if(mtime!==stamp){
  known=new Map(Object.entries(JSON.parse(fs.readFileSync(meta,'utf8')).artifacts));mtime=stamp
 }
 return known.has(name)
}
const roots = ['dist/worlds/campus', '../site'].map(name => path.resolve(__dirname, name));
const mime = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json', '.txt':'text/plain; charset=utf-8',
  '.wspack':'application/octet-stream','.gz':'application/octet-stream', '.air':'application/octet-stream','.dat':'application/octet-stream','.bin':'application/octet-stream', '.wsp':'application/octet-stream',
  '.hdr':'image/vnd.radiance', '.exr':'image/x-exr', '.ktx2':'image/ktx2', '.mjs':'text/javascript; charset=utf-8',
  '.glb':'model/gltf-binary', '.gltf':'model/gltf+json', '.avif':'image/avif', '.jpeg':'image/jpeg',
  '.wasm':'application/wasm', '.webp':'image/webp', '.jpg':'image/jpeg', '.png':'image/png',
  '.svg':'image/svg+xml', '.woff2':'font/woff2', '.mp4':'video/mp4', '.webm':'video/webm', '.ogg':'audio/ogg', '.wav':'audio/wav'
};
function locate(url) {
  const route = decodeURIComponent(url.split('?')[0]);
  const name = route === '/' ? 'index.html' : route.slice(1);
  if (!route.startsWith('/') || /[:\\\0]/.test(name) ||
      name.split('/').some(p => !p || p.startsWith('.') || /[. ]$/.test(p))) return;
  const store=market&&name.startsWith('market/v1/');
  if(market&&(store?!/^market\/v1\/(?:catalog\.json|[a-z][a-z0-9.-]*\.[0-9a-f]{64}\.(?:wspack|svg))$/.test(name):!allowed(name)))return;
  const sub=store?name.slice(10):name;
  for (const root of market?[store?catalog:campus]:roots) {
    try {
      const filename = fs.realpathSync.native(path.join(root, sub));
      if (!filename.startsWith(fs.realpathSync.native(root) + path.sep)) continue;
      const stat = fs.statSync(filename);
      if (stat.isFile()) return { filename, size:stat.size, stamp:stat.mtimeMs, store };
    } catch {}
  }
  if(!market)return shared.file(name);
  // A market build can opt into individual R3 assets only after each
  // uncompressed byte stream has been checked against the host manifest.
  if(!store&&known.get(name)?.sharedR3===true)return shared.file(name);
}
// Deflate a small allowlist once per build, never inside the simulation tick.
// An asset with a .gz extension is already encoded game data.
const packed=new Map();
async function compress(file){
 const key=file.filename,stamp=file.stamp||'archive';
 const cached=packed.get(key);
 if(cached?.stamp===stamp)return cached.data;
 if(packed.size>=12)packed.delete(packed.keys().next().value);
 const data=(async()=>{
  const raw=file.read?file.read():await fs.promises.readFile(key);
  return gzip(raw,{level:4})
 })();
 packed.set(key,{data,stamp});
 try{return await data}
 catch(error){if(packed.get(key)?.data===data)packed.delete(key);throw error}
}
const server = http.createServer(async(req,res) => {
  const fail = status => { res.writeHead(status); res.end(); };
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
  if(req.url==='/command-capabilities'){
    res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json'});
    return res.end(JSON.stringify({wushanCommand:4,rooms:true}))
  }
  let file;
  try { file = locate(req.url); } catch { return fail(400); }
  if (!file) return fail(404);
  const {filename}=file;
  const accept=(req.headers['accept-encoding']||'').split(',').some(v=>/^\s*gzip\s*(?:;\s*q=([\d.]+))?\s*$/i.test(v)&&!/\bq=0(?:\.0*)?\s*$/i.test(v));
  const allow=!req.headers.range&&file.size>=4096&&file.size<=48*1024*1024&&/\.(?:js|html|css|json|bin|dat|air|wspack)$/i.test(filename);
  const zipped=allow&&accept&&!file.read&&fs.existsSync(filename+'.gz');
  let buffer;
  if(allow)res.setHeader('Vary','Accept-Encoding');
  if(allow&&accept&&!zipped){
   try{buffer=await compress(file)}catch(e){console.warn('Compression unavailable',e.message)}
   if(res.destroyed)return
  }
  const size=buffer?buffer.length:zipped?fs.statSync(filename+'.gz').size:file.size;
  if(zipped||buffer)res.setHeader('Content-Encoding','gzip');
  // .gz files are bytes of game data, verified and decompressed by the engine.
  res.setHeader('Content-Type', mime[path.extname(filename)] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', /[./\\][0-9a-f]{12,16}\./.test(filename)
    ? 'private, max-age=31536000, immutable' : 'no-store, no-cache, must-revalidate');
  if(!market&&/(?:^|[\\/])(?:radar\.webp|asphalt-01-pbr\.webp|park-parking\.hdr)$/.test(filename))res.setHeader('Cache-Control','private, max-age=86400');
  if(file.store)res.setHeader('Cache-Control','no-store');
  res.setHeader('Accept-Ranges','bytes');
  let start = 0, end = size - 1;
  if (req.headers.range) {
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (r && (r[1] || r[2])) {
      start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
      if (r[1] && r[2]) end = Math.min(end, Number(r[2]));
    } else start = size;
    if (start > end) { res.setHeader('Content-Range', 'bytes */'+size); return fail(416); }
    res.statusCode = 206;
    res.setHeader('Content-Range', 'bytes '+start+'-'+end+'/'+size);
  }
  res.setHeader('Content-Length', end - start + 1);
  if (req.method === 'HEAD' || !size) return res.end();
  if(buffer)return res.end(buffer);
  if(file.read){
    try{return res.end(file.read().subarray(start,end+1))}
    catch(e){console.error('Asset read failed',e);res.destroy();return}
  }
  const stream = fs.createReadStream(zipped?filename+'.gz':filename,{start,end});
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
});

const rooms = new Map();
const disconnectMs = 60_000;
let sim, sockets;
function send(ws, data) {
  if (ws?.readyState !== 1) return;
  if (ws.bufferedAmount > 2*1024*1024) return ws.terminate();
  ws.send(JSON.stringify(data));
}
function error(ws, message) { send(ws, {type:'error',message}); }
function acknowledge(ws, msg, count, message) {
  const id = Number.isSafeInteger(msg.id) || (typeof msg.id === 'string' && msg.id.length < 128) ? msg.id : null;
  send(ws, {type:'ack', id, count, message});
}
function configFor(value) {
  const {size=4, mode='control', difficulty='normal', field='lake', exercise='standard'} = value ?? {};
  if (!['lake','campus'].includes(field) || ![4,8,12,16,24,32,48].includes(size) || !['control','rotate','eliminate'].includes(mode) ||
      !['easy','normal','hard'].includes(difficulty)) return null;
  return {size,mode,difficulty,field,exercise:exercise==='real'?'real':'standard'};
}
function phase(room) {
  if (room.until.some(Boolean)) return 'paused';
  if (!room.players.every(ws => ws?.readyState === 1)) return 'waiting';
  if (room.s.win !== -1) return 'finished';
  return room.started ? 'running' : 'planning';
}
function publish(room) {
  const p = phase(room);
  const remaining = p === 'paused' ?
    Math.max(0, Math.ceil((Math.min(...room.until.filter(Boolean))-Date.now())/1000)) : 0;
  const frame = {
    type:'state', code:room.code, config:room.config, phase:p,
    ready:p !== 'waiting' && p !== 'paused', prepared:room.prepared, again:room.again, remaining
  };
  room.players.forEach((ws,team) => {
    if (ws?.readyState !== 1) return;
    // Back-pressure must not commit a baseline for a frame we never sent.
    if (ws.bufferedAmount > 512*1024) { ws.keyframe = true; return; }
    const visible = sim.perspective(room.s,team);
    const view = {...frame,team,token:room.tokens[team],pending:sim.pendingCount(room.s,team),s:visible};
    send(ws,ws.encode ? ws.encode(view,ws.keyframe) : view);
    ws.keyframe = false;
  });
}
function dissolve(room, message) {
  rooms.delete(room.code);
  for (const ws of room.players) if (ws) {
    ws.room = null;
    error(ws, message);
    ws.close(1000);
  }
}
function reset(room) {
  room.s = sim.init({...room.config});
  room.started = false;
  for (const player of room.players) if (player) player.keyframe = true;
  room.again = [false,false];
  room.prepared = [false,false];
  publish(room);
}
function vacate(room, team) {
  room.players[team] = room.tokens[team] = null;
  room.until[team] = 0;
  if (team === 0) dissolve(room,'房主已离开，房间已关闭');
  else {
    try { reset(room); } catch { dissolve(room,'重置房间失败'); }
  }
}
function detach(ws, voluntary) {
  const room = ws.room;
  if (!room || room.players[ws.team] !== ws) return;
  ws.room = null;
  if (voluntary) return vacate(room,ws.team);
  // An interrupted seat remains reserved. Never replace the missing player with AI.
  room.players[ws.team] = null;
  room.until[ws.team] = Date.now() + disconnectMs;
  publish(room);
}
function enter(ws,msg) {
  let room, team;
  if (msg?.type === 'create') {
    const config = configFor(msg.config);
    if (!config) return error(ws,'无效的对局配置');
    if (rooms.size >= 16) return error(ws,'房间已满，请稍后重试');
    sim ??= require('./sim.cjs');
    let code;
    do { code = String(randomInt(100000,1000000)); } while (rooms.has(code));
    room = {
      code, config, s:sim.init({...config}), players:[null,null], tokens:[null,null],
      until:[0,0], started:false, prepared:[false,false], again:[false,false]
    };
    rooms.set(code,room);
    team = 0;
  } else if (msg?.type === 'join' || msg?.type === 'resume') {
    room = rooms.get(String(msg.code));
    if (!room) return error(ws,'找不到该房间，请检查六位房间号');
    if (msg.type === 'resume') {
      team = typeof msg.token === 'string' ? room.tokens.indexOf(msg.token) : -1;
      if (team < 0 || (room.until[team] && room.until[team] <= Date.now()))
        return error(ws,'重连凭证已失效，请重新加入');
      // A reload may reconnect before the old TCP connection finishes closing.
      const previous = room.players[team];
      if (previous) {
        previous.room = null;
        previous.close(4001,'reconnected');
      }
    } else {
      if (room.tokens[1]) return error(ws,'该房间已有两位玩家');
      if (room.players[0]?.readyState !== 1) return error(ws,'房主暂时离线，请稍后重试');
      team = 1;
    }
  } else return error(ws,'请先创建或加入房间');
  room.players[team] = ws;
  room.tokens[team] ??= randomBytes(24).toString('base64url');
  room.until[team] = 0;
  ws.team = team;
  ws.room = room;
  ws.encode = msg.protocol === 4 ? sim.encoder() : null;
  publish(room);
}
function command(ws,msg) {
  const room = ws.room;
  const p = room && phase(room);
  if (p !== 'planning' && p !== 'running')
    return acknowledge(ws,msg,0,p === 'finished' ? '本局已结束' : '请等待双方上线');
  if (p === 'planning' && room.prepared[ws.team])
    return acknowledge(ws,msg,0,'已准备，请先取消准备再调整指令');
  const o = msg.o;
  if (o?.mode === 'deploy' && (p !== 'planning' || room.s.time !== 0))
    return acknowledge(ws,msg,0,'仅在部署阶段可以调整初始位置');
  if (!o || typeof o !== 'object' || !Array.isArray(o.ids) || !o.ids.length ||
      o.ids.length > room.config.size || !o.ids.every(Number.isSafeInteger))
    return acknowledge(ws,msg,0,'请选择己方编队');
  // The player controls only their seat. The simulation checks unit ownership,
  // visibility, orders, reachability and damage against authoritative geometry.
  const count = sim.order(room.s, ws.team, o);
  if (count > 0) return acknowledge(ws,msg,count,o.mode==='rush'?(o.action==='land'?'本轮已优先补员':'本轮已优先整备飞机'):o.mode==='line'?'沿线分配 '+count+' / '+o.ids.length+' 队':o.mode==='op'?(o.action==='recall'?'临时增援已归建':count+' 队前往限时目标'):o.mode==='defense'?(o.action==='guard'?'支援车转为专职防空':'恢复自动防空'):o.mode==='air'?({return:'已下达返航指令',drop:'F-16C 投弹任务已下达',hunt:'直升机对地任务已下达',quiet:'直升机射击许可已更新',patrol:'巡查区已更新'})[o.action]:'已下令 '+count+' 队');
  const message = o.mode === 'breach' ? '请选择射程内可见的墙面' :
    o.mode === 'target' ? '当前目标不可见或无法锁定' : '无法执行，保留原令';
  acknowledge(ws,msg,0,message);
}
function handle(ws,msg) {
  if (msg?.type === 'ping' && Number.isSafeInteger(msg.id))
    return send(ws,{type:'pong',id:msg.id});
  if (msg?.type === 'leave') { detach(ws,true); ws.close(1000); return; }
  if (msg?.type === 'order') return command(ws,msg);
  const room = ws.room;
  if (!room) return enter(ws,msg);
  if (msg?.type === 'resync') {
    if (ws.encode && (!ws.lastSync || Date.now()-ws.lastSync>=300)) {
      ws.keyframe = true;
      ws.lastSync = Date.now();
    }
    return;
  }
  const p = phase(room);
  if (msg?.type === 'ready' && p === 'planning') {
    room.prepared[ws.team] = msg.value !== false;
    publish(room);
  } else if (msg?.type === 'again' && p === 'finished') {
    room.again[ws.team] = true;
    if (room.again.every(Boolean)) reset(room);
    else publish(room);
  }
}
function accept(ws) {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => ws.terminate());
  ws.on('close', () => detach(ws,false));
  let allowance = 16, last = Date.now();
  ws.on('message', (bytes,binary) => {
    if (binary || ws.readyState !== 1) return;
    let data;
    try { data = JSON.parse(bytes.toString()); } catch { return error(ws,'无效消息'); }
    if (data?.type === 'order') {
      const now = Date.now();
      allowance = Math.min(16, allowance + (now - last)/100);
      last = now;
      if (allowance < 1) return acknowledge(ws,data,0,'操作过快，请稍后再试');
      allowance--;
    }
    try { handle(ws,data); } catch (err) {
      console.error('Room request failed',err);
      if (data?.type === 'order') return acknowledge(ws,data,0,'指令未执行，请重试');
      error(ws,'无法执行请求，请确认对战模块已安装');
    }
  });
}
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/room' || (req.headers.origin && req.headers.origin !== 'http://'+req.headers.host))
    return socket.destroy();
  try {
    sockets ??= new (require('ws').WebSocketServer)({noServer:true,maxPayload:8192,perMessageDeflate:false});
    sockets.handleUpgrade(req,socket,head,accept);
  } catch (err) { console.error(err); socket.destroy(); }
});
let ticks = 0;
setInterval(() => {
  ticks++;
  for (const room of rooms.values()) {
    try {
      const now = Date.now();
      if (room.until[0] && room.until[0] <= now) {
        vacate(room,0);
        continue;
      }
      if (room.until[1] && room.until[1] <= now) vacate(room,1);
      const p = phase(room);
      if (p === 'running') {
        // step() already pumps the bounded work queue during play.
        sim.step(room.s, .05, false);
        if ((ticks-room.startTick)%2 === 0 || room.s.win !== -1) publish(room);
        continue;
      } else if (p === 'planning' || p === 'waiting') {
        // Never run navigation inside the WebSocket message handler. Both
        // flags may already be set while the final formation is being planned.
        sim.pump(room.s);
        if (p === 'planning' && room.prepared.every(Boolean) && !sim.pendingCount(room.s)) {
          room.started = true;
          room.startTick = ticks;
          // Publish the same T=0 snapshot to both players before the first step.
          publish(room);
          continue;
        }
      }
      if (ticks%2 === 0) publish(room);
    } catch (err) { console.error('Room failed', err); dissolve(room,'推演中断，请重新建房'); }
  }
},50).unref();
setInterval(() => {
  if (sockets) for (const ws of sockets.clients) {
    if (!ws.alive) ws.terminate();
    else if (ws.readyState === 1) { ws.alive = false; ws.ping(); }
  }
},5000).unref();
const lan = process.argv.includes('--lan');
server.listen(Number(process.env.PORT || (lan?4412:4410)),lan ? '0.0.0.0' : '127.0.0.1',() => {
  const port = server.address().port;
  console.log('http://127.0.0.1:'+port+'/');
  if (lan) for (const addresses of Object.values(os.networkInterfaces()))
    for (const a of addresses) if (a.family === 'IPv4' && !a.internal) console.log('LAN http://'+a.address+':'+port+'/');
});

