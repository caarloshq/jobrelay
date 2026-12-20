import { existsSync, readFileSync, readdirSync, mkdirSync, lstatSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DIR_DADOS } from './config.js';
import { comEscritaCentral } from './operacao.js';
import { gravarJsonAtomico, lerJsonSeguro } from './persistencia.js';

export const dirCandidaturas = join(basename(DIR_DADOS) === 'data' ? dirname(DIR_DADOS) : DIR_DADOS, 'candidaturas');
const arqIds = join(DIR_DADOS, 'ids-candidaturas.json');

export function componente(valor, reserva) {
  const texto = String(valor || reserva).normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').trim().replace(/[. ]+$/, '');
  let curto = '';
  for (const letra of texto) {
    if (Buffer.byteLength(curto + letra) > 65) break;
    curto += letra;
  }
  return curto || reserva;
}

export function nomePasta(numero, vaga) {
  return [String(numero).padStart(4, '0'), componente(vaga.empresa, 'Empresa'), componente(vaga.titulo, 'Cargo')].join(' - ');
}

function identidades(vaga) {
  const principal = String(vaga.idExterno ?? '').trim();
  if (!principal) throw new Error('Informe o ID da vaga para preparar a candidatura.');
  return [...new Set([principal, vaga.idCanonico, ...(vaga.idsAlternativos || [])].filter(id => typeof id === 'string' && id))];
}

function indicePasta() {
  const registros = lerJsonSeguro(arqIds, []);
  const numeros = new Set();
  const ids = new Set();
  for (const r of registros) {
    const n = Number(r.nome?.match(/^(\d{4,}) - /)?.[1]);
    if (!Number.isSafeInteger(n) || n <= 0 || basename(r.nome) !== r.nome || numeros.has(n) ||
        !Array.isArray(r.ids) || !r.ids.length || r.ids.some(id => typeof id !== 'string' || !id || ids.has(id))) {
      throw new Error('Confira o índice de pastas de candidaturas antes de continuar.');
    }
    numeros.add(n);
    for (const id of r.ids) ids.add(id);
  }
  return registros;
}

function buscarRegistro(registros, ids) {
  const achados = registros.filter(r => r.ids.some(id => ids.includes(id)));
  if (achados.length > 1) throw new Error('A vaga corresponde a duas candidaturas locais. Confira os IDs registrados.');
  return achados[0];
}

function reservarPastas(vagas) {
  const registros = indicePasta();
  const porId = new Map(registros.flatMap(r => r.ids.map(id => [id, r])));
  const existentes = existsSync(dirCandidaturas) ? readdirSync(dirCandidaturas) : [];
  let maior = 0;
  for (const nome of [...existentes, ...registros.map(r => r.nome)]) {
    maior = Math.max(maior, Number(nome.match(/^(\d+)(?: - |$)/)?.[1] || 0));
  }
  let mudou = false;
  const pastas = vagas.map(vaga => {
    const ids = identidades(vaga);
    const achados = new Set(ids.map(id => porId.get(id)).filter(Boolean));
    if (achados.size > 1) throw new Error('Confira os IDs da vaga em duas candidaturas locais.');
    let [registro] = achados;
    if (!registro) {
      if (!Number.isSafeInteger(++maior)) throw new Error('Numeração local fora do intervalo suportado.');
      registro = { ids: [], nome: nomePasta(maior, vaga) };
      registros.push(registro);
    }
    for (const id of ids) {
      if (!porId.has(id)) {
        registro.ids.push(id);
        porId.set(id, registro);
        mudou = true;
      }
    }
    return join(dirCandidaturas, registro.nome);
  });
  if (mudou) gravarJsonAtomico(arqIds, registros);
  return pastas;
}

export function pastaConhecida(vaga) {
  const registro = buscarRegistro(indicePasta(), identidades(vaga));
  return registro && join(dirCandidaturas, registro.nome);
}

export function gravarTexto(alvo, texto) {
  const temp = join(dirname(alvo), '.rascunho-' + randomUUID());
  try {
    writeFileSync(temp, texto, { flag: 'wx', mode: 0o600 });
    renameSync(temp, alvo);
  } finally {
    rmSync(temp, { force: true });
  }
}

