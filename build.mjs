import {mkdir,readFile,writeFile} from 'node:fs/promises';

let origin='';
if (process.env.RIVER_API_ORIGIN) {
  const url = new URL(process.env.RIVER_API_ORIGIN);
  if (url.protocol!=='https:' || url.href!==url.origin+'/') throw Error('RIVER_API_ORIGIN must be an HTTPS origin');
  origin=url.origin;
}
const read=name=>readFile(new URL('worker/'+name,import.meta.url),'utf8');
const [html,engine,client,server]=await Promise.all(['index.html','engine.js','client.js','server.js'].map(read));
await mkdir('dist',{recursive:true});
await Promise.all([
  writeFile('dist/.nojekyll',''),
  writeFile('dist/index.html',html.replace('src="/game.js"','src="./game.js"')),
  writeFile('dist/game.js','const apiOrigin='+JSON.stringify(origin)+';\n'+engine+'\n'+client),
  writeFile('dist/worker.mjs','const page="";\nconst client="";\n'+engine+'\n'+server)
]);
