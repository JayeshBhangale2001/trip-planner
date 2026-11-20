import { normalize } from './normalize.mjs';
import { JSDOM } from 'jsdom';
const dom=new JSDOM('<!doctype html><html><body></body></html>');
for(const name of ['window','document','DOMParser','XMLSerializer','HTMLElement','SVGElement','Element','Node','navigator'])Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
const {parseMermaidToExcalidraw}=await import('@excalidraw/mermaid-to-excalidraw');
export async function convert(source){
 if(typeof source!=='string'||source.length>32768)throw Error('Mermaid source is limited to 32 KB.');
 // Keep user-defined links as data. Do not execute Mermaid click callbacks or fetch resources.
 if(/\b(?:click|href)\b[^\n]*(?:javascript:|callback|call\s)/i.test(source))throw Error('Executable diagram links are not allowed.');
 const {elements,files}=await parseMermaidToExcalidraw(source,{elbow:true});
 if(elements.length>2000)throw Error('Diagram exceeds 2000 elements.');
 return {type:'excalidraw',version:2,source:'Mindspace',elements:normalize(elements),appState:{viewBackgroundColor:'#ffffff'},files:files??{},mindspace:{mermaid:source}};
}
if(process.argv[1]?.endsWith('/engine.mjs')){let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>40000)throw Error('Input too large.');}try{process.stdout.write(JSON.stringify(await convert(JSON.parse(input).source)));}catch(e){process.stderr.write(String(e.message));process.exitCode=1;}}
