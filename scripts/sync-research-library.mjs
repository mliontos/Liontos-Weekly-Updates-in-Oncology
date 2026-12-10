// Research Library indexer: include only material already published under weekly/.
// Runs after a weekly issue is committed; does not discover or select papers.
import {existsSync, readFileSync, writeFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

const archivePath='archive/index.html';
const source=readFileSync(archivePath,'utf8');
const marker=source.match(/const data=(\{[\s\S]*?\});\nconst q=/);
if(!marker) throw new Error('Research Library dataset marker not found');
const data=JSON.parse(marker[1]);
const existing=new Set(data.records.map(r=>r.url));
let added=0, anchored=0;
function plain(s) {
  return (s||'').replace(/<script[\s\S]*?<\/script>/gi,'')
    .replace(/<[^>]*>/g,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<')
    .replace(/&gt;/gi,'>').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim();
}
function slug(s) {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65);
}
function guessDisease(t,meta,html,pos) {
  const detail=/<details\b[^>]*class="([^"]*ow-tumour[^"]*)"[^>]*>[\s\S]*?<\/details>/gi;
  for(const m of html.matchAll(detail)) {
    if(pos>=m.index && pos<m.index+m[0].length){
      const c=m[1];return /\bow-gyn\b/.test(c)?0:/\bow-gu\b/.test(c)?1:
        /\bow-gi\b/.test(c)?2:/\bow-breast\b/.test(c)?3:/\bow-lung\b/.test(c)?4:5;
    }
  }
  const s=(t+' '+meta).toLowerCase();
  if(/ovarian|endometr|cervical|hrd|ccne1|hgsoc|hpv vaccin|ωοθηκ|τραχήλ|ενδομητρ/.test(s))return 0;
  if(/mcrpc|nmibc|mibc|bladder|prostate|renal|rcc|cystect|urothel|intravesical|kidney|ουροθηλ|προστάτ/.test(s))return 1;
  if(/gastric|colorectal|colonosc|pancrea|biliary|lynch|gastro|cldn18|παγκρεα|παχέος/.test(s))return 2;
  if(/breast|tnbc|docetaxel|olympia|rxponder|fes.pet|trastuzumab|μαστό/.test(s))return 3;
  if(/lung|nsclc|sclc|egfr|afatinib|osimertinib|lurbinectedin|lagoon|tarlatamab|synstar|πνεύμον/.test(s))return 4;
  return 5;
}
function types(title,eye,html,pos){
  const s=(title+' '+eye).toLowerCase();
  if(/fda.*(approval|not approved)|regulatory focus|complete response letter|fda ·/.test(s))return [4];
  if(/systematic review|meta.analysis|narrative review|review |correspondence|living guideline|ανασκόπηση/.test(s))return [3];
  if(/phase iii|phase 3|φάση iii/.test(s))return [0];
  if(/phase (i|ii|ib)|phase 1|phase 2|early.phase|φάση i/.test(s))return [1];
  if(/translational|genomic|molecular|spatial|biomarker|preclinical|μηχανισμ/.test(s))return [2];
  const before=html.slice(0,pos);let index=-1, val=[];
  for(const [key,cat] of [['reviews',3],['early',1],['regulatory',4],['watch',3]]){
    const at=before.lastIndexOf('id="'+key+'"');
    if(at>index){index=at;val=[cat];}
  }
  return val;
}
for(const date of readdirSync('weekly').filter(x=>/^20\d\d-\d\d-\d\d$/.test(x)&&x>='2026-11-22').sort()){
  const greek=join('weekly',date,'index.html'),english=join('weekly',date,'en','index.html');
  const issuePath=existsSync(english)?english:greek;
  if(!existsSync(issuePath))continue;
  let html=readFileSync(issuePath,'utf8');
  const re=/<section\b[^>]*class="[^"]*\bsection\b[^"]*"[^>]*>[\s\S]*?<\/section>/gi;
  let ordinal=0;
  const sections=[];
  html=html.replace(re,whole=>{
    const heading=whole.match(/<(h2|h3)([^>]*)>([\s\S]*?)<\/\1>/i);
    if(!heading)return whole;
    const title=plain(heading[3]);
    if(!title||/^(major clinical trials|no additional selected pivotal publication|5 things|three take-home|sclc: from nothing|beyond eligibility: who truly benefits)/i.test(title))return whole;
    if(/class="eyebrow">editorial</i.test(whole))return whole;
    const paragraphs=[...whole.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)];
    const para=paragraphs.find(p=>!/(source-note|clinical|smallnote)/i.test(p[1])&&!/^(primary source|πρωτογενής πηγή)/i.test(plain(p[2])));
    const summary=plain(para?.[2]||'').slice(0,520);
    if(!summary||/no new verified/i.test(summary))return whole;
    ordinal++;
    let id=heading[2].match(/\bid="([^"]+)"/i)?.[1];
    if(!id){
      id='library-'+(slug(title)||date+'-study-'+ordinal);
      const used=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]));
      if(used.has(id))id+='-'+ordinal;
      const modified=heading[0].replace(/<(h2|h3)([^>]*)>/, '<$1$2 id="'+id+'">');
      whole=whole.replace(heading[0],modified);anchored++;
    }
    sections.push({id,title,summary,body:whole});
    return whole;
  });
  if(anchored)writeFileSync(issuePath,html,'utf8');
  const base='/weekly/'+date+(issuePath===english?'/en/':'/');
  for(const item of sections){
    const url=base+'#'+item.id;
    if(existing.has(url))continue;
    const pos=html.indexOf(item.body);
    const eye=plain((item.body.match(/<span class="eyebrow">([\s\S]*?)<\/span>/i)||[])[1]||'');
    const note=plain((item.body.match(/<p class="clinical">([\s\S]*?)<\/p>/i)||[])[1]||'');
    const doiMatch=[...item.body.matchAll(/<a\b[^>]*href="(https:\/\/doi\.org\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
      .find(x=>/primary source|πρωτογενής πηγή|original.*report/i.test(plain(x[2])));
    const doi=doiMatch?doiMatch[1].replace(/^https:\/\/doi\.org\//i,''):'';
    const categories=types(item.title,eye,html,pos);
    const r={title:item.title,date,url,summary:item.summary,disease:guessDisease(item.title,eye,html,pos),categories,category:categories.length?categories[0]:null};
    if(doi)r.doi=doi;
    if(eye)r.evidence_note=eye;
    if(note)r.appraisal=note.slice(0,400);
    if(/^(NRG-BR002|NRG-LU002|LAGOON)/i.test(item.title))r.impact=['negative'];
    if(/^KEYNOTE-564/i.test(item.title))r.impact=['practice'];
    data.records.push(r);existing.add(url);added++;
  }
}
if(added){
  writeFileSync(archivePath,source.replace(marker[0],'const data='+JSON.stringify(data)+';\nconst q='),'utf8');
}
console.log('Research Library: '+data.records.length+' indexed records; '+added+' new studies; '+anchored+' newly anchored headings.');
