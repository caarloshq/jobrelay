import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');const hash=b=>createHash('sha256').update(b).digest('hex');
test('builder mantém source skills canônica quando diretório físico é Skills e exclui arquivo desconhecido',t=>{
 const temp=fs.mkdtempSync(path.join(fs.realpathSync(process.env.JOBRELAY_TEST_TMPDIR||os.tmpdir()),'bridge-case-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));const source=path.join(temp,'source');fs.cpSync(repo,source,{recursive:true,filter:p=>!path.relative(repo,p).split(path.sep).some(x=>['.git','node_modules','local','.astro','dist','__pycache__'].includes(x)||x.startsWith('.ponte-layout.'))&&!fs.lstatSync(p).isSymbolicLink()});
 const lower=path.join(source,'skills'),upper=path.join(source,'Skills');if(fs.existsSync(upper)&&fs.statSync(upper).ino!==fs.statSync(lower).ino)fs.renameSync(upper,path.join(source,'legacy-stubs'));fs.renameSync(lower,path.join(source,'case-temporario'));fs.renameSync(path.join(source,'case-temporario'),upper);const unknown=path.join(upper,'anotacao-pessoal.txt');fs.writeFileSync(unknown,'fixture desconhecida que não pode entrar na distribuição');const old=JSON.parse(fs.readFileSync(path.join(source,'vagas/src/compat-layout/conteudo.json')));const expected=old.arquivos.filter(x=>x.nome.startsWith('skills/')).map(x=>x.nome).sort();assert.ok(expected.length>=12);const asset=path.join(temp,'jobrelay.zip');const builder=path.join(source,'core/scripts/materializar-distribuicao.py');execFileSync('python3',[builder,source,path.join(temp,'prepared'),asset,'--preparar']);const current=JSON.parse(fs.readFileSync(path.join(source,'vagas/src/compat-layout/conteudo.json')));assert.deepEqual(current.arquivos.filter(x=>x.nome.startsWith('skills/')).map(x=>x.nome).sort(),expected);assert.equal(current.arquivos.some(x=>x.nome.endsWith('anotacao-pessoal.txt')),false);assert.match(fs.readFileSync(unknown,'utf8'),/fixture desconhecida/);const before=hash(fs.readFileSync(path.join(source,'vagas/src/compat-layout/conteudo.json')));const second=path.join(temp,'puro.zip');execFileSync('python3',[builder,source,path.join(temp,'puro'),second]);assert.equal(hash(fs.readFileSync(path.join(source,'vagas/src/compat-layout/conteudo.json'))),before);assert.equal(hash(fs.readFileSync(asset)),hash(fs.readFileSync(second)));
 assert.equal(current.arquivos.some(x => x.nome === 'CURRENT-CONTEXT.md'), false);
 assert.ok(current.arquivos.some(x => x.nome === 'skills/painel/SKILL.md'));
 const legado = current.arquivos.find(x => x.nome === 'core/config/compat-153.json');
 const historico = JSON.parse(Buffer.from(legado.conteudo, 'base64').toString('utf8'));
 for (const lista of [historico, current.anteriores]) {
   assert.equal(lista.some(item => item.nome.toLowerCase() === 'current-context.md'), false,
     'A base de compatibilidade não pode incluir contexto local');
 }
 for (const pasta of ['prepared', 'puro']) {
   const raiz = path.join(temp, pasta);
   assert.equal(fs.existsSync(path.join(raiz, 'CURRENT-CONTEXT.md')), false,
     'O pacote legado não pode distribuir contexto local');
   const manifest = JSON.parse(fs.readFileSync(path.join(raiz, 'vagas/src/compat-layout/distribuicao.json')));
   assert.ok(fs.readFileSync(path.join(raiz, 'docs/COMECAR-NO-CHAT.md'), 'utf8').includes('JobRelay para chat'));
   for (const runtime of ['.agents', '.claude']) {
     for (const skill of ['adapt-resume', 'painel']) {
       const wrapper = `${runtime}/skills/${skill}/SKILL.md`;
       assert.ok(fs.existsSync(path.join(raiz, wrapper)), wrapper);
       assert.ok(manifest.arquivos.some(item => item.path === wrapper));
     }
   }
   assert.ok(manifest.arquivos.some(item => item.path === 'docs/COMECAR-NO-CHAT.md'));
   assert.equal(manifest.arquivos.some(item => item.path.endsWith('jobrelay-gemini.zip')), false);
   assert.equal(manifest.arquivos.some(item => item.path === 'CURRENT-CONTEXT.md'), false);
 }
});
