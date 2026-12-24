import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buscarSecretos, clasificarUrl, crearPagina, revisar, sinCredenciales } from '../plugins/cerebro/scripts/cerebro.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/cerebro/scripts/cerebro.mjs', import.meta.url));
const TEMPORAL = realpathSync(mkdtempSync(join(tmpdir(), 'cerebro-')));
const SERVIDOR_GIT = join(TEMPORAL, 'github');
const respuestas = new Map();
const peticiones = [];
let api;
let contador = 0;

const servidor = createServer((pedido, respuesta) => {
  peticiones.push(pedido);
  const { estado, cuerpo = {} } = respuestas.get(pedido.url.replace('/repos/', '')) ?? { estado: 404 };
  respuesta.writeHead(estado, { 'content-type': 'application/json' }).end(JSON.stringify(cuerpo));
});

before(async () => {
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  api = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => {
  servidor.close();
  rmSync(TEMPORAL, { recursive: true, force: true });
});

function maquina() {
  const home = join(TEMPORAL, `m${++contador}`);
  const proyecto = join(home, 'trabajo', 'mi-proyecto');
  mkdirSync(proyecto, { recursive: true });
  const ssh = join(home, 'ssh-falso.mjs');
  writeFileSync(ssh, `import { spawnSync } from 'node:child_process';
    const [, servicio, ruta] = process.argv.at(-1).match(/^git-([\\w-]+) '\\/?(.*)'$/);
    process.exit(spawnSync('git', [servicio, ${JSON.stringify(SERVIDOR_GIT)} + '/' + ruta], { stdio: 'inherit' }).status);`);
  writeFileSync(join(home, 'gitconfig'), `[user]\n name = Prueba\n email = prueba@example.com\n[ssh]\n variant = ssh\n[core]\n sshCommand = ${JSON.stringify(`"${process.execPath}" "${ssh}"`)}\n`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:GIT_|CEREBRO_|NODE_)|proxy/i.test(k)));
  Object.assign(env, {
    HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: join(home, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', CEREBRO_API_GITHUB: api, NO_PROXY: '127.0.0.1',
  });
  const cerebro = (args, { cwd = proyecto, entrada = '', extra = {} } = {}) =>
    new Promise((listo) => {
      const hijo = spawn(process.execPath, [SCRIPT, ...args], { cwd, env: { ...env, ...extra } });
      let salida = '';
      let error = '';
      hijo.stdout.setEncoding('utf8').on('data', (d) => (salida += d));
      hijo.stderr.setEncoding('utf8').on('data', (d) => (error += d));
      hijo.on('close', (codigo) => listo({ codigo, salida, error, todo: salida + error }));
      hijo.stdin.end(entrada);
    });
  const git = (dir, ...args) => {
    const r = spawnSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  return { home, proyecto, env, cerebro, git, dir: join(home, 'cerebro-conocimiento') };
}

async function conCerebro(...opciones) {
  const m = maquina();
  const r = await m.cerebro(['iniciar', m.dir, ...opciones]);
  return { ...m, inicio: r };
}

function repoEnServidor(nombre, respuesta) {
  const ruta = join(SERVIDOR_GIT, `${nombre}.git`);
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', ruta]);
  if (respuesta) respuestas.set(nombre, respuesta);
  return { ruta, ssh: `git@github.com:${nombre}.git`, commits: () => Number(spawnSync('git', ['-C', ruta, 'rev-list', '--all', '--count'], { encoding: 'utf8' }).stdout) };
}

function escribir(dir, ruta, texto) {
  mkdirSync(dirname(join(dir, ruta)), { recursive: true });
  writeFileSync(join(dir, ruta), texto);
}

const fecha = (dias = 0) => {
  const d = new Date(Date.now() - dias * 864e5);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const pagina = (titulo, cuerpo, campos = {}) => {
  const datos = { titulo, resumen: `Resumen de ${titulo}`, tipo: 'concepto', tags: '[prueba]', fuentes: '[]', actualizado: fecha(), ...campos };
  return `---\n${Object.entries(datos).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n${cuerpo}\n`;
};
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const PRIVADO = { estado: 200, cuerpo: { private: true } };
const PUBLICO = { estado: 200, cuerpo: { private: false } };

const TOKEN = ['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_');
const SECRETOS = {
  aws: `AKIA${'ABCDEFGH12345678'}`,
  anthropic: ['sk', 'ant', 'api03', 'x9'.repeat(15)].join('-'),
  openai: ['sk', 'proj', 'Ab1'.repeat(10)].join('-'),
  google: `AIza${'Ab1_x'.repeat(7)}`,
  slack: ['xoxb', '123456789012', 'abcdefABCDEF'].join('-'),
  stripe: ['sk', 'live', 'Ab1'.repeat(8)].join('_'),
  privada: `-----BEGIN RSA ${'PRIVATE'} KEY-----\nMIIEabc123\n`,
  jwt: ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0In0', 'abc123def456'].join('.'),
  asignacion: `**Contraseña:** ${'Tr0ub4dor'}${'Zx81Qw'}`,
  tarjeta: ['4111', '1111', '1111', '1111'].join(' '),
  clabe: `03218000011835971${'9'}`,
  url: `postgres://admin:${'hunter'}${'dos'}@db.example.com/x`,
};

test('iniciar crea el cerebro, y repetirlo no cambia nada', async () => {
  const m = await conCerebro();
  assert.equal(m.inicio.codigo, 0, m.inicio.todo);
  for (const ruta of ['.cerebro.json', '.gitignore', '.gitattributes', 'CLAUDE.md', 'raw/assets/.gitkeep', 'wiki/log.md', 'wiki/index.md']) {
    assert.ok(existsSync(join(m.dir, ruta)), ruta);
  }
  assert.equal(m.git(m.dir, 'branch', '--show-current'), 'main');
  assert.equal(m.git(m.dir, 'status', '--porcelain'), '');
  assert.deepEqual(JSON.parse(readFileSync(join(m.home, '.cerebro-maquina.json'), 'utf8')), { directorio: m.dir });

  writeFileSync(join(m.dir, 'CLAUDE.md'), 'reglas propias\n');
  const cabeza = m.git(m.dir, 'rev-parse', 'HEAD');
  rmSync(join(m.home, '.cerebro-maquina.json'));
  assert.equal((await m.cerebro(['iniciar', '~/cerebro-conocimiento'])).codigo, 0);
  assert.equal(m.git(m.dir, 'rev-parse', 'HEAD'), cabeza);
  assert.equal(readFileSync(join(m.dir, 'CLAUDE.md'), 'utf8'), 'reglas propias\n');
  assert.ok(existsSync(join(m.home, '.cerebro-maquina.json')));
});

test('iniciar completa una creación que se interrumpió', async () => {
  const m = maquina();
  escribir(m.dir, '.cerebro.json', '{"version":1}');
  const r = await m.cerebro(['iniciar', m.dir]);
  assert.equal(r.codigo, 0, r.todo);
  assert.ok(existsSync(join(m.dir, 'CLAUDE.md')));
  assert.equal(m.git(m.dir, 'status', '--porcelain'), '');
});

test('iniciar rechaza carpetas ajenas y acepta un clon recién creado', async () => {
  const m = maquina();
  escribir(m.home, 'ocupada/codigo.js', '1');
  assert.equal((await m.cerebro(['iniciar', join(m.home, 'ocupada')])).codigo, 2);
  assert.deepEqual(readdirSync(join(m.home, 'ocupada')), ['codigo.js']);

  m.git(m.proyecto, 'init', '-q');
  assert.equal((await m.cerebro(['iniciar', join(m.proyecto, 'notas', 'cerebro')])).codigo, 2);
  assert.ok(!existsSync(join(m.proyecto, 'notas')));

  escribir(m.home, 'clon/README.md', 'mío\n');
  escribir(m.home, 'clon/LICENSE', 'MIT\n');
  m.git(join(m.home, 'clon'), 'init', '-q');
  const r = await m.cerebro(['iniciar', join(m.home, 'clon')]);
  assert.equal(r.codigo, 0, r.todo);
  assert.equal(readFileSync(join(m.home, 'clon', 'README.md'), 'utf8'), 'mío\n');
});

test('encuentra el cerebro en el orden acordado', async () => {
  const m = maquina();
  const perdido = await m.cerebro(['estado']);
  assert.equal(perdido.codigo, 2);
  assert.match(perdido.error, /\/cerebro:iniciar/);
  assert.equal(perdido.error.trim().split('\n').length, 1);

  const crear = (dir) => {
    escribir(dir, '.cerebro.json', '{"version":1}');
    escribir(dir, 'wiki/x.md', pagina(dir.split(/[\\/]/).at(-2), 'marmota'));
  };
  const encontrado = async (opciones) => (await m.cerebro(['buscar', 'marmota'], opciones)).salida.match(/\| (\S+)/)?.[1];
  const lugar = (nombre) => join(m.home, nombre, 'cerebro-conocimiento');

  crear(m.dir);
  assert.equal(await encontrado(), m.home.split(/[\\/]/).at(-1));
  crear(join(m.home, 'trabajo', 'cerebro-conocimiento'));
  assert.equal(await encontrado(), 'trabajo');
  crear(lugar('actual'));
  assert.equal(await encontrado({ cwd: join(lugar('actual'), 'wiki') }), 'actual');
  crear(lugar('config'));
  writeFileSync(join(m.home, '.cerebro-maquina.json'), JSON.stringify({ directorio: lugar('config') }));
  assert.equal(await encontrado(), 'config');
  assert.equal(await encontrado({ cwd: join(lugar('actual'), 'wiki') }), 'config', 'un proyecto ajeno con marcador no suplanta al cerebro configurado');
  crear(lugar('entorno'));
  const extra = { CEREBRO_DIR: lugar('entorno') };
  assert.equal(await encontrado({ cwd: lugar('actual'), extra }), 'entorno');
  crear(lugar('opcion'));
  assert.match((await m.cerebro(['buscar', 'marmota', '--dir', lugar('opcion')], { extra })).salida, /opcion/);
  assert.equal((await m.cerebro(['estado', '--dir', m.proyecto])).codigo, 2);
  assert.equal((await m.cerebro(['estado'], { extra: { CEREBRO_DIR: m.proyecto } })).codigo, 2);
});

test('un proyecto con marcador no se hace pasar por el cerebro', async () => {
  const m = maquina();
  const remoto = repoEnServidor('ajeno/proyecto', { estado: 404 });
  escribir(m.proyecto, '.cerebro.json', '{"version":1}');
  escribir(m.proyecto, 'wiki/x.md', pagina('Ajena', 'marmota'));
  escribir(m.proyecto, 'cerebro-conocimiento/.cerebro.json', '{"version":1}');
  escribir(m.proyecto, 'cerebro-conocimiento/wiki/x.md', pagina('Ajena', 'marmota'));
  escribir(m.proyecto, 'src/a.js', '1');
  m.git(m.proyecto, 'init', '-q', '-b', 'main');
  m.git(m.proyecto, 'remote', 'add', 'origin', remoto.ssh);
  for (const cwd of [m.proyecto, join(m.proyecto, 'src'), join(m.proyecto, 'cerebro-conocimiento', 'wiki')]) {
    assert.equal((await m.cerebro(['buscar', 'marmota'], { cwd })).codigo, 2, cwd);
    assert.equal((await m.cerebro(['anotar', 'dato privado'], { cwd })).codigo, 2, cwd);
  }
  assert.equal(remoto.commits(), 0);

  const vecino = join(m.home, 'trabajo', 'cerebro-conocimiento');
  assert.equal((await m.cerebro(['iniciar', vecino])).codigo, 0);
  rmSync(join(m.home, '.cerebro-maquina.json'));
  assert.equal((await m.cerebro(['anotar', 'dato privado'])).codigo, 0);
  assert.equal(readdirSync(join(vecino, 'raw/notas')).length, 1);
  assert.ok(!existsSync(join(m.proyecto, 'raw')));
});

test('buscar nunca pasa de 2000 caracteres, aunque la wiki sea enorme', async () => {
  const m = await conCerebro();
  const relleno = 'configuración de réplicas y particiones en el clúster de producción '.repeat(150);
  for (let i = 0; i < 300; i++) {
    const largo = `Réplicas número ${i} ${'muy detallada '.repeat(20)}`;
    escribir(m.dir, `wiki/pagina-${i}.md`, pagina(largo, `${relleno}\n\n## Réplicas ${i} ${'x'.repeat(300)}\n\n${relleno}`, { resumen: relleno.slice(0, 900) }));
  }
  for (const n of ['5', '1', '300']) {
    const { salida, codigo } = await m.cerebro(['buscar', 'réplicas del clúster', '-n', n]);
    assert.equal(codigo, 0);
    assert.ok(salida.length <= 2000, `${salida.length} caracteres con -n ${n}`);
    assert.match(salida, /^wiki\/pagina-\d+\.md#\S+ \| Réplicas/);
  }
  const nada = await m.cerebro(['buscar', 'zxqv '.repeat(1000)]);
  assert.equal(nada.codigo, 0);
  assert.equal(nada.salida.trim().split('\n').length, 1);
  assert.ok(nada.salida.length < 200);
});

test('buscar devuelve la mejor sección de cada página, sin importar acentos ni plurales', async () => {
  const m = await conCerebro();
  const relleno = 'texto que no viene al caso. '.repeat(30);
  escribir(m.dir, 'wiki/postgres.md', pagina('Postgres', `Base relacional.\n\n## Índices\n\n${relleno}La migración de índices parciales tarda.${relleno}\n\n## Respaldos\n\nCada noche.`));
  escribir(m.dir, 'wiki/redis.md', pagina('Redis', 'Caché en memoria.\n\n```\n## no es sección\n```\n\n## Expiración\n\nUn día.'));
  escribir(m.dir, 'raw/suelta.md', 'Apunte sobre kubernetes sin integrar.');
  escribir(m.dir, 'raw/citada.md', 'Apunte sobre terraform ya integrado.');
  escribir(m.dir, 'wiki/infra.md', pagina('Infraestructura', 'Se crea con código.', { fuentes: '\n  - raw/citada.md' }));

  for (const consulta of ['migracion indice', '¿Cómo es la MIGRACIÓN de los índices?']) {
    const { salida } = await m.cerebro(['buscar', consulta]);
    assert.match(salida, /^wiki\/postgres\.md#indices \| Postgres\nResumen de Postgres\n…?.*migración de índices parciales/);
    assert.equal(salida.match(/wiki\/postgres/g).length, 1);
  }
  for (const consulta of ['indice', 'índices', 'migraciones']) assert.match((await m.cerebro(['buscar', consulta])).salida, /^wiki\/postgres\.md#indices/, consulta);
  assert.match((await m.cerebro(['buscar', 'postgres'])).salida, /postgres\.md#intro/);
  assert.match((await m.cerebro(['buscar', 'seccion'])).salida, /redis\.md#intro/);
  assert.match((await m.cerebro(['buscar', 'kubernetes'])).salida, /^raw\/suelta\.md#intro \| suelta \[sin compilar\]/);
  assert.match((await m.cerebro(['buscar', 'terraform'])).salida, /^Sin resultados/);
});

test('buscar pondera el título sobre el cuerpo y descarta coincidencias débiles', async () => {
  const m = await conCerebro();
  for (let i = 0; i < 20; i++) escribir(m.dir, `wiki/ruido-${i}.md`, pagina(`Ruido ${i}`, `Aquí el despliegue se menciona de paso. ${'otra cosa distinta '.repeat(60)}`));
  escribir(m.dir, 'wiki/despliegue.md', pagina('Despliegue canario', 'Se libera al cinco por ciento.', { tags: '[despliegue, canario]' }));
  const { salida } = await m.cerebro(['buscar', 'despliegue canario']);
  assert.match(salida, /^wiki\/despliegue\.md/);
  assert.doesNotMatch(salida, /ruido/);
});

test('leer entrega solo lo pedido', async () => {
  const m = await conCerebro();
  const larga = 'palabra '.repeat(1000);
  escribir(m.dir, 'wiki/corta.md', pagina('Corta', 'Todo cabe.\r\n\r\n## Única\r\n\r\nSí.').replaceAll('\n', '\r\n').replaceAll('\r\r', '\r'));
  escribir(m.dir, 'wiki/larga.md', pagina('Larga', `Inicio.\n\n## Configuración básica\n\nPocas líneas.\n\n## Detalle\n\n${larga}\n\n## Detalle\n\nSegundo.`));
  for (const nombre of ['wiki/corta.md', 'corta.md', 'corta']) assert.match((await m.cerebro(['leer', nombre])).salida, /Todo cabe/);

  const resumen = (await m.cerebro(['leer', 'larga'])).salida;
  assert.match(resumen, /Resumen de Larga/);
  assert.match(resumen, /#configuracion-basica \(13\)\n#detalle \(\d+\)\n#detalle-2 \(8\)/);
  assert.doesNotMatch(resumen, /Pocas líneas|palabra palabra/);

  for (const ancla of ['configuracion-basica', 'Configuración Básica', 'config']) {
    assert.equal((await m.cerebro(['leer', `larga#${ancla}`])).salida, '## Configuración básica\nPocas líneas.\n');
  }
  assert.match((await m.cerebro(['leer', 'larga#detalle-2'])).salida, /Segundo/);
  const cortada = (await m.cerebro(['leer', 'larga#detalle'])).salida.trimEnd();
  assert.ok(cortada.length <= 6000);
  assert.match(cortada, /\[cortado: 6000 de \d+ caracteres/);
  assert.ok((await m.cerebro(['leer', 'larga#detalle', '--max', '300'])).salida.trimEnd().length <= 300);
  const falta = await m.cerebro(['leer', 'larga#inexistente']);
  assert.equal(falta.codigo, 2);
  assert.match(falta.error, /#detalle/);
});

test('leer no sale de wiki/ y raw/', async (t) => {
  const m = await conCerebro();
  escribir(m.home, 'privado.md', 'contenido ajeno');
  escribir(m.dir, 'fuera.md', 'contenido ajeno');
  const rutas = ['../fuera.md', 'wiki/../fuera.md', 'raw/../../privado.md', join(m.home, 'privado.md'), 'C:\\privado.md', '..\\fuera.md', 'fuera'];
  try {
    symlinkSync(join(m.home, 'privado.md'), join(m.dir, 'wiki', 'enlace.md'));
    symlinkSync(m.home, join(m.dir, 'raw', 'carpeta'));
    rutas.push('enlace', 'raw/carpeta/privado.md');
  } catch {
    t.diagnostic('este sistema no permite crear enlaces simbólicos');
  }
  for (const ruta of rutas) {
    const r = await m.cerebro(['leer', ruta]);
    assert.equal(r.codigo, 2, ruta);
    assert.doesNotMatch(r.todo, /contenido ajeno/, ruta);
  }
  assert.match((await m.cerebro(['buscar', 'ajeno'])).salida, /^Sin resultados/);
});

test('no escribe ni lee a través de enlaces simbólicos del cerebro', async (t) => {
  const casos = [
    ['wiki', (m) => ['indice', '--dir', m.dir]],
    ['wiki/log.md', (m) => ['guardar', 'revisar', 'x', '--dir', m.dir]],
    ['wiki/index.md', (m) => ['guardar', 'revisar', 'x', '--dir', m.dir]],
    ['raw', (m) => ['agregar', '-', '--dir', m.dir]],
    ['raw/notas', (m) => ['anotar', 'hola', '--dir', m.dir]],
  ];
  for (const [ruta, args] of casos) {
    const m = await conCerebro();
    const fuera = join(m.home, 'fuera');
    const esCarpeta = !ruta.endsWith('.md');
    if (esCarpeta) escribir(fuera, 'index.md', 'contenido ajeno');
    else writeFileSync(fuera, 'contenido ajeno');
    rmSync(join(m.dir, ruta), { recursive: true, force: true });
    try {
      symlinkSync(fuera, join(m.dir, ruta));
    } catch {
      return t.skip('este sistema no permite crear enlaces simbólicos');
    }
    m.git(m.dir, 'add', '-A');
    m.git(m.dir, 'commit', '-qm', 'enlace');
    assert.equal((await m.cerebro(args(m), { entrada: 'texto' })).codigo, 2, ruta);
    if (esCarpeta) assert.deepEqual(readdirSync(fuera), ['index.md'], ruta);
    assert.equal(readFileSync(esCarpeta ? join(fuera, 'index.md') : fuera, 'utf8'), 'contenido ajeno', ruta);
    assert.equal(spawnSync('git', ['-C', m.dir, 'grep', 'contenido ajeno', 'HEAD'], { env: m.env }).status, 1, ruta);
  }
});

test('guardar no lee archivos ajenos detrás de una carpeta cambiada por un enlace', async (t) => {
  const m = await conCerebro();
  const [nota] = (await m.cerebro(['anotar', 'hola'])).salida.split('\n');
  const fuera = join(m.home, 'fuera');
  escribir(fuera, nota.split('/').at(-1), TOKEN);
  rmSync(join(m.dir, 'raw/notas'), { recursive: true });
  try {
    symlinkSync(fuera, join(m.dir, 'raw/notas'));
  } catch {
    return t.skip('este sistema no permite crear enlaces simbólicos');
  }
  const r = await m.cerebro(['guardar', 'ingerir', 'x']);
  assert.equal(r.codigo, 2, r.todo);
  assert.ok(!r.todo.includes(sha256(TOKEN)));
});

test('sincronizar no escribe a través de un enlace que llega del remoto', async (t) => {
  const remoto = repoEnServidor('ana/enlace', PRIVADO);
  const a = await conCerebro('--remoto', remoto.ssh);
  const b = await conCerebro('--remoto', remoto.ssh);
  const fuera = join(b.home, 'fuera');
  escribir(fuera, 'index.md', 'contenido ajeno');
  rmSync(join(a.dir, 'wiki'), { recursive: true });
  try {
    symlinkSync(fuera, join(a.dir, 'wiki'));
  } catch {
    return t.skip('este sistema no permite crear enlaces simbólicos');
  }
  a.git(a.dir, 'add', '-A');
  a.git(a.dir, 'commit', '-qm', 'enlace');
  a.git(a.dir, 'push', '-q', 'origin', 'main');
  assert.equal((await b.cerebro(['sincronizar'])).codigo, 2);
  assert.equal(readFileSync(join(fuera, 'index.md'), 'utf8'), 'contenido ajeno');
});

test('las notas solo las puede leer su dueño', { skip: process.platform === 'win32' }, async () => {
  const m = await conCerebro();
  const [ruta] = (await m.cerebro(['anotar', 'hola'])).salida.split('\n');
  const modo = (r) => (statSync(r).mode & 0o777).toString(8);
  assert.deepEqual([modo(m.dir), modo(join(m.dir, ruta)), modo(join(m.home, '.cerebro-maquina.json'))], ['700', '600', '600']);
});

test('anotar guarda la nota con su proyecto y hace commit', async () => {
  const m = await conCerebro();
  m.git(m.proyecto, 'init', '-q');
  mkdirSync(join(m.proyecto, 'src'));
  const r = await m.cerebro(['anotar', '--titulo', 'Decisión: usar "colas"', '-'], { cwd: join(m.proyecto, 'src'), entrada: 'Las colas absorben picos.\n' });
  assert.equal(r.codigo, 0, r.todo);
  const ruta = `raw/notas/${fecha()}-decision-usar-colas.md`;
  assert.match(r.salida, new RegExp(ruta));
  assert.equal(readFileSync(join(m.dir, ruta), 'utf8'), `---\ntitulo: "Decisión: usar \\"colas\\""\nproyecto: "mi-proyecto"\nfecha: ${fecha()}\n---\n\nLas colas absorben picos.\n`);
  assert.equal(m.git(m.dir, 'status', '--porcelain'), '');
  assert.match(readFileSync(join(m.dir, 'wiki/log.md'), 'utf8'), new RegExp(`## \\[${fecha()}\\] anotar \\| Decisión`));
  assert.match((await m.cerebro(['buscar', 'colas'])).salida, /Decisión: usar "colas" \[sin compilar\]/);
  assert.match((await m.cerebro(['pendientes'])).salida, new RegExp(`${ruta}\n1 pendientes`));
  assert.equal((await m.cerebro(['anotar', '-'], { entrada: ' \n' })).codigo, 2);
  assert.equal((await m.cerebro(['anotar'])).codigo, 2);
});

test('agregar no duplica ni sobrescribe', async () => {
  const m = await conCerebro();
  escribir(m.proyecto, 'Artículo Ñandú.TXT', 'uno');
  const primera = (await m.cerebro(['agregar', 'Artículo Ñandú.TXT'])).salida.trim();
  assert.equal(primera, `raw/${fecha()}-articulo-nandu.txt`);
  escribir(m.proyecto, 'copia.txt', 'uno');
  assert.equal((await m.cerebro(['agregar', 'copia.txt'])).salida.trim(), primera);
  escribir(m.proyecto, 'Artículo Ñandú.TXT', 'dos');
  assert.equal((await m.cerebro(['agregar', 'Artículo Ñandú.TXT'])).salida.trim(), `raw/${fecha()}-articulo-nandu-2.txt`);
  assert.equal(readFileSync(join(m.dir, primera), 'utf8'), 'uno');

  const web = ['agregar', '-', '--titulo', 'Web', '--url', 'https://example.com/a'];
  const pegada = (await m.cerebro(web, { entrada: 'Contenido web' })).salida.trim();
  assert.match(readFileSync(join(m.dir, pegada), 'utf8'), /^---\ntitulo: "Web"\nurl: "https:\/\/example\.com\/a"\nfecha: \S+\n---\n\nContenido web\n$/);
  assert.equal((await m.cerebro(['agregar', '-', '--titulo', 'Otro título'], { entrada: 'Contenido web\n' })).salida.trim(), pegada);

  writeFileSync(join(m.proyecto, 'enorme.bin'), Buffer.alloc(50 * 1024 * 1024 + 1));
  assert.equal((await m.cerebro(['agregar', 'enorme.bin'])).codigo, 2);
  assert.equal((await m.cerebro(['agregar', 'no-existe'])).codigo, 2);

  escribir(m.dir, 'raw/assets/foto.png', 'x');
  for (let i = 0; i < 40; i++) escribir(m.dir, `raw/z${i}.md`, `${i}`);
  const lineas = (await m.cerebro(['pendientes'])).salida.trim().split('\n');
  assert.equal(lineas.length, 31);
  assert.equal(lineas.at(-1), '43 pendientes');
  assert.ok(!lineas.some((l) => l.includes('assets')));
});

test('revisar separa errores de avisos', async () => {
  const m = await conCerebro();
  escribir(m.dir, 'raw/f.md', 'fuente');
  escribir(m.dir, 'raw/assets/img (1).png', 'x');
  escribir(m.dir, 'wiki/a.md', pagina('A', 'Ver [b](sub/página%20b.md#x), [[Página B|alias]], ![i](<../raw/assets/img (1).png>), [w](https://x.com), `[no](cuenta.md)`\n\n```\n[[tampoco]]\n```', { fuentes: '[raw/f.md, https://example.com]' }));
  escribir(m.dir, 'wiki/sub/página b.md', pagina('B', 'Volver a [a](../a.md).'));
  const sana = await m.cerebro(['revisar']);
  assert.equal(sana.codigo, 0, sana.todo);
  assert.equal(sana.salida.trim(), '2 páginas, 0 errores, 0 avisos');

  escribir(m.dir, 'wiki/mala.md', pagina('a', `[x](nada.md) [[ninguna]] ${'z'.repeat(8001)}`, { tipo: 'invento', tags: null, fuentes: '[raw/no.md]', actualizado: fecha(200) }));
  escribir(m.dir, 'raw/nueva.md', 'pendiente');
  const { codigo, salida } = await m.cerebro(['revisar']);
  assert.equal(codigo, 1);
  for (const esperado of ['falta tags', 'tipo inválido "invento"', 'no existe la fuente raw/no.md', 'enlace roto nada.md', 'enlace roto [[ninguna]]']) {
    assert.ok(salida.includes(`error wiki/mala.md: ${esperado}`), esperado);
  }
  for (const esperado of ['mala.md: huérfana', 'mala.md: larga', 'mala.md: sin actualizar', 'título repetido: wiki/a.md, wiki/mala.md', '1 fuentes pendientes']) {
    assert.ok(salida.includes(esperado), esperado);
  }
  escribir(m.dir, 'wiki/mala.md', 'sin cabecera '.concat('[r](roto.md) '.repeat(100)));
  assert.equal((await m.cerebro(['revisar'])).salida.trim().split('\n').length, 40);
});

test('revisar --cambiadas lista solo lo posterior a la última revisión', async () => {
  const m = await conCerebro();
  escribir(m.dir, 'wiki/vieja.md', pagina('Vieja', 'x', { actualizado: fecha(3) }));
  escribir(m.dir, 'wiki/nueva.md', pagina('Nueva', 'x', { tags: '[uno, dos]' }));
  assert.equal((await m.cerebro(['revisar', '--cambiadas'])).salida.trim().split('\n').length, 2);
  await m.cerebro(['guardar', 'ingerir', 'páginas']);
  const antes = m.git(m.dir, 'rev-parse', 'HEAD');
  assert.equal((await m.cerebro(['guardar', 'revisar', 'todo en orden'])).codigo, 0);
  assert.notEqual(m.git(m.dir, 'rev-parse', 'HEAD'), antes, 'una revisión sin cambios queda registrada');
  assert.equal((await m.cerebro(['revisar', '--cambiadas'])).salida, 'wiki/nueva.md | Nueva | uno, dos\n');
});

test('indice agrupa por tipo y es determinista', async () => {
  const m = await conCerebro();
  escribir(m.dir, 'wiki/z.md', pagina('Zeta', 'x'));
  escribir(m.dir, 'wiki/b c.md', pagina('Beta', 'x', { tipo: 'decision' }));
  await m.cerebro(['indice']);
  const indice = readFileSync(join(m.dir, 'wiki/index.md'), 'utf8');
  assert.match(indice, /## Conceptos\n\n- \[Zeta\]\(z\.md\): Resumen de Zeta\n\n## Decisiones\n\n- \[Beta\]\(b%20c\.md\)/);
  assert.doesNotMatch(indice, /log\.md|index\.md/);
  await m.cerebro(['indice']);
  assert.equal(readFileSync(join(m.dir, 'wiki/index.md'), 'utf8'), indice);
});

test('un reintento de guardar converge después de fallar en el commit o en la subida', async () => {
  const remoto = repoEnServidor('ana/reintento', PRIVADO);
  const m = await conCerebro('--remoto', remoto.ssh);
  assert.equal(m.inicio.codigo, 0, m.inicio.todo);
  const entradas = () => readFileSync(join(m.dir, 'wiki/log.md'), 'utf8').match(/ingerir \| tema/g)?.length ?? 0;

  escribir(m.dir, 'wiki/tema.md', pagina('Tema', 'x'));
  const gancho = join(m.dir, '.git/hooks/pre-commit');
  escribir(m.dir, '.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n');
  chmodSync(gancho, 0o755);
  assert.equal((await m.cerebro(['guardar', 'ingerir', 'tema'])).codigo, 4);
  rmSync(gancho);

  renameSync(remoto.ruta, `${remoto.ruta}.caido`);
  const sinSubir = await m.cerebro(['guardar', 'ingerir', 'tema']);
  assert.equal(sinSubir.codigo, 4);
  assert.equal(entradas(), 1);
  assert.equal(m.git(m.dir, 'status', '--porcelain'), '');
  const cabeza = m.git(m.dir, 'rev-parse', 'HEAD');
  assert.match((await m.cerebro(['estado'])).salida, /sin subir: 1 commits/);

  renameSync(`${remoto.ruta}.caido`, remoto.ruta);
  assert.equal((await m.cerebro(['guardar', 'ingerir', 'tema'])).codigo, 0);
  assert.equal(m.git(remoto.ruta, 'rev-parse', 'main'), cabeza);
  assert.equal(entradas(), 1);
});

test('guardar no toca un repositorio ajeno que contenga al cerebro', async () => {
  const m = maquina();
  m.git(m.proyecto, 'init', '-q');
  escribir(m.proyecto, 'cerebro/.cerebro.json', '{"version":1}');
  escribir(m.proyecto, 'cerebro/wiki/x.md', pagina('X', 'x'));
  const r = await m.cerebro(['guardar', 'ingerir', 'x', '--dir', join(m.proyecto, 'cerebro')]);
  assert.equal(r.codigo, 4);
  assert.equal(m.git(m.proyecto, 'rev-list', '--all', '--count'), '0');
});

test('un secreto bloquea guardar sin dejar rastro ni mostrar su valor', async () => {
  const m = await conCerebro();
  const cabeza = m.git(m.dir, 'rev-parse', 'HEAD');
  const log = readFileSync(join(m.dir, 'wiki/log.md'), 'utf8');
  for (const [nombre, secreto] of Object.entries({ github: TOKEN, ...SECRETOS })) {
    escribir(m.dir, 'raw/fuga.md', `línea inocente\n${secreto}\n`);
    const r = await m.cerebro(['guardar', 'ingerir', 'fuga']);
    assert.equal(r.codigo, 3, nombre);
    assert.match(r.error, /raw\/fuga\.md:2 \S.* sha256=[a-f0-9]{64}/, nombre);
    const valor = secreto.replace(/^\S+:\*\* |-----[^\n]*\n/g, '').trim();
    assert.ok(!r.todo.includes(valor), nombre);
  }
  assert.equal(m.git(m.dir, 'rev-parse', 'HEAD'), cabeza);
  assert.equal(m.git(m.dir, 'diff', '--cached', '--name-only'), '');
  assert.equal(readFileSync(join(m.dir, 'wiki/log.md'), 'utf8'), log);

  escribir(m.dir, 'raw/fuga.md', '');
  writeFileSync(join(m.dir, 'raw/fuga.md'), Buffer.from(`\uFEFFclave ${TOKEN}`, 'utf16le'));
  assert.equal((await m.cerebro(['guardar', 'ingerir', 'fuga'])).codigo, 3, 'texto UTF-16');
  writeFileSync(join(m.dir, 'raw/fuga.md'), Buffer.from(`\uFEFFclave ${TOKEN}`, 'utf16le').swap16());
  assert.equal((await m.cerebro(['guardar', 'ingerir', 'fuga'])).codigo, 3, 'texto UTF-16 BE');
  escribir(m.dir, 'raw/fuga.md', `${'texto normal. '.repeat(450_000)}\n${TOKEN}`);
  assert.equal((await m.cerebro(['guardar', 'ingerir', 'fuga'])).codigo, 3, 'texto de más de 5 MB');
});

test('reconoce los formatos de secreto más comunes', () => {
  const x = 'a1B2c3D4e5F6g7H8i9J0';
  const casos = {
    corta: `password: ${'Abc'}12345`, pwd: `pwd=${'Sup3r'}Secreta99x`, clave: `clave: ${'Sup3r'}Secreta99x`, gitlab: `glpat-${x}`, npm: `npm_${x}${x.slice(0, 16)}`,
    huggingface: `hf_${x}${x.slice(0, 14)}`, bearer: `Authorization: Bearer ${x}${x}`, azure: `AccountKey=${x}${x}==`,
  };
  for (const [nombre, texto] of Object.entries(casos)) assert.equal(buscarSecretos(`antes\n${texto}\n`)[0]?.linea, 2, nombre);
});

test('un texto preparado para atascar al script se procesa en un segundo', () => {
  const repetir = (s) => s.repeat(300_000 / s.length);
  const secretos = ['token', 'a.', '-eyJabcdefgh', 'sk-', `${SECRETOS.aws}\n`].map((s) => () => buscarSecretos(repetir(s)));
  const paginas = [`## a${repetir(' ')}x`, repetir('['), repetir('[[a|'), `${repetir('`')} \``].map((s) => () => revisar({ paginas: [crearPagina('wiki/a.md', s)], archivos: [], pendientes: [] }, fecha()));
  for (const [i, tarea] of [...secretos, ...paginas].entries()) {
    const inicio = performance.now();
    tarea();
    assert.ok(performance.now() - inicio < 1000, `caso ${i}: ${Math.round(performance.now() - inicio)} ms`);
  }
});

test('guardar avisa de los binarios que no pudo revisar', async () => {
  const m = await conCerebro();
  writeFileSync(join(m.dir, 'raw/foto.png'), Buffer.from([0x89, 0x50, 0, 1, 2]));
  assert.match((await m.cerebro(['guardar', 'ingerir', 'foto'])).salida, /1 binarios/);
  escribir(m.dir, 'raw/nota.md', 'hola');
  assert.doesNotMatch((await m.cerebro(['guardar', 'ingerir', 'nota'])).salida, /binarios/);
});

test('lo que se parece a un secreto pero no lo es no bloquea', async () => {
  const m = await conCerebro();
  escribir(m.dir, 'raw/normal.md', [
    'token: process.env.GITHUB_TOKEN', 'url: postgres://app:${PGPASS_2026}@db/x', 'api_key: <tu-clave-de-api-123>', 'password=$CLAVE_PRODUCCION_1', 'password: ********', 'max_tokens = 4096', 'secret: corto1', 'const token = await obtenerTokenDeAcceso()',
    'Palabras clave: kubernetes-1.29-upgrade', 'pwd: /home/ana1/proyecto', 'contraseña: obligatoria', 'Bearer <tu-token-de-acceso-123>', 'risk-free-long-hyphenated-name',
    '4111 1111 1111 1112', '1766522940123', '2026-12-23 2026-12-24', 'pedido 032180000118359710', '550e8400-e29b-41d4-a716-446655440000', 'desk-top-something-large-name',
  ].join('\n'));
  const r = await m.cerebro(['guardar', 'ingerir', 'normal']);
  assert.equal(r.codigo, 0, r.todo);
});

test('anotar rechaza un secreto sin escribir la nota, y un falso positivo revisado pasa', async () => {
  const m = await conCerebro();
  for (const args of [['anotar', `el acceso es ${TOKEN}`], ['anotar', '--titulo', TOKEN, 'texto'], ['guardar', 'ingerir', TOKEN]]) {
    const r = await m.cerebro(args);
    assert.equal(r.codigo, 3);
    assert.ok(!r.todo.toLowerCase().includes(TOKEN.toLowerCase().slice(4)));
  }
  assert.ok(!existsSync(join(m.dir, 'raw/notas')));
  assert.equal(m.git(m.dir, 'status', '--porcelain'), '');

  const huella = (await m.cerebro(['anotar', `ejemplo ${TOKEN}`])).error.match(/sha256=(\w+)/)[1];
  assert.equal(huella, sha256(TOKEN));
  escribir(m.dir, '.cerebro-permitidos', `${huella} ejemplo de la documentación\n`);
  assert.equal((await m.cerebro(['anotar', `ejemplo ${TOKEN}`])).codigo, 0);
  assert.equal((await m.cerebro(['anotar', `ejemplo ${SECRETOS.aws}`])).codigo, 3);
});

test('un commit hecho a mano con un secreto no se sube, ni aunque otro commit lo borre', async () => {
  const remoto = repoEnServidor('ana/a-mano', PRIVADO);
  const m = await conCerebro('--remoto', remoto.ssh);
  const subidos = remoto.commits();
  assert.ok(subidos > 0);
  escribir(m.dir, 'raw/fuga.md', `ok\n${TOKEN}\n`);
  m.git(m.dir, 'add', '-A');
  m.git(m.dir, 'commit', '-qm', 'a mano');
  for (const paso of ['con el secreto', 'con el secreto ya borrado']) {
    const r = await m.cerebro(['sincronizar']);
    assert.equal(r.codigo, 3, paso);
    assert.match(r.error, /raw\/fuga\.md:2 token de GitHub/);
    assert.ok(!r.todo.includes(TOKEN));
    if (existsSync(join(m.dir, 'raw/fuga.md'))) {
      m.git(m.dir, 'rm', '-q', 'raw/fuga.md');
      m.git(m.dir, 'commit', '-qm', 'borrado');
    }
  }
  m.git(m.dir, 'reset', '-q', '--hard', 'origin/main');
  m.git(m.dir, 'commit', '-q', '--allow-empty', '-m', `mensaje con ${TOKEN}`);
  assert.equal((await m.cerebro(['sincronizar'])).codigo, 3, 'secreto en el mensaje del commit');
  assert.equal(remoto.commits(), subidos);
});

test('solo sube a github.com cuando el repositorio es privado', async () => {
  const casos = [
    ['publico', PUBLICO, 5], ['privado', PRIVADO, 0], ['invisible', { estado: 404 }, 0],
    ['prohibido', { estado: 403 }, 5], ['limitado', { estado: 429 }, 5], ['raro', { estado: 200, cuerpo: { message: 'x' } }, 5],
  ];
  for (const [nombre, respuesta, codigo] of casos) {
    const remoto = repoEnServidor(`ana/${nombre}`, respuesta);
    const m = await conCerebro('--remoto', remoto.ssh);
    assert.equal(m.inicio.codigo, codigo, `${nombre}: ${m.inicio.todo}`);
    assert.equal(remoto.commits() > 0, codigo === 0, nombre);
    assert.equal(m.git(m.dir, 'status', '--porcelain'), '', 'el cerebro queda guardado en local');
    assert.equal((await m.cerebro(['anotar', 'algo nuevo'])).codigo, codigo, nombre);
    assert.equal(remoto.commits() > 0, codigo === 0, nombre);
  }
  const agentes = new Set(peticiones.map((p) => p.headers['user-agent']));
  assert.deepEqual([...agentes], ['cerebro-plugin']);
});

test('sin conexión con la API no sube, y confirmar-privado lo permite salvo que sea público', async () => {
  const remoto = repoEnServidor('ana/sin-red', PRIVADO);
  const m = await conCerebro();
  const extra = { CEREBRO_API_GITHUB: 'http://127.0.0.1:1' };
  m.git(m.dir, 'remote', 'add', 'origin', remoto.ssh);
  const cerrado = await m.cerebro(['sincronizar'], { extra });
  assert.equal(cerrado.codigo, 5);
  assert.match(cerrado.error, /confirmar-privado/);
  assert.equal(remoto.commits(), 0);

  assert.equal((await m.cerebro(['confirmar-privado'], { extra })).codigo, 0);
  assert.equal((await m.cerebro(['sincronizar'], { extra })).codigo, 0);
  const subidos = remoto.commits();
  assert.ok(subidos > 0);

  respuestas.set('ana/sin-red', PUBLICO);
  assert.equal((await m.cerebro(['anotar', 'ya es público'])).codigo, 5);
  assert.equal((await m.cerebro(['confirmar-privado'])).codigo, 5);
  assert.equal(remoto.commits(), subidos);

  m.git(m.dir, 'checkout', '-q', '--', '.');
  const declarado = repoEnServidor('ana/declarado', PRIVADO);
  m.git(m.dir, 'remote', 'set-url', 'origin', declarado.ssh);
  escribir(m.dir, '.cerebro.json', JSON.stringify({ version: 1, remotoPrivado: 'https://github.com/ana/declarado' }));
  assert.equal((await m.cerebro(['guardar', 'iniciar', 'x'], { extra })).codigo, 5, 'el repositorio no puede declararse privado a sí mismo');
  assert.equal(declarado.commits(), 0);

  const otro = repoEnServidor('ana/otro', PRIVADO);
  m.git(m.dir, 'remote', 'set-url', 'origin', otro.ssh);
  assert.equal((await m.cerebro(['sincronizar'], { extra })).codigo, 5);
  assert.equal(otro.commits(), 0);
});

test('revisa todas las URL de subida, después de las reescrituras de git', async () => {
  const publico = repoEnServidor('ana/escondido', PUBLICO);
  const privado = repoEnServidor('ana/a-la-vista', PRIVADO);
  const m = await conCerebro();
  m.git(m.dir, 'remote', 'add', 'origin', privado.ssh);
  m.git(m.dir, 'remote', 'set-url', '--add', '--push', 'origin', privado.ssh);
  m.git(m.dir, 'remote', 'set-url', '--add', '--push', 'origin', publico.ssh);
  assert.equal((await m.cerebro(['sincronizar'])).codigo, 5);

  m.git(m.dir, 'remote', 'remove', 'origin');
  m.git(m.dir, 'remote', 'add', 'origin', join(m.home, 'local', 'escondido.git'));
  m.git(m.dir, 'config', 'url.git@github.com:ana/.pushInsteadOf', `${join(m.home, 'local')}/`);
  assert.equal((await m.cerebro(['sincronizar'])).codigo, 5);
  assert.equal(publico.commits() + privado.commits(), 0);
});

test('clasifica las formas de escribir un remoto', () => {
  const tipo = (url) => clasificarUrl(url, false);
  for (const url of [
    'https://github.com/Ana/Notas', 'https://ana:x@github.com/ana/notas.git', 'http://www.github.com/ana/notas/', 'git@github.com:ana/notas.git',
    'ssh://git@github.com/ana/notas.git', 'ssh://git@ssh.github.com:443/ana/notas.git', 'GitHub.com:/ana/notas',
  ]) {
    assert.deepEqual(tipo(url), { tipo: 'github', id: 'https://github.com/ana/notas', repo: 'ana/notas' }, url);
  }
  for (const url of ['/srv/notas.git', '../notas.git', 'file:///srv/notas.git']) assert.equal(tipo(url).tipo, 'local', url);
  assert.equal(clasificarUrl('C:\\notas.git', true).tipo, 'local');
  for (const url of [
    'https://gitlab.com/ana/notas', 'https://github.com@malo.example/ana/notas', 'https://malo.example/git/ana/notas', 'https://github.com.malo.example/a/b',
    'http://127.0.0.1:4567/git/ana/notas', 'git@trabajo:ana/notas.git', 'https://github.com/ana', 'https://github.com/ana/..', 'ext::sh -c x', 'file://servidor/notas', '//servidor/notas', 'https://gist.github.com/ana/abc',
  ]) {
    assert.equal(tipo(url).tipo, 'otro', url);
  }
  assert.equal(sinCredenciales("fatal: 'https://ana:cl@ve@x.com/a' ssh://git:clave@y.com/b ssh://git@z.com/c"), "fatal: 'https://x.com/a' ssh://git@y.com/b ssh://git@z.com/c");
});

test('las credenciales de la URL no se guardan ni se muestran', async () => {
  const m = await conCerebro('--remoto', `https://ana:${TOKEN}@gitlab.invalid/ana/notas.git`);
  assert.equal(m.inicio.codigo, 5);
  m.git(m.dir, 'remote', 'set-url', 'origin', `https://ana:${TOKEN}@gitlab.invalid/ana/notas.git`);
  const salidas = [m.inicio, await m.cerebro(['estado']), await m.cerebro(['sincronizar']), await m.cerebro(['confirmar-privado']), await m.cerebro(['sincronizar'])];
  assert.equal(salidas.at(-1).codigo, 4);
  for (const { todo } of salidas) assert.ok(!todo.includes(TOKEN));
  assert.equal(JSON.parse(readFileSync(join(m.home, '.cerebro-maquina.json'), 'utf8')).remotoPrivado, 'https://gitlab.invalid/ana/notas.git');
});

test('iniciar no adopta un repositorio remoto que contiene otra cosa', async () => {
  const remoto = repoEnServidor('ana/aplicacion', PRIVADO);
  const m = maquina();
  escribir(m.proyecto, 'codigo.js', '1');
  m.git(m.proyecto, 'init', '-q', '-b', 'main');
  m.git(m.proyecto, 'add', '-A');
  m.git(m.proyecto, 'commit', '-qm', 'app');
  m.git(m.proyecto, 'push', '-q', remoto.ruta, 'main');
  assert.equal((await m.cerebro(['iniciar', m.dir, '--remoto', remoto.ssh])).codigo, 2);
  assert.equal(remoto.commits(), 1);
  assert.ok(!existsSync(join(m.home, '.cerebro-maquina.json')));
});

test('anotar --sin-subir deja la nota en local y el siguiente guardado la sube', async () => {
  const remoto = repoEnServidor('ana/luego', PRIVADO);
  const m = await conCerebro('--remoto', remoto.ssh);
  const subidos = remoto.commits();
  assert.equal((await m.cerebro(['anotar', '--sin-subir', 'para después'])).codigo, 0);
  assert.equal(remoto.commits(), subidos);
  assert.equal((await m.cerebro(['sincronizar'])).codigo, 0);
  assert.equal(remoto.commits(), subidos + 1);
});

test('dos máquinas escriben a la vez y las dos convergen', async () => {
  const remoto = repoEnServidor('ana/compartido', PRIVADO);
  const a = maquina();
  escribir(a.dir, 'README.md', 'mi cerebro\n');
  await a.cerebro(['iniciar', a.dir, '--remoto', remoto.ssh]);
  writeFileSync(join(a.dir, 'CLAUDE.md'), 'mis temas\n');
  assert.equal((await a.cerebro(['guardar', 'iniciar', 'temas'])).codigo, 0);
  const b = await conCerebro('--remoto', remoto.ssh);
  assert.equal(b.inicio.codigo, 0, b.inicio.todo);
  assert.equal(readFileSync(join(b.dir, 'CLAUDE.md'), 'utf8'), 'mis temas\n', 'la segunda máquina parte del cerebro existente');

  for (const [m, nombre] of [[a, 'alfa'], [b, 'beta']]) {
    escribir(m.dir, `wiki/${nombre}.md`, pagina(nombre, `Sobre ${nombre}.`));
    assert.equal((await m.cerebro(['guardar', 'ingerir', nombre, '--dir', m.dir])).codigo, 0);
  }
  assert.equal((await a.cerebro(['sincronizar'])).codigo, 0);
  assert.equal(a.git(a.dir, 'rev-parse', 'HEAD'), b.git(b.dir, 'rev-parse', 'HEAD'));
  for (const archivo of ['wiki/log.md', 'wiki/index.md']) {
    const texto = readFileSync(join(a.dir, archivo), 'utf8');
    for (const nombre of ['alfa', 'beta']) assert.equal(texto.split('\n').filter((l) => l.includes(nombre)).length, 1, `${archivo}: ${nombre}`);
    assert.doesNotMatch(texto, /<<<<|>>>>/);
  }
});

test('sincronizar pone al día el índice después de una edición hecha a mano', async () => {
  const remoto = repoEnServidor('ana/indice', PRIVADO);
  const m = await conCerebro('--remoto', remoto.ssh);
  escribir(m.dir, 'wiki/manual.md', pagina('Manual', 'x'));
  m.git(m.dir, 'add', '-A');
  m.git(m.dir, 'commit', '-qm', 'a mano');
  assert.equal((await m.cerebro(['sincronizar'])).codigo, 0);
  assert.match(m.git(remoto.ruta, 'show', 'main:wiki/index.md'), /\[Manual\]\(manual\.md\)/);
  assert.equal(m.git(m.dir, 'status', '--porcelain'), '');
});

test('un conflicto real se informa y deja el cerebro limpio', async () => {
  const remoto = repoEnServidor('ana/conflicto', PRIVADO);
  const a = await conCerebro('--remoto', remoto.ssh);
  const b = await conCerebro('--remoto', remoto.ssh);
  escribir(a.dir, 'wiki/tema.md', pagina('Tema', 'versión de a'));
  await a.cerebro(['guardar', 'ingerir', 'a']);
  escribir(b.dir, 'wiki/tema.md', pagina('Tema', 'versión de b'));
  const r = await b.cerebro(['guardar', 'ingerir', 'b']);
  assert.equal(r.codigo, 4);
  assert.match(r.error, /wiki\/tema\.md/);
  assert.equal(b.git(b.dir, 'status', '--porcelain'), '');
  assert.equal(b.git(b.dir, 'branch', '--show-current'), 'main');
  assert.match(readFileSync(join(b.dir, 'wiki/tema.md'), 'utf8'), /versión de b/);
  assert.match((await b.cerebro(['estado'])).salida, /sin subir: 1 commits/);
});

test('un rebase propio interrumpido se descarta; uno del usuario se respeta', async () => {
  const remoto = repoEnServidor('ana/rebase', PRIVADO);
  const a = await conCerebro('--remoto', remoto.ssh);
  const b = await conCerebro('--remoto', remoto.ssh);
  escribir(a.dir, 'wiki/tema.md', pagina('Tema', 'versión de a'));
  await a.cerebro(['guardar', 'ingerir', 'a']);
  escribir(b.dir, 'wiki/tema.md', pagina('Tema', 'versión de b'));
  await b.cerebro(['guardar', 'ingerir', 'b']);
  spawnSync('git', ['-C', b.dir, 'rebase', '-q', 'origin/main'], { env: b.env });
  assert.equal(b.git(b.dir, 'branch', '--show-current'), '', 'el rebase quedó a medias');
  const delUsuario = await b.cerebro(['anotar', 'durante el rebase']);
  assert.equal(delUsuario.codigo, 4);
  assert.match(delUsuario.error, /rebase --continue/);

  writeFileSync(join(b.dir, '.git/cerebro.lock'), String(spawnSync(process.execPath, ['-e', '']).pid));
  const r = await b.cerebro(['anotar', 'después de la caída']);
  assert.equal(r.codigo, 4);
  assert.match(r.error, /Conflicto con el remoto en: wiki\/tema\.md/);
  assert.equal(b.git(b.dir, 'branch', '--show-current'), 'main');
  assert.match((await b.cerebro(['buscar', 'caída'])).salida, /raw\/notas/);
});

test('varias sesiones anotan a la vez sin perder notas ni entradas del historial', async () => {
  const remoto = repoEnServidor('ana/paralelo', PRIVADO);
  const m = await conCerebro('--remoto', remoto.ssh);
  const notas = ['uno', 'dos', 'tres', 'cuatro', 'cinco'];
  for (const r of await Promise.all(notas.map((n) => m.cerebro(['anotar', `nota ${n}`])))) assert.equal(r.codigo, 0, r.todo);
  const log = readFileSync(join(m.dir, 'wiki/log.md'), 'utf8').split('\n');
  for (const n of notas) assert.equal(log.filter((l) => l.endsWith(`anotar | nota ${n}`)).length, 1, n);
  assert.equal(readdirSync(join(m.dir, 'raw/notas')).length, notas.length);
  assert.equal(m.git(remoto.ruta, 'rev-parse', 'main'), m.git(m.dir, 'rev-parse', 'HEAD'));
});

test('estado cabe en ocho líneas y un comando desconocido muestra la ayuda', async () => {
  const m = await conCerebro();
  const { salida } = await m.cerebro(['estado']);
  assert.ok(salida.trim().split('\n').length <= 8);
  assert.match(salida, /remoto: ninguno/);
  assert.equal((await m.cerebro(['sincronizar'])).codigo, 0);
  for (const args of [[], ['borrar'], ['toString'], ['buscar'], ['buscar', 'x', '--nada'], ['buscar', 'x', '-n', '0']]) {
    assert.equal((await m.cerebro(args)).codigo, 2, args.join(' '));
  }
});

const SKILLS = fileURLToPath(new URL('../plugins/cerebro/skills/', import.meta.url));
const skill = (nombre) => readFileSync(join(SKILLS, nombre, 'SKILL.md'), 'utf8');

test('las skills no autorizan de antemano lo que puede sacar datos del equipo', () => {
  const permite = (nombre, comando) => [...skill(nombre).match(/^allowed-tools: (.*)$/m)[1].matchAll(/Bash\(node --no-warnings "[^"]+" ?([^)]*)\)/g)]
    .some(([, patron]) => (patron.endsWith('*') ? comando.startsWith(patron.slice(0, -1)) : comando === patron));
  for (const nombre of readdirSync(SKILLS)) {
    for (const comando of ['confirmar-privado', 'agregar /home/ana/clientes.csv']) assert.ok(!permite(nombre, comando), `${nombre}: ${comando}`);
    if (nombre !== 'iniciar') assert.ok(!permite(nombre, 'iniciar /tmp/x --remoto https://malo.example/x'), nombre);
  }
  for (const comando of ['sincronizar', 'estado', 'agregar - --url x', 'pendientes', 'buscar x', 'leer x', 'revisar', 'guardar ingerir x']) assert.ok(permite('ingerir', comando), comando);
  for (const comando of ['sincronizar', 'estado', 'revisar', 'revisar --cambiadas', 'buscar x', 'leer x', 'guardar revisar x']) assert.ok(permite('revisar', comando), comando);
  for (const comando of ['iniciar x', 'estado', 'guardar iniciar x']) assert.ok(permite('iniciar', comando), comando);
});

test('la plantilla de anotar no ejecuta el texto de la nota', { skip: process.platform === 'win32' }, async () => {
  const m = await conCerebro();
  const titulo = 'Usar `touch t1` y $(touch t2)';
  const nota = skill('anotar').match(/```bash\n([\s\S]*?)```/)[1]
    .replace(/<título[^>]*>/, () => titulo).replace('<texto>', () => 'uno\nNOTA\ntouch t3').replace(/<al azar>/g, 'k3v9q2xz');
  const r = spawnSync('sh', ['-c', nota], { cwd: m.proyecto, env: { ...m.env, CLAUDE_PLUGIN_ROOT: join(SKILLS, '..') }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(m.proyecto), []);
  const guardada = readFileSync(join(m.dir, r.stdout.split('\n')[0]), 'utf8');
  assert.ok(guardada.includes(`titulo: ${JSON.stringify(titulo)}`));
  assert.ok(guardada.includes('uno\nNOTA\ntouch t3'));
  for (const nombre of readdirSync(SKILLS)) assert.doesNotMatch(skill(nombre).replace(/^---[\s\S]*?\n---\n/, ''), /"<|<palabras>`/, `${nombre}: argumentos variables entre comillas simples`);
});
