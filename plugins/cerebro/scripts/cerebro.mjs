#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, posix, resolve, sep, win32 } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const MARCADOR = '.cerebro.json';
const CONFIG_MAQUINA = '.cerebro-maquina.json';
const PERMITIDOS = '.cerebro-permitidos';
const NOMBRE_CEREBRO = 'cerebro-conocimiento';
const PLANTILLAS = fileURLToPath(new URL('../plantillas/', import.meta.url));
const SALIDA_BUSCAR = 2000;
const SALIDA_LEER = 6000;
const PAGINA_LARGA = 8000;
const DIAS_VIGENTE = 180;
const MAX_TEXTO = 5 * 1024 * 1024;
const MAX_FUENTE = 50 * 1024 * 1024;
const MAX_HALLAZGOS = 100;
const CANDADO_VIEJO = 10 * 60 * 1000;

const USO = 2, SECRETO = 3, GIT = 4, PRIVACIDAD = 5;

class Fallo extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

const PALABRA = /[\p{L}\p{N}]+/gu;
const normalizar = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const unaLinea = (s) => s.replace(/\s+/g, ' ').trim();
const recortar = (s, max) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);
const slug = (s) => normalizar(s).replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60).replace(/^-|-$/g, '');
const raiz = (palabra) => (palabra.length > 3 ? palabra.replace(/e?s$|e$/, '') : palabra);
const tokenizar = (s) => (normalizar(s).match(PALABRA) ?? []).map(raiz);
const lista = (v) => [v ?? []].flat().filter(Boolean);
const escalar = (v) => lista(v).join(', ');

function sinComillas(valor) {
  const v = valor.trim();
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replaceAll("''", "'");
  if (!/^".*"$/.test(v)) return v;
  try {
    return JSON.parse(v);
  } catch {
    return v.slice(1, -1);
  }
}

function valorYaml(crudo) {
  const enLinea = crudo.trim().match(/^\[(.*)\]$/);
  if (!enLinea) return sinComillas(crudo);
  return [...enLinea[1].matchAll(/\s*("(?:[^"\\]|\\.)*"|'[^']*'|[^,]+)/g)].map((m) => sinComillas(m[1])).filter(Boolean);
}

export function parsear(texto) {
  const cabecera = texto.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!cabecera) return { datos: {}, cuerpo: texto.replace(/^\uFEFF/, '') };
  const datos = {};
  let clave;
  for (const linea of cabecera[1].split(/\r?\n/)) {
    const par = linea.match(/^([\p{L}\w-]+):(?:\s+(.*))?$/u);
    const elemento = linea.match(/^\s*-\s+(.*)$/);
    if (par) datos[(clave = par[1])] = valorYaml(par[2] ?? '');
    else if (elemento && clave) datos[clave] = [...lista(datos[clave]), sinComillas(elemento[1])];
  }
  return { datos, cuerpo: texto.slice(cabecera[0].length) };
}

function conCabecera(datos, texto) {
  const lineas = Object.entries(datos).filter(([, v]) => v).map(([k, v]) => `${k}: ${k === 'fecha' ? v : JSON.stringify(v)}`);
  return `---\n${lineas.join('\n')}\n---\n\n${texto.trim()}\n`;
}

