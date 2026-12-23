// Compara los tokens que agrega una consulta con el plugin y leyendo el índice. Usa tu cuenta de Claude.
// Uso: node tests/medir-tokens.mjs <carpeta con .md> [modelo] [repeticiones]
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [origen, modelo = 'sonnet', repeticiones = '2'] = process.argv.slice(2);
if (!origen) throw new Error('Falta la carpeta con archivos .md');
const PLUGIN = fileURLToPath(new URL('../plugins/cerebro', import.meta.url));
const temporal = realpathSync(mkdtempSync(join(tmpdir(), 'medir-')));
const cerebro = join(temporal, 'cerebro-conocimiento');
const proyecto = join(temporal, 'proyecto');

const DECISIONES = [
  {
    titulo: 'Base de datos para reportes', resumen: 'Los reportes usan DuckDB en lugar de PostgreSQL.', tags: 'duckdb, reportes, base de datos',
    cuerpo: 'Decidido en marzo.\n\n## Por qué DuckDB y no PostgreSQL\nLas consultas leen archivos Parquet locales y no hay escrituras concurrentes.\n\n## Cuándo cambiar\nSi los datos superan 200 GB.',
    pregunta: '¿por qué elegimos DuckDB y no PostgreSQL para los reportes?', acierto: /parquet/i,
  },
  {
    titulo: 'Reintentos en la API de pagos', resumen: 'Se reintenta 4 veces con espera exponencial.', tags: 'pagos, api, reintentos',
    cuerpo: 'Aplica a todos los cobros.\n\n## Cuántas veces se reintenta un cobro\nCuatro intentos: 2, 4, 8 y 16 segundos.\n\n## Cómo se evita un cobro doble\nCon una clave de idempotencia por pedido.',
    pregunta: '¿cuántas veces se reintenta un cobro y con qué esperas?', acierto: /16/,
  },
  {
    titulo: 'Zona horaria en los cierres', resumen: 'Los cierres se calculan en America/Mexico_City.', tags: 'fechas, cierres, zona horaria',
    cuerpo: 'Se guarda en UTC.\n\n## En qué zona se calcula el cierre diario\nEn America/Mexico_City, a las 18:30.\n\n## Error que ya ocurrió\nUn desfase fijo movió registros al día siguiente.',
    pregunta: '¿en qué zona horaria se calcula el cierre diario y a qué hora?', acierto: /18:30/,
  },
  {
    titulo: 'Proveedor de correo', resumen: 'Se usa Postmark; SendGrid quedó descartado.', tags: 'correo, proveedor',
    cuerpo: 'Decidido en abril.\n\n## Por qué se descartó SendGrid\nEl 6 % de los correos de acceso tardó más de 2 minutos.\n\n## Límite acordado\nHasta 50 mil correos al mes.',
    pregunta: '¿por qué se descartó SendGrid?', acierto: /6\s?%/,
  },
  {
    titulo: 'Nombres de ramas', resumen: 'Las ramas usan tipo/ticket-descripcion.', tags: 'git, ramas, convenciones',
    cuerpo: 'Para todos los proyectos.\n\n## Formato\ntipo/ticket-descripcion.\n\n## Vida máxima\nTres días. Después se divide el trabajo.',
    pregunta: '¿cuánto puede vivir una rama?', acierto: /3|tres/i,
  },
];

function escribirPagina(nombre, { titulo, resumen, tags, cuerpo }) {
  const cabecera = [`titulo: ${JSON.stringify(titulo)}`, `resumen: ${JSON.stringify(resumen)}`, 'tipo: decision', `tags: [${tags}]`, 'fuentes: []', 'actualizado: 2026-01-01'];
  writeFileSync(join(cerebro, 'wiki', nombre), `---\n${cabecera.join('\n')}\n---\n${cuerpo}\n`);
}

function crearCerebro() {
  mkdirSync(join(cerebro, 'wiki'), { recursive: true });
  mkdirSync(proyecto);
  writeFileSync(join(cerebro, '.cerebro.json'), '{"version":1}');
  const relleno = readdirSync(origen).filter((f) => f.endsWith('.md'));
  for (const f of relleno) {
    const texto = readFileSync(join(origen, f), 'utf8');
    const titulo = texto.match(/^# (.+)$/m)?.[1] ?? f;
    escribirPagina(f, { titulo, resumen: (texto.match(/^> (?!#)(.+)$/m)?.[1] ?? titulo).slice(0, 160), tags: 'relleno', cuerpo: texto.slice(0, 7000) });
  }
  DECISIONES.forEach((d, i) => escribirPagina(`decision-${i + 1}.md`, d));
  const r = spawnSync(process.execPath, [join(PLUGIN, 'scripts/cerebro.mjs'), 'indice', '--dir', cerebro], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return relleno.length + DECISIONES.length;
}

const LADOS = {
  plugin: ['--plugin-dir', PLUGIN, '--allowedTools', 'Skill(cerebro:consultar)'],
  indice: [
    '--add-dir', cerebro, '--allowedTools', 'Read,Grep,Glob', '--append-system-prompt',
    `El cerebro del usuario está en ${cerebro}. Para consultarlo, lee primero ${cerebro}/wiki/index.md y después las páginas necesarias. Cita la ruta.`,
  ],
};

function preguntar(lado, { pregunta, acierto }) {
  const args = ['-p', `Según mi cerebro, ${pregunta}`, '--model', modelo, '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--setting-sources', 'project', '--no-session-persistence', ...LADOS[lado]];
  return new Promise((listo) => {
    const hijo = spawn('claude', args, { cwd: proyecto, env: { ...process.env, CEREBRO_DIR: cerebro }, stdio: ['ignore', 'pipe', 'inherit'] });
    let salida = '';
    hijo.stdout.setEncoding('utf8').on('data', (d) => (salida += d));
    hijo.on('close', () => {
      const eventos = salida.split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const contextos = eventos.filter((e) => e.type === 'assistant' && !e.parent_tool_use_id).map(({ message: { usage: u } }) => u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens);
      listo({ lado, agregados: contextos.at(-1) - contextos[0], correcta: acierto.test(eventos.find((e) => e.type === 'result')?.result ?? '') });
    });
  });
}

try {
  console.log(`${crearCerebro()} páginas, modelo ${modelo}`);
  const cola = Array.from({ length: Number(repeticiones) }, () => DECISIONES.flatMap((d) => Object.keys(LADOS).map((lado) => [lado, d]))).flat();
  const resultados = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (cola.length) resultados.push(await preguntar(...cola.shift()));
  }));
  for (const lado of Object.keys(LADOS)) {
    const suyos = resultados.filter((r) => r.lado === lado);
    const tokens = suyos.map((r) => r.agregados).sort((a, b) => a - b);
    console.log(`${lado}: mediana ${tokens[Math.floor(tokens.length / 2)]}, rango ${tokens[0]} a ${tokens.at(-1)}, correctas ${suyos.filter((r) => r.correcta).length} de ${suyos.length}`);
  }
} finally {
  rmSync(temporal, { recursive: true, force: true });
}
