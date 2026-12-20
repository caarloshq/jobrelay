import test from 'node:test';
import assert from 'node:assert/strict';
import { gravarJsonAtomico } from '../src/persistencia.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { gravarTentativaFicha, localizarFicha } from '../src/fichas-vagas.js';
import { migrarFichas } from '../src/migracao-fichas.js';

const projeto = fileURLToPath(new URL('../..', import.meta.url));
const id = 'portal:101';
const outro = 'portal:102';

const arquivo = (...partes) => path.join(...partes);
const fichaQuadro = (status, titulo) => ({ status, titulo, empresa: 'Empresa Exemplo', historico: [] });
const json = (destino, valor) => gravarJsonAtomico(destino, valor);
function fixture(t) {
  const raiz = fs.mkdtempSync(path.join(projeto, '.teste-fichas-'));
  const dir = arquivo(raiz, 'local/data');
  const aplicacao = arquivo(raiz, 'local/aplicacao');
  const quadro = arquivo(dir, 'quadro.json');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(aplicacao, { recursive: true });
  fs.mkdirSync(arquivo(raiz, 'core'));
  json(arquivo(raiz, 'core/package.json'), {});
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  return { raiz, dir, aplicacao, quadro };
}

import { classificarPagina, arquivarVagasFechadas } from '../src/vagas-fechadas.js';
test('arquiva a vaga encerrada, nunca uma com tentativa durante a consulta', async t => {
  const f = fixture(t);
  json(f.quadro,{versao:2,vagas:{
    [id]:{...fichaQuadro('Aplicar','UX'),url:'https://exemplo.invalid/101'},
    [outro]:{...fichaQuadro('Avaliar','UI'),url:'https://exemplo.invalid/102'}
  }});
  migrarFichas(f.dir);
  const verificar = async url => {
    if(url.endsWith('101')) gravarTentativaFicha(f.dir,{chave:id,tentativaId:'teste'});
    return classificarPagina({http:410});
  };
  const r=await arquivarVagasFechadas(f.dir,{verificar,pausaMs:0});
  assert.equal(r.arquivadas.length,1);
  assert.equal(localizarFicha(f.dir,id).ficha.quadro.status,'Aplicar');
  const encerrada=localizarFicha(f.dir,outro);
  assert.match(encerrada.arquivo,/excluidas/);
  assert.match(encerrada.ficha.quadro.historico.at(-1).motivo,/410/);
});

test('aviso oculto, página composta, redirecionamento e restrição não fecham a vaga',()=>{
  for(const corpo of ['<script>Page not found</script><button>Apply</button>', '<section hidden>Vaga encerrada</section>', '<p style="display:none">Vaga encerrada</p>', '<p>Vaga encerrada</p><p>Candidate-se</p>']) {
    assert.notEqual(classificarPagina({http:200,corpo}).estado,'fechada');
  }
  for(const http of [302,403,429]) assert.equal(classificarPagina({http,corpo:'Vaga encerrada'}).estado,'desconhecida');
});

test('erro na opção de simulação nunca executa o arquivamento', async () => {
  const { main } = await import('../scripts/arquivar-fechadas.mjs');
  for (const args of [['--simula'],['--dados','pasta'],['--simular','extra']]) {
    await assert.rejects(main(args,()=>{},null), /ARGUMENTO_INVALIDO/);
  }
});
