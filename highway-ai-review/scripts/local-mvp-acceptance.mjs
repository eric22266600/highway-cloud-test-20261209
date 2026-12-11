import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const base='http://127.0.0.1:38312';
const secret=process.env.HIGHWAY_MVP_TEST_PASSWORD;
if(!secret)throw new Error('缺少獨立測試站的本機憑證');
const evidence=path.resolve('../../evidence');
const corpus='evaluation/corpus/version-pair-v1';
const manifest=JSON.parse(await fs.readFile(corpus+'/manifest.json','utf8'));
const ground=JSON.parse(await fs.readFile(corpus+'/ground-truth.json','utf8'));
const pdf=async(file,folder=corpus)=>fs.readFile(folder+'/pdfs/'+file);
const header='Basic '+Buffer.from('local-reviewer:'+secret).toString('base64');
const report={startedAt:new Date().toISOString(),checks:{}};
const origin=base;
const evidenceFile=path.join(evidence,process.argv.includes('--offline')?'mvp-offline.json':'mvp-e2e.json');
async function req(route,{method='GET',cookie,body,expect=200,auth=true}={}){
 const headers=new Headers({origin});
 if(auth)headers.set('authorization',header);
 if(cookie)headers.set('cookie',cookie);
 if(body&&!(body instanceof FormData)){headers.set('content-type','application/json');body=JSON.stringify(body);}
 const response=await fetch(base+route,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(130000)});
 assert.equal(response.status,expect,route+' '+(response.status===expect?'':(await response.clone().text()).slice(0,300)));
 return response;
}
async function login(email,role){
 return (await req('/api/session',{method:'POST',body:{email,role}})).headers.get('set-cookie').split(';')[0];
}
const upload=(file,values)=>{
 const data=new FormData();
 for(const [key,value] of Object.entries(values))data.set(key,String(value));
 data.set('file',new Blob([file],{type:'application/pdf'}),'fixture.pdf');
 data.set('local_authorized','yes');return data;
};
const post=(route,cookie,body,expect=200)=>req(route,{method:'POST',cookie,body,expect});
const summaries=(data,map)=>data.findings.map(finding=>({id:map[finding.ref_clause_id],risk:finding.risk_level,
 page:finding.vendor_page,kind:finding.ai_evidence?.kind,quote:finding.ai_evidence?.verified_quote}));
