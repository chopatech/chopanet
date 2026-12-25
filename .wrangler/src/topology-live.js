// Send only scoped device IDs and status changes, never device names or addresses.
export class TopologyLive {
 constructor(state){this.state=state;}
 async fetch(req){
   if(req.method==='POST'){
     const message=(await req.text())||'changed';
     for(const socket of this.state.getWebSockets()){
       try{socket.send(message);}catch{ /* disconnected */ }
     }
     return new Response(null,{status:204});
   }
   if(req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response(null,{status:426});
   const [client,server]=Object.values(new WebSocketPair());
   this.state.acceptWebSocket(server);
   return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'chopa-live'}});
 }
 webSocketMessage(ws){ws.close(1008,'Read only');}
 webSocketClose(ws){try{ws.close(1000);}catch{}}
 webSocketError(ws){try{ws.close(1011);}catch{}}
}
function room(env,org){
 const rooms=env.TOPOLOGY_LIVE;
 return rooms.get(rooms.idFromName('org-'+org));
}
export async function notifyTopology(env,org,pulse=null){
 if(!env.TOPOLOGY_LIVE)return;
 try{await room(env,org).fetch('https://live.internal/change',{method:'POST',body:pulse?JSON.stringify(pulse):'changed'});}
 catch{console.warn('Topology notification unavailable');}
}
export async function subscribe(req,env,authUser){
 if(!env.TOPOLOGY_LIVE||req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response(null,{status:426});
 if(req.headers.get('Origin')!==new URL(req.url).origin)return new Response(null,{status:403});
 const [protocol,session]=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(x=>x.trim());
 if(protocol!=='chopa-live'||!session?.startsWith('session.'))return new Response(null,{status:401});
 const user=await authUser(new Request(req.url,{headers:{Authorization:'Bearer '+session.slice(8)}}),env);
 if(!user||!['owner','admin','manager','technician'].includes(user.role))return new Response(null,{status:403});
 return room(env,user.org).fetch('https://live.internal/watch',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'chopa-live'}});
}
