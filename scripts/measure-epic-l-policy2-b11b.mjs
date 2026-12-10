import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { samplePng } from './lib/epic-l-policy2/b11b-fixture.mjs';
import { inspectPng,sha256 } from '../server/epic-l-policy2-lifecycle/evidence-image.mjs';

const run = promisify(execFile);
const path = fileURLToPath(new URL('../tests/fixtures/epic-l-policy2-b11b-image-worker.mjs',import.meta.url));
const {outputFiles} = await build({entryPoints:[path],bundle:true,write:false,format:'esm'});
const runtime = new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,compatibilityDate:'2026-10-30',
  modules:[{type:'ESModule',path,contents:outputFiles[0].text}],bindings:{B11B_IMAGE_FIXTURE:'LOCAL_ONLY'}}));
const sorted=(values)=>values.toSorted((a,b)=>a-b);
const round=(value)=>Number(value.toFixed(2));
try {
  const worker=await runtime.getWorker();
  const sizes=[{width:1024,height:1024},{width:800,height:800,random:true}];
  const stats=[];
  for (const fixture of sizes) {
    const png=samplePng(fixture);
    const samples=[];
    const request=()=>worker.fetch('http://local.test/',{method:'POST',headers:{'X-Fixture-Bytes':String(png.length)},body:png});
    const expected=await sha256(png);
    await (await request()).json();
    for (let i=0;i<6;i++) {
      const start=performance.now();
      const result=await (await request()).json();
      if (result.digest!==expected || result.mediaType!=='image/png') throw new Error(JSON.stringify(result));
      samples.push(performance.now()-start);
    }
    const before=process.memoryUsage();
    const cpuStart=process.cpuUsage();
    for (let i=0;i<6;i++) { await inspectPng(png); await sha256(png); }
    const cpu=process.cpuUsage(cpuStart);
    const after=process.memoryUsage();
    stats.push({bytes:png.length,pixels:fixture.width*fixture.height,workerRoundTripMsMedian:round(sorted(samples)[3]),
      workerRoundTripMsMax:round(Math.max(...samples)),nodeCpuMsMean:round((cpu.user+cpu.system)/6000),
      nodeRssDeltaMiB:round((after.rss-before.rss)/1048576)});
  }
  for (const sample of [samplePng({compressedSuffix:true}),samplePng({overflowBytes:8*1024*1024})]) {
    const response=await worker.fetch('http://local.test/',{method:'POST',headers:{'X-Fixture-Bytes':String(sample.length)},body:sample});
    const body=await response.json();
    if (response.status!==422 || body.code!=='EVIDENCE_INVALID_PNG') throw new Error('Workerd accepted unexpected decompression output.');
  }
  let processCensus;
  if (process.platform==='win32') {
    const {stdout}=await run('powershell.exe',['-NoProfile','-Command',
      'Get-CimInstance Win32_Process -Filter "ParentProcessId='+process.pid+'" | Where-Object { $_.Name -eq "workerd.exe" } | Select-Object WorkingSetSize,KernelModeTime,UserModeTime | ConvertTo-Json -Compress']);
    processCensus=stdout.trim()?JSON.parse(stdout):null;
  }
  console.log(JSON.stringify({samplesPerFixture:6,stats,processCensus},null,2));
} finally {await runtime.dispose();}
