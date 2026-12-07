import { formatarMensagemOperacao } from './mensagens-operacao.js';
import { layout } from './layout.js';
const REPO_PUBLICO = 'https://github.com/caarloshq/jobrelay';
// Atualização conservadora: somente release estável deste repositório, por avanço linear.
// Chamar antes de entrarEscritor. A entrada de operação deve recusar .atualizacao.lock.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { baixarZip, instalarZip, permitidoZip } from './atualizacao-zip.js';
import { mensagemVersao, lerVersaoInstalada } from './versao-produto.js';

const executar = promisify(execFile);
const ORIGEM = 'https://github.com/caarloshq/jobrelay.git';
// Instalações anteriores à renomeação conservam esta URL no Git. O redirect
// oficial do GitHub mantém o histórico; qualquer outra origem é recusada.
const ORIGENS_PERMITIDAS = new Set([ORIGEM, 'https://github.com/caarloshq/job-scrapper.git']);
const API = 'https://api.github.com/repos/caarloshq/jobrelay';
const TAG = /^v[0-9]+\.[0-9]+\.[0-9]+(?:\+[0-9A-Za-z.-]+)?$/;
const SHA = /^[a-f0-9]{40}$/;
const MAX_RESPOSTA = 128 * 1024;
const TIMEOUT_REDE = 10000;
const TIMEOUT_GIT = 30000;

const proteger = nome => {
  const p = nome.normalize('NFKC').replaceAll('\\', '/').toLowerCase();
  const partes = p.split('/');
  return p.startsWith('local/') || p === 'aplicacao/pendencias-candidaturas.md' || partes.some(n => n === '.env' || n.startsWith('.env.') || n.startsWith('regras-do-projeto')) ||
    /(^|\/)(perfil|respostas|respostas-preenchidas)([.-]|$)/.test(p) ||
    ['historico/', 'aplicacao/historico/', 'backups/', 'backup/'].some(prefixo => p.startsWith(prefixo)) ||
    ['config/', 'data/', 'vagas/config/', 'vagas/data/', 'revisoes/', 'curriculo/',
      'skills/adapt-resume/materiais-fonte/', 'skills/adapt-resume/builds/'].some(prefixo => p.startsWith(prefixo)) ||
    /(^|\/)(base_content_[^/]+\.json|base_resume_[^/]+\.(pdf|docx))$/.test(p);
};

function falhar(codigo) { const erro = new Error(codigo); erro.codigo = codigo; throw erro; }

function seguroNoDisco(alvo, tipo = 'qualquer') {
  const absoluto = path.resolve(alvo);
  let atual = path.parse(absoluto).root;
  for (const parte of path.relative(atual, absoluto).split(path.sep).filter(Boolean)) {
    atual = path.join(atual, parte);
    let st;
    try { st = fs.lstatSync(atual); } catch (erro) { if (erro.code === 'ENOENT') return; throw erro; }
    if (st.isSymbolicLink()) falhar('CAMINHO_SIMBOLICO');
    if (atual === absoluto) {
      if (tipo === 'diretorio' && !st.isDirectory()) falhar('CAMINHO_INVALIDO');
      if (tipo === 'arquivo' && (!st.isFile() || st.nlink !== 1)) falhar('DESTINO_INSEGURO');
      if (tipo === 'qualquer' && st.isFile() && st.nlink !== 1) falhar('DESTINO_INSEGURO');
    } else if (!st.isDirectory()) falhar('CAMINHO_INVALIDO');
  }
}

