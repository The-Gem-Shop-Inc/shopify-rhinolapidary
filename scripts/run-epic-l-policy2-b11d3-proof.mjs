// Explicit local Docker proof runner. Only manages its own named daemon.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {scannerName,parseScannerVersion,pdfImage} from '../server/epic-l-policy2-lifecycle/inspection-proof.mjs';
const image='clamav/clamav@sha256:cc5dfc094ba3afcec914ce00a860e9263d24ac6625131fc69c943cdd2bae5f56';
const volume='rhino-b11d3-signatures-20261211';
const args=process.argv.slice(2);
if(process.env.NODE_ENV==='production'||args.some(a=>!['--prepare','--review-test','--workspace'].includes(a))||args.includes('--review-test')&&args.includes('--workspace'))throw Error('Local synthetic proof only');
const docker=(argv,{input,timeout=30000,stdio}={})=>spawnSync('docker',argv,{input,timeout,stdio,encoding:'utf8',maxBuffer:1024*1024,windowsHide:true});
function checked(argv,options){const r=docker(argv,options);if(r.status!==0)throw Error('Docker proof step failed: '+argv[0]);return r.stdout;}
checked(['info','--format','{{.ServerVersion}}']);
if(docker(['container','inspect',scannerName]).status===0)throw Error('Existing scanner name; do not replace an unrelated container');
if(args.includes('--prepare')){
  if(docker(['image','inspect',image]).status!==0)checked(['pull',image],{timeout:180000,stdio:'inherit'});
  if(docker(['volume','inspect',volume]).status!==0)checked(['volume','create','--label','purpose=rhino-b11d3-synthetic',volume]);
  const inspected=JSON.parse(checked(['volume','inspect',volume]))[0];
  if(inspected.Labels?.purpose!=='rhino-b11d3-synthetic')throw Error('Unexpected signature volume');
  checked(['run','--rm','--memory','2g','--cpus','1','--pids-limit','128','--mount','type=volume,source='+volume+',target=/var/lib/clamav','--entrypoint','timeout',image,'120','freshclam','--stdout','--datadir=/var/lib/clamav'],{timeout:150000,stdio:'inherit'});
  const df=readFileSync(new URL('./fixtures/epic-l-policy2/b11d3-pdf.Dockerfile',import.meta.url),'utf8');
  checked(['build','--tag',pdfImage,'-'],{input:df,timeout:180000});
}
const metadata=JSON.parse(checked(['volume','inspect',volume]))[0];
if(metadata.Labels?.purpose!=='rhino-b11d3-synthetic')throw Error('Unexpected signature volume');
checked(['image','inspect',pdfImage]);
const config=`DatabaseDirectory /var/lib/clamav
LocalSocket /tmp/rhino-clamd.sock
LocalSocketMode 0600
Foreground yes
User clamav
MaxThreads 1
MaxQueue 2
ReadTimeout 10
CommandReadTimeout 5
StreamMaxLength 10M
MaxFileSize 10M
MaxScanSize 32M
MaxRecursion 8
MaxFiles 100
AlertExceedsMax yes
AlertEncrypted yes
AlertBrokenExecutables yes
SelfCheck 0`;
let owned=false;
try{
  checked(['run','-d','--name',scannerName,'--network','none','--memory','2g','--cpus','1','--pids-limit','128',
    '--health-cmd','clamdscan --config-file=/tmp/rhino-clamd.conf --ping=1:1','--health-interval','30s','--health-timeout','5s','--health-retries','3','--health-start-period','60s',
    '--mount','type=volume,source='+volume+',target=/var/lib/clamav,readonly','--entrypoint','sh',image,'-c',
    "cat >/tmp/rhino-clamd.conf <<'EOF'\n"+config+"\nEOF\nexec clamd --config-file=/tmp/rhino-clamd.conf --fail-if-cvd-older-than=1"]);
  owned=true;
  checked(['exec',scannerName,'clamdscan','--config-file=/tmp/rhino-clamd.conf','--ping=45:1'],{timeout:60000});
  const version=checked(['exec',scannerName,'clamdscan','--config-file=/tmp/rhino-clamd.conf','--version']);
  if(!parseScannerVersion(version))throw Error('Signature freshness gate failed');
  const command=args.includes('--workspace')?['scripts/start-epic-l-policy2-b11d4.mjs']:['--test',args.includes('--review-test')?'scripts/test-epic-l-policy2-b11d4-review.mjs':'scripts/test-epic-l-policy2-b11d3-proof.mjs'];
  const result=spawnSync(process.execPath,command,{stdio:'inherit',...(args.includes('--workspace')?{}:{timeout:240000})});
  if(result.status!==0)throw Error('Synthetic inspection proof failed');
}finally{
  if(owned)checked(['rm','-f',scannerName]);
}
