import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const espera = new Int32Array(new SharedArrayBuffer(4));

export function comTravaLocal(trava, codigo, fn) {
  const dir = path.dirname(trava);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (fs.realpathSync(dir) !== dir) throw new Error('TRAVA_CAMINHO_INSEGURO');
  const posse = path.join(dir, `.posse-${globalThis.process?.pid ?? 0}-${randomUUID()}`);
  fs.writeFileSync(posse, String(globalThis.process?.pid ?? 0), { flag: 'wx', mode: 0o600 });
  let adquirida = false;
  try {
    const limite = Date.now() + 2500;
    while (!adquirida) {
      try { fs.linkSync(posse, trava); adquirida = true; }
      catch (erro) {
        if (erro.code !== 'EEXIST') throw erro;
        recuperarTrava(trava);
        if (Date.now() >= limite) throw Object.assign(new Error(codigo), { codigo });
        Atomics.wait(espera, 0, 0, 25);
      }
    }
    fs.unlinkSync(posse);
    return fn();
  } finally {
    if (adquirida) fs.unlinkSync(trava);
    fs.rmSync(posse, { force: true });
  }
}

function recuperarTrava(trava) {
  const info = fs.lstatSync(trava, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile()) throw new Error('TRAVA_ARQUIVO_INSEGURO');
  let dono;
  try { dono = Number(fs.readFileSync(trava, 'utf8')); }
  catch (erro) { if (erro.code === 'ENOENT') return; throw erro; }
  if (Number.isSafeInteger(dono) && dono > 0) {
    try { process.kill(dono, 0); return; }
    catch (erro) { if (erro.code !== 'ESRCH') throw erro; }
  } else if (Date.now() - info.mtimeMs < 10_000) {
    return;
  }
  const marcador = `${trava}.recuperacao-${info.dev}-${info.ino}`;
  try { fs.mkdirSync(marcador); }
  catch (erro) { if (erro.code === 'EEXIST') return; throw erro; }
  try {
    const atual = fs.lstatSync(trava, { throwIfNoEntry: false });
    if (atual?.ino === info.ino && atual.dev === info.dev) fs.unlinkSync(trava);
  } finally { fs.rmdirSync(marcador); }
}