async function git(raiz, ...args) {
  const ambiente = { ...process.env };
  for (const nome of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_SHALLOW_FILE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CONFIG_PARAMETERS']) delete ambiente[nome];
  const { stdout } = await executar('git', [
    '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'credential.helper=',
    '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always',
    '-c', 'protocol.file.allow=never', '-C', raiz, ...args,
  ], { encoding: 'utf8', timeout: TIMEOUT_GIT, maxBuffer: 4 * 1024 * 1024,
    env: { ...ambiente, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_COUNT: '0', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '/usr/bin/false' } });
  return stdout.replace(/\n$/, '');
}

async function respostaJson(url, fetchImpl) {
  const resposta = await fetchImpl(url, {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_REDE),
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'jobrelay-update' },
  });
  if (!resposta.ok) falhar('RELEASE_INDISPONIVEL');
  if (new URL(resposta.url).origin !== 'https://api.github.com') falhar('ORIGEM_API_INVALIDA');
  const comprimento = Number(resposta.headers.get('content-length'));
  if (Number.isFinite(comprimento) && comprimento > MAX_RESPOSTA) falhar('RESPOSTA_GRANDE');
  const leitor = resposta.body?.getReader();
  if (!leitor) falhar('RESPOSTA_INVALIDA');
  const partes = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await leitor.read();
      if (done) break;
      total += value.length;
      if (total > MAX_RESPOSTA) falhar('RESPOSTA_GRANDE');
      partes.push(value);
    }
  } finally { leitor.releaseLock(); }
  try { return JSON.parse(Buffer.concat(partes).toString('utf8')); }
  catch { falhar('RESPOSTA_INVALIDA'); }
}

async function releaseEstavel(fetchImpl) {
  const release = await respostaJson(`${API}/releases/latest`, fetchImpl);
  if (release.draft !== false || release.prerelease !== false || !TAG.test(release.tag_name)) falhar('RELEASE_NAO_ESTAVEL');
  const ref = await respostaJson(`${API}/git/ref/tags/${encodeURIComponent(release.tag_name)}`, fetchImpl);
  if (ref.ref !== `refs/tags/${release.tag_name}` || !['tag', 'commit'].includes(ref.object?.type) || !SHA.test(ref.object?.sha)) falhar('TAG_INVALIDA');
  const asset = release.assets?.find(a => a.name === 'jobrelay.zip');
  return { tag: release.tag_name, tagSha: ref.object.sha, notaRelease: typeof release.body === 'string' ? release.body : null, publicadaEm: release.published_at || null,
    assetUrl: asset?.browser_download_url, assetSha256: /^sha256:[a-f0-9]{64}$/.test(asset?.digest || '') ? asset.digest.slice(7) : undefined };
}

function estadoOperacao(dados) {
  const navegador = path.join(dados, 'navegador'); seguroNoDisco(navegador, 'diretorio');
  for (const relativo of ['.comando.lock', '.comando.recuperacao.lock', 'controle/controlador.lock', 'controle/recuperacao.lock']) {
    try { fs.lstatSync(path.join(navegador, relativo)); falhar('NAVEGADOR_OCUPADO'); }
    catch (erro) { if (erro.code !== 'ENOENT') throw erro; }
  }
  const acesso = path.join(navegador, 'acesso-humano.json'); seguroNoDisco(acesso, 'arquivo');
  if (fs.existsSync(acesso)) {
    let registro; try { if (fs.statSync(acesso).size > 65536) falhar('NAVEGADOR_ESTADO_INVALIDO'); registro = JSON.parse(fs.readFileSync(acesso, 'utf8')); }
    catch { falhar('NAVEGADOR_ESTADO_INVALIDO'); }
    if (typeof registro?.ativo !== 'boolean') falhar('NAVEGADOR_ESTADO_INVALIDO');
    if (registro.ativo) falhar('ACESSO_HUMANO_ATIVO');
  }
  for (const nome of ['s', 'r']) {
    const socket = path.join(navegador, nome); seguroNoDisco(socket, 'diretorio');
    if (fs.existsSync(socket) && fs.readdirSync(socket).some(n => n.endsWith('.pid'))) falhar('NAVEGADOR_SESSAO_PENDENTE');
  }
  for (const nome of ['checkpoint.json', 'bloqueio.json']) {
    const arquivo = path.join(navegador, 'controle', nome); seguroNoDisco(arquivo, 'arquivo');
    if (!fs.existsSync(arquivo)) continue;
    let registro; try { if (fs.statSync(arquivo).size > 65536) falhar('NAVEGADOR_ESTADO_INVALIDO'); registro = JSON.parse(fs.readFileSync(arquivo, 'utf8')); }
    catch { falhar('NAVEGADOR_ESTADO_INVALIDO'); }
    if (nome === 'bloqueio.json' && registro?.ativo !== false) falhar('NAVEGADOR_SESSAO_PENDENTE');
    if (nome === 'checkpoint.json' && (registro?.fase !== 'encerrada' || registro.encerradaDeliberadamente !== true || registro.abasProtegidas !== false || registro.chromePid || registro.daemonPid || !Array.isArray(registro.tabs) || registro.tabs.length)) falhar('NAVEGADOR_SESSAO_PENDENTE');
  }
  const pasta = path.join(dados, 'operacao');
  seguroNoDisco(pasta, 'diretorio');
  for (const nome of ['.escrita.lock', '.recuperacao.lock']) {
    try { fs.lstatSync(path.join(pasta, nome)); falhar('OPERACAO_OCUPADA'); }
    catch (erro) { if (erro.code !== 'ENOENT') throw erro; }
  }
  const estado = path.join(pasta, 'estado.json');
  seguroNoDisco(estado, 'arquivo');
  if (fs.existsSync(estado)) {
    let conteudo;
    try { conteudo = JSON.parse(fs.readFileSync(estado, 'utf8')); }
    catch { falhar('ESTADO_OPERACAO_INVALIDO'); }
    if (conteudo?.contrato !== 1 || conteudo?.status !== 'encerrada') falhar('OPERACAO_OCUPADA');
  } else if (['controle-operacao.json', 'tentativas-envio.json'].some(nome => fs.existsSync(path.join(dados, nome)))) {
    falhar('ESTADO_OPERACAO_INVALIDO');
  }
}

