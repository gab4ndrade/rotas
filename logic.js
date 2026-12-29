// Funções sem tela: leitura da planilha, ordem da rota e link do Google Maps.
(function (root) {
  const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/)[0];
    const count = c => first.split(c).length;
    const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && !cell) quoted = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
    return rows;
  }

  const COLUMNS = {
    address: /^(endereco|rua|logradouro|address)\b/,
    number: /^(numero|num|n[ºo°]?)\.?$/,
    district: /^bairro/,
    city: /^(cidade|municipio)/,
    state: /^(estado|uf)$/,
    zip: /^cep/,
    name: /^(nome|cliente|destinatario)/,
    note: /^(obs|observac|complemento|referencia)/
  };

  // Devolve [{address, number, district, city, state, zip, name, note, text}]
  function rowsToStops(rows, defaultCity) {
    rows = rows.filter(r => r && r.some(c => String(c ?? '').trim()));
    if (!rows.length) return [];
    const header = rows[0].map(norm);
    const col = {};
    for (const [key, re] of Object.entries(COLUMNS)) {
      const i = header.findIndex(h => re.test(h));
      if (i >= 0) col[key] = i;
    }
    let body = rows.slice(1);
    if (col.address === undefined) {
      // Sem cabeçalho reconhecido: cada linha inteira é um endereço.
      const isHeader = Object.keys(col).length > 0;
      body = isHeader ? rows.slice(1) : rows;
      return body.map(r => build({ address: r.map(c => String(c ?? '').trim()).filter(Boolean).join(', ') }, defaultCity));
    }
    return body.map(r => {
      const s = {};
      for (const [key, i] of Object.entries(col)) s[key] = String(r[i] ?? '').trim();
      return build(s, defaultCity);
    }).filter(s => s.address || s.zip);
  }

  function build(s, defaultCity) {
    const out = { address: '', number: '', district: '', city: '', state: '', zip: '', name: '', note: '', ...s };
    // Só completa a cidade padrão quando a linha não traz cidade nem parece ser um endereço completo.
    if (!out.city && defaultCity && !norm(out.address).includes(norm(defaultCity))) out.city = defaultCity;
    const street = [out.address, out.number].filter(Boolean).join(', ');
    out.text = [street, out.district, out.city, out.state, out.zip].filter(Boolean).join(', ');
    return out;
  }

  function km(a, b) {
    const r = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 +
      Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  // cost[i][j] = custo de i até j; 0 é onde você está. Se `withReturn`, o último ponto é o
  // ponto de partida, onde a rota termina. Devolve a ordem das paradas.
  function bestOrder(cost, withReturn) {
    const n = cost.length - (withReturn ? 1 : 0);
    const left = new Set();
    for (let i = 1; i < n; i++) left.add(i);
    let path = [0];
    while (left.size) {
      const last = path[path.length - 1];
      let best = null;
      for (const j of left) if (best === null || cost[last][j] < cost[last][best]) best = j;
      path.push(best); left.delete(best);
    }
    const total = p => p.slice(1).reduce((t, x, i) => t + cost[p[i]][x], 0) +
      (withReturn ? cost[p[p.length - 1]][n] : 0);
    let length = total(path), improved = true, rounds = 0;
    while (improved && rounds++ < 30) {
      improved = false;
      // Inverte trechos (2-opt) e muda blocos de 1 a 3 paradas de lugar.
      for (let i = 1; i < n; i++) for (let j = i + 1; j < n; j++) {
        const p = [...path.slice(0, i), ...path.slice(i, j + 1).reverse(), ...path.slice(j + 1)];
        const l = total(p);
        if (l < length - 1e-9) { path = p; length = l; improved = true; }
      }
      for (let size = 1; size <= 3; size++) for (let i = 1; i + size <= n; i++) for (let k = 1; k <= n - size; k++) {
        if (k === i) continue;
        const p = path.slice();
        const block = p.splice(i, size);
        p.splice(k, 0, ...block);
        const l = total(p);
        if (l < length - 1e-9) { path = p; length = l; improved = true; }
      }
    }
    return path.slice(1);
  }

  function mapsLink(stop) {
    return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=' +
      encodeURIComponent(stop.text || `${stop.lat},${stop.lon}`);
  }

  const api = { parseCSV, rowsToStops, bestOrder, km, mapsLink, norm };
  if (typeof module !== 'undefined') module.exports = api; else root.Rotas = api;
})(this);
