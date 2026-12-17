// B12A test adapter. No listener, deployment configuration or production mode.
import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import Ajv from 'ajv';
import contract from '../../../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};

const ajv = new Ajv({ownProperties:true});
ajv.addSchema(contract.schemas,'wire');
const routes = contract.routes.map(r=>({...r, match:new RegExp(r.pathPattern)}));
const valid = (name,value)=>ajv.getSchema('wire#/definitions/'+name)(value);
const digest = bytes=>createHash('sha256').update(bytes).digest('hex');
const random = ()=>randomBytes(32).toString('hex');
const cookie = '__Host-rhino_guest';
const headerNames = ['content-type','x-rhino-gateway','x-rhino-csrf','x-rhino-time','x-rhino-nonce'];
const policy = contract.limits;
const schemaError = Symbol('refusal');
function check(condition,status=403){
  if(!condition)throw {[schemaError]:status};
}
function consume(window,now,limit){
  if(now>=window.until){window.count=0;window.until=now+60000;}
  check(++window.count<=limit,429);
}
async function read(req,route){
  const type = route.input==='bytes'?'application/octet-stream':route.input?'application/json':undefined;
  check(req.headers['content-type']===type && !req.headers['content-encoding'],415);
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    check(size<=route.maxBytes,413);
    chunks.push(chunk);
  }
  if(!route.input)return;
  const bytes=Buffer.concat(chunks);
  if(route.input==='bytes'){
    check(Object.values(contract.generatedSha256).includes(digest(bytes)),422);
    return bytes;
  }
  let obj;
  try{obj=JSON.parse(bytes);}catch{check(false,422);}
  check(Buffer.from(JSON.stringify(obj)).equals(bytes) && valid(route.input,obj),422);
  return obj;
}

// Only explicitly projected successful responses can cross the browser boundary.
export function project(route,value,body,path){
  if(route.output==='bytes'){
    check(digest(value)===contract.generatedSha256[path.split('/').at(-1)],503);
    return value;
  }
  if(route.id==='catalog'){
    value={machines:value.machines.map(({machineKey,title})=>({machineKey,title})),
      maxMachinesPerSubmission:value.maxMachinesPerSubmission};
  }
  check(valid(route.output,value),503);
  if(route.output==='result'){
    const r=value.receipt;
    if(body.receipt)check(body.receipt===r.receiptId,503);
    if(body.kind)check(body.kind===r.kind,503);
    const completed=r.state==='COMPLETED';
    check(r.status===(completed?'RECEIVED_FOR_PRIVATE_REVIEW':r.state==='REJECTED'?'NOT_ACCEPTED':'PROCESSING'),503);
    if(completed && body.kind)check(r.targetCount===(body.machines?.length??1),503);
  }
  return value;
}