function gravarResultado(dados, resultado) {
  const destino = path.join(dados, 'atualizacao.json');
  seguroNoDisco(destino, 'arquivo');
  const temporario = path.join(dados, `.atualizacao-${crypto.randomUUID()}.json`);
  fs.writeFileSync(temporario, JSON.stringify({ ...resultado, em: new Date().toISOString() }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  try { fs.renameSync(temporario, destino); }
  finally { if (fs.existsSync(temporario)) fs.unlinkSync(temporario); }
}


function validarRelease(release) { if (!TAG.test(release?.tag) || !SHA.test(release?.tagSha)) falhar('TAG_INVALIDA'); }
function validarVersaoMaisNova(atual, nova) {
  const a = atual.slice(1).split('+')[0].split('.').map(Number), b = nova.slice(1).split('+')[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) { if (b[i] > a[i]) return; if (b[i] < a[i]) falhar('RELEASE_NAO_MAIS_NOVA'); }
  falhar('RELEASE_NAO_MAIS_NOVA');
}
function conferirConfirmacao(release, confirmacao, tipoInstalacao) {
  const necessaria = { tag: release.tag, tagSha: release.tagSha, ...(tipoInstalacao === 'zip' ? { assetSha256: release.assetSha256 } : {}) };
  if (confirmacao === null) return { status: 'aguardando_confirmacao', tipoInstalacao, tag: release.tag, confirmacao_necessaria: necessaria };
  if (confirmacao?.aceita !== true || Object.entries(necessaria).some(([k,v]) => confirmacao[k] !== v)) falhar('CONFIRMACAO_DIVERGENTE');
  return null;
}

function caminhosAlterados(saida) { return saida ? saida.split('\0').filter(Boolean) : []; }

async function verificarDestino(raiz, commit, caminhos) {
  for (const nome of caminhos) {
    if (proteger(nome)) falhar('RELEASE_ALTERA_DADOS_PROTEGIDOS');
    if (nome === '.gitattributes' || nome === '.gitmodules' || nome.endsWith('/.gitattributes') || nome.endsWith('/.gitmodules')) falhar('RELEASE_ALTERA_FILTROS');
    seguroNoDisco(path.join(raiz, nome));
    const entrada = await git(raiz, 'ls-tree', commit, '--', nome);
    if (entrada && !/^100(644|755) blob [a-f0-9]{40}\t/.test(entrada) && !/^040000 tree [a-f0-9]{40}\t/.test(entrada)) falhar('RELEASE_CONTEM_LINK_OU_SUBMODULO');
  }
}

/** Retorna { status, motivo?, tag?, commit? }. Nunca lê .env nem inicia uma operação. */
export function podeIniciarOperacao(resultado) {
  return ['atualizado', 'sem_atualizacao', 'desativada'].includes(resultado?.status) && !resultado.trava && resultado.registro !== 'falhou';
}

export function lerConfirmacao(args = []) {
  if (!args.length) return null;
  if (args.length !== 4 && args.length !== 6) throw new Error('CONFIRMACAO_INVALIDA');
  if (args[0] !== '--confirmar' || args[2] !== '--sha' || !TAG.test(args[1]) || !SHA.test(args[3]) || (args.length === 6 && (args[4] !== '--asset-sha256' || !/^[a-f0-9]{64}$/.test(args[5])))) throw new Error('CONFIRMACAO_INVALIDA');
  return { aceita: true, tag: args[1], tagSha: args[3], ...(args[5] ? { assetSha256: args[5] } : {}) };
}

async function conferirZipRecemExtraido(projeto, release, fetchImpl) {
  const manifesto = 'vagas/src/compat-layout/conteudo.json';
  const local = path.join(projeto, manifesto);
  seguroNoDisco(local, 'arquivo');
  if (!fs.existsSync(local)) return false;
  const rota = `${API}/contents/vagas/src/compat-layout/conteudo.sha256?ref=${release.tagSha}`;
  const metadado = await respostaJson(rota, fetchImpl);
  if (metadado.encoding !== 'base64' || typeof metadado.content !== 'string') falhar('ZIP_MANIFESTO_INVALIDO');
  const esperado = Buffer.from(metadado.content, 'base64').toString('utf8').trim();
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  const bytes = fs.readFileSync(local);
  if (!/^[a-f0-9]{64}$/.test(esperado) || hash(bytes) !== esperado) falhar('CODIGO_LOCAL_MODIFICADO');
  const payload = JSON.parse(bytes);
  if (payload.contrato !== 1 || `v${payload.versao}` !== release.tag || !Array.isArray(payload.arquivos) || !payload.arquivos.length) falhar('ZIP_MANIFESTO_INVALIDO');
  const canonicos = new Map(payload.arquivos.map(e => [e.nome.toLowerCase(), e.nome]));
  const legados = payload.legados.filter(e => {
    if (proteger(e.nome)) return false;
    const canonico = canonicos.get(e.nome.toLowerCase());
    if (!canonico || canonico === e.nome) return !canonico;
    // Em volumes sem distinção de caixa, Skills e skills podem ser o mesmo arquivo.
    const antigo = path.join(projeto, e.nome);
    const novo = path.join(projeto, canonico);
    seguroNoDisco(antigo, 'arquivo'); seguroNoDisco(novo, 'arquivo');
    if (!fs.existsSync(antigo) || !fs.existsSync(novo)) return true;
    const a = fs.statSync(antigo), b = fs.statSync(novo);
    return a.dev !== b.dev || a.ino !== b.ino;
  });
  for (const e of [...payload.arquivos, ...legados]) {
    const arquivo = path.resolve(projeto, e.nome);
    if (!arquivo.startsWith(projeto + path.sep)) falhar('ZIP_MANIFESTO_INVALIDO');
    seguroNoDisco(arquivo, 'arquivo');
    if (!fs.existsSync(arquivo) || hash(fs.readFileSync(arquivo)) !== e.sha256) falhar('CODIGO_LOCAL_MODIFICADO');
  }
  return true;
}

async function atualizarInterno({ raiz, fetchImpl = globalThis.fetch, consultarRelease = null, obterTag = null, aplicarMerge = null, confirmacao = null, antesGravarZip = null } = {}) {
  if (typeof raiz !== 'string' || !path.isAbsolute(raiz)) throw new TypeError('raiz absoluta obrigatória');
  // A injeção da aplicação serve apenas às fixtures offline, junto com release
  // e tag locais. A execução real sempre chama git merge --ff-only.
  if (aplicarMerge && (!consultarRelease || !obterTag || typeof aplicarMerge !== 'function')) throw new TypeError('aplicarMerge exige fixture offline');
  const projeto = path.resolve(raiz);
  if(fs.existsSync(path.join(projeto,'vagas/src/compat-layout/conteudo.json'))) {try{const {bootstrap}=await import('../../vagas/src/compat-layout/bootstrap.mjs');bootstrap(projeto);}catch(e){return {status:'bloqueado',motivo:e.message};}}
  const locais = layout(projeto);
  const dados = locais.dados;
  const operacao = path.join(dados, 'operacao');
  seguroNoDisco(projeto, 'diretorio');
  seguroNoDisco(dados, 'diretorio');
  if (!fs.existsSync(dados)) falhar('DADOS_AUSENTES');
  if (!fs.existsSync(operacao)) fs.mkdirSync(operacao);
  seguroNoDisco(operacao, 'diretorio');
  const trava = path.join(operacao, '.atualizacao.lock');
  let identidade;
  try { fs.mkdirSync(trava); identidade = fs.lstatSync(trava); }
  catch (erro) { if (erro.code === 'EEXIST') return { status: 'bloqueado', motivo: 'ATUALIZACAO_OCUPADA' }; throw erro; }
  let refTemporaria;
  let resultado;
  let mergeTentado = false;
  let mergeConfirmado = false;
  const conferirTrava = () => {
    const st = fs.lstatSync(trava);
    if (st.dev !== identidade.dev || st.ino !== identidade.ino || !st.isDirectory()) falhar('TRAVA_MUDOU');
  };
  try {
    conferirTrava();
    if (process.env.VAGAS_DIR_DADOS && path.resolve(process.env.VAGAS_DIR_DADOS) !== dados) falhar('DADOS_OPERACAO_DIVERGENTES');
    estadoOperacao(dados);
    seguroNoDisco(path.join(projeto, '.git'));
    const tipoInstalacao = fs.existsSync(path.join(projeto, '.git')) ? 'git' : 'zip';
    if (tipoInstalacao === 'zip') {
      seguroNoDisco(path.join(locais.core, 'package.json'), 'arquivo');
      let pacote; try { pacote = JSON.parse(fs.readFileSync(path.join(locais.core, 'package.json'), 'utf8')); } catch { falhar('ZIP_INSTALACAO_INVALIDA'); }
      if (pacote?.name !== 'jobrelay' || !TAG.test(`v${pacote.version}`)) falhar('ZIP_INSTALACAO_INVALIDA');
      const release = consultarRelease ? await consultarRelease() : await releaseEstavel(fetchImpl);
      validarRelease(release);
      const registroPath = path.join(dados, 'atualizacao-instalacao.json'); seguroNoDisco(registroPath, 'arquivo');
      if (fs.existsSync(registroPath)) {
        let instalado; try { instalado = JSON.parse(fs.readFileSync(registroPath, 'utf8')); } catch { falhar('ZIP_REGISTRO_INVALIDO'); }
        if (instalado.contrato !== 1 || !Array.isArray(instalado.arquivos) || !instalado.arquivos.length) falhar('ZIP_REGISTRO_INVALIDO');
        for (const e of instalado.arquivos) {
          if (typeof e.nome !== 'string' || e.nome.includes('\\') || e.nome.split('/').some(p => !p || p === '.' || p === '..') || proteger(e.nome) || !permitidoZip(e.nome) || !/^[a-f0-9]{64}$/.test(e.sha256)) falhar('ZIP_REGISTRO_INVALIDO');
          const arquivo = path.join(projeto, e.nome); seguroNoDisco(arquivo, 'arquivo');
          if (!fs.existsSync(arquivo) || crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex') !== e.sha256) falhar('CODIGO_LOCAL_MODIFICADO');
        }
        if (`v${pacote.version}` === release.tag && instalado.tag === release.tag && instalado.tagSha === release.tagSha && instalado.assetSha256 === release.assetSha256) {
          resultado = { status: 'sem_atualizacao', tipoInstalacao, tag: release.tag }; return resultado;
        }
      }
      // O ZIP recém-extraído ainda não tem histórico de atualizações.
      if (!fs.existsSync(registroPath) && `v${pacote.version}` === release.tag &&
          await conferirZipRecemExtraido(projeto, release, fetchImpl)) {
        resultado = { status: 'sem_atualizacao', tag: release.tag, tagSha: release.tagSha, tipoInstalacao };
        return resultado;
      }
      if (`v${pacote.version}` !== release.tag) validarVersaoMaisNova(`v${pacote.version}`, release.tag);
      if (!/^[a-f0-9]{64}$/.test(release.assetSha256 || '') || release.assetUrl !== `${REPO_PUBLICO}/releases/download/${release.tag}/jobrelay.zip`) falhar('ASSET_NAO_VERIFICAVEL');
      const pendente = conferirConfirmacao(release, confirmacao, tipoInstalacao);
      if (pendente) { resultado = pendente; return resultado; }
      const bytes = await baixarZip(release, fetchImpl);
      const aplicado = instalarZip({ raiz: projeto, dados, bytes, release, proteger, seguroNoDisco,
        conferir: () => { conferirTrava(); estadoOperacao(dados); }, antesGravar: consultarRelease ? antesGravarZip : null });
      resultado = { status: 'atualizado', tipoInstalacao, tag: release.tag, tagSha: release.tagSha, notaRelease: release.notaRelease, publicadaEm: release.publicadaEm, ...aplicado }; return resultado;
    }
    seguroNoDisco(path.join(projeto, '.git'));
    if (await git(projeto, 'rev-parse', '--show-toplevel') !== projeto) falhar('RAIZ_GIT_INVALIDA');
    if (!ORIGENS_PERMITIDAS.has(await git(projeto, 'remote', 'get-url', 'origin'))) falhar('ORIGEM_INVALIDA');
    try {
      if (await git(projeto, 'config', '--local', '--get-regexp', '^filter\\.')) falhar('FILTRO_LOCAL_ATIVO');
    } catch (erro) { if (erro.code !== 1) throw erro; }
    const inicio = await git(projeto, 'rev-parse', 'HEAD');
    const origem = await git(projeto, 'remote', 'get-url', 'origin');
    const branch = await git(projeto, 'symbolic-ref', '--quiet', '--short', 'HEAD');
    const statusInicio = await git(projeto, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all');
    const sujos = caminhosAlterados(statusInicio).map(l => l.slice(3));
    for (const nome of sujos) seguroNoDisco(path.join(projeto, nome));
    const release = consultarRelease ? await consultarRelease() : await releaseEstavel(fetchImpl);
    validarRelease(release);
    // Metadados podem ser consultados; objetos Git e o ZIP só chegam após aceite.
    const registroAnteriorPath = path.join(dados, 'atualizacao.json'); seguroNoDisco(registroAnteriorPath, 'arquivo');
    let registroAnterior; try { registroAnterior = JSON.parse(fs.readFileSync(registroAnteriorPath, 'utf8')); } catch { /* sem prova anterior */ }
    if (release.tagSha === inicio || (registroAnterior?.tag === release.tag && registroAnterior?.tagSha === release.tagSha && registroAnterior?.commit === inicio && ['atualizado', 'sem_atualizacao'].includes(registroAnterior?.status))) {
      if (sujos.some(n => !proteger(n))) falhar('CODIGO_LOCAL_MODIFICADO');
      resultado = { status: 'sem_atualizacao', tag: release.tag, tagSha: release.tagSha, commit: inicio }; return resultado;
    }
    let local; try { local = await git(projeto, 'rev-parse', `refs/tags/${release.tag}`); } catch { /* tag ainda não instalada */ }
    if (local === release.tagSha) {
      const commitLocal = await git(projeto, 'rev-parse', `refs/tags/${release.tag}^{commit}`);
      if (commitLocal === inicio) { if (sujos.some(n => !proteger(n))) falhar('CODIGO_LOCAL_MODIFICADO'); resultado = { status: 'sem_atualizacao', tag: release.tag, tagSha: release.tagSha, commit: inicio }; return resultado; }
    }
    if (sujos.some(n => !proteger(n))) falhar('CODIGO_LOCAL_MODIFICADO');
    const pendente = conferirConfirmacao(release, confirmacao, 'git');
    if (pendente) { resultado = pendente; return resultado; }
    const sufixo = crypto.randomUUID().replaceAll('-', '');
    refTemporaria = `refs/codex-atualizacao/${sufixo}`;
    if (obterTag) await obterTag({ raiz: projeto, tag: release.tag, ref: refTemporaria });
    else await git(projeto, 'fetch', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', ORIGEM, `+refs/tags/${release.tag}:${refTemporaria}`);
    if (await git(projeto, 'rev-parse', refTemporaria) !== release.tagSha) falhar('TAG_MUDOU');
    const destino = await git(projeto, 'rev-parse', `${refTemporaria}^{commit}`);
    if (!SHA.test(destino)) falhar('COMMIT_INVALIDO');
    if (destino === inicio) {
      if (sujos.some(n => !proteger(n))) falhar('CODIGO_LOCAL_MODIFICADO');
      resultado = { status: 'sem_atualizacao', tag: release.tag, tagSha: release.tagSha, commit: destino }; return resultado;
    }
    try { await git(projeto, 'merge-base', '--is-ancestor', inicio, destino); }
    catch { falhar('HISTORICO_DIVERGENTE'); }
    if (path.basename(locais.core) === 'vagas' && (await git(projeto, 'ls-tree', '-r', '--name-only', destino)).split('\n').includes('core/package.json')) falhar('MIGRACAO_LAYOUT_NECESSARIA');
    const mudancas = caminhosAlterados(await git(projeto, 'diff', '--name-only', '-z', '--no-renames', inicio, destino));
    await verificarDestino(projeto, destino, mudancas);
    if (sujos.some(n => !proteger(n))) falhar('CODIGO_LOCAL_MODIFICADO');
    if (await git(projeto, 'rev-parse', 'HEAD') !== inicio || await git(projeto, 'remote', 'get-url', 'origin') !== origem ||
        await git(projeto, 'symbolic-ref', '--quiet', '--short', 'HEAD') !== branch ||
        await git(projeto, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all') !== statusInicio) falhar('CHECKOUT_MUDOU');
    conferirTrava();
    estadoOperacao(dados);
    // merge --ff-only faz a atualização do índice e da árvore. O guard da operação
    // impede novas entradas enquanto a atualização e o registro são escritos.
    mergeTentado = true;
    if (aplicarMerge) await aplicarMerge({ raiz: projeto, destino });
    else await git(projeto, 'merge', '--ff-only', '--no-stat', destino);
    if (await git(projeto, 'rev-parse', 'HEAD') !== destino) falhar('ATUALIZACAO_APLICACAO_INCERTA');
    mergeConfirmado = true;
    resultado = { status: 'atualizado', tag: release.tag, tagSha: release.tagSha, commit: destino, notaRelease: release.notaRelease, publicadaEm: release.publicadaEm };
    return resultado;
  } catch (erro) {
    resultado = { status: erro.codigo === 'MIGRACAO_LAYOUT_NECESSARIA' ? 'migracao_layout_necessaria' : 'bloqueado', motivo: mergeTentado && !mergeConfirmado ? 'ATUALIZACAO_APLICACAO_INCERTA' : (erro.codigo || 'ATUALIZACAO_FALHOU') };
    return resultado;
  } finally {
    if (refTemporaria) { try { await git(projeto, 'update-ref', '-d', refTemporaria); } catch { /* referência temporária sem efeito na árvore */ } }
    if (['ZIP_ROLLBACK_INCERTO', 'ZIP_APLICACAO_INCERTA'].includes(resultado?.motivo)) mergeTentado = true;
    if (mergeTentado && !mergeConfirmado) resultado.trava = 'revisao_necessaria';
    let registroConfirmado = false;
    try { gravarResultado(dados, resultado); registroConfirmado = true; }
    catch { resultado.registro = 'falhou'; }
    if ((mergeTentado && !mergeConfirmado) || !registroConfirmado) {
      resultado.trava = 'revisao_necessaria';
    } else {
      try {
        const atual = fs.lstatSync(trava);
        if (atual.dev === identidade.dev && atual.ino === identidade.ino) fs.rmdirSync(trava);
        else resultado.trava = 'revisao_necessaria';
      } catch { resultado.trava = 'revisao_necessaria'; }
    }
  }
}

// Acrescenta a versão atual, a de destino e a frase para a pessoa (spec 015). Não altera nenhum outro campo.
function comVersao(resultado, antes) {
  if (!resultado || typeof resultado !== 'object' || !resultado.tag) return resultado;
  const destino = String(resultado.tag).replace(/^v/, '').split('+')[0];
  const evidencia = resultado.status === 'sem_atualizacao' ? 'sem_atualizacao' : resultado.status === 'bloqueado' ? 'bloqueado' : null;
  const { texto } = mensagemVersao({ instalada: antes, destino, evidencia, motivo: resultado.motivo, depois: resultado.status === 'atualizado' });
  return { ...resultado, versao_instalada: antes, versao_destino: destino, mensagem: resultado.status === 'atualizado' ? formatarMensagemOperacao('update_pendente') : texto };
}

export async function atualizarAutomaticamente(opcoes = {}) {
  const antes = typeof opcoes.raiz === 'string' && path.isAbsolute(opcoes.raiz) ? lerVersaoInstalada(layout(opcoes.raiz).core).versao : null;
  return comVersao(await atualizarInterno(opcoes), antes);
}
