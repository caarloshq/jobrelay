import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { coletar } from '../src/fontes/gupy.js';
import { palavras } from '../src/config.js';

const fetchReal = globalThis.fetch;
// Termos fixos: o teste nao depende da configuracao de quem instala.
palavras.consultas_amplas = ['Designer', 'Produto'];
const termos = palavras.consultas_amplas.length;
afterEach(() => { globalThis.fetch = fetchReal; });

const vaga = (id) => ({ id, name: 'Product Designer', careerPageName: 'Empresa', description: 'Texto', jobUrl: `https://empresa.gupy.io/jobs/${id}`, workplaceType: 'remote' });
const ok = (corpo) => ({ ok: true, status: 200, json: async () => corpo });

test('404 da Gupy conta como falha, nunca como zero vagas', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  const { vagas, contador } = await coletar();
  assert.equal(vagas.length, 0);
  assert.equal(contador.falhas, termos);
  assert.match(contador.erro, /resposta sem lista de vagas/);
});

test('resposta 200 com outro formato tambem conta como falha', async () => {
  globalThis.fetch = async () => ok({ jobs: [] });
  const { contador } = await coletar();
  assert.equal(contador.falhas, termos);
});

test('busca sem resultado e resposta valida, sem falha', async () => {
  globalThis.fetch = async () => ok({ data: [], pagination: { total: 0 } });
  const { contador } = await coletar();
  assert.equal(contador.falhas, 0);
  assert.equal(contador.erro, null);
});

test('segue para a pagina seguinte mesmo com total igual ao limite', async () => {
  globalThis.fetch = async (url) => {
    assert.equal(new URL(url).origin + new URL(url).pathname, 'https://portal.gupy.io/api/job-search/jobs');
    const offset = Number(new URL(url).searchParams.get('offset'));
    const n = offset === 0 ? 100 : offset === 100 ? 90 : 0;
    return ok({ data: Array.from({ length: n }, (_, i) => vaga(offset + i + 1)), pagination: { total: 100 } });
  };
  const { vagas, contador } = await coletar();
  assert.equal(vagas.length, 190);
  assert.equal(contador.falhas, 0);
  assert.equal(vagas[0].modelo, 'remoto');
});
