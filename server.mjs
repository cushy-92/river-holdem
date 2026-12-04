import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './dist/worker.mjs';

const origin=new URL(process.env.RIVER_PAGES_URL).origin;
const db=new DatabaseSync(process.env.RIVER_DB_PATH || 'river.sqlite');
db.exec('PRAGMA journal_mode=WAL');
const exists=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='rooms'").get();
if(!exists) db.exec(readFileSync(new URL('./drizzle/0000_rooms.sql',import.meta.url),'utf8'));
const DB={prepare(sql){
  const stmt=db.prepare(sql);
  return {bind(...values){
    return {first:async()=>stmt.get(...values),run:async()=>({meta:{changes:stmt.run(...values).changes}})};
  }};
}};
createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/health') return res.writeHead(200).end('ok');
  if(!path.startsWith('/api/')) return res.writeHead(404).end();
  if(req.headers.origin!==origin) return res.writeHead(403).end();
  const cors={'Access-Control-Allow-Origin':origin,'Vary':'Origin'};
  if(req.method==='OPTIONS') return res.writeHead(204,{
    ...cors,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type'
  }).end();
  if(req.method!=='POST') return res.writeHead(405,cors).end();
  try {
    let size=0;
    const chunks=[];
    for await(const chunk of req) {
      size+=chunk.length;
      if(size>2048) return res.writeHead(413,cors).end();
      chunks.push(chunk);
    }
    const result=await worker.fetch(new Request('http://localhost'+path,{
      method:'POST',headers:{'Content-Type':'application/json'},body:Buffer.concat(chunks)
    }),{DB});
    res.writeHead(result.status,{...Object.fromEntries(result.headers),...cors});
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(500,cors).end();
  }
}).listen(Number(process.env.PORT||3000));