function garantirDiretorio(dir) {
  mkdirSync(dir, { recursive: true });
  if (lstatSync(dir).isSymbolicLink()) throw new Error('Confira o caminho da pasta de candidaturas.');
}

const inicio = '<!-- jobrelay:ficha -->';
const fim = '<!-- /jobrelay:ficha -->';
const textoCampo = valor => String(valor || '').replace(/[\r\n]+/g, ' ').replaceAll('<', '&lt;').replaceAll('>', '&gt;').trim();

function materializarFicha(vaga, dir) {
  garantirDiretorio(dirCandidaturas);
  garantirDiretorio(dir);
  const alvo = join(dir, 'Ficha.md');
  const info = lstatSync(alvo, { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error('Confira o arquivo Ficha.md da candidatura.');
  const anterior = info ? readFileSync(alvo, 'utf8') : '';
  const i = anterior.indexOf(inicio);
  const j = anterior.indexOf(fim, i + inicio.length);
  if ((i >= 0) !== (j >= 0)) throw new Error('Confira a seção de dados da Ficha.md.');
  const blocoAnterior = i >= 0 ? anterior.slice(i, j) : '';
  const campos = {
    ID: basename(dir).split(' - ')[0], Empresa: vaga.empresa, Cargo: vaga.titulo,
    URL: vaga.url || vaga.link, Etapa: vaga.status,
  };
  const linhas = Object.entries(campos).map(([k, v]) => {
    const existente = blocoAnterior.split('\n').find(l => l.startsWith(k + ': '));
    return k + ': ' + (textoCampo(v) || existente?.slice(k.length + 2) || 'Sem registro');
  });
  const bloco = [inicio, ...linhas, fim].join('\n\n');
  const atualizado = i >= 0 ? anterior.slice(0, i) + bloco + anterior.slice(j + fim.length) :
    (anterior ? anterior.trimEnd() + '\n\n' : '# Ficha da candidatura\n\n') + bloco + '\n';
  if (anterior !== atualizado) gravarTexto(alvo, atualizado);
  return dir;
}

// A persistência do quadro chama esta função dentro da seção de escrita exclusiva da instalação.
export function refletirQuadro(arquivo, vagas) {
  if (dirname(arquivo) !== DIR_DADOS) return;
  const linhas = Object.entries(vagas || {}).map(([idExterno, linha]) => ({ ...linha, idExterno }));
  if (!linhas.length) return;
  const pastas = reservarPastas(linhas);
  linhas.forEach((vaga, i) => materializarFicha(vaga, pastas[i]));
}

export function comPastaCandidatura(vaga, fn) {
  const limite = Date.now() + 5000;
  for (;;) {
    try {
      return comEscritaCentral(DIR_DADOS, () => fn(materializarFicha(vaga, reservarPastas([vaga])[0])), [arqIds]);
    } catch (erro) {
      if (!erro.message.startsWith('ESCRITA_OCUPADA') || Date.now() >= limite) throw erro;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

// Instalações com quadro anterior recebem as fichas ao entrar novamente pelo npm.
export function recuperarFichasAnteriores() {
  const fonte = lerJsonSeguro(join(DIR_DADOS, 'fonte-estado.json'), { fonte: 'local' });
  const arquivo = join(DIR_DADOS, fonte.fonte === 'notion' ? 'notion.json' : 'quadro.json');
  const quadro = lerJsonSeguro(arquivo, { vagas: {} });
  const registros = indicePasta();
  const porId = new Map(registros.flatMap(r => r.ids.map(id => [id, r.nome])));
  const falta = Object.keys(quadro?.vagas || {}).some(id => {
    const nome = porId.get(id);
    return !nome || !existsSync(join(dirCandidaturas, nome, 'Ficha.md'));
  });
  if (falta) {
    comEscritaCentral(DIR_DADOS, () => refletirQuadro(arquivo, lerJsonSeguro(arquivo).vagas), [arqIds]);
  }
}