function marcarCodigo(lineas) {
  let cerca = null;
  return lineas.map((linea) => {
    const marca = linea.match(/^ {0,3}(`{3,}(?!`)(?!.*`)|~{3,})(.*)$/);
    if (!cerca) {
      cerca = marca?.[1] ?? null;
      return Boolean(marca);
    }
    if (marca?.[1].startsWith(cerca) && !marca[2].trim()) cerca = null;
    return true;
  });
}

export function dividir(cuerpo) {
  const lineas = cuerpo.split(/\r?\n/);
  const codigo = marcarCodigo(lineas);
  const secciones = [{ titulo: '', slug: 'intro', lineas: [] }];
  const usados = new Set(['intro']);
  lineas.forEach((linea, i) => {
    const titulo = !codigo[i] && linea.trimEnd().match(/^##[ \t]+(\S.*)$/)?.[1].replace(/(?<=[ \t])#+$/, '').trimEnd();
    if (!titulo) return secciones.at(-1).lineas.push(linea);
    const base = slug(titulo) || 'seccion';
    let unico = base;
    for (let n = 2; usados.has(unico); n++) unico = `${base}-${n}`;
    usados.add(unico);
    secciones.push({ titulo, slug: unico, lineas: [] });
  });
  return secciones
    .map((s) => ({ titulo: s.titulo, slug: s.slug, texto: s.lineas.join('\n').trim() }))
    .filter((s, _, todas) => s.titulo || s.texto || todas.length === 1);
}

const REQUERIDOS = ['titulo', 'resumen', 'tipo', 'tags', 'fuentes', 'actualizado'];

export function crearPagina(ruta, texto) {
  const { datos, cuerpo } = parsear(texto);
  return {
    ruta,
    cuerpo,
    largo: texto.length,
    titulo: unaLinea(escalar(datos.titulo) || cuerpo.match(/^# +(.+)$/m)?.[1] || posix.basename(ruta, posix.extname(ruta))),
    resumen: unaLinea(escalar(datos.resumen)),
    tipo: normalizar(escalar(datos.tipo)),
    tags: lista(datos.tags),
    fuentes: lista(datos.fuentes).map((f) => f.replace(/^(\.\.?\/)+/, '')),
    actualizado: escalar(datos.actualizado),
    faltan: REQUERIDOS.filter((campo) => (datos[campo] ?? '') === ''),
    secciones: dividir(cuerpo),
  };
}

const VACIAS = new Set(tokenizar(`a al algo como con cual cuales cuando de del donde el ella en entre era es esa ese eso esta este esto
  fue ha hay la las le lo los mas me mi muy no nos o para pero por porque que quien se ser si sin sobre son su sus te tiene tu un una uno y ya yo
  an and are at be by can do does for from how i in is it my of on or that the this to was we what when where which who why with you`));
const K1 = 1.2, B = 0.75, CORTE = 0.3;

function pesar(campos, terminos) {
  const pesos = new Map();
  for (const [peso, palabras] of campos) {
    for (const p of palabras) if (terminos.has(p)) pesos.set(p, (pesos.get(p) ?? 0) + peso);
  }
  return pesos;
}

function terminosDe(consulta) {
  const palabras = tokenizar(consulta);
  const utiles = palabras.filter((p) => !VACIAS.has(p));
  return new Set(utiles.length ? utiles : palabras);
}

export function buscar(paginas, consulta, n) {
  const terminos = terminosDe(consulta);
  const enPaginas = new Map();
  const secciones = [];
  const total = { palabras: 0, secciones: 0 };
  for (const pagina of paginas) {
    const comunes = [[5, tokenizar(pagina.titulo)], [3, tokenizar(pagina.tags.join(' '))], [2, tokenizar(pagina.resumen)]];
    const presentes = new Set();
    for (const seccion of pagina.secciones) {
      const palabras = tokenizar(seccion.texto);
      total.palabras += palabras.length;
      total.secciones++;
      const propios = [[3, tokenizar(seccion.titulo)], [1, palabras]];
      const pesos = pesar([...comunes, ...propios], terminos);
      for (const t of pesos.keys()) presentes.add(t);
      if (pesos.size) secciones.push({ pagina, seccion, pesos, largo: palabras.length, coincide: pesar(propios, terminos).size > 0 });
    }
    for (const t of presentes) enPaginas.set(t, (enPaginas.get(t) ?? 0) + 1);
  }
  const promedio = total.palabras / total.secciones || 1;
  const puntuar = ({ pesos, largo }) => {
    let puntos = 0;
    for (const [t, peso] of pesos) {
      const rareza = Math.log(1 + (paginas.length - enPaginas.get(t) + 0.5) / (enPaginas.get(t) + 0.5));
      puntos += (rareza * peso * (K1 + 1)) / (peso + K1 * (1 - B + (B * largo) / promedio));
    }
    return puntos;
  };
  const mejores = new Map();
  for (const s of secciones) {
    const puntos = puntuar(s);
    if (puntos > (mejores.get(s.pagina)?.puntos ?? 0)) mejores.set(s.pagina, { ...s, puntos });
  }
  const orden = [...mejores.values()].sort((a, b) => b.puntos - a.puntos || (a.pagina.ruta < b.pagina.ruta ? -1 : 1));
  return orden
    .filter((r) => r.puntos >= orden[0].puntos * CORTE)
    .slice(0, n)
    .map(({ pagina, seccion, coincide }) => {
      const elegida = coincide ? seccion : pagina.secciones[0];
      return { pagina, seccion: elegida, fragmento: extraer(elegida.texto, terminos) };
    });
}

function extraer(texto, terminos, ancho = 200) {
  const plano = unaLinea(texto.normalize('NFC'));
  const aciertos = [...normalizar(plano).matchAll(PALABRA)]
    .map((m) => ({ inicio: m.index, palabra: raiz(m[0]) }))
    .filter((a) => terminos.has(a.palabra));
  let mejor = { densidad: 0, inicio: 0 };
  aciertos.forEach(({ inicio }, i) => {
    const distintos = new Set();
    let j = i;
    for (; j < aciertos.length && aciertos[j].inicio < inicio + ancho - 40; j++) distintos.add(aciertos[j].palabra);
    const densidad = distintos.size * 100 + j - i;
    if (densidad > mejor.densidad) mejor = { densidad, inicio };
  });
  const desde = mejor.inicio < 30 ? 0 : plano.lastIndexOf(' ', mejor.inicio - 25) + 1;
  return (desde ? '…' : '') + recortar(plano.slice(desde), ancho);
}

export function formatear(resultados) {
  let salida = '';
  for (const { pagina, seccion, fragmento } of resultados) {
    const marca = pagina.ruta.startsWith('raw/') ? ' [sin compilar]' : '';
    const cabecera = `${pagina.ruta}#${seccion.slug} | ${recortar(pagina.titulo, 80)}${marca}`;
    const completo = [cabecera, recortar(pagina.resumen, 150), fragmento].filter(Boolean).join('\n');
    const cabe = [completo, cabecera].find((bloque) => salida.length + bloque.length + 1 < SALIDA_BUSCAR);
    if (cabe) salida += (salida && '\n') + cabe;
  }
  return salida;
}

const TIPOS = { concepto: 'Conceptos', entidad: 'Entidades', comparacion: 'Comparaciones', decision: 'Decisiones', fuente: 'Fuentes' };
const esPagina = (ruta) => /^wiki\/.+\.md$/.test(ruta) && ruta !== 'wiki/index.md' && ruta !== 'wiki/log.md';

function crearResolutor(rutas) {
  const clave = (ruta) => `/${ruta.replace(/\.md$/i, '').split('/').map(slug).join('/')}`;
  const claves = rutas.map((ruta) => [clave(ruta), ruta]);
  return (nombre) => claves.find(([c]) => c.endsWith(clave(nombre)))?.[1];
}

function decodificar(url) {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

function enlaces(pagina, archivos, resolverNombre) {
  const lineas = pagina.cuerpo.split(/\r?\n/);
  const codigo = marcarCodigo(lineas);
  const prosa = lineas.filter((_, i) => !codigo[i]).join('\n').replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, '');
  const relativos = [...prosa.matchAll(/\]\(\s*(?:<([^<>\n]*)>|((?:[^\s()]|\([^\s()]*\))+))/g)]
    .map((m) => m[1] ?? m[2])
    .filter((url) => !/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(url))
    .map((url) => {
      const ruta = decodificar(url.replace(/[?#].*$/, ''));
      const destino = ruta.startsWith('/') ? ruta.slice(1) : posix.join(posix.dirname(pagina.ruta), ruta);
      const carpeta = destino.replace(/\/?$/, '/');
      return { texto: url, destino: archivos.find((a) => a === destino || a.startsWith(carpeta)) };
    });
  const wiki = [...prosa.matchAll(/\[\[([^[\]|#\n\\]+)(?:[|#\\][^[\]\n]*)?\]\]/g)].map((m) => ({ texto: m[0], destino: resolverNombre(m[1].trim()) }));
  return [...relativos, ...wiki];
}

export function revisar({ paginas, archivos, pendientes }, hoy) {
  const errores = [];
  const avisos = [];
  const enlazadas = new Set();
  const porTitulo = new Map();
  const resolverNombre = crearResolutor([...paginas.map((p) => p.ruta), ...archivos]);
  for (const p of paginas) {
    const error = (mensaje) => errores.push(`error ${p.ruta}: ${mensaje}`);
    if (p.faltan.length) error(`falta ${p.faltan.join(', ')}`);
    if (p.tipo && !Object.hasOwn(TIPOS, p.tipo)) error(`tipo inválido "${recortar(p.tipo, 30)}"`);
    if (p.actualizado && !/^\d{4}-\d\d-\d\d$/.test(p.actualizado)) error('actualizado debe ser AAAA-MM-DD');
    for (const f of p.fuentes) if (!/^https?:/i.test(f) && !archivos.includes(f)) error(`no existe la fuente ${recortar(f, 100)}`);
    for (const { texto, destino } of enlaces(p, archivos, resolverNombre)) {
      if (!destino) error(`enlace roto ${recortar(texto, 100)}`);
      else if (destino !== p.ruta) enlazadas.add(destino);
    }
    const titulo = normalizar(p.titulo);
    porTitulo.set(titulo, [...(porTitulo.get(titulo) ?? []), p.ruta]);
  }
  for (const p of paginas) {
    const aviso = (mensaje) => avisos.push(`aviso ${p.ruta}: ${mensaje}`);
    if (!enlazadas.has(p.ruta)) aviso('huérfana');
    if (p.largo > PAGINA_LARGA) aviso(`larga (${p.largo} caracteres)`);
    if ((Date.parse(hoy) - Date.parse(p.actualizado)) / 864e5 > DIAS_VIGENTE) aviso(`sin actualizar desde ${p.actualizado}`);
  }
  for (const rutas of porTitulo.values()) if (rutas.length > 1) avisos.push(`aviso título repetido: ${recortar(rutas.join(', '), 200)}`);
  if (pendientes.length) avisos.push(`aviso ${pendientes.length} fuentes pendientes de ingerir`);
  return { errores, avisos };
}

export function crearIndice(paginas) {
  const orden = [...paginas].sort((a, b) => (a.ruta < b.ruta ? -1 : 1));
  const grupos = [...Object.entries(TIPOS), [undefined, 'Sin tipo válido']].map(([tipo, nombre]) => {
    const suyas = orden.filter((p) => (Object.hasOwn(TIPOS, p.tipo) ? p.tipo : undefined) === tipo);
    const lineas = suyas.map((p) => `- [${p.titulo}](${encodeURI(p.ruta.slice('wiki/'.length))}): ${p.resumen}`);
    return lineas.length ? `\n## ${nombre}\n\n${lineas.join('\n')}\n` : '';
  });
  return `# Índice\n\nGenerado por el script. No lo edites a mano.\n${grupos.join('')}`;
}

const digitos = (s) => [...s.replace(/\D/g, '')].map(Number);

function esTarjeta(valor) {
  const suma = digitos(valor).reverse().reduce((s, d, i) => s + (i % 2 ? (d > 4 ? d * 2 - 9 : d * 2) : d), 0);
  return suma % 10 === 0;
}

function esClabe(valor) {
  const cifras = digitos(valor);
  const suma = cifras.slice(0, 17).reduce((s, d, i) => s + ((d * [3, 7, 1][i % 3]) % 10), 0);
  return (10 - (suma % 10)) % 10 === cifras[17];
}

const esHueco = (v) => /^(?:\$[{(]|\{\{|<|\$[A-Z_][A-Z0-9_]*$)/.test(v);

const conLetraYCifra = (v) => /\p{L}/u.test(v) && /\d/.test(v);

const PATRONES = [
  ['clave privada', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,200}/g],
  ['clave de AWS', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['token de GitHub', /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ['clave de Anthropic', /\bsk-ant-[\w-]{20,}/g],
  ['clave de OpenAI', /\bsk-(?=[\w-]{0,200}\d)[\w-]{20,}/g],
  ['clave de Google', /\b(?:AIza[\w-]{35}|GOCSPX-[\w-]{20,})/g],
  ['clave de Slack', /\bxox[a-z]-[\w-]{10,}|hooks\.slack\.com\/services\/[\w/]{20,}/g],
  ['clave de Stripe', /\b(?:[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9+/=]{24,})/g],
  ['token de GitLab', /\bglpat-[\w-]{20,}/g],
  ['token de npm', /\bnpm_[A-Za-z0-9]{36}/g],
  ['token de Hugging Face', /\bhf_[A-Za-z0-9]{30,}/g],
  ['token Bearer', /\bBearer[ \t]+(?<valor>[\w.~+\/-]{20,}=*)/gi, conLetraYCifra],
  ['JWT', /(?<![\w-])eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/g],
  [
    'contraseña o token',
    /(?:api[_-]?key|account[_-]?key|secret|token)[\w-]{0,40}["'`* \t]*(?:=>|[:=])["'`* \t]*(?<valor>[^\s"'`]{12,})/gi,
    conLetraYCifra,
  ],
  [
    'contraseña',
    /(?:password|passwd|\bpwd|contrase(?:ñ|n\u0303?)a)[\w-]{0,40}["'`* \t]*(?:=>|[:=])["'`* \t]*(?<valor>[^\s"'`]{8,})/gi,
    (v) => conLetraYCifra(v) && !/^~?\//.test(v),
  ],
  // «Palabras clave: …» es texto corriente: aquí se exigen también mayúsculas y minúsculas.
  ['clave', /\bclave["'`* \t]*(?:=>|[:=])["'`* \t]*(?<valor>[^\s"'`]{12,})/gi, (v) => conLetraYCifra(v) && /\p{Lu}/u.test(v) && /\p{Ll}/u.test(v)],
  ['contraseña en una URL', /\b[a-z][\w+.-]{0,20}:\/\/[^\s\/:@]*:(?<valor>[^\s\/@]{6,})(?=@)/gi],
  // Las tarjetas empiezan de 2 a 6; así un identificador de tiempo en milisegundos no cuenta.
  ['tarjeta', /(?<![\w.-])(?=[2-6])(?:\d{13,16}|\d{4}([ -])\d{4}\1\d{4}\1\d{1,4}|\d{4}([ -])\d{6}\2\d{5})(?![\w-])/g, esTarjeta],
  ['CLABE', /(?<![\w.-])\d{3}([ -]?)\d{3}\1\d{11}\1\d(?![\w-])/g, esClabe],
];

export function buscarSecretos(texto, permitidos = new Set()) {
  const hallazgos = [];
  let nuevos = 0;
  for (const [tipo, patron, esValido = () => true] of PATRONES) {
    for (const m of texto.matchAll(patron)) {
      if (nuevos === MAX_HALLAZGOS) break;
      const valor = m.groups?.valor ?? m[0];
      const inicio = m.index + m[0].length - valor.length;
      const fin = inicio + valor.length;
      if (esHueco(valor) || !esValido(valor) || hallazgos.some((h) => inicio < h.fin && fin > h.inicio)) continue;
      const huella = createHash('sha256').update(valor).digest('hex');
      hallazgos.push({ tipo, inicio, fin, huella });
      if (!permitidos.has(huella)) nuevos++;
    }
  }
  let linea = 1, contado = 0;
  return hallazgos
    .filter((h) => !permitidos.has(h.huella))
    .sort((a, b) => a.inicio - b.inicio)
    .map(({ tipo, inicio, huella }) => {
      linea += texto.slice(contado, inicio).split('\n').length - 1;
      contado = inicio;
      return { linea, tipo, huella };
    });
}

// En http el usuario de la URL puede ser un token; en ssh es solo el nombre de la cuenta.
export const sinCredenciales = (texto) =>
  texto.replace(/(https?:\/\/)[^/\s]*@/gi, '$1').replace(/([a-z][\w+.-]*:\/\/[^/\s:@]*):[^/\s]*@/gi, '$1@');

function repoDeGithub(ruta) {
  const m = ruta.match(/^\/?([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return m && !/^\.\.?$/.test(m[2]) ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

export function clasificarUrl(url, enWindows = process.platform === 'win32') {
  const github = (repo) => ({ tipo: 'github', id: `https://github.com/${repo}`, repo });
  const otro = { tipo: 'otro', id: sinCredenciales(url) };
  if (/^file:\/\/\//i.test(url) || (enWindows && /^[a-z]:[\\/]/i.test(url))) return { tipo: 'local', id: url };
  const corta = !/^[\w+.-]+:\/\//.test(url) && url.match(/^(?:[^@/\s]+@)?([^:/\s]+):(?!:)(.*)$/);
  if (!corta && !url.includes(':')) return /^(?:\/\/|\\\\)/.test(url) ? otro : { tipo: 'local', id: url };
  let destino;
  try {
    destino = corta ? { hostname: corta[1], pathname: corta[2] } : new URL(url);
  } catch {
    return otro;
  }
  const repo = /^(?:www\.|ssh\.)?github\.com$/i.test(destino.hostname) && repoDeGithub(destino.pathname);
  return repo ? github(repo) : otro;
}

const configMaquina = () => join(homedir(), CONFIG_MAQUINA);
const absoluta = (ruta) => resolve(ruta.replace(/^~(?=$|[\\/])/, () => homedir()));

function hoy() {
  const ahora = new Date();
  return new Date(ahora - ahora.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function leerJson(ruta) {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    return null;
  }
}

const esCerebro = (dir) => typeof leerJson(join(dir, MARCADOR))?.version === 'number';

function escribir(ruta, contenido) {
  mkdirSync(dirname(ruta), { recursive: true });
  const temporal = join(dirname(ruta), `.cerebro-${process.pid}.tmp`);
  writeFileSync(temporal, contenido);
  renameSync(temporal, ruta);
}

const configurarMaquina = (cambios) => escribir(configMaquina(), `${JSON.stringify({ ...leerJson(configMaquina()), ...cambios })}\n`);

// Un repositorio puede traer enlaces simbólicos que apunten a cualquier archivo del equipo.
function rutaPropia(dir, ruta) {
  let actual = dir;
  for (const parte of ruta.split('/')) {
    actual = join(actual, parte);
    if (lstatSync(actual, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Fallo(USO, `${ruta} pasa por un enlace simbólico. Quítalo del cerebro.`);
  }
  return actual;
}

function escribirNuevo(dir, base, extension, contenido) {
  for (let n = 1; ; n++) {
    const ruta = `${base}${n > 1 ? `-${n}` : ''}${extension}`;
    const destino = rutaPropia(dir, ruta);
    if (!existsSync(destino)) {
      escribir(destino, contenido);
      return ruta;
    }
    if (readFileSync(destino).equals(Buffer.from(contenido))) return ruta;
  }
}

function aTexto(datos, max = MAX_TEXTO) {
  if (datos.length > max) return null;
  if (datos[0] === 0xff && datos[1] === 0xfe) return datos.toString('utf16le');
  if (datos[0] === 0xfe && datos[1] === 0xff) return Buffer.from(datos.subarray(0, datos.length & ~1)).swap16().toString('utf16le');
  return datos.subarray(0, 8000).includes(0) ? null : datos.toString('utf8');
}

const leerTexto = (ruta, max) => aTexto(readFileSync(ruta), max);

function recorrer(dir, conOcultos = false, prefijo = '') {
  return readdirSync(join(dir, prefijo), { withFileTypes: true })
    .filter((e) => conOcultos || !e.name.startsWith('.'))
    .flatMap((e) => (e.isDirectory() ? recorrer(dir, conOcultos, `${prefijo}${e.name}/`) : e.isFile() ? [prefijo + e.name] : []))
    .sort();
}

function cargar(dir) {
  const archivos = recorrer(dir);
  const abrir = (ruta) => crearPagina(ruta, leerTexto(join(dir, ruta)) ?? '');
  const paginas = archivos.filter(esPagina).map(abrir);
  const citadas = new Set(paginas.flatMap((p) => p.fuentes));
  const crudos = archivos.filter((r) => r.startsWith('raw/') && !r.startsWith('raw/assets/'));
  return { archivos, paginas, crudos, pendientes: crudos.filter((r) => !citadas.has(r)), abrir };
}

function ancestrosDe(dir) {
  const padre = dirname(dir);
  return padre === dir ? [dir] : [dir, ...ancestrosDe(padre)];
}

function encontrarCerebro(opcion) {
  const explicito = opcion || process.env.CEREBRO_DIR;
  if (explicito) {
    if (esCerebro(absoluta(explicito))) return absoluta(explicito);
    throw new Fallo(USO, `${explicito} no es un cerebro: falta ${MARCADOR}.`);
  }
  // Un proyecto ajeno puede traer un marcador: sin configuración solo vale el nombre acordado y fuera de otro repositorio.
  const ancestros = ancestrosDe(process.cwd());
  const cercanos = [...ancestros.filter((d) => basename(d) === NOMBRE_CEREBRO), ...ancestros.map((d) => join(dirname(d), NOMBRE_CEREBRO))]
    .filter((d) => !ancestrosDe(dirname(d)).some((a) => existsSync(join(a, '.git'))));
  const candidatos = [leerJson(configMaquina())?.directorio, ...cercanos, join(homedir(), NOMBRE_CEREBRO)];
  const dir = candidatos.find((d) => d && esCerebro(d));
  if (!dir) throw new Fallo(USO, 'No hay cerebro en esta máquina. Ejecuta /cerebro:iniciar.');
  return dir;
}

function ubicar(dir, nombre) {
  if (isAbsolute(nombre) || win32.isAbsolute(nombre) || nombre.split(/[\\/]/).includes('..')) {
    throw new Fallo(USO, 'Solo se leen rutas dentro de wiki/ y raw/.');
  }
  const base = /^(?:wiki|raw)\//.test(nombre) ? nombre : `wiki/${nombre}`;
  const esArchivo = (ruta) => statSync(join(dir, ruta), { throwIfNoEntry: false })?.isFile();
  const ruta = [base, `${base}.md`].find(esArchivo) ?? crearResolutor(recorrer(dir).filter(esPagina))(nombre);
  if (!ruta) throw new Fallo(USO, `No existe ${nombre}. Usa buscar.`);
  const real = realpathSync(join(dir, ruta));
  if (!['wiki', 'raw'].some((d) => real.startsWith(join(realpathSync(dir), d) + sep))) {
    throw new Fallo(USO, 'Solo se leen archivos dentro de wiki/ y raw/.');
  }
  return ruta;
}

async function leerEntrada() {
  const partes = [];
  for await (const parte of process.stdin) partes.push(parte);
  return Buffer.concat(partes);
}

function ejecutarGit(dir, args, { entrada, binario = false } = {}) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' };
  // Un hook de otro repositorio puede dejar estas variables apuntando a él.
  for (const nombre of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[nombre];
  const r = spawnSync('git', ['-C', dir, ...args], { env, input: entrada, maxBuffer: Infinity, windowsHide: true });
  if (r.error) throw new Fallo(GIT, `No se pudo ejecutar git: ${r.error.code}`);
  return { ok: r.status === 0, salida: binario ? r.stdout : r.stdout.toString('utf8'), error: r.stderr.toString('utf8') };
}

function git(dir, ...args) {
  const r = ejecutarGit(dir, args);
  if (!r.ok) throw new Fallo(GIT, `git ${args[0]} falló: ${recortar(sinCredenciales(r.error || r.salida).trim(), 500)}`);
  return r.salida.trim();
}

const gitPuede = (dir, ...args) => ejecutarGit(dir, args).ok;
const tieneCommits = (dir) => gitPuede(dir, 'rev-parse', '--verify', '-q', 'HEAD');
const urlsDeSubida = (dir) => ejecutarGit(dir, ['remote', 'get-url', '--push', '--all', 'origin']).salida.split('\n').filter(Boolean);

function exigirRepoPropio(dir) {
  const r = ejecutarGit(dir, ['rev-parse', '--absolute-git-dir', '--show-prefix']);
  const [carpetaGit, prefijo] = r.salida.split('\n');
  if (!r.ok) throw new Fallo(GIT, `El cerebro no es un repositorio git. Ejecuta iniciar "${dir}". ${recortar(r.error.trim(), 200)}`);
  if (prefijo) throw new Fallo(GIT, 'El cerebro está dentro de otro repositorio git. Muévelo a una carpeta propia.');
  return carpetaGit;
}

function sigueVivo(pid) {
  try {
    return process.kill(pid, 0);
  } catch (e) {
    return e.code === 'EPERM';
  }
}

async function conCandado(dir, tarea) {
  const carpetaGit = exigirRepoPropio(dir);
  const candado = join(carpetaGit, 'cerebro.lock');
  const rebaseAMedias = () => ['rebase-merge', 'rebase-apply'].some((d) => existsSync(join(carpetaGit, d)));
  for (let intento = 1; ; intento++) {
    try {
      writeFileSync(candado, String(process.pid), { flag: 'wx' });
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    const dueno = leerJson(candado);
    const edad = Date.now() - (statSync(candado, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (edad > CANDADO_VIEJO || (dueno && !sigueVivo(dueno))) {
      if (rebaseAMedias()) git(dir, 'rebase', '--abort');
      rmSync(candado, { force: true });
    } else if (intento > 60) throw new Fallo(GIT, 'Otra sesión está guardando en el cerebro. Repite en un momento.');
    else await setTimeout(500);
  }
  try {
    if (rebaseAMedias()) throw new Fallo(GIT, 'Hay un rebase a medias en el cerebro. Termínalo con git rebase --continue o --abort.');
    return await tarea();
  } finally {
    rmSync(candado, { force: true });
  }
}

function escribirIndice(dir) {
  const ruta = rutaPropia(dir, 'wiki/index.md');
  const contenido = crearIndice(cargar(dir).paginas);
  if (!existsSync(ruta) || readFileSync(ruta, 'utf8') !== contenido) escribir(ruta, contenido);
}

function permitidosDe(dir) {
  const ruta = join(dir, PERMITIDOS);
  return new Set(existsSync(ruta) ? readFileSync(ruta, 'utf8').match(/\b[a-f0-9]{64}\b/g) : []);
}

function exigirSinSecretos(dir, textos, consejo) {
  const permitidos = permitidosDe(dir);
  const lineas = [];
  for (const [nombre, texto] of textos) {
    for (const h of buscarSecretos(texto, permitidos)) lineas.push(`${nombre}:${h.linea} ${h.tipo} sha256=${h.huella}`);
  }
  if (!lineas.length) return;
  const resto = lineas.length > 20 ? `\n… y al menos ${lineas.length - 20} más` : '';
  throw new Fallo(SECRETO, `${consejo}\n${lineas.slice(0, 20).join('\n')}${resto}\nSi es un falso positivo, agrega su sha256 a ${PERMITIDOS}.`);
}

function objetosSinSubir(dir) {
  const nombres = new Map();
  for (const linea of git(dir, 'rev-list', '--objects', 'HEAD', '--not', '--remotes=origin').split('\n').filter(Boolean)) {
    const [, id, ruta] = linea.match(/^(\w+) ?(.*)$/);
    nombres.set(id, ruta || `commit ${id.slice(0, 8)}`);
  }
  const consultar = (modo, ids) => ejecutarGit(dir, ['cat-file', modo], { entrada: `${ids.join('\n')}\n`, binario: true }).salida;
  const elegidos = consultar('--batch-check', [...nombres.keys()]).toString().split('\n')
    .map((linea) => linea.split(' '))
    .filter(([, tipo, tamano]) => (tipo === 'blob' || tipo === 'commit') && Number(tamano) <= MAX_FUENTE)
    .map(([id]) => id);
  const lote = consultar('--batch', elegidos);
  const textos = [];
  for (let i = 0; elegidos.length && i < lote.length; ) {
    const finCabecera = lote.indexOf(10, i);
    const [id, , tamano] = lote.toString('utf8', i, finCabecera).split(' ');
    const fin = finCabecera + 1 + Number(tamano);
    const texto = aTexto(lote.subarray(finCabecera + 1, fin), MAX_FUENTE);
    if (texto !== null) textos.push([nombres.get(id), texto]);
    i = fin + 1;
  }
  return textos;
}

async function pedir(url) {
  // curl respeta el proxy y los certificados del sistema; fetch cubre las máquinas sin curl.
  const r = spawnSync('curl', ['-q', '-sL', '-m', '10', '-A', 'cerebro-plugin', '-w', '\n%{http_code}', url], { encoding: 'utf8', windowsHide: true });
  if (r.status === 0) {
    const corte = r.stdout.lastIndexOf('\n');
    return { estado: Number(r.stdout.slice(corte + 1)), cuerpo: r.stdout.slice(0, corte) };
  }
  try {
    const respuesta = await fetch(url, { headers: { 'User-Agent': 'cerebro-plugin' }, signal: AbortSignal.timeout(10000) });
    return { estado: respuesta.status, cuerpo: await respuesta.text() };
  } catch {
    return { estado: 0, cuerpo: '' };
  }
}

export function interpretarGithub({ estado, cuerpo }) {
  if (estado === 404) return 'privado';
  if (estado !== 200) return 'desconocido';
  try {
    return { true: 'privado', false: 'publico' }[JSON.parse(cuerpo).private] ?? 'desconocido';
  } catch {
    return 'desconocido';
  }
}

async function veredictos(dir) {
  const base = process.env.CEREBRO_API_GITHUB || 'https://api.github.com';
  const resultados = [];
  for (const destino of urlsDeSubida(dir).map((url) => clasificarUrl(url))) {
    if (destino.tipo === 'local') resultados.push({ ...destino, veredicto: 'privado', motivo: '' });
    else if (destino.tipo === 'otro') resultados.push({ ...destino, veredicto: 'desconocido', motivo: 'no es GitHub' });
    else {
      const respuesta = await pedir(`${base}/repos/${destino.repo}`);
      const motivo = respuesta.estado ? `GitHub respondió ${respuesta.estado}` : 'sin conexión con GitHub';
      resultados.push({ ...destino, veredicto: interpretarGithub(respuesta), motivo });
    }
  }
  const publico = resultados.find((r) => r.veredicto === 'publico');
  if (publico) throw new Fallo(PRIVACIDAD, `${publico.id} es PÚBLICO. No se subió nada. Vuélvelo privado en GitHub y repite.`);
  return resultados;
}

async function exigirPrivado(dir) {
  const confirmado = leerJson(configMaquina())?.remotoPrivado;
  const idConfirmado = confirmado && clasificarUrl(confirmado).id;
  const dudoso = (await veredictos(dir)).find((r) => r.veredicto === 'desconocido' && r.id !== idConfirmado);
  if (dudoso) {
    throw new Fallo(PRIVACIDAD, `No se pudo comprobar que ${dudoso.id} sea privado (${dudoso.motivo}). No se subió nada. Si el usuario confirma que es privado, ejecuta confirmar-privado.`);
  }
}

async function sincronizar(dir) {
  if (!urlsDeSubida(dir).length) return 'Sin remoto: solo está en esta máquina.';
  await exigirPrivado(dir);
  if (git(dir, 'status', '--porcelain', '--untracked-files=no')) throw new Fallo(GIT, 'Hay cambios sin guardar. Usa guardar.');
  const rama = git(dir, 'symbolic-ref', '--short', 'HEAD');
  const remota = `refs/remotes/origin/${rama}`;
  git(dir, 'fetch', '-q', '--prune', 'origin');
  if (gitPuede(dir, 'rev-parse', '--verify', '-q', remota)) {
    const rebase = ejecutarGit(dir, ['rebase', '-q', remota]);
    if (!rebase.ok) {
      const conflictos = git(dir, 'diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean);
      ejecutarGit(dir, ['rebase', '--abort']);
      const detalle = conflictos.length ? `Conflicto con el remoto en: ${conflictos.join(', ')}` : recortar(sinCredenciales(rebase.error).trim(), 500);
      throw new Fallo(GIT, detalle);
    }
  }
  escribirIndice(dir);
  git(dir, 'add', '--', 'wiki/index.md');
  if (!gitPuede(dir, 'diff', '--cached', '--quiet')) git(dir, 'commit', '-q', '-m', 'indice: regenerado', '--', 'wiki/index.md');
  if (!git(dir, 'rev-list', '-n1', 'HEAD', '--not', '--remotes=origin')) return 'Al día.';
  exigirSinSecretos(dir, objetosSinSubir(dir), 'Hay secretos en commits sin subir. No se subió nada. Quítalos y rehaz esos commits:');
  git(dir, 'push', '-q', '-u', 'origin', `HEAD:refs/heads/${rama}`);
  return 'Subido.';
}

async function guardar(dir, operacion, mensaje, { subir = true } = {}) {
  const entrada = `## [${hoy()}] ${unaLinea(operacion)} | ${unaLinea(mensaje)}`;
  const cambios = ejecutarGit(dir, ['status', '--porcelain', '-z', '-uall', '--no-renames']).salida.split('\0').filter(Boolean).map((e) => e.slice(3));
  for (const ruta of cambios) if (ruta.includes('/')) rutaPropia(dir, posix.dirname(ruta));
  const textos = cambios
    .filter((ruta) => lstatSync(join(dir, ruta), { throwIfNoEntry: false })?.isFile())
    .map((ruta) => [ruta, leerTexto(join(dir, ruta), MAX_FUENTE)]);
  const ilegibles = textos.filter(([, texto]) => texto === null).length;
  exigirSinSecretos(dir, [...textos.filter(([, texto]) => texto !== null), ['mensaje', entrada]], 'Secretos detectados. No se guardó nada:');

  const rutaLog = rutaPropia(dir, 'wiki/log.md');
  const log = existsSync(rutaLog) ? readFileSync(rutaLog, 'utf8') : '# Historial\n';
  const veces = (texto) => texto.split(/\r?\n/).filter((linea) => linea === entrada).length;
  const confirmadas = veces(ejecutarGit(dir, ['show', 'HEAD:wiki/log.md']).salida);
  const hayQueGuardar = cambios.length > 0 || (operacion === 'revisar' && !confirmadas);
  if (hayQueGuardar) {
    if (veces(log) <= confirmadas) escribir(rutaLog, `${log.trimEnd()}\n${entrada}\n`);
    escribirIndice(dir);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', entrada.slice('## [AAAA-MM-DD] '.length).replace(' | ', ': '));
  }
  const hecho = hayQueGuardar ? `Guardado (${cambios.length} archivos${ilegibles ? `; ${ilegibles} binarios o de más de 50 MB sin revisar secretos` : ''}).` : 'Sin cambios.';
  if (!subir) return `${hecho} Sin subir.`;
  try {
    return `${hecho} ${await sincronizar(dir)}`;
  } catch (e) {
    throw e instanceof Fallo ? new Fallo(e.codigo, `${hecho} Quedó en local, sin subir. ${e.message}`) : e;
  }
}

function exigirCarpetaApta(dir) {
  let existente = dir;
  while (!existsSync(existente)) existente = dirname(existente);
  const repo = ejecutarGit(existente, ['rev-parse', '--show-prefix']);
  if (repo.ok && (existente !== dir || repo.salida.trim())) throw new Fallo(USO, `${dir} está dentro de otro repositorio git. Elige otra carpeta.`);
  if (existente !== dir || esCerebro(dir)) return;
  const ajenos = readdirSync(dir).filter((n) => !/^(?:\.git|\.gitignore|readme.*|license.*)$/i.test(n));
  if (ajenos.length) throw new Fallo(USO, `${dir} no está vacía y no es un cerebro. Elige otra carpeta.`);
}

function copiarPlantillas(dir) {
  const conPunto = { 'cerebro.json': MARCADOR, gitignore: '.gitignore', gitattributes: '.gitattributes' };
  for (const plantilla of recorrer(PLANTILLAS, true)) {
    const destino = rutaPropia(dir, conPunto[plantilla] ?? plantilla);
    mkdirSync(dirname(destino), { recursive: true });
    if (!existsSync(destino)) copyFileSync(join(PLANTILLAS, plantilla), destino);
  }
}

async function iniciar(_, [carpeta], { remoto }) {
  if (!carpeta) throw new Fallo(USO, `Uso: ${COMANDOS.iniciar.uso}`);
  const dir = absoluta(carpeta);
  const url = remoto && sinCredenciales(remoto);
  exigirCarpetaApta(dir);
  mkdirSync(dir, { recursive: true });
  if (url && !readdirSync(dir).length && gitPuede(dir, 'clone', '-q', '--', url, '.')) exigirCarpetaApta(dir);

  const terminado = esCerebro(dir) && tieneCommits(dir);
  if (!terminado) git(dir, 'init', '-q');
  if (!tieneCommits(dir)) git(dir, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  const [actual] = urlsDeSubida(dir);
  if (url && !actual) git(dir, 'remote', 'add', '--', 'origin', url);
  if (url && actual && clasificarUrl(actual).id !== clasificarUrl(url).id) {
    throw new Fallo(USO, `El cerebro ya usa el remoto ${sinCredenciales(actual)}. No se cambió.`);
  }
  if (!terminado) copiarPlantillas(dir);
  configurarMaquina({ directorio: dir });
  if (!terminado) return `Cerebro creado en ${dir}. ${await conCandado(dir, () => guardar(dir, 'iniciar', 'cerebro creado'))}`;
  return `Cerebro enlazado en ${dir}.${url ? ` ${await conCandado(dir, () => sincronizar(dir))}` : ''}`;
}

const tituloDe = (texto) => recortar(unaLinea(texto.trim().split('\n')[0].replace(/^#+/, '')), 80);

async function anotar(dir, partes, { titulo, proyecto, 'sin-subir': sinSubir }) {
  const texto = (partes.length === 1 && partes[0] === '-' ? (await leerEntrada()).toString('utf8') : partes.join(' ')).trim();
  if (!texto) throw new Fallo(USO, 'La nota está vacía.');
  const nombre = titulo || tituloDe(texto);
  const raizProyecto = ejecutarGit(process.cwd(), ['rev-parse', '--show-toplevel']).salida.trim() || process.cwd();
  const contenido = conCabecera({ titulo: nombre, proyecto: proyecto || basename(raizProyecto), fecha: hoy() }, texto);
  exigirSinSecretos(dir, [['nota', contenido]], 'Secretos detectados. No se guardó la nota:');
  const ruta = escribirNuevo(dir, `raw/notas/${hoy()}-${slug(nombre) || 'nota'}`, '.md', contenido);
  return `${ruta}\n${await guardar(dir, 'anotar', nombre, { subir: !sinSubir })}`;
}

async function agregar(dir, [origen], { titulo, url }) {
  if (!origen) throw new Fallo(USO, `Uso: ${COMANDOS.agregar.uso}`);
  const deEntrada = origen === '-';
  const info = !deEntrada && statSync(absoluta(origen), { throwIfNoEntry: false });
  if (!deEntrada && !info?.isFile()) throw new Fallo(USO, `No existe el archivo ${origen}.`);
  const datos = info?.size > MAX_FUENTE ? null : deEntrada ? await leerEntrada() : readFileSync(absoluta(origen));
  if (!datos || datos.length > MAX_FUENTE) throw new Fallo(USO, 'La fuente pesa más de 50 MB.');
  const texto = deEntrada && datos.toString('utf8').trim();
  if (deEntrada && !texto) throw new Fallo(USO, 'La fuente está vacía.');

  const mismoContenido = (ruta) => {
    const completa = join(dir, ruta);
    if (deEntrada) return ruta.endsWith('.md') && parsear(leerTexto(completa) ?? '').cuerpo.trim() === texto;
    return statSync(completa).size === datos.length && readFileSync(completa).equals(datos);
  };
  const existente = recorrer(dir).filter((r) => r.startsWith('raw/')).find(mismoContenido);
  if (existente) return existente;

  const nombre = titulo || (deEntrada ? tituloDe(texto) : basename(origen, extname(origen)));
  const base = `raw/${hoy()}-${slug(nombre) || 'fuente'}`;
  if (deEntrada) return escribirNuevo(dir, base, '.md', conCabecera({ titulo: nombre, url, fecha: hoy() }, texto));
  if (url) console.error('La url solo se guarda al agregar por stdin. Cítala en la página.');
  return escribirNuevo(dir, base, extname(origen).toLowerCase(), datos);
}

function leer(dir, [referencia], { max }) {
  if (!referencia) throw new Fallo(USO, `Uso: ${COMANDOS.leer.uso}`);
  const limite = entero(max, SALIDA_LEER);
  const [nombre, ancla] = referencia.split(/#(.*)/s);
  const ruta = ubicar(dir, nombre);
  const texto = leerTexto(join(dir, ruta));
  if (texto === null) return `Binario o mayor de 5 MB. Ábrelo con Read: ${join(dir, ruta)}`;
  if (!ancla && texto.length <= limite) return texto.trim();

  const pagina = crearPagina(ruta, texto);
  const catalogo = pagina.secciones.map((s) => `#${s.slug} (${s.texto.length})`).join('\n');
  if (!ancla) return recortar(`${pagina.titulo} | ${pagina.tipo} | ${pagina.resumen}\n${texto.length} caracteres. Lee una sección:\n${catalogo}`, limite);
  const buscada = slug(ancla);
  const seccion = pagina.secciones.find((s) => s.slug === buscada) ?? pagina.secciones.find((s) => s.slug.startsWith(buscada));
  if (!buscada || !seccion) throw new Fallo(USO, recortar(`No existe esa sección en ${ruta}. Hay:\n${catalogo}`, limite));
  const contenido = `${seccion.titulo ? `## ${seccion.titulo}\n` : ''}${seccion.texto}`;
  if (contenido.length <= limite) return contenido;
  const aviso = `\n[cortado: ${limite} de ${contenido.length} caracteres; usa --max]`;
  return contenido.slice(0, Math.max(0, limite - aviso.length)) + aviso;
}

function comandoBuscar(dir, partes, { n }) {
  const consulta = unaLinea(partes.join(' '));
  if (!consulta) throw new Fallo(USO, `Uso: ${COMANDOS.buscar.uso}`);
  const { paginas, pendientes, abrir } = cargar(dir);
  const crudas = pendientes.filter((r) => /\.(?:md|txt)$/i.test(r)).map(abrir);
  return formatear(buscar([...paginas, ...crudas], consulta, entero(n, 5))) || `Sin resultados para: ${recortar(consulta, 100)}`;
}

function comandoRevisar(dir, _, { cambiadas }) {
  const cerebro = cargar(dir);
  if (cambiadas) {
    const log = readFileSync(rutaPropia(dir, 'wiki/log.md'), 'utf8');
    const ultima = [...log.matchAll(/^## \[(\d{4}-\d\d-\d\d)\] revisar \|/gm)].map((m) => m[1]).sort().at(-1) ?? '';
    const recientes = cerebro.paginas.filter((p) => !p.actualizado || p.actualizado >= ultima);
    return recientes.map((p) => `${p.ruta} | ${p.titulo} | ${p.tags.join(', ')}`).join('\n') || `Sin cambios desde ${ultima}.`;
  }
  const { errores, avisos } = revisar(cerebro, hoy());
  if (errores.length) process.exitCode = 1;
  const lineas = [...errores, ...avisos];
  const visibles = lineas.length > 39 ? [...lineas.slice(0, 38), `… y ${lineas.length - 38} más`] : lineas;
  return [...visibles, `${cerebro.paginas.length} páginas, ${errores.length} errores, ${avisos.length} avisos`].join('\n');
}

function pendientes(dir) {
  const rutas = cargar(dir).pendientes;
  return [...rutas.slice(0, 30), `${rutas.length} pendientes`].join('\n');
}

async function confirmarPrivado(dir) {
  const remotos = (await veredictos(dir)).filter((r) => r.tipo !== 'local');
  if (!remotos.length) throw new Fallo(USO, 'No hay un remoto que confirmar.');
  const { id } = remotos.find((r) => r.veredicto === 'desconocido') ?? remotos[0];
  configurarMaquina({ remotoPrivado: id });
  return `${id} queda confirmado como privado en esta máquina.`;
}

function estado(dir) {
  exigirRepoPropio(dir);
  const { paginas, crudos, pendientes: sinIngerir } = cargar(dir);
  const [url] = urlsDeSubida(dir);
  const tokens = Math.round(paginas.reduce((suma, p) => suma + p.largo, 0) / 4);
  const sinSubir = git(dir, 'rev-list', '--count', 'HEAD', '--not', '--remotes=origin');
  const sinGuardar = git(dir, 'status', '--porcelain', '-uall').split('\n').filter(Boolean).length;
  return [
    `directorio: ${dir}`,
    `páginas: ${paginas.length} (~${tokens} tokens)`,
    `fuentes: ${crudos.length} (${sinIngerir.length} pendientes)`,
    `sin guardar: ${sinGuardar} archivos`,
    `sin subir: ${sinSubir} commits`,
    `remoto: ${url ? sinCredenciales(url) : 'ninguno'}`,
  ].join('\n');
}

function entero(valor, porDefecto) {
  if (valor === undefined) return porDefecto;
  if (!/^[1-9]\d*$/.test(valor)) throw new Fallo(USO, 'Se esperaba un número entero positivo.');
  return Number(valor);
}

const TEXTO = { type: 'string' };
const SI_NO = { type: 'boolean' };

const COMANDOS = {
  iniciar: { uso: 'iniciar <carpeta> [--remoto <url>]', opciones: { remoto: TEXTO }, sinCerebro: true, ejecutar: iniciar },
  buscar: { uso: 'buscar <consulta> [-n 5]', opciones: { n: { ...TEXTO, short: 'n' } }, ejecutar: comandoBuscar },
  leer: { uso: 'leer <ruta>[#seccion] [--max 6000]', opciones: { max: TEXTO }, ejecutar: leer },
  anotar: {
    uso: 'anotar [--titulo T] [--proyecto P] [--sin-subir] <texto|->',
    opciones: { titulo: TEXTO, proyecto: TEXTO, 'sin-subir': SI_NO },
    candado: true,
    ejecutar: anotar,
  },
  agregar: { uso: 'agregar <archivo|-> [--titulo T] [--url U]', opciones: { titulo: TEXTO, url: TEXTO }, ejecutar: agregar },
  pendientes: { uso: 'pendientes', ejecutar: pendientes },
  revisar: { uso: 'revisar [--cambiadas]', opciones: { cambiadas: SI_NO }, ejecutar: comandoRevisar },
  indice: {
    uso: 'indice',
    ejecutar: (dir) => {
      escribirIndice(dir);
      return 'wiki/index.md';
    },
  },
  guardar: {
    uso: 'guardar <operacion> <mensaje>',
    candado: true,
    ejecutar: (dir, [operacion, ...mensaje]) => {
      if (!mensaje.length) throw new Fallo(USO, `Uso: ${COMANDOS.guardar.uso}`);
      return guardar(dir, operacion, mensaje.join(' '));
    },
  },
  sincronizar: { uso: 'sincronizar', candado: true, ejecutar: sincronizar },
  'confirmar-privado': { uso: 'confirmar-privado', candado: true, ejecutar: confirmarPrivado },
  estado: { uso: 'estado', ejecutar: estado },
};

function interpretar(comando, args) {
  try {
    return parseArgs({ args, allowPositionals: true, options: { dir: TEXTO, ...comando.opciones } });
  } catch {
    throw new Fallo(USO, `Uso: ${comando.uso}`);
  }
}

async function principal([nombre = '', ...resto]) {
  const comando = Object.hasOwn(COMANDOS, nombre) && COMANDOS[nombre];
  if (!comando) throw new Fallo(USO, `Comandos:\n${Object.values(COMANDOS).map((c) => c.uso).join('\n')}`);
  // El cerebro es privado también para las demás cuentas del equipo.
  process.umask(0o077);
  const { values, positionals } = interpretar(comando, resto);
  const dir = comando.sinCerebro ? null : encontrarCerebro(values.dir);
  const tarea = () => comando.ejecutar(dir, positionals, values);
  console.log(await (comando.candado ? conCandado(dir, tarea) : tarea()));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Fallo || e.code ? e.message : e);
    process.exitCode = e.codigo ?? USO;
  });
}
