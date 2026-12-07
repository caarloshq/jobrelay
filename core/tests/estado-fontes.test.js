import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conferirLeitura, estadosDaFonte, avisosDasFontes } from '../src/estado-fontes.js';
import { coletarDe as gringas } from '../src/fontes/gringas.js';
import { coletarDe as portais, lerPagina } from '../src/fontes/portais.js';
import { combinarCatalogo } from '../src/fontes-registro.js';
import { resumoColeta } from '../src/rodada-lote.js';
import builtin from '../src/fontes/careerops/providers/builtin.mjs';
import himalayas from '../src/fontes/careerops/providers/himalayas.mjs';
import { coletar as ats } from '../src/fontes/ats.js';
import { coletar as inhire } from '../src/fontes/inhire.js';
import { coletar as arc } from '../src/fontes/arc.js';
import { coletar as uxremotetalent } from '../src/fontes/uxremotetalent.js';
import { coletar as uxjobs } from '../src/fontes/uxjobs.js';
import { coletar as colunatech } from '../src/fontes/colunatech.js';
import { coletar as gupy } from '../src/fontes/gupy.js';
import { coletar as remotar } from '../src/fontes/remotar.js';
import { coletar as vagasremotas } from '../src/fontes/vagasremotas.js';

const criterios = { consultas_estreitas: ['museólogo'] };
const provedores = { builtin, himalayas, lista: { fetch: async () => [] } };
const entradas = [{ name: 'Built In', provider: 'builtin', enabled: true, builtin: { queries: ['x'], scope: 'remote' } }, { name: 'Himalayas', provider: 'himalayas', enabled: true, search: 'x', country: 'BR' }, { name: 'Lista', provider: 'lista', enabled: true }];
const ler = (html, json) => gringas(entradas, async id => provedores[id], { fetchText: async () => html, fetchJson: async () => json }, criterios);
const pagina = corpo => ({ ok: true, status: 200, headers: new Headers(), text: async () => corpo, json: async () => JSON.parse(corpo) });

test('busca por cargo vazia e válida não é falha; lista inteira vazia é', async () => {
  const r = await ler('<p>No job results.</p>', { totalCount: 0, jobs: [] });
  for (const nome of ['Built In', 'Himalayas']) { assert.equal(r.porFonte[nome].estado, 'sem_vagas_para_os_termos'); assert.equal(r.porFonte[nome].erro, null); }
  assert.match(r.porFonte.Lista.erro, /nenhum item/);
  assert.equal(r.contador.falhas, 1);
});

test('busca por cargo com formato desconhecido continua sendo falha', async () => {
  const r = await ler('<html>site novo</html>', { totalCount: 3, jobs: [{ nome: 'campo trocado' }] });
  assert.match(r.porFonte['Built In'].erro, /lista de vagas/);
  assert.match(r.porFonte.Himalayas.erro, /unknown format/);
  assert.equal(r.contador.falhas, 3);
});

test('Built In fora do ar é falha, não falta de vagas', async () => {
  await assert.rejects(builtin.fetch({ builtin: { queries: ['x'] } }, { fetchText: async () => { throw new Error('HTTP 403'); } }), /403/);
});

test('Gupy, Remotar e Vagas Remotas separam busca vazia de resposta trocada', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  for (const [coletar, vazia, trocada] of [[gupy, '{"data":[]}', '{"x":1}'], [remotar, '{"data":[],"meta":{"last_page":1}}', '{"x":1}'], [vagasremotas, '<rss><channel></channel></rss>', '<html></html>']]) {
    globalThis.fetch = async () => pagina(vazia);
    const ok = await coletar(); conferirLeitura(ok);
    assert.equal(ok.contador.estado, 'sem_vagas_para_os_termos'); assert.equal(ok.contador.erro, null); assert.equal(ok.contador.falhas, 0);
    globalThis.fetch = async () => pagina(trocada);
    const ruim = await coletar(); conferirLeitura(ruim);
    assert.ok(ruim.contador.erro); assert.ok(ruim.contador.falhas > 0);
  }
});

test('fonte de lista inteira vazia recebe o alarme', () => {
  const r = { vagas: [], contador: { consultadas: 1, brutas: 0, falhas: 0, erro: null } };
  conferirLeitura(r); assert.match(r.contador.erro, /nenhum item/);
});

test('mercado separa Trampos dos portais internacionais', async () => {
  const ids = ['vanhack', 'trampos', 'dribbble', 'wellfound', 'authenticjobs'].map(id => ({ id, enabled: true }));
  const nomes = async foco => Object.keys((await portais(ids, { foco, termos: ['x'], pausar: async () => {}, fetchImpl: async () => ({ ok: false, status: 403 }) })).porFonte);
  assert.deepEqual(await nomes('nacional'), ['Trampos']);
  assert.deepEqual(await nomes('internacional'), ['VanHack', 'Dribbble Jobs', 'Wellfound', 'Authentic Jobs']);
  assert.equal((await nomes('ambos')).length, 5);
});

test('Dribbble sem os cards conhecidos vira falha visível, sem vagas "View job"', async () => {
  const html = '<a href="/jobs/309878-UI-Designer">View job</a>';
  assert.deepEqual(lerPagina(html, 'dribbble'), []);
  const r = await portais([{ id: 'dribbble', enabled: true }], { fetchImpl: async () => pagina(html) });
  assert.equal(r.contador.falhas, 1); assert.match(r.porFonte['Dribbble Jobs'].erro, /nenhum item/);
});

