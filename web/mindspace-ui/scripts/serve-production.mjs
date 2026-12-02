// Local-only production-build server for browser regressions; no API or credentials.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../dist/mindspace-ui/browser/',import.meta.url));
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.woff':'font/woff'};
createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);let file=resolve(root,'.'+pathname);if(file!==resolve(root)&&!file.startsWith(resolve(root)+sep)){res.writeHead(403).end();return;}
 try{if(!(await stat(file)).isFile())throw Error('not a file');}catch{if(pathname==='/'||pathname==='/design/components'||pathname.startsWith('/v/'))file=resolve(root,'index.html');else{res.writeHead(404).end();return;}}
 const data=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(data);
}catch{res.writeHead(400).end();}}).listen(4323,'127.0.0.1');