async function precheck(projectId,vendor,file,title,submissionId){
 return (await post('/api/submissions/precheck',vendor,upload(file,{project_id:projectId,doc_title:title,ai_consent:'yes',
   ...(submissionId?{submission_id:submissionId}:{})}),201)).json();
}
try{
 const state=await (await req('/api/state')).json();
 assert.equal(state.config.localMvp,true);
 assert.equal(state.config.hasGeminiKey,false);
 const engineer=await login(state.allAccounts[0].engineer_email,'engineer');
 if(process.argv.includes('--offline')){
  const saved=JSON.parse(await fs.readFile(path.join(evidence,'mvp-e2e.json'),'utf8'));
  const vendor=await login(saved.vendorEmail,'vendor');
  const out=await precheck(saved.projectId,vendor,await pdf(manifest.documents[0].file),'合成離線異常案例');
  assert.equal(out.version.analysis_status,'pending');
  assert.equal(out.version.ai_failure,'transport');
  assert.equal(out.usedAi,false);
  await post('/api/submissions/submit',vendor,{version_id:out.version.version_id,submission_id:out.submission.submission_id,replies:{}},409);
  report.checks.modelOffline='PASS';
 }else {
  const tag=crypto.randomUUID().slice(0,8);
  report.vendorEmail='vendor-'+tag+'@local.test';
  await req('/api/local-projects',{method:'POST',expect:401,auth:false,body:{}});
  const project=await (await post('/api/local-projects',engineer,{project_name:'合成工程 '+tag,vendor_name:'合成廠商',vendor_email:report.vendorEmail},201)).json();
  report.projectId=project.project.project_id;
  report.checks.project='PASS';
  const vendor=await login(report.vendorEmail,'vendor');
  const other=await login(state.allAccounts[0].vendor_email,'vendor');
  const rows=manifest.clauses.map(({clauseId,physicalPage,text})=>({clause_number:clauseId,content_text:text,page_number:physicalPage}));
  const contract=await pdf(manifest.contract.file);
  const config={action:'confirm',project_id:report.projectId,doc_name:'合成契約',allow_ai_reference:'yes'};
  await post('/api/contracts',engineer,upload(contract,{...config,clauses:JSON.stringify([{...rows[0],content_text:'錯誤的虛構引文測試'}])}),422);
  report.checks.badQuote='PASS';
  const imported=await (await post('/api/contracts',engineer,upload(contract,{...config,clauses:JSON.stringify(rows)}),201)).json();
  const map=Object.fromEntries(imported.addedClauses.map(c=>[c.clause_id,c.clause_number]));
  await req('/api/files/'+imported.driveFileId,{cookie:other,expect:404});
  await post('/api/local-projects',vendor,{project_name:'越權建檔',vendor_name:'無',vendor_email:report.vendorEmail},403);
  report.checks.crossProject='PASS';
  assert.deepEqual(Buffer.from(await (await req('/api/files/'+imported.driveFileId,{cookie:vendor})).arrayBuffer()),contract);
  const submit=async(data)=> (await post('/api/submissions/submit',vendor,{version_id:data.version.version_id,
    submission_id:data.submission.submission_id,replies:Object.fromEntries(data.findings.filter(x=>x.risk_level==='RED').map(x=>[x.finding_id,'本次以合成案件測試，請於人工覆核時核對缺失。']))})).json();
  const approve=async(data)=> {
   for(const item of data.findings)await req('/api/findings',{method:'PATCH',cookie:engineer,body:{finding_id:item.finding_id,
    engineer_decision:item.risk_level==='RED'?'ADOPT':'REJECT',engineer_comment:item.risk_level==='RED'?'採納合成案件的預審意見，請依契約修正。':''}});
  };
  function compare(data,index){
   assert.equal(data.version.analysis_status,'local-ai');
   assert.equal(data.version.ai_review.model,'highway-local-mvp');
   const truth=ground.cases[index].defects;
   for(const f of report['v'+(index+1)]){
    const expected=truth.find(x=>x.clauseIds.includes(f.id));
    assert.equal(f.risk,expected?'RED':'GREEN',f.id+' risk');
    if(expected) assert.ok(expected.pages.includes(f.page),f.id+' page');
    assert.equal(f.kind,'located');
   }
   assert.equal(report['v'+(index+1)].length,3);
  }
  const v1=await precheck(report.projectId,vendor,await pdf(manifest.documents[0].file),'合成 V1 V2 驗收 '+tag);
  report.v1=summaries(v1,map);report.v1Meta=v1.version.ai_review;
  assert.equal(v1.usedAi,true);
  const sent=await submit(v1);
  assert.equal(sent.formalLabel,'V1');
  await approve(v1);
  const csv=await req('/api/export?format=csv&submission_id='+v1.submission.submission_id+'&version_id='+v1.version.version_id,{cookie:engineer});
  assert.match(await csv.text(),/採納合成案件的預審意見/);
  const docx=await req('/api/export?submission_id='+v1.submission.submission_id+'&version_id='+v1.version.version_id,{cookie:engineer});
  assert.equal(Buffer.from(await docx.arrayBuffer()).subarray(0,2).toString(),'PK');
  const rejected=await (await post('/api/submissions/decision',engineer,{submission_id:v1.submission.submission_id,version_id:v1.version.version_id,action:'reject'})).json();
  assert.equal(rejected.submission.status,'Rejected');
  report.checks.reviewAndExport='PASS';
  const v2=await precheck(report.projectId,vendor,await pdf(manifest.documents[1].file),'合成修正版',v1.submission.submission_id);
  report.v2=summaries(v2,map);report.v2Meta=v2.version.ai_review;
  assert.equal(v2.usedAi,true);
  const revised=await submit(v2);
  assert.equal(revised.formalLabel,'V2');
  assert.equal(revised.diffStatus,'local-ai');
  const latest=await (await req('/api/state',{cookie:engineer})).json();
  report.changes=latest.data.version_diff_logs.filter(x=>x.to_version_id===v2.version.version_id);
  report.checks.locked=latest.data.submission_versions.filter(x=>x.submission_id===v1.submission.submission_id&&x.is_locked).map(x=>x.version_label);
  assert.deepEqual(report.checks.locked,['V1','V2']);
  const insufficient=await precheck(report.projectId,vendor,await pdf('review-02.pdf','evaluation/corpus/page-index-v1'),'合成資料不足案例');
  report.insufficient=summaries(insufficient,map);
  const missing=report.insufficient.find(x=>x.id==='V-P03');
  assert.equal(missing?.kind,'unresolved');
  assert.equal(missing?.page,0);
  report.checks.insufficient='PASS';
  compare(v1,0);compare(v2,1);
  report.checks.truth='PASS';
  assert.deepEqual(report.changes.map(x=>x.fix_status).sort(),['FIXED','UNAUTHORIZED_EDIT','UNFIXED']);
  report.checks.trace='PASS';
 }
}catch(e){report.error=e.message;process.exitCode=1;}finally{
 await fs.writeFile(evidenceFile,JSON.stringify(report,null,2));
 console.log(JSON.stringify({checks:report.checks, v1:report.v1?.map(x=>[x.id,x.risk,x.page]), v2:report.v2?.map(x=>[x.id,x.risk,x.page]),changes:report.changes?.map(x=>x.fix_status), error:report.error}));
}