test('Trampos pausa entre pedidos e aceita busca vazia', async () => {
  const pausas = [];
  const r = await portais([{ id: 'trampos', enabled: true }], { termos: ['a', 'b', 'c'], pausar: async ms => pausas.push(ms), fetchImpl: async () => pagina('{"opportunities":[],"pagination":{"total":0,"total_pages":0}}') });
  assert.deepEqual(pausas, [200, 200]);
  assert.equal(r.contador.falhas, 0); assert.equal(r.porFonte.Trampos.estado, 'sem_vagas_para_os_termos');
});

test('catálogo usa o modo da versão e preserva o que é da pessoa', () => {
  const versao = { fontes: [{ id: 'authenticjobs', nome: 'Authentic Jobs', modo: 'descoberta_html' }] };
  const pessoal = { fontes: [{ id: 'vagasux', nome: 'Vagas UX', modo: 'coletor' }, { id: 'authenticjobs', nome: 'Meu nome', modo: 'assistida', nota: 'minha' }, { id: 'propria', nome: 'Própria', modo: 'coletor' }] };
  const antes = structuredClone(pessoal);
  assert.deepEqual(combinarCatalogo(versao, pessoal).fontes, [{ id: 'authenticjobs', nome: 'Meu nome', modo: 'descoberta_html', nota: 'minha' }, { id: 'propria', nome: 'Própria', modo: 'coletor' }]);
  assert.deepEqual(pessoal, antes);
});

test('estado por portal vira aviso no resumo da coleta, sem erro técnico', () => {
  const estados = [...estadosDaFonte('Grupo', { porFonte: { A: { brutas: 0, erro: 'HTTP 403 — x' }, B: { brutas: 5, erro: 'página 2' }, C: { brutas: 0, estado: 'sem_vagas_para_os_termos' } } }),
    ...estadosDaFonte('D', { contador: { brutas: 0, erro: 'nenhum item lido; conferir se a fonte mudou' } })];
  assert.deepEqual(estados.map(e => e.estado), ['falhou', 'parcial', 'sem_vagas_para_os_termos', 'falhou']);
  const avisosFontes = avisosDasFontes(estados);
  assert.equal(avisosFontes.length, 3);
  const texto = resumoColeta({ encontradas: 1, compativeis: 1, descartadas: 0, avisosFontes });
  assert.match(texto, /Fontes para conferir\n- A: não foi possível ler/); assert.match(texto, /- B: só parte/); assert.match(texto, /- D: o site respondeu sem nenhuma vaga/);
  assert.doesNotMatch(texto, /403|C:/);
  assert.doesNotMatch(resumoColeta({ encontradas: 1, compativeis: 1, descartadas: 0, avisosFontes: [] }), /Fontes para conferir/);
});

const avisos = (nome, r) => { conferirLeitura(r); return avisosDasFontes(estadosDaFonte(nome, r)); };
const nao404 = () => ({ ok: false, status: 404 });

test('empresas: sem vaga aberta não alarma; consulta perdida é dita como tal', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const empresas = ['a', 'b', 'c'].map(org => ({ provedor: 'lever', org }));
  const ler = async responder => { globalThis.fetch = async url => responder(String(url)); const r = await ats(empresas); return { r, textos: avisos('ATS internacional', r) }; };
  const vazias = await ler(() => pagina('[]'));
  assert.deepEqual(vazias.textos, []); assert.equal(vazias.r.contador.estado, 'sem_vagas_abertas');
  for (const boa of ['[]', '[{"id":"1","text":"Cargo fora"}]']) {
    const { textos } = await ler(url => /postings\/a\?/.test(url) ? pagina(boa) : nao404());
    assert.equal(textos.length, 1); assert.match(textos[0], /só parte/);
  }
  for (const ruim of [nao404, () => pagina('{"erro":1}')]) assert.match((await ler(ruim)).textos[0], /não foi possível ler/);
});

test('empresa isolada que saiu do endereço não alarma; queda de servidor em parte da lista, sim', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const empresas = ['a', 'b', 'c', 'd'].map(org => ({ provedor: 'lever', org }));
  const ler = async ruim => { globalThis.fetch = async url => /postings\/a\?/.test(String(url)) ? ruim : pagina('[]'); return avisos('ATS internacional', await ats(empresas)); };
  assert.deepEqual(await ler(nao404()), []);
  assert.match((await ler({ ok: false, status: 503 }))[0], /só parte/);
});

test('InHire avisa quando quase tudo falha e tolera falha isolada', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const ler = async boa => { let n = 0; globalThis.fetch = async () => boa(++n) ? pagina('{"jobsPage":[{"jobId":"1","displayName":"Cargo fora"}]}') : nao404(); return avisos('InHire', await inhire()); };
  assert.match((await ler(n => n === 1))[0], /só parte/);
  assert.deepEqual(await ler(n => n !== 1), []);
});

test('tolerância é de até 10% das consultas ou dos anúncios perdidos', () => {
  const ver = extra => avisos('Fonte', { contador: { consultadas: 100, brutas: 50, falhas: 0, erro: null, ...extra } }).length;
  assert.deepEqual([ver({ falhasConsulta: 10 }), ver({ falhasConsulta: 11 }), ver({ detalhes: 10, falhasDetalhe: 1 }), ver({ detalhes: 10, falhasDetalhe: 2 }), ver({ falhas: 40 })], [0, 1, 0, 1, 0]);
});

test('Arc, UX Remote Talent, UX Jobs e Coluna Tech fora do ar não viram "site sem vagas"', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => nao404();
  for (const coletar of [arc, uxremotetalent, uxjobs, colunatech]) assert.match(avisos('Fonte', await coletar())[0], /não foi possível ler/);
});