export function customerGateway({upstream,shop,authority,now=Date.now,transport=fetch}){
  check(process.env.NODE_ENV!=='production' && contract.profile==='LOCAL_SYNTHETIC_ONLY');
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(upstream));
  check(shop==='https://shop.rhino.test:'+authority.split(':')[1] && /^api\.rhino\.test:\d+$/.test(authority));
  const sessions=new Map(), locks=new Map(), counts=new Map();
  const bootstrapWindow={until:0}; // exact loopback source only
  const current=s=>s && sessions.get(s.key)===s && now()<s.expiresAt;
  const save=(res,s)=>{
    const token=random();
    if(s.key)sessions.delete(s.key);
    s.key=digest(token);
    s.csrf=random();
    sessions.set(s.key,s);
    res.setHeader('Set-Cookie',cookie+'='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+Math.floor((s.expiresAt-now())/1000));
  };
  const sessionCookie=(response,name)=>{
    const value=response.headers.get('set-cookie')?.split(';')[0];
    check(new RegExp('^'+name+'=[0-9a-f]{64}$').test(value),503);
    return value;
  };
  async function initialize(res){
    // Replace only this fixture bridge with private bootstrap operations after review.
    const start=now();
    const get=async(path,name)=>{
      const r=await transport(upstream+path,{redirect:'error',signal:AbortSignal.timeout(10000)});
      await r.body?.cancel();
      check(r.ok,503);
      return sessionCookie(r,name);
    };
    const f4=await get('/pages/support','rhino_f4');
    const f5=await get('/pages/request-status','rhino_f5');
    check(sessions.size<policy.sessionCapacity,429);
    const s={f4,f5,expiresAt:start+1000*contract.sessionSeconds,nonces:new Map(),window:{until:0}};
    save(res,s);
    return s;
  }
  async function forward(route,path,body,s,res,sessionKey){
    const headers={Origin:upstream,Cookie:s.f4+'; '+s.f5};
    if(route.input)headers['Content-Type']=route.input==='bytes'?'application/octet-stream':'application/json';
    const r=await transport(upstream+path,{method:route.method,headers,redirect:'error',
      body:route.input==='bytes'?body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(!route.success.includes(r.status)){
      await r.body?.cancel();
      const code=r.status===400?422:r.status;
      check(false,[403,404,409,413,415,422,429].includes(code)?code:503);
    }
    const data=route.output==='bytes'?Buffer.from(await r.arrayBuffer()):await r.json();
    check(current(s) && s.key===sessionKey);
    const value=project(route,data,body,path);
    if(route.id==='verify'){
      s.f5=sessionCookie(r,'rhino_f5');
      save(res,s);
    }
    return [r.status,value];
  }

  async function handle(req,res){
    let id='unknown';
    const send=(status,value)=>{
      const key=id+' '+status;
      counts.set(key,(counts.get(key)??0)+1);
      res.statusCode=status;
      if(status===204)return res.end();
      res.setHeader('Content-Type',Buffer.isBuffer(value)?'application/octet-stream':'application/json');
      res.end(Buffer.isBuffer(value)?value:JSON.stringify(value));
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Vary','Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
    try{
      const h=req.headers;
      check(req.socket.encrypted && req.socket.remoteAddress==='127.0.0.1' && h.host===authority && h.origin===shop);
      check(!['authorization','proxy-authorization','x-http-method-override','x-method-override','x-http-method'].some(k=>k in h));
      res.setHeader('Access-Control-Allow-Origin',shop);
      res.setHeader('Access-Control-Allow-Credentials','true');
      const preflight=req.method==='OPTIONS';
      const method=preflight?h['access-control-request-method']:req.method;
      const route=routes.find(r=>r.method===method && r.match.test(req.url));
      check(route,404);
      id=route.id;
      if(preflight){
        const names=(h['access-control-request-headers']??'').toLowerCase().split(',').map(x=>x.trim());
        check(names.every(n=>headerNames.includes(n)));
        res.setHeader('Access-Control-Allow-Methods',method);
        res.setHeader('Access-Control-Allow-Headers',headerNames.join(', '));
        return send(204);
      }
      check(h['x-rhino-gateway']===contract.version);
      const time=now();
      for(const [key,s] of sessions)if(time>=s.expiresAt)sessions.delete(key);
      const tokens=(h.cookie??'').split(/;\s*/).filter(x=>x.startsWith(cookie+'='));
      check(tokens.length<=1);
      let s=sessions.get(digest(tokens[0]?.slice(cookie.length+1)??''));
      if(id==='bootstrap'){
        consume(bootstrapWindow,time,policy.bootstrapPerMinutePerSource);
        await read(req,route);
        if(!current(s))s=await initialize(res);
        return send(200,{csrf:s.csrf,expiresAt:s.expiresAt});
      }
      check(current(s));
      const sessionKey=s.key;
      consume(s.window,time,policy.attemptsPerMinutePerSession);
      const stamp=h['x-rhino-time'],nonce=h['x-rhino-nonce'],csrf=h['x-rhino-csrf'];
      const skew=contract.skewSeconds*1000;
      check(/^\d{13}$/.test(stamp) && Math.abs(time-Number(stamp))<=skew);
      check(/^[a-f0-9]{64}$/.test(csrf) && timingSafeEqual(Buffer.from(csrf),Buffer.from(s.csrf)));
      for(const [n,until] of s.nonces)if(until<time)s.nonces.delete(n);
      check(/^[a-f0-9]{32}$/.test(nonce) && !s.nonces.has(nonce));
      s.nonces.set(nonce,Number(stamp)+skew);
      const body=await read(req,route);
      const assertCurrent=()=>check(current(s) && s.key===sessionKey && Math.abs(now()-Number(stamp))<=skew);
      assertCurrent();
      if(id==='revoke'){
        sessions.delete(sessionKey);
        res.setHeader('Set-Cookie',cookie+'=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
        return send(204);
      }
      const key=body?.idempotencyKey;
      // This mutex is only for single-runtime scheduling. D1 owns durable deduplication.
      const run=async()=>{
        assertCurrent();
        return forward(route,req.url,body,s,res,sessionKey);
      };
      if(!key)return send(...await run());
      const work=(locks.get(key)??Promise.resolve()).then(run,run);
      locks.set(key,work);
      try{return send(...await work);}
      finally{if(locks.get(key)===work)locks.delete(key);}
    }catch(err){
      send(err?.[schemaError]??503,{code:'UNAVAILABLE'});
    }
  }
  return {handle,metrics:()=>Object.fromEntries(counts)};
}
