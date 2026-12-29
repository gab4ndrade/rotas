const { parseCSV, rowsToStops, bestOrder, km, mapsLink } = Rotas;
const $ = id => document.getElementById(id);
const KEY = 'rotas-v1';
let data = { city: '', stops: [], cache: {} };
try { data = { ...data, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
let busy = false;

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); }
  catch { say('Não consegui salvar no celular. Não feche o app.'); }
}
function say(text) { $('msg').textContent = text; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pending = () => data.stops.filter(s => !s.done);

// Busca gratuita (OpenStreetMap): no máximo 1 consulta por segundo.
let lastSearch = 0;
async function search(q) {
  if (q in data.cache) return data.cache[q];
  await sleep(Math.max(0, lastSearch + 1100 - Date.now()));
  lastSearch = Date.now();
  const res = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&addressdetails=1&q=' + encodeURIComponent(q),
    { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('busca ' + res.status);
  const hit = (await res.json())[0];
  const found = hit ? { lat: +hit.lat, lon: +hit.lon, exact: !!hit.address?.house_number } : null;
  data.cache[q] = found;
  return found;
}

async function locate(stop) {
  const join = (...p) => p.filter(Boolean).join(', ');
  let hit = await search(stop.text);
  if (hit) return { ...hit };
  // Tenta de novo só com rua e cidade, e por último só o CEP.
  const street = stop.address.split(',')[0].replace(/\s+\d+\w?$/, '');
  const tries = [join(street, stop.city, stop.state), stop.zip && join(stop.zip, stop.city)];
  for (const q of tries) {
    if (q && (hit = await search(q))) return { ...hit, exact: false };
  }
  return null;
}

async function locateMissing() {
  const missing = data.stops.filter(s => !s.done && s.lat === undefined);
  let failed = false;
  for (let i = 0; i < missing.length; i++) {
    say(`Localizando endereços: ${i + 1} de ${missing.length}…`);
    try {
      const hit = await locate(missing[i]);
      Object.assign(missing[i], hit || { lat: null, lon: null });
    } catch { failed = true; break; }
    save();
    render();
  }
  return !failed;
}

function position() {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
}

// Tempo de carro pelas ruas; se o serviço falhar, usa a distância em linha reta.
async function costs(points) {
  if (points.length <= 100) {
    try {
      const coords = points.map(p => p.lon + ',' + p.lat).join(';');
      const res = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?annotations=duration`,
        { signal: AbortSignal.timeout(20000) });
      const json = await res.json();
      if (json.code === 'Ok') return { matrix: json.durations.map(r => r.map(v => v ?? 1e9)), streets: true };
    } catch {}
  }
  return { matrix: points.map(a => points.map(b => km(a, b))), streets: false };
}

async function optimize() {
  if (busy) return;
  busy = true; render();
  try {
    say('Procurando sua localização…');
    const herePromise = position();
    const online = await locateMissing();
    const here = await herePromise;
    const open = pending();
    const placed = open.filter(s => s.lat != null);
    if (!online) return say('Sem conexão com o serviço de mapas. Tente organizar de novo em instantes.');
    if (!placed.length) return say('Nenhum endereço foi encontrado. Confira a cidade e a planilha.');
    say('Calculando a melhor ordem…');
    const start = here || placed[0];
    const { matrix, streets } = await costs([start, ...placed]);
    const ordered = bestOrder(matrix).map(i => placed[i - 1]);
    const lost = open.filter(s => s.lat == null);
    data.stops = [...data.stops.filter(s => s.done), ...ordered, ...lost];
    save();
    say([
      'Rota organizada.',
      here ? '' : 'Sem acesso à sua localização: comecei pela primeira parada da lista.',
      streets ? '' : 'Usei distância em linha reta.',
      lost.length ? `${lost.length} não encontrada(s): ficaram no fim, mude com as setas.` : ''
    ].filter(Boolean).join(' '));
  } finally { busy = false; render(); }
}

function addStops(stops) {
  if (!stops.length) return say('Não achei endereços. A primeira linha deve ter colunas como Endereço, Número, Bairro, Cidade e CEP.');
  const id = Date.now();
  data.stops.push(...stops.map((s, i) => ({ ...s, id: `${id}-${i}`, done: 0 })));
  save();
  say(`${stops.length} parada(s) adicionada(s).`);
  render();
  optimize();
}

async function readFile(file) {
  if (/\.xlsx$/i.test(file.name)) {
    const out = await readXlsxFile(file);
    return out[0]?.data ?? out; // primeira aba
  }
  const buffer = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buffer);
  if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buffer); // CSV do Excel
  return parseCSV(text);
}

function move(stop, dir) {
  const open = pending();
  const other = open[open.indexOf(stop) + dir];
  if (!other) return;
  const a = data.stops.indexOf(stop), b = data.stops.indexOf(other);
  [data.stops[a], data.stops[b]] = [other, stop];
  save(); render();
}

function finish(stop) { stop.done = Date.now(); save(); render(); }

const el = (tag, props, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const info = s => [s.name, s.note].filter(Boolean).join(' · ');
const warning = s => s.lat === null ? 'Não encontrado no mapa' : s.lat !== undefined && !s.exact ? 'Posição aproximada' : '';

function render() {
  const open = pending();
  const done = data.stops.filter(s => s.done);
  const next = open[0];
  $('count').textContent = data.stops.length ? `${done.length} de ${data.stops.length} entregues` : '';
  $('current').hidden = !next;
  if (next) {
    $('nextText').textContent = next.text;
    $('nextInfo').textContent = info(next);
    $('go').href = mapsLink(next);
  }
  $('tools').hidden = !data.stops.length;
  $('clear').hidden = !data.stops.length;
  $('optimize').disabled = busy || !open.length;
  $('done').disabled = busy;
  $('undo').disabled = busy || !done.length;
  $('clear').disabled = busy;
  $('file').disabled = busy;
  $('addPaste').disabled = busy;

  $('list').replaceChildren(...[...open, ...done].map((s, i) => {
    const body = el('div', {}, el('span', { textContent: s.done ? '✓ ' + s.text : `${done.length + i + 1}. ${s.text}` }));
    if (info(s)) body.append(el('small', { textContent: info(s) }));
    if (!s.done && warning(s)) body.append(el('small', { className: 'warn', textContent: warning(s) }));
    const li = el('li', { className: s.done ? 'delivered' : '' }, body);
    if (!s.done) {
      li.append(
        el('span', { className: 'move' },
          el('button', { textContent: '↑', ariaLabel: 'Subir', disabled: busy || i === 0, onclick: () => move(s, -1) }),
          el('button', { textContent: '↓', ariaLabel: 'Descer', disabled: busy || i === open.length - 1, onclick: () => move(s, 1) })),
        el('a', { className: 'button', textContent: 'Ir', href: mapsLink(s), target: '_blank', rel: 'noopener' }));
    }
    return li;
  }));
}

$('city').value = data.city;
$('city').oninput = () => { data.city = $('city').value.trim(); save(); };
function needCity() {
  if (data.city) return false;
  say('Preencha sua cidade e estado primeiro.');
  $('city').focus();
  return true;
}
$('file').onclick = e => { if (needCity()) e.preventDefault(); };
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  try { addStops(rowsToStops(await readFile(file), data.city)); }
  catch { say('Não consegui ler o arquivo. Salve como .xlsx ou .csv e tente de novo.'); }
};
$('addPaste').onclick = () => {
  if (needCity()) return;
  const rows = $('paste').value.split('\n').map(l => [l.trim()]).filter(r => r[0]);
  if (!rows.length) return say('Cole pelo menos um endereço.');
  $('paste').value = '';
  addStops(rowsToStops([['endereco'], ...rows], data.city));
};
$('optimize').onclick = optimize;
$('done').onclick = () => { const next = pending()[0]; if (next) finish(next); };
$('undo').onclick = () => {
  const last = data.stops.filter(s => s.done).sort((a, b) => b.done - a.done)[0];
  if (!last) return;
  // Volta a parada para o começo da fila.
  data.stops.splice(data.stops.indexOf(last), 1);
  const i = data.stops.findIndex(s => !s.done);
  last.done = 0;
  data.stops.splice(i < 0 ? data.stops.length : i, 0, last);
  save(); render();
};
$('clear').onclick = () => {
  if (!confirm('Apagar todas as paradas?')) return;
  data.stops = []; data.cache = {};
  save(); say(''); render();
};
render();
