/* Mitre IPTV TV — LG webOS, Samsung Tizen e Samsung antiga (Orsay).
   Escrito em JavaScript antigo (ES5) para rodar também em TVs de 2017 em diante. */
(function () {
  'use strict';

  // ---------- Atualização automática (OTA) ----------
  // O app baixa a versão nova da interface do GitHub e passa a usá-la na próxima vez que abrir.
  // Se a versão nova der erro ao abrir, volta sozinho para a versão que veio instalada.
  var APP_VER = '2.7.2';
  var OTA_BASE = 'https://mitreimoveisvictor-pixel.github.io/mitreiptv/ota/';
  function verNum(v) {
    var p = String(v || '0').split('.'), n = 0;
    for (var i = 0; i < 3; i++) n = n * 1000 + (parseInt(p[i], 10) || 0);
    return n;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { } }
  var OTA_OK = !window.MITRE_KEYMAP;            // Samsung antiga (Orsay): fica na versão do pendrive
  if (OTA_OK && !window.__OTA_RUN) {
    var pack = null;
    try { pack = JSON.parse(lsGet('mp_ota') || 'null'); } catch (e) { }
    if (pack && verNum(pack.v) > verNum(APP_VER)) {
      if (lsGet('mp_ota_try') === pack.v && lsGet('mp_ota_ok') !== pack.v) {
        lsDel('mp_ota');                          // a versão baixada travou na última vez: descarta
      } else {
        lsSet('mp_ota_try', pack.v);
        try {
          var sheets = document.querySelectorAll('link[rel="stylesheet"], style');
          for (var si = 0; si < sheets.length; si++) {
            var sh = sheets[si];
            if ((sh.href && /style\.css/.test(sh.href)) || (!sh.href && (sh.textContent || '').length > 5000)) sh.disabled = true;
          }
          var css = document.createElement('style');
          css.id = 'ota-css';
          css.textContent = pack.css;
          document.getElementsByTagName('head')[0].appendChild(css);
          document.body.innerHTML = pack.body;
          window.__OTA_RUN = true;
          window.__OTA_V = pack.v;
          window.onerror = function () {                // deu erro ao abrir a versão nova: volta na hora
            if (lsGet('mp_ota_ok') !== pack.v && lsGet('mp_ota')) { lsDel('mp_ota'); location.reload(); }
          };
          var js = document.createElement('script');
          js.text = pack.js;
          document.body.appendChild(js);
          return;                                  // a versão nova assumiu o app
        } catch (e) { lsDel('mp_ota'); }
      }
    }
  }
  var CUR_VER = window.__OTA_V || APP_VER;
  function otaGet(url, ok, fail) {
    var x = new XMLHttpRequest();
    try {
      x.open('GET', url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), true);
      x.timeout = 30000;
      x.onload = function () { if (x.status === 200) ok(x.responseText); else fail(); };
      x.onerror = fail; x.ontimeout = fail;
      x.send();
    } catch (e) { fail(); }
  }
  function otaCheck() {
    if (!OTA_OK) return;
    otaGet(OTA_BASE + 'ota.json', function (t) {
      var m = null;
      try { m = JSON.parse(t); } catch (e) { return; }
      if (!m || !m.v || verNum(m.v) <= verNum(CUR_VER)) return;
      var got = {};
      var files = ['body.html', 'style.css', 'app.js'], keys = ['body', 'css', 'js'];
      (function next(i) {
        if (i >= files.length) {
          got.v = m.v;
          if (lsSet('mp_ota', JSON.stringify(got))) {
            lsDel('mp_ota_try');
            // ainda não entrou em nenhuma conta (primeira vez): usa a versão nova na hora
            if (typeof S !== 'undefined' && !S.creds && S.screen === 'login') { setTimeout(function () { location.reload(); }, 300); return; }
            if (typeof toast === 'function') toast('Atualização ' + m.v + ' baixada · feche e abra o app para usar', 7000);
          }
          return;
        }
        otaGet(OTA_BASE + files[i] + '?v=' + m.v, function (txt) { got[keys[i]] = txt; next(i + 1); }, function () { });
      })(0);
    }, function () { });
  }

  var UA_KEYS = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
    BACK: [27, 461, 10009], // Esc (PC), Voltar LG, Voltar Samsung
    PLAYPAUSE: [10252, 179, 80],
    PLAY: [415], PAUSE: [19], STOP: [413],
    FF: [417, 228], RW: [412, 227],
    CHUP: [33, 427], CHDOWN: [34, 428],
    FAV: [404, 405, 70], // verde, amarelo, F (PC)
    IME_DONE: [65376], IME_CANCEL: [65385]
  };

  var S = {
    creds: null, kind: 'live', cats: [], catIndex: 0, items: [], filtered: [], rendered: 0,
    req: null, screen: 'login', prevScreen: 'home', homeFocus: null, seriesFocus: null,
    seriesName: '', seasons: [], play: null, backTime: 0, logoutTime: 0,
    hist: [], epg: {}, hidden: {}, fav: { live: [], movie: [], series: [] }, showHidden: false, scan: null, dirty: false
  };

  var TOUCH = 'ontouchstart' in window;
  // No app Android, o vídeo é tocado pelo player nativo (mais estável). Nas TVs e no navegador, pelo <video>.
  var NATIVE = window.MitreNative || null;
  var probeSeq = 0, probeCbs = {};

  // Ajustes para canais ao vivo de IPTV: mais vídeo guardado em memória e mais tentativas antes de desistir.
  var HLS_CFG = {
    enableWorker: true,
    lowLatencyMode: false,
    liveSyncDurationCount: 4,        // assiste ~4 segmentos atrás do "ao vivo" = sobra de buffer
    liveMaxLatencyDurationCount: 14,
    maxBufferLength: 45,
    maxMaxBufferLength: 120,
    backBufferLength: 30,
    maxBufferHole: 1.5,
    highBufferWatchdogPeriod: 3,
    nudgeMaxRetry: 10,
    manifestLoadingMaxRetry: 6,
    manifestLoadingRetryDelay: 1000,
    levelLoadingMaxRetry: 8,
    levelLoadingRetryDelay: 1000,
    fragLoadingMaxRetry: 10,
    fragLoadingRetryDelay: 800,
    startFragPrefetch: true,
    abrEwmaDefaultEstimate: 4000000
  };
  var FAV_ID = '__fav';
  var stallTimer = null;
  var cur = null; // elemento com foco do controle
  var hls = null;
  var osdTimer = null, toastTimer = null;

  function $(id) { return document.getElementById(id); }
  function has(arr, k) { return arr.indexOf(k) >= 0; }
  function enc(s) { return encodeURIComponent(s); }

  // ---------- Registro das teclas do controle da Samsung ----------
  try {
    if (window.tizen && tizen.tvinputdevice) {
      ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward',
        'MediaRewind', 'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow'].forEach(function (k) {
        try { tizen.tvinputdevice.registerKey(k); } catch (e) { }
      });
    }
  } catch (e) { }

  // ---------- Armazenamento ----------
  function saveCreds(c) { try { localStorage.setItem('mp_creds', JSON.stringify(c)); } catch (e) { } }
  function loadCreds() {
    try { var c = JSON.parse(localStorage.getItem('mp_creds') || 'null'); return c && c.server ? c : null; }
    catch (e) { return null; }
  }
  function loadHidden() {
    try { return JSON.parse(localStorage.getItem('mp_hidden') || '{}') || {}; } catch (e) { return {}; }
  }
  function saveHidden() { try { localStorage.setItem('mp_hidden', JSON.stringify(S.hidden)); } catch (e) { } }
  function hiddenCount() { var n = 0; for (var k in S.hidden) if (S.hidden.hasOwnProperty(k)) n++; return n; }
  // Favoritos: { live: [...], movie: [...], series: [...] } com os dados do item
  function loadFav() {
    try { var f = JSON.parse(localStorage.getItem('mp_fav') || '{}') || {}; } catch (e) { f = {}; }
    ['live', 'movie', 'series'].forEach(function (k) { if (!(f[k] instanceof Array)) f[k] = []; });
    return f;
  }
  function saveFav() { try { localStorage.setItem('mp_fav', JSON.stringify(S.fav)); } catch (e) { } }
  function favIndex(kind, id) {
    var a = S.fav[kind];
    for (var i = 0; i < a.length; i++) if (a[i].id === id) return i;
    return -1;
  }
  function isFav(kind, id) { return favIndex(kind, id) >= 0; }
  function toggleFav(kind, it) {
    if (!it) return;
    var i = favIndex(kind, it.id);
    if (i >= 0) { S.fav[kind].splice(i, 1); toast((kind === 'live' ? 'Removido dos favoritos: ' : 'Removido da Minha lista: ') + it.name, 2500); }
    else { S.fav[kind].push({ id: it.id, name: it.name, icon: it.icon || '', ext: it.ext || '' }); toast(kind === 'live' ? '\u2605 Adicionado aos favoritos: ' + it.name : '\u2713 Na Minha lista: ' + it.name, 2500); }
    saveFav();
    if (S.screen === 'home') refreshFavMarks();
  }
  function refreshFavMarks() {
    if (S.cats[S.catIndex] && S.cats[S.catIndex].id === FAV_ID) {
      var keep = cur && /\bcard\b/.test(cur.className) ? +cur.getAttribute('data-i') : -1;
      loadItems(FAV_ID);
      var cards = $('grid').children;
      if (keep >= 0 && cards.length) setFocus(cards[Math.min(keep, cards.length - 1)]);
      else if (!cards.length) setFocus($('cats').children[S.catIndex]);
      return;
    }
    var cs = $('grid').children;
    for (var j = 0; j < cs.length; j++) {
      var it = S.filtered[+cs[j].getAttribute('data-i')];
      if (it) markCard(cs[j], isFav(S.kind, it.id));
    }
  }
  function markCard(d, on) {
    var st = d.querySelector('.star');
    if (on && !st) { st = document.createElement('span'); st.className = 'star'; st.textContent = '\u2605'; d.appendChild(st); }
    else if (!on && st) d.removeChild(st);
  }

  function clearCreds() { try { localStorage.removeItem('mp_creds'); } catch (e) { } pcClear(); M3U = null; }

  // ---------- API Xtream Codes ----------
  // As listas (canais, filmes, séries) vêm por HTTPS quando o servidor aceita: no 4G/5G a operadora
  // às vezes atrapalha respostas grandes em HTTP. Os vídeos continuam pelo endereço original.
  var API_HTTPS = (function () { try { return localStorage.getItem('mp_api_http') !== '1'; } catch (e) { return true; } })();
  function base() {
    var c = S.creds, srv = c.server;
    if (c.m3u) return 'm3u://lista?x=1';
    if (API_HTTPS && /^http:\/\//i.test(srv)) srv = 'https://' + srv.slice(7);
    return srv + '/player_api.php?username=' + enc(c.user) + '&password=' + enc(c.pass);
  }
  function httpsFailed(url) {
    if (!API_HTTPS || !/^https:/i.test(url) || !/^http:/i.test(S.creds.server)) return null;
    API_HTTPS = false;
    try { localStorage.setItem('mp_api_http', '1'); } catch (e) { }
    return 'http://' + url.slice(8);
  }

  // ---------- Lista M3U comum: o app monta categorias e canais a partir do arquivo da lista ----------
  var M3U = null, M3U_URL = {};
  var GRP_PT = { General: 'Variedades', Undefined: 'Outros', Movies: 'Filmes', Entertainment: 'Entretenimento', Religious: 'Religiosos', News: 'Notícias', Sports: 'Esportes', Series: 'Séries', Kids: 'Infantil', Music: 'Música', Education: 'Educação', Documentary: 'Documentários', Culture: 'Cultura', Legislative: 'Legislativo', Lifestyle: 'Estilo de vida', Business: 'Negócios', Comedy: 'Comédia', Animation: 'Desenhos', Family: 'Família', Classic: 'Clássicos', Cooking: 'Culinária', Outdoor: 'Natureza', Travel: 'Viagem', Weather: 'Clima', Science: 'Ciência', Auto: 'Carros', Shop: 'Compras', Relax: 'Relaxar' };
  function parseM3UList(t) {
    var lines = String(t || '').split(/\r?\n/), cats = [], catIdx = {}, items = [], name = '', icon = '', grp = '';
    M3U_URL = {};
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      if (l.indexOf('#EXTINF') === 0) {
        var c = l.lastIndexOf(','); name = c >= 0 ? l.slice(c + 1).trim() : '';
        var m = l.match(/tvg-logo="([^"]*)"/); icon = m ? m[1] : '';
        var g = l.match(/group-title="([^"]*)"/); grp = g && g[1] ? g[1] : 'Outros'; grp = GRP_PT[grp] || grp;
      } else if (l.charAt(0) !== '#') {
        if (!catIdx.hasOwnProperty(grp || 'Outros')) { catIdx[grp || 'Outros'] = String(cats.length + 1); cats.push({ category_id: String(cats.length + 1), category_name: grp || 'Outros' }); }
        var id = 'u' + items.length;
        M3U_URL[id] = l;
        items.push({ stream_id: id, name: name || ('Canal ' + (items.length + 1)), stream_icon: icon, category_id: catIdx[grp || 'Outros'] });
        name = ''; icon = ''; grp = '';
      }
    }
    return { cats: cats, items: items };
  }
  function m3uLoad(ok, fail) {
    if (M3U) { setTimeout(function () { ok(M3U); }, 0); return null; }
    var x = new XMLHttpRequest();
    x.open('GET', S.creds.m3u, true);
    x.timeout = 60000;
    x.onload = function () {
      if (x.status !== 200) { fail('A lista respondeu código ' + x.status); return; }
      var d = parseM3UList(x.responseText);
      if (!d.items.length) { fail('Nenhum canal encontrado nesse link'); return; }
      M3U = d; ok(d);
    };
    x.onerror = function () { fail('Sem conexão com o link da lista'); };
    x.ontimeout = function () { fail('O link da lista demorou para responder'); };
    x.send();
    return x;
  }
  function m3uApi(url, ok, fail) {
    var a = (url.match(/[?&]action=([a-z_]+)/) || [])[1] || '', cat = (url.match(/[?&]category_id=([^&]+)/) || [])[1];
    var req = m3uLoad(function (d) {
      if (!a) ok({ user_info: { auth: 1 }, server_info: {} });
      else if (a === 'get_live_categories') ok(d.cats);
      else if (a === 'get_live_streams') ok(cat ? d.items.filter(function (o) { return o.category_id === decodeURIComponent(cat); }) : d.items);
      else if (a === 'get_short_epg') ok({ epg_listings: [] });
      else ok([]);
    }, fail);
    return req || { abort: function () { } };
  }
  function getJSON(url, ok, fail, progress) {
    if (url.indexOf('m3u://') === 0) return m3uApi(url, ok, fail);
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.timeout = 45000;
    if (progress) x.onprogress = function (e) { progress(e.loaded || 0); };
    x.onload = function () {
      if (x.status === 200) {
        var data;
        try { data = JSON.parse(x.responseText); } catch (e) { fail('Resposta inválida do servidor'); return; }
        ok(data);
      } else {
        fail(x.status === 403 || x.status === 401 ? 'Servidor respondeu código ' + x.status + ' (acesso negado: confira se a conta está ativa)' : 'Servidor respondeu código ' + x.status);
      }
    };
    x.onerror = function () { fail('Sem conexão com o servidor'); };
    x.ontimeout = function () { fail('O servidor demorou para responder'); };
    x.send();
    return x;
  }


  // ---------- Android: atualização automática do app nativo (APK) ----------
  // O app compara a versão instalada com app/apk.json no GitHub. Se houver versão nova, baixa sozinho
  // e abre o instalador do Android: o cliente só toca em "Instalar".
  var APK_INFO = 'https://raw.githubusercontent.com/mitreimoveisvictor-pixel/mitreiptv/main/app/apk.json';
  function apkBox(html) {
    var b = $('updBox');
    if (!b) {
      b = document.createElement('div');
      b.id = 'updBox';
      b.style.cssText = 'position:fixed;left:50%;bottom:6%;transform:translateX(-50%);z-index:10000;max-width:90%;' +
        'background:#22104F;border:2px solid #FF7A1A;border-radius:16px;padding:16px 22px;color:#fff;' +
        'font:600 18px Outfit,Arial,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.6);text-align:center';
      document.body.appendChild(b);
    }
    if (html === null) { b.parentNode.removeChild(b); return; }
    b.innerHTML = html;
  }
  function apkCheck() {
    if (!NATIVE || IS_PLAY) return;               // na Play Store quem atualiza é a própria loja
    otaGet(APK_INFO, function (t) {
      var info = null;
      try { info = JSON.parse(t); } catch (e) { return; }
      if (!info || !info.code || !info.url) return;
      var mine = 0;
      try { mine = NATIVE.nativeVersion ? +NATIVE.nativeVersion() : 0; } catch (e) { mine = 0; }
      if (mine && info.code <= mine) return;
      if (!NATIVE.installUpdate) {                       // versões antigas: um último aviso manual
        var last = +(lsGet('mp_apkwarn') || 0);
        if (Date.now() - last < 24 * 3600 * 1000) return;
        lsSet('mp_apkwarn', String(Date.now()));
        apkBox('Nova versão ' + (info.versao || '') + ' do Mitre IPTV disponível.<br><span style="font-weight:400;font-size:15px">' +
          'Baixe pelo Downloader, código <b style="color:#FFD27A">5932331</b>, e instale por cima. Login e favoritos continuam.</span>');
        setTimeout(function () { apkBox(null); }, 15000);
        return;
      }
      try { NATIVE.installUpdate(info.url); } catch (e) { return; }
      apkBox('Atualizando o Mitre IPTV para a versão ' + (info.versao || '') + '…');
      var tm = setInterval(function () {
        var st = '';
        try { st = String(NATIVE.updateState()); } catch (e) { }
        if (st.indexOf('baixando:') === 0) apkBox('Baixando atualização ' + (info.versao || '') + '… ' + st.split(':')[1] + '%');
        else if (st === 'pronto') { clearInterval(tm); apkBox('Toque em <b style="color:#FFD27A">Instalar</b> para concluir a atualização.'); setTimeout(function () { apkBox(null); }, 20000); }
        else if (st.indexOf('erro') === 0) { clearInterval(tm); apkBox(null); }
      }, 700);
    }, function () { });
  }

  // ---------- LG: mantém o Modo Desenvolvedor ativo para sempre ----------
  // O instalador grava na pasta do app o token da TV (devtoken.txt). Toda vez que o app abre
  // (no máximo 1 vez por dia), ele renova a sessão no site da LG, que volta para 1000 horas.
  function lgKeepAlive() {
    var ua = navigator.userAgent || '';
    if (!window.PalmSystem && ua.indexOf('Web0S') < 0 && ua.indexOf('webOS') < 0) return;
    var last = +(lsGet('mp_lgext') || 0);
    if (Date.now() - last < 20 * 3600 * 1000) return;
    var x = new XMLHttpRequest();
    try {
      x.open('GET', 'devtoken.txt?t=' + Date.now(), true);
      x.onload = function () {
        var tk = String(x.responseText || '').replace(/\s+/g, '');
        if (!tk || tk.length < 8 || /[<>"' ]/.test(tk)) return;
        var img = new Image();
        img.src = 'https://developer.lge.com/secure/ResetDevModeSession.dev?sessionToken=' + encodeURIComponent(tk) + '&t=' + Date.now();
        lsSet('mp_lgext', String(Date.now()));
      };
      x.send();
    } catch (e) { }
  }

  // ---------- Servidor automático (lista no GitHub) ----------
  // O app lê a lista de endereços do painel em servidores.json. Se um endereço cair, tenta o próximo
  // sozinho; quando o endereço mudar, basta editar o arquivo no GitHub.
  var SRV_URL = 'https://raw.githubusercontent.com/mitreimoveisvictor-pixel/mitreiptv/main/servidores.json';
  // Versão da Play Store: só o player (sem servidor padrão, sem conteúdo próprio, atualização pela loja)
  var IS_PLAY = window.MITRE_STORE === 'play';
  var SRV_DEFAULT = IS_PLAY ? [] : ['http://frances.lat'];
  function origin(u) { var m = String(u || '').match(/^https?:\/\/([^\/?#]+)/i); return m ? m[1].toLowerCase() : ''; }
  function srvList() {
    var l = null;
    try { l = JSON.parse(localStorage.getItem('mp_srvs') || 'null'); } catch (e) { }
    if (IS_PLAY) return [];
    return l && l.length ? l : SRV_DEFAULT;
  }
  function fetchSrvList() {
    if (IS_PLAY) return;
    var x = new XMLHttpRequest();
    try {
      x.open('GET', SRV_URL + '?t=' + Math.floor(Date.now() / 600000), true);
      x.timeout = 15000;
      x.onload = function () {
        if (x.status !== 200) return;
        try {
          var o = JSON.parse(x.responseText), l = (o && (o.servidores || o.servers)) || o;
          if (l && l.length) {
            var ok = [];
            for (var i = 0; i < l.length; i++) if (/^https?:\/\/[^\s]+$/i.test(String(l[i]).trim())) ok.push(String(l[i]).trim().replace(/\/+$/, ''));
            if (ok.length) localStorage.setItem('mp_srvs', JSON.stringify(ok));
          }
        } catch (e) { }
      };
      x.send();
    } catch (e) { }
  }
  // Troca para o próximo endereço da lista (só se o login atual for de um endereço da lista)
  var SRV_TRIED = {};
  function nextServer(denied) {
    var l = srvList(), cur = origin(S.creds && S.creds.server), inList = false, cand = [];
    for (var i = 0; i < l.length; i++) if (origin(l[i]) === cur) inList = true;
    // primeiro volta para o servidor do login original (se o app tinha trocado)
    if (S.creds && S.creds.orig) cand.push(S.creds.orig);
    if (inList || denied) cand = cand.concat(l);
    // O servidor de vídeo do próprio painel (server_info) também responde a lista: é a última reserva
    if (S.creds && S.creds.stream) cand.push(S.creds.stream);
    SRV_TRIED[cur] = 1;
    for (var j = 0; j < cand.length; j++) if (!SRV_TRIED[origin(cand[j])]) return cand[j];
    return null;
  }
  function switchServer(url, denied) {
    if (!/player_api\.php/.test(url)) return null;
    var n = nextServer(denied);
    if (!n) return null;
    SRV_TRIED[origin(n)] = 1;
    if (S.creds && !S.creds.orig) S.creds.orig = S.creds.server;
    S.creds.server = n;                          // só fica salvo se o servidor novo responder (ver getCached)
    toast('Servidor principal fora do ar · usando reserva', 4000);
    return url.replace(/^https?:\/\/[^\/?#]+/i, n);
  }

  // Guarda as respostas do servidor por 15 min: abrir de novo uma categoria é instantâneo
  var CACHE = {};
  // ---------- Cache no aparelho: listas abrem na hora e se atualizam por trás ----------
  var PC_KEEP = { stream_id: 1, series_id: 1, name: 1, stream_icon: 1, cover: 1, container_extension: 1, category_id: 1, category_name: 1 };
  function pcOk(url) { return url.indexOf('m3u://') !== 0 && /action=get_(live|vod|series)(_categories|_streams)?(&|$)/.test(url); }
  function pcKey(url) {
    var s = url.replace(/&t=\d+/, ''), h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return 'mp_pc_' + h.toString(36);
  }
  function pcGet(url) { try { return JSON.parse(localStorage.getItem(pcKey(url)) || 'null'); } catch (e) { return null; } }
  function pcClear() {
    try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf('mp_pc_') === 0) localStorage.removeItem(k); } } catch (e) { }
  }
  function pcPut(url, d) {
    if (!pcOk(url) || !d || typeof d.length !== 'number' || !d.length) return;
    var out = [];
    for (var i = 0; i < d.length; i++) {
      var o = d[i], n = {};
      if (!o || typeof o !== 'object') continue;
      for (var k in PC_KEEP) if (o[k] != null && o[k] !== '') n[k] = o[k];
      out.push(n);
    }
    var txt = JSON.stringify({ at: Date.now(), data: out });
    if (txt.length > 2500000) return;
    try { localStorage.setItem(pcKey(url), txt); }
    catch (e) { pcClear(); try { localStorage.setItem(pcKey(url), txt); } catch (e2) { } }
  }
  function getCached(url, ok, fail, progress) {
    var c = CACHE[url];
    if (c && Date.now() - c.at < 900000) { setTimeout(function () { ok(c.data); }, 0); return null; }
    if (!c && pcOk(url)) {
      var p = pcGet(url);
      if (p && p.data && p.data.length) {
        CACHE[url] = { at: Date.now(), data: p.data };
        setTimeout(function () { ok(p.data); }, 0);
        if (Date.now() - (p.at || 0) > 3600000) {        // guardado há mais de 1h: atualiza em segundo plano
          setTimeout(function () {
            getJSON(url, function (d) { if (d && d.length) { CACHE[url] = { at: Date.now(), data: d }; pcPut(url, d); } }, function () { });
          }, 1500);
        }
        return null;
      }
    }
    return getJSON(url, function (d) { CACHE[url] = { at: Date.now(), data: d }; pcPut(url, d); ok(d); }, function (err) {
      var alt = httpsFailed(url);           // HTTPS não funcionou neste servidor: volta para HTTP
      var done = function (d) {
        CACHE[url] = { at: Date.now(), data: d }; pcPut(url, d);
        try { if (localStorage.getItem('mp_creds')) saveCreds(S.creds); } catch (e) { }
        ok(d);
      };
      var tryNext = function (e2, u2) {
        var nu = switchServer(u2, /código 40[13]/.test(e2));              // endereço fora do ar: tenta o próximo da lista
        if (nu) { S.req = getJSON(nu, done, function (e3) { tryNext(e3, nu); }, progress); return; }
        fail(e2);
      };
      if (alt) { S.req = getJSON(alt, done, function (e2) { tryNext(e2, alt); }, progress); return; }
      tryNext(err, url);
    }, progress);
  }
  // Na tela inicial, já baixa as listas de categorias (são pequenas)
  function prefetchCats() {
    if (!S.creds) return;
    var acts = ['get_live_categories', 'get_vod_categories', 'get_series_categories'];
    // e também a última categoria aberta de cada tipo, para abrir na hora
    try {
      var lc = lastCats(), A = { live: 'get_live_streams', movie: 'get_vod_streams', series: 'get_series' };
      for (var k in A) if (lc[k] && lc[k].charAt(0) !== '_' && /^[\w-]+$/.test(lc[k])) acts.push(A[k] + '&category_id=' + enc(lc[k]));
    } catch (e) { }
    (function next() {
      var a = acts.shift();
      if (!a) return;
      getCached(base() + '&action=' + a, next, next);
    })();
  }

  function abortReq() { if (S.req) { try { S.req.abort(); } catch (e) { } S.req = null; } }

  function param(url, name) {
    var m = url.match(new RegExp('[?&]' + name + '=([^&#]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function parseInput(s, u, p) {
    s = (s || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    var m = s.match(/^(https?:\/\/[^\/?#]+)/i);
    if (!m) return null;
    u = param(s, 'username') || (u || '').trim();
    p = param(s, 'password') || (p || '').trim();
    if (!u || !p) {
      // Lista M3U comum (sem usuário e senha): o app lê a lista direto do link
      if (!u && !p && /\/[^\/]+[\/?.][^\/]*$/.test(s.replace(/^https?:\/\//i, ''))) return { m3u: s, server: m[1], user: '', pass: '' };
      return null;
    }
    var server = m[1];
    // Versão web aberta em site seguro (https): o navegador só aceita servidor https.
    if (location.protocol === 'https:') server = server.replace(/^http:/i, 'https:');
    return { server: server, user: u, pass: p };
  }

  function str(o, k) {
    if (!o || o[k] === null || o[k] === undefined) return null;
    var v = String(o[k]).trim();
    return v ? v : null;
  }

  // Servidor de vídeo informado pelo próprio painel (server_info). O endereço do login muitas vezes
  // passa pela Cloudflare, que bloqueia vídeo; o servidor de vídeo entrega direto.
  function streamServer() { return (S.creds && S.creds.stream) || S.creds.server; }
  function readStream(o) {
    var si = o && o.server_info;
    if (!si || !si.url) return null;
    var https = si.server_protocol === 'https';
    var port = String((https ? si.https_port : si.port) || '');
    var host = String(si.url).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (!host) return null;
    return (https ? 'https://' : 'http://') + host + (port && port !== (https ? '443' : '80') && host.indexOf(':') < 0 ? ':' + port : '');
  }
  function refreshStream() {
    if (!S.creds) return;
    getCached(base() + '&t=' + Date.now(), function (o) {
      var st = readStream(o);
      if (st && S.creds && st !== S.creds.stream) { S.creds.stream = st; saveCreds(S.creds); }
    }, function () { });
  }
  function liveUrls(id) {
    if (S.creds.m3u) return M3U_URL[id] ? [M3U_URL[id]] : [];
    var c = S.creds, tail = '/live/' + c.user + '/' + c.pass + '/' + id;
    var out = [streamServer() + tail + '.m3u8', streamServer() + tail + '.ts'];
    if (streamServer() !== c.server) out.push(c.server + tail + '.m3u8');
    return out;
  }
  // Filmes e episódios: pelo endereço seguro (HTTPS) o servidor manda direto para o servidor de vídeo,
  // sem passar pelo bloqueio da Cloudflare. O endereço comum fica de reserva.
  function vodUrls(path) {
    var srv = S.creds.server, out = [];
    if (streamServer() !== srv) out.push(streamServer() + path);
    if (/^http:\/\//i.test(srv)) out.push('https://' + srv.slice(7) + path);
    out.push(srv + path);
    return out;
  }
  function movieUrls(it) {
    if (it.url) return [it.url];
    var c = S.creds;
    return vodUrls('/movie/' + c.user + '/' + c.pass + '/' + it.id + '.' + (it.ext || 'mp4'));
  }
  function episodeUrls(ep) {
    var c = S.creds;
    return vodUrls('/series/' + c.user + '/' + c.pass + '/' + ep.id + '.' + (ep.ext || 'mp4'));
  }

  // ---------- Telas e foco ----------
  function show(name) {
    var rb = document.getElementById('renewBar');
    if (rb) rb.style.display = (name === 'player' || name === 'block' || name === 'login') ? 'none' : '';
    ['login', 'start', 'home', 'series', 'player', 'block', 'shelf'].forEach(function (n) {
      if ($(n)) $(n).className = 'screen' + (n === name ? '' : ' hidden');
    });
    S.screen = name;
    if (name !== 'home') stopPreview();
  }

  function focusables() {
    var scr = $(S.screen);
    var all = scr.querySelectorAll('.f');
    var out = [];
    for (var i = 0; i < all.length; i++) if (all[i].offsetParent !== null) out.push(all[i]);
    return out;
  }

  function setFocus(el) {
    if (!el) return;
    if (cur && cur !== el) cur.className = cur.className.replace(/\s?focus\b/g, '');
    cur = el;
    if (!/\bfocus\b/.test(el.className)) el.className += ' focus';
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT' && ae !== el) ae.blur();
    ensureVisible(el);
    if (/\bcard\b/.test(el.className)) {
      var i = +el.getAttribute('data-i');
      if (i >= S.rendered - 18) renderMore();
      if (S.kind === 'live' && S.screen === 'home' && !S.showHidden) previewFor(S.filtered[i], i);
    }
  }

  function scrollParent(el) {
    var p = el.parentNode;
    while (p && p !== document.body) {
      var oy = window.getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 2) return p;
      p = p.parentNode;
    }
    return null;
  }

  function ensureVisible(el) {
    var p = scrollParent(el);
    if (!p) return;
    var er = el.getBoundingClientRect(), pr = p.getBoundingClientRect();
    if (er.top < pr.top) p.scrollTop -= (pr.top - er.top) + 20;
    else if (er.bottom > pr.bottom) p.scrollTop += (er.bottom - pr.bottom) + 20;
  }

  // Navegação pelas setas: escolhe o item mais próximo na direção apertada.
  function move(dir) {
    var list = focusables();
    if (!list.length) return;
    if (!cur || list.indexOf(cur) < 0) { setFocus(list[0]); return; }
    var r = cur.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var best = null, bestD = 1e12;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e === cur) continue;
      var q = e.getBoundingClientRect();
      var ok = dir === 'left' ? q.right <= r.left + 2 :
        dir === 'right' ? q.left >= r.right - 2 :
          dir === 'up' ? q.bottom <= r.top + 2 : q.top >= r.bottom - 2;
      if (!ok) continue;
      var dx = (q.left + q.width / 2) - cx, dy = (q.top + q.height / 2) - cy;
      var horiz = dir === 'left' || dir === 'right';
      var d = horiz ? Math.abs(dx) + Math.abs(dy) * 3 : Math.abs(dy) + Math.abs(dx) * 3;
      if (d < bestD) { bestD = d; best = e; }
    }
    if (best) setFocus(best);
  }

  function toast(text, ms) {
    var t = $('toast');
    t.textContent = text;
    t.className = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'hidden'; }, ms || 3000);
  }

  function exitApp() {
    stopPreview();
    if (NATIVE) { try { NATIVE.exit(); } catch (e0) { } return; }
    if (window.MITRE_EXIT) { try { window.MITRE_EXIT(); return; } catch (e1) { } }
    try {
      if (window.tizen && tizen.application) { tizen.application.getCurrentApplication().exit(); return; }
    } catch (e) { }
    try { window.close(); } catch (e2) { }
    setTimeout(function () { toast('Para fechar, use o X da janela. Sua conta continua conectada.', 4000); }, 300);
  }

  // ---------- Login ----------
  function doLogin() {
    var sv = $('lServer').value.trim();
    // código de ativação digitado no primeiro campo (ex.: TV): busca a conta do cliente
    if (/^[A-Za-z0-9]{6,12}$/.test(sv) && /[A-Za-z]/.test(sv) && /[0-9]/.test(sv)) {
      $('lUser').value = ''; $('lPass').value = '';
      try { localStorage.removeItem('mp_atv_off'); } catch (e0) { }
      atvStart(sv.toUpperCase(), true); return;
    }
    if (!sv && $('lUser').value.trim() && $('lPass').value.trim() && srvList().length) sv = srvList()[0];   // servidor vazio: usa o da lista
    var c = parseInput(sv, $('lUser').value, $('lPass').value);
    var st = $('lStatus');
    st.className = 'status err';
    if (!c) { st.textContent = 'Preencha servidor, usuário e senha (ou cole o link da Lista M3U no primeiro campo).'; return; }
    st.textContent = 'Conectando...';
    st.className = 'status busy';
    S.creds = c;
    if (c.m3u) { M3U = null; CACHE = {}; }
    getCached(base() + '&t=' + Date.now(), function (o) {
      st.className = 'status err';
      var ui = o && o.user_info;
      if (!ui) { if (EDIT_OLD) S.creds = EDIT_OLD; st.textContent = 'Resposta inválida do servidor'; return; }
      if (+ui.auth !== 1) { if (EDIT_OLD) S.creds = EDIT_OLD; st.textContent = 'Usuário ou senha incorretos'; return; }
      if (EDIT_OLD) { EDIT_OLD = null; $('lCancel').className = 'f btn ghost hidden'; CACHE = {}; M3U = null; pcClear(); try { localStorage.removeItem('mp_last'); } catch (e) { } }
      var vsrv = readStream(o);
      if (vsrv) c.stream = vsrv;
      if (!c.orig) c.orig = c.server;
      saveCreds(c);
      var exp = +ui.exp_date;
      if (exp) {
        var d = new Date(exp * 1000);
        toast('Conectado · válido até ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() +
          ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()), 5000);
      } else toast('Conectado');
      openHome();
    }, function (err) {
      st.className = 'status err';
      if (EDIT_OLD) S.creds = EDIT_OLD;            // editando: mantém a conta que já funcionava
      st.textContent = 'Não conectou: ' + err +
        (location.protocol === 'https:' ? '. Este servidor pode não aceitar conexão segura (https) ou bloquear acesso pelo navegador.' : '');
    });
  }

  // ---------- Minha conta: trocar servidor, usuário e senha sem sair ----------
  var EDIT_OLD = null;
  function editAccount() {
    if (!S.creds) return;
    EDIT_OLD = JSON.parse(JSON.stringify(S.creds));
    $('lServer').value = S.creds.m3u || S.creds.server || '';
    $('lUser').value = S.creds.user || '';
    $('lPass').value = S.creds.pass || '';
    $('lStatus').textContent = 'Altere o que precisar e toque em Entrar.';
    $('lStatus').className = 'status';
    $('lCancel').className = 'f btn ghost';
    show('login');
    setFocus($('lServer'));
  }
  function cancelEdit() {
    if (EDIT_OLD) S.creds = EDIT_OLD;
    EDIT_OLD = null;
    $('lCancel').className = 'f btn ghost hidden';
    openHome();
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  // ---------- Tela principal ----------
  // ---------- Tela inicial: Canais / Filmes / Séries ----------
  function lastCats() {
    var l = null;
    try { l = JSON.parse(localStorage.getItem('mp_last') || 'null'); } catch (e) { }
    return l && typeof l === 'object' && !l.kind ? l : {};
  }
  function openHome() {
    if (isPhone() && S.creds) { openShelf('live', true); return; }
    abortReq();
    stopPreview();
    document.body.className = document.body.className.replace(/\s?gm\b/g, '');
    if ($('homeBack')) { $('homeBack').innerHTML = '&#8592; In\u00EDcio'; $('closeApp').innerHTML = '&#9211; Fechar app'; }
    if (cur) cur.className = cur.className.replace(/\s?focus\b/g, '');
    cur = null;
    show('start');
    if (!$('startLogo').getAttribute('src')) { var bi = document.querySelector('.brandimg'); if (bi) $('startLogo').src = bi.src; }
    var ch = null;
    try { ch = JSON.parse(localStorage.getItem('mp_lastch') || 'null'); } catch (e) { }
    S.lastCh = ch && ch.id ? ch : null;
    var cw = loadCW()[0] || null;
    S.lastVod = cw && (!S.lastCh || (cw.at || 0) > (S.lastCh.at || 0)) ? cw : null;
    $('contBtn').className = 'f cont' + (S.lastCh || S.lastVod ? '' : ' hidden');
    $('contName').textContent = S.lastVod ? S.lastVod.name + ' (' + fmtMin(S.lastVod.pos) + ')' : (S.lastCh ? S.lastCh.name : '');
    showCounts();
    setTimeout(prefetchCats, 300);
    setTimeout(refreshStream, 100);
    var k = S.kind || 'live', bigs = document.querySelectorAll('.big');
    for (var i = 0; i < bigs.length; i++) if (bigs[i].getAttribute('data-go') === k) setFocus(bigs[i]);
  }
  // Quantidade de canais/filmes/séries (guardada por 12 h para não pesar)
  function fmtN(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function loadCounts() { try { return JSON.parse(localStorage.getItem('mp_counts') || '{}') || {}; } catch (e) { return {}; } }
  function showCounts() {
    var c = loadCounts();
    var lbl = { live: ['Ao vivo', ' canais'], movie: ['', ' filmes'], series: ['', ' séries'] };
    ['live', 'movie', 'series'].forEach(function (k) {
      var el = $('cnt-' + k);
      if (c[k] && c[k].n) el.textContent = (lbl[k][0] ? lbl[k][0] + ' · ' : '') + fmtN(c[k].n) + lbl[k][1];
    });
  }
  function openKind(kind, cat) {
    if (cur) cur.className = cur.className.replace(/\s?focus\b/g, '');
    cur = null;
    S.hist = [];
    show('home');
    $('homeTitle').textContent = { live: 'Canais', movie: 'Filmes', series: 'Séries' }[kind];
    var lc = lastCats();
    loadKind(kind, cat !== undefined ? cat : (lc[kind] !== undefined ? lc[kind] : null));
  }

  function msg(t) { $('msg').textContent = t || ''; }

  function loadKind(kind, wantCat) {
    stopPreview();
    S.kind = kind;
    $('main').className = kind === 'live' ? 'live' : '';
    $('preview').className = 'empty';
    S.showHidden = false;
    var tabs = document.querySelectorAll('.tab[data-kind]');
    for (var i = 0; i < tabs.length; i++) {
      var sel = tabs[i].getAttribute('data-kind') === kind;
      tabs[i].className = tabs[i].className.replace(/\s?sel\b/g, '') + (sel ? ' sel' : '');
      if (sel && !cur) setFocus(tabs[i]);
    }
    abortReq();
    $('cats').innerHTML = '';
    $('search').value = '';
    S.items = []; S.filtered = []; S.rendered = 0;
    $('grid').innerHTML = '';
    msg('Carregando...');
    var action = { live: 'get_live_categories', movie: 'get_vod_categories', series: 'get_series_categories' }[kind];
    S.req = getCached(base() + '&action=' + action, function (arr) {
      S.cats = [{ id: FAV_ID, name: '\u2605 Favoritos' }, { id: '', name: 'Todos' }];
      if (kind !== 'live') S.cats.splice(1, 0, { id: CW_ID, name: '\u25B6 Continuar assistindo' });
      if (kind === 'movie' && !IS_PLAY) S.cats.splice(2, 0, { id: FAM_ID, name: '\uD83C\uDFAC Filmes da Fam\u00EDlia' });
      if (arr && arr.length) {
        for (var i = 0; i < arr.length; i++) {
          var id = str(arr[i], 'category_id');
          if (id) S.cats.push({ id: id, name: str(arr[i], 'category_name') || 'Sem nome' });
        }
      }
      renderCats();
      var hasCW = kind !== 'live' && loadCW().some(function (x) { return x.kind === kind; });
      var first = kind === 'live' ? 2 : (kind === 'movie' ? 4 : 3);
      var pick = hasCW ? 1 : (S.fav[kind].length ? 0 : (S.cats.length > first ? first : first - 1));
      if (wantCat !== null && wantCat !== undefined) {
        for (var w = 0; w < S.cats.length; w++) if (S.cats[w].id === wantCat) { pick = w; break; }
      }
      selectCat(pick);
    }, function (err) { msg('Erro ao carregar: ' + err); });
  }

  function renderCats() {
    var box = $('cats'), frag = document.createDocumentFragment();
    box.innerHTML = '';
    for (var i = 0; i < S.cats.length; i++) {
      var d = document.createElement('div');
      d.className = 'f cat' + (S.cats[i].id === CW_ID ? ' cw' : '');
      d.setAttribute('data-i', i);
      d.textContent = (isAdult(S.cats[i].name) && !S.adultOk ? '\uD83D\uDD12 ' : '') + S.cats[i].name;
      frag.appendChild(d);
    }
    box.appendChild(frag);
  }

  function selectCat(i) {
    if (S.cats[i] && isAdult(S.cats[i].name) && !S.adultOk) {
      if (!S.items.length) msg('Categoria protegida por senha. Toque nela para desbloquear ou escolha outra.');
      pinAsk('Conteúdo adulto', function () { renderCats(); selectCat(i); });
      return;
    }
    S.catIndex = i;
    try { var lc = lastCats(); lc[S.kind] = S.cats[i].id; localStorage.setItem('mp_last', JSON.stringify(lc)); } catch (e) { }
    var all = $('cats').children;
    for (var j = 0; j < all.length; j++) {
      all[j].className = all[j].className.replace(/\s?sel\b/g, '') + (j === i ? ' sel' : '');
    }
    loadItems(S.cats[i].id);
  }

  // ---------- Voltar para a etapa anterior ----------
  function pushHist() {
    if (!S.cats[S.catIndex]) return;
    S.hist.push({ kind: S.kind, cat: S.cats[S.catIndex].id });
    if (S.hist.length > 30) S.hist.shift();
  }
  function goBack() {
    var st = S.hist.pop();
    if (!st) { if (/\bgm\b/.test(document.body.className)) shBackFromGroup(); else openHome(); return false; }
    if (st.kind !== S.kind) { loadKind(st.kind, st.cat); }
    else {
      for (var i = 0; i < S.cats.length; i++) if (S.cats[i].id === st.cat) { selectCat(i); setFocus($('cats').children[i]); break; }
    }
    return true;
  }

  function loadItems(catId) {
    abortReq();
    S.items = []; S.filtered = []; S.rendered = 0;
    $('grid').innerHTML = '';
    if (catId === CW_ID) {
      S.items = loadCW().filter(function (x) { return x.kind === S.kind; }).map(function (x) {
        return { id: x.key, name: x.name, icon: x.icon, cw: x, pct: x.dur ? Math.min(100, Math.round(x.pos / x.dur * 100)) : 0 };
      });
      filter();
      if (!S.items.length) msg('Nada para continuar ainda. Os filmes e episódios que você começar a ver aparecem aqui.');
      return;
    }
    if (catId === FAM_ID) {
      msg('Carregando Filmes da Família...');
      S.req = loadFamily(function (arr, err) {
        if (!S.cats[S.catIndex] || S.cats[S.catIndex].id !== FAM_ID) return;
        if (!arr) { msg('Não foi possível carregar os Filmes da Família (' + err + '). Toque na categoria para tentar de novo.'); return; }
        S.items = arr;
        try { filter(); } catch (e) { msg('Erro ao mostrar a lista: ' + e.message); }
        if (!S.items.length) msg('Ainda não há filmes da família.');
      });
      return;
    }
    if (catId === FAV_ID) {
      S.items = S.fav[S.kind].slice();
      filter();
      if (!S.items.length) msg('Nenhum favorito ainda. Na lista, segure OK (ou toque e segure) num item para favoritar.');
      return;
    }
    msg('Carregando...');
    $('toolsInfo').textContent = '';
    var kind = S.kind;
    var action = { live: 'get_live_streams', movie: 'get_vod_streams', series: 'get_series' }[kind];
    var url = base() + '&action=' + action + (catId ? '&category_id=' + enc(catId) : '');
    var myCat = catId, step = 0;
    // Filmes/séries: se a categoria não responder, busca a lista completa uma vez e separa aqui no app
    var fullUrl = base() + '&action=' + action;
    function use(arr, fromFull) {
      if (S.kind !== kind || !S.cats[S.catIndex] || S.cats[S.catIndex].id !== myCat) return;
      var out = [], catNames = {};
      for (var cn = 0; cn < S.cats.length; cn++) catNames[S.cats[cn].id] = S.cats[cn].name;
      if (arr && arr.length) {
        for (var i = 0; i < arr.length; i++) {
          var o = arr[i];
          if (fromFull && myCat && str(o, 'category_id') !== myCat) continue;
          var id = kind === 'series' ? str(o, 'series_id') : str(o, 'stream_id');
          if (!id) continue;
          out.push({
            id: id,
            name: str(o, 'name') || 'Sem nome',
            icon: kind === 'series' ? str(o, 'cover') : str(o, 'stream_icon'),
            ext: str(o, 'container_extension'),
            rating: parseFloat(str(o, 'rating')) || 0,
            catName: catNames[str(o, 'category_id')] || ''
          });
          if (!S.adultOk && (isAdult(out[out.length - 1].catName) || isAdult(out[out.length - 1].name))) out.pop();
        }
      }
      S.items = out;
      try { filter(); } catch (e) { msg('Erro ao mostrar a lista: ' + e.message); }
    }
    function go() {
      var u = step < 2 ? url : fullUrl;
      S.req = getCached(u, function (arr) { use(arr, step >= 2); }, function (err) {
        step++;
        if (step === 2 && (!catId || kind === 'live')) step = 3;
        if (step <= 2) { go(); return; }
        msg('Não foi possível carregar: ' + err + '. Toque na categoria para tentar de novo.');
      });
    }
    go();
  }

  function filter() {
    var q = $('search').value.trim().toLowerCase();
    var live = S.kind === 'live';
    S.filtered = S.items.filter(function (it) {
      if (live) {
        var hid = S.hidden.hasOwnProperty(it.id);
        if (S.showHidden ? !hid : hid) return false;
      }
      return !q || it.name.toLowerCase().indexOf(q) >= 0;
    });
    updateTools();
    S.rendered = 0;
    $('grid').innerHTML = '';
    $('grid').scrollTop = 0;
    if (!S.filtered.length) {
      msg(S.showHidden ? 'Nenhum canal oculto nesta categoria' : (S.items.length ? 'Nada encontrado' : 'Nenhum item nesta categoria'));
      if (S.screen === 'home' && (!cur || !$('home').contains(cur)) && $('cats').children[S.catIndex]) setFocus($('cats').children[S.catIndex]);
      return;
    }
    msg('');
    renderMore();
    if (S.screen === 'home' && (!cur || !$('home').contains(cur) || cur.offsetParent === null) && !TOUCH) setFocus($('grid').firstChild);
    else if (S.kind === 'live' && !S.showHidden && S.screen === 'home') previewFor(S.filtered[0], 0, true);
  }

  function updateTools() {
    var live = S.kind === 'live';
    $('tools').className = live ? '' : 'hidden';
    var n = hiddenCount();
    $('btnScan').className = 'f tool' + (S.showHidden ? ' hidden' : '');
    $('btnHidden').textContent = S.showHidden ? '← Voltar aos canais' : 'Ocultos (' + n + ')';
    $('toolsInfo').textContent = S.showHidden ? 'Clique num canal para mostrar de novo' :
      (S.items.length ? S.filtered.length + ' canais' : '');
  }

  // ---------- Teste automático de canais ----------
  function probe(urls, done) {
    if (NATIVE) {
      var reqId = 'p' + (++probeSeq), cancelled = false;
      probeCbs[reqId] = function (ok) { delete probeCbs[reqId]; if (!cancelled) done(ok); };
      var nu = urls.slice(); // .m3u8 primeiro, igual ao player
      NATIVE.probe(reqId, JSON.stringify(nu));
      return function () { cancelled = true; delete probeCbs[reqId]; try { NATIVE.cancelProbe(); } catch (e) { } };
    }
    var v = $('probe'), h = null, finished = false, timer = null, idx = 0;
    function cleanup() {
      clearTimeout(timer);
      if (h) { try { h.destroy(); } catch (e) { } h = null; }
      v.onloadeddata = null; v.onerror = null;
      try { v.pause(); } catch (e) { }
      v.removeAttribute('src');
      try { v.load(); } catch (e2) { }
    }
    function end(ok) {
      if (finished) return;
      cleanup();
      if (!ok && idx + 1 < urls.length) { idx++; start(); return; }
      finished = true;
      setTimeout(function () { done(ok); }, 400); // dá tempo de liberar a conexão
    }
    function start() {
      var u = urls[idx];
      timer = setTimeout(function () { end(false); }, 12000);
      v.onloadeddata = function () { end(true); };
      v.onerror = function () { if (!h) end(false); };
      var native = !!(v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl'));
      if (/\.m3u8(\?|$)/.test(u) && window.Hls && window.Hls.isSupported()) {
        h = new window.Hls(HLS_CFG);
        h.on(window.Hls.Events.ERROR, function (ev, data) { if (data && data.fatal) end(false); });
        h.loadSource(u);
        h.attachMedia(v);
      } else {
        v.src = u;
      }
      v.muted = true;
      try { var pr = v.play(); if (pr && pr['catch']) pr['catch'](function () { }); } catch (e) { }
    }
    start();
    return function cancel() { finished = true; cleanup(); };
  }

  function startScan() {
    if (S.scan || S.kind !== 'live' || !S.filtered.length) return;
    var list = S.filtered.slice();
    stopPreview();
    S.scan = { list: list, i: 0, bad: [], cancel: null, stop: false };
    $('scan').className = '';
    setFocus($('scanStop'));
    nextScan();
  }

  function scanText() {
    var sc = S.scan;
    $('scanTitle').textContent = 'Testando canais... ' + Math.min(sc.i + 1, sc.list.length) + ' de ' + sc.list.length;
    $('scanName').textContent = sc.i < sc.list.length ? sc.list[sc.i].name : '';
    $('scanBad').textContent = sc.bad.length + ' com erro até agora';
    $('scanFill').style.width = Math.round(sc.i / sc.list.length * 100) + '%';
  }

  function nextScan() {
    var sc = S.scan;
    if (!sc) return;
    if (sc.stop || sc.i >= sc.list.length) { finishScan(); return; }
    scanText();
    var it = sc.list[sc.i];
    sc.cancel = probe(liveUrls(it.id), function (ok) {
      if (!S.scan || sc.stop) { finishScan(); return; }
      if (!ok) sc.bad.push(it);
      sc.i++;
      nextScan();
    });
  }

  function finishScan() {
    var sc = S.scan;
    if (!sc) return;
    if (sc.cancel) sc.cancel();
    S.scan = null;
    sc.bad.forEach(function (it) { S.hidden[it.id] = it.name; });
    saveHidden();
    $('scan').className = 'hidden';
    var tested = sc.i;
    filter();
    move('down');
    toast(tested + ' canais testados · ' + (sc.bad.length ? sc.bad.length + ' com erro foram ocultados' : 'nenhum com erro'), 6000);
  }

  function toggleHidden() {
    S.showHidden = !S.showHidden;
    filter();
  }

  function unhide(it) {
    delete S.hidden[it.id];
    saveHidden();
    toast('"' + it.name + '" voltou para a lista', 3000);
    filter();
    if (!S.filtered.length) { S.showHidden = false; filter(); }
  }

  function hideCurrent(message) {
    var p = S.play;
    if (!p || !p.live) return;
    var it = p.list[p.index];
    S.hidden[it.id] = it.name;
    saveHidden();
    S.dirty = true;
    p.list.splice(p.index, 1);
    toast(typeof message === 'string' ? message : '"' + it.name + '" foi ocultado', 5000);
    // Ocultado automático volta para a lista, para não ocultar vários seguidos se a internet cair.
    if (!p.list.length || typeof message === 'string') { leavePlayer(); return; }
    p.index = p.index % p.list.length;
    loadPlay();
  }

  function renderMore() {
    var end = Math.min(S.rendered + (S.kind === 'live' ? 60 : 36), S.filtered.length);
    if (end <= S.rendered) return;
    var frag = document.createDocumentFragment();
    for (var i = S.rendered; i < end; i++) {
      var it = S.filtered[i];
      var d = document.createElement('div');
      d.className = 'f card' + (S.kind === 'live' ? ' row' : ' poster');
      d.setAttribute('data-i', i);
      var img = document.createElement('div');
      img.className = 'img';
      if (it.icon) img.style.backgroundImage = 'url("' + it.icon.replace(/"/g, '%22') + '")';
      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = it.name;
      if (S.kind === 'live') {
        var num = document.createElement('span');
        num.className = 'num';
        num.textContent = pad(i + 1);
        d.appendChild(num);
        if (!it.icon) { img.className = 'img ini'; img.textContent = initials(it.name); img.style.backgroundColor = colorFor(it.name); }
        var txt = document.createElement('div');
        txt.className = 'txt';
        var sm = document.createElement('div');
        sm.className = 'prog';
        sm.textContent = S.epg[it.id] && S.epg[it.id].now ? S.epg[it.id].now.title : '';
        txt.appendChild(nm);
        txt.appendChild(sm);
        d.appendChild(img);
        d.appendChild(txt);
      } else {
        d.appendChild(img);
        d.appendChild(nm);
        if (it.cw) {
          var pb = document.createElement('div'); pb.className = 'cwbar';
          var pf = document.createElement('i'); pf.style.width = (it.pct || 2) + '%';
          pb.appendChild(pf); d.appendChild(pb);
        }
      }
      if (S.kind !== 'live') { var cn2 = S.cats[S.catIndex] ? S.cats[S.catIndex].name : ''; var tg2 = shTags({ name: it.name, catName: it.catName || cn2 }); var au2 = tg2.indexOf('Dublado') >= 0 ? 'DUB' : (tg2.indexOf('Legendado') >= 0 ? 'LEG' : ''); if (au2) { var bd2 = document.createElement('span'); bd2.className = 'aud ' + au2.toLowerCase(); bd2.textContent = au2; d.appendChild(bd2); } }
      if (isFav(S.kind, it.id)) markCard(d, true);
      frag.appendChild(d);
    }
    $('grid').appendChild(frag);
    S.rendered = end;
  }

  // ---------- Continuar assistindo (filmes e séries) ----------
  var CW_ID = '__cw';
  // ---------- Filmes da Família (lista própria no GitHub, aparece em Filmes) ----------
  var FAM_ID = '__fam';
  var FAM_URL = 'https://raw.githubusercontent.com/mitreimoveisvictor-pixel/mitre-familia/main/familia.m3u';
  function parseM3U(t) {
    var out = [], lines = String(t || '').split(/\r?\n/), name = '', icon = '';
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      if (l.indexOf('#EXTINF') === 0) {
        var c = l.lastIndexOf(','); name = c >= 0 ? l.slice(c + 1).trim() : 'Sem nome';
        var m = l.match(/tvg-logo="([^"]*)"/); icon = m ? m[1] : '';
      } else if (l.charAt(0) !== '#') {
        out.push({ id: 'fam' + out.length, name: name || ('Vídeo ' + (out.length + 1)), icon: icon, url: l, ext: 'mp4' });
        name = ''; icon = '';
      }
    }
    return out;
  }
  function loadFamily(done) {
    var x = new XMLHttpRequest();
    x.open('GET', FAM_URL + '?t=' + Date.now(), true);
    x.timeout = 30000;
    x.onload = function () { done(x.status === 200 ? parseM3U(x.responseText) : null, 'código ' + x.status); };
    x.onerror = function () { done(null, 'sem conexão'); };
    x.ontimeout = function () { done(null, 'demorou para responder'); };
    x.send();
    return x;
  }
  function loadCW() { try { var a = JSON.parse(localStorage.getItem('mp_cw') || '[]'); return a instanceof Array ? a : []; } catch (e) { return []; } }
  function saveCW(a) { try { localStorage.setItem('mp_cw', JSON.stringify(a.slice(0, 30))); } catch (e) { } }
  function cwFind(key) { var a = loadCW(); for (var i = 0; i < a.length; i++) if (a[i].key === key) return a[i]; return null; }
  // guarda onde parou (em segundos); some da lista quando termina
  function cwSave(vod, pos, dur) {
    if (!vod || !(pos >= 0)) return;
    var a = loadCW().filter(function (x) { return x.key !== vod.key; });
    var done = dur > 0 && pos / dur > 0.95;
    if (!done && pos >= 20) {
      var e = {}; for (var k in vod) if (vod.hasOwnProperty(k)) e[k] = vod[k];
      e.pos = Math.floor(pos); e.dur = Math.floor(dur || 0); e.at = Date.now();
      a.unshift(e);
    }
    saveCW(a);
    if (S.screen === 'home' && S.cats[S.catIndex] && S.cats[S.catIndex].id === CW_ID) loadItems(CW_ID);
  }
  function vodMovie(it) { var v = { key: 'm' + it.id, kind: 'movie', id: it.id, name: it.name, icon: it.icon || '', ext: it.ext || '' }; if (it.url) v.url = it.url; return v; }
  function vodEpisode(ep) {
    return { key: 's' + ep.id, kind: 'series', id: ep.id, name: S.seriesName + ' · T' + ep.season + ' ' + ep.title, icon: S.seriesIcon || '', ext: ep.ext || 'mp4', seriesId: S.seriesId };
  }
  // histórico para recomendações (fica só neste aparelho)
  function seenLoad() { try { var a = JSON.parse(localStorage.getItem('mp_seen') || '[]'); return a instanceof Array ? a : []; } catch (e) { return []; } }
  function seenAdd(kind, id, name) {
    if (!id) return;
    var a = seenLoad().filter(function (x) { return !(x.k === kind && x.id === String(id)); });
    a.unshift({ k: kind, id: String(id), n: name || '', t: Date.now() });
    try { localStorage.setItem('mp_seen', JSON.stringify(a.slice(0, 80))); } catch (e) { }
  }
  function playVod(vod) {
    if (vod) seenAdd(vod.kind, vod.kind === 'series' ? (vod.seriesId || vod.id) : vod.id, vod.name);
    var saved = cwFind(vod.key);
    var start = saved && saved.pos ? saved.pos : 0;
    var urls = vod.kind === 'movie' ? movieUrls(vod) : episodeUrls(vod);
    if (start) toast('Continuando de onde parou (' + fmtMin(start) + ')', 3000);
    startPlay({ live: false, title: vod.name, urls: urls, vod: vod, start: start });
  }
  function fmtMin(sec) { var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s2 = Math.floor(sec % 60); return (h ? h + ':' + pad(m) : m) + ':' + pad(s2); }

  function openItem(i) {
    var it = S.filtered[i];
    if (!it) return;
    S.homeFocus = cur;
    if (S.kind === 'live' && S.showHidden) { unhide(it); return; }
    if (S.kind === 'live') {
      startPlay({ live: true, list: S.filtered.slice(), index: i });
    } else if (it.cw) {
      playVod(it.cw);
    } else if (isPhone()) {
      var cn = S.cats[S.catIndex] && S.cats[S.catIndex].id && S.cats[S.catIndex].id.charAt(0) !== '_' ? S.cats[S.catIndex].name : '';
      if (!it.catName && cn) it.catName = cn;
      shDetail(it, S.kind);
    } else if (S.kind === 'movie') {
      playVod(vodMovie(it));
    } else {
      openSeries(it);
    }
  }

  // ---------- Prévia ao vivo (lista de canais) ----------
  var pv = { timer: null, epgTimer: null, id: null, hls: null, urls: null, u: 0 };
  var PALETTE = ['#2E7DFF', '#22B573', '#E53935', '#8E44AD', '#00897B', '#F39C12', '#D81B60', '#3949AB', '#6D4C41', '#0097A7'];
  function initials(n) {
    var w = String(n).replace(/[^A-Za-z0-9\u00C0-\u017F ]/g, ' ').split(' ').filter(function (x) { return x && !/^(HD|FHD|SD|4K|UHD|TV)$/i.test(x); });
    return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase();
  }
  function colorFor(n) { var h = 0; for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) | 0; return PALETTE[Math.abs(h) % PALETTE.length]; }
  function hhmm(ts) { var d = new Date(ts * 1000); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function b64(t) { try { return decodeURIComponent(escape(atob(t))); } catch (e) { try { return atob(t); } catch (e2) { return t || ''; } } }

  function previewFor(it, i, noPlay) {
    if (!it) return;
    clearTimeout(pv.timer); clearTimeout(pv.epgTimer);
    $('preview').className = '';
    $('pvName').textContent = it.name;
    var lg = $('pvLogo');
    lg.style.backgroundImage = it.icon ? 'url("' + it.icon.replace(/"/g, '%22') + '")' : '';
    lg.style.backgroundColor = it.icon ? '' : colorFor(it.name);
    lg.textContent = it.icon ? '' : initials(it.name);
    showEpg(it);
    pv.epgTimer = setTimeout(function () { loadEpg(it); }, 350);
    if (pv.id === it.id) return;
    stopPreview(true);
    if (noPlay && TOUCH) return;                 // celular: só toca quando o usuário escolhe
    pv.timer = setTimeout(function () { startPreview(it); }, 900);
  }
  function startPreview(it) {
    if (S.screen !== 'home' || S.scan) return;
    pv.id = it.id; pv.urls = liveUrls(it.id); pv.u = 0;
    $('pvScreen').className = 'loading';
    playPreviewUrl();
  }
  function playPreviewUrl() {
    var v = $('pvVideo'), u = pv.urls[pv.u], id = pv.id;
    if (pv.hls) { try { pv.hls.destroy(); } catch (e) { } pv.hls = null; }
    v.muted = TOUCH;
    v.onplaying = function () { if (pv.id === id) $('pvScreen').className = 'on'; };
    v.onerror = function () { if (pv.id === id && !pv.hls) nextPreviewUrl(); };
    if (/\.m3u8(\?|$)/.test(u) && window.Hls && window.Hls.isSupported()) {
      pv.hls = new window.Hls({ maxBufferLength: 10, liveSyncDurationCount: 3, enableWorker: true });
      pv.hls.on(window.Hls.Events.ERROR, function (ev, data) { if (data && data.fatal && pv.id === id) nextPreviewUrl(); });
      pv.hls.loadSource(u);
      pv.hls.attachMedia(v);
    } else {
      v.src = u;
    }
    try {
      var pr = v.play();
      if (pr && pr['catch']) pr['catch'](function () { if (pv.id === id && !v.muted) { v.muted = true; try { var p2 = v.play(); if (p2 && p2['catch']) p2['catch'](function () { }); } catch (e2) { } } });
    } catch (e) { }
  }
  function nextPreviewUrl() {
    pv.u++;
    if (pv.urls && pv.u < pv.urls.length) playPreviewUrl();
    else $('pvScreen').className = 'fail';
  }
  function stopPreview(keepInfo) {
    clearTimeout(pv.timer);
    if (!keepInfo) clearTimeout(pv.epgTimer);
    pv.id = null;
    if (pv.hls) { try { pv.hls.destroy(); } catch (e) { } pv.hls = null; }
    var v = $('pvVideo');
    if (!v) return;
    v.onplaying = null; v.onerror = null;
    try { v.pause(); } catch (e) { }
    if (v.getAttribute('src')) { v.removeAttribute('src'); try { v.load(); } catch (e2) { } }
    $('pvScreen').className = '';
  }

  // Programação (EPG) do servidor, quando ele fornece
  function showEpg(it) {
    var e = S.epg[it.id];
    if (e && e.now) {
      $('pvNow').textContent = 'Agora: ' + e.now.title + '  ·  ' + hhmm(e.now.start) + ' – ' + hhmm(e.now.end);
      var pct = Math.max(0, Math.min(100, (Date.now() / 1000 - e.now.start) / (e.now.end - e.now.start) * 100));
      $('pvFill').style.width = pct + '%';
      $('pvBar').style.display = '';
      $('pvNext').textContent = e.next ? 'Depois: ' + e.next.title + '  ·  ' + hhmm(e.next.start) : '';
    } else {
      $('pvNow').textContent = e ? 'Programação não informada pelo servidor' : '';
      $('pvBar').style.display = 'none';
      $('pvNext').textContent = '';
    }
  }
  function loadEpg(it) {
    if (S.epg[it.id] && Date.now() - S.epg[it.id].at < 600000) return;
    getJSON(base() + '&action=get_short_epg&limit=3&stream_id=' + enc(it.id), function (o) {
      var arr = (o && o.epg_listings) || [], now = Date.now() / 1000, res = { at: Date.now(), now: null, next: null };
      for (var i = 0; i < arr.length; i++) {
        var st = +arr[i].start_timestamp, en = +arr[i].stop_timestamp;
        if (!st || !en) continue;
        var item = { title: b64(arr[i].title), start: st, end: en };
        if (st <= now && en > now) res.now = item;
        else if (st > now && !res.next) res.next = item;
      }
      S.epg[it.id] = res;
      if ($('pvName').textContent === it.name) showEpg(it);
      var cards = $('grid').children;
      for (var j = 0; j < cards.length; j++) {
        var x = S.filtered[+cards[j].getAttribute('data-i')];
        if (x && x.id === it.id) { var pg = cards[j].querySelector('.prog'); if (pg && res.now) pg.textContent = res.now.title; }
      }
    }, function () { S.epg[it.id] = { at: Date.now(), now: null, next: null }; });
  }

  // ---------- Séries ----------
  function openSeries(it) {
    show('series');
    S.seriesName = it.name;
    S.seriesIcon = it.icon || '';
    S.seriesId = it.id;
    $('sTitle').textContent = it.name;
    $('seasons').innerHTML = '';
    $('eps').innerHTML = '';
    $('sMsg').textContent = 'Carregando...';
    abortReq();
    S.req = getCached(base() + '&action=get_series_info&series_id=' + enc(it.id), function (o) {
      var eps = [];
      function add(arr, seasonKey) {
        if (!arr || !arr.length) return;
        for (var i = 0; i < arr.length; i++) {
          var e = arr[i];
          var id = str(e, 'id');
          if (!id) continue;
          var num = str(e, 'episode_num') || String(i + 1);
          eps.push({
            id: id,
            season: str(e, 'season') || seasonKey || '1',
            title: 'E' + num + ' · ' + (str(e, 'title') || 'Episódio ' + num),
            ext: str(e, 'container_extension') || 'mp4'
          });
        }
      }
      var src = o && o.episodes;
      if (src && typeof src.length === 'number') {
        for (var a = 0; a < src.length; a++) add(src[a], null);
      } else if (src) {
        for (var k in src) if (src.hasOwnProperty(k)) add(src[k], k);
      }
      var map = {}, keys = [];
      eps.forEach(function (e) {
        if (!map[e.season]) { map[e.season] = []; keys.push(e.season); }
        map[e.season].push(e);
      });
      keys.sort(function (x, y) { return (parseInt(x, 10) || 999) - (parseInt(y, 10) || 999); });
      S.seasons = keys.map(function (k) { return { name: k, eps: map[k] }; });
      if (!S.seasons.length) { $('sMsg').textContent = 'Nenhum episódio encontrado'; return; }
      $('sMsg').textContent = '';
      var box = $('seasons');
      S.seasons.forEach(function (s, i) {
        var d = document.createElement('div');
        d.className = 'f season';
        d.setAttribute('data-i', i);
        d.textContent = 'Temporada ' + s.name;
        box.appendChild(d);
      });
      selectSeason(0);
      setFocus(box.firstChild);
    }, function (err) { $('sMsg').textContent = 'Erro ao carregar: ' + err; });
  }

  function selectSeason(i) {
    var all = $('seasons').children;
    for (var j = 0; j < all.length; j++) {
      all[j].className = all[j].className.replace(/\s?sel\b/g, '') + (j === i ? ' sel' : '');
    }
    var box = $('eps');
    box.innerHTML = '';
    box.scrollTop = 0;
    S.seasons[i].eps.forEach(function (e, n) {
      var d = document.createElement('div');
      d.className = 'f ep';
      d.setAttribute('data-s', i);
      d.setAttribute('data-n', n);
      d.textContent = e.title;
      box.appendChild(d);
    });
  }

  // ---------- Player ----------
  function startPlay(p) {
    stopPreview();
    if (p.live && p.list[p.index]) {
      var lc = p.list[p.index];
      try { localStorage.setItem('mp_lastch', JSON.stringify({ id: lc.id, name: lc.name, icon: lc.icon || '', at: Date.now() })); } catch (e) { }
    }
    if (NATIVE) {
      if (S.screen === 'series') S.seriesFocus = cur;
      var payload;
      if (p.live && S.creds.m3u) {
        var mc = p.list[p.index];
        payload = { live: false, title: mc.name, urls: liveUrls(mc.id), start: 0 };
        S.nativeVod = null;
      } else if (p.live) {
        // envia uma "janela" de até 1500 canais em volta do escolhido (limite de tamanho do Android)
        var from = Math.max(0, p.index - 750), to = Math.min(p.list.length, from + 1500);
        payload = { live: true, index: p.index - from, server: streamServer(), user: S.creds.user, pass: S.creds.pass,
          list: p.list.slice(from, to).map(function (it) { return { id: it.id, name: it.name }; }) };
      } else {
        payload = { live: false, title: p.title, urls: p.urls, start: Math.floor((p.start || 0) * 1000) };
        S.nativeVod = p.vod || null;
      }
      try { NATIVE.play(JSON.stringify(payload)); } catch (e) { toast('Não foi possível abrir o player'); }
      return;
    }
    S.prevScreen = S.screen;
    if (S.screen === 'series') S.seriesFocus = cur;
    show('player');
    if (cur) cur.className = cur.className.replace(/\s?focus\b/g, '');
    cur = null;
    S.play = p;
    if (TOUCH) $('video').controls = !p.live;
    keepAwake(true);
    $('touchBar').className = p.live ? 'live' : '';
    loadPlay();
  }

  function loadPlay() {
    var p = S.play;
    if (p.live) {
      var it = p.list[p.index];
      p.title = it.name;
      p.urls = liveUrls(it.id);
      p.info = 'Canal ' + (p.index + 1) + ' de ' + p.list.length;
      p.hint = '▲▼ trocar canal  ·  Verde/amarelo: favoritar  ·  Vermelho: ocultar  ·  Voltar para sair';
    } else {
      p.info = '';
      p.hint = 'OK pausar  ·  ◀ ▶ voltar/avançar 10s  ·  Voltar para sair';
    }
    p.attempt = 0;
    p.errReconnects = 0;
    p.started = false;
    p.netRetries = 0;
    p.mediaRetries = 0;
    clearTimeout(stallTimer);
    playUrl();
    osd();
  }

  function destroyHls() {
    if (hls) { try { hls.destroy(); } catch (e) { } hls = null; }
  }

  function playUrl() {
    var p = S.play;
    if (!p) return;
    var u = p.urls[p.attempt];
    var v = $('video');
    destroyHls();
    $('spinner').className = '';
    var isHls = /\.m3u8(\?|$)/.test(u);
    if (isHls && window.Hls && window.Hls.isSupported()) {
      p.netRetries = p.netRetries || 0;
      p.mediaRetries = p.mediaRetries || 0;
      hls = new window.Hls(HLS_CFG);
      hls.on(window.Hls.Events.ERROR, function (ev, data) {
        if (!data || !data.fatal || S.play !== p) return;
        var E = window.Hls.ErrorTypes;
        if (data.type === E.NETWORK_ERROR && p.netRetries < 6) {
          p.netRetries++;
          setTimeout(function () { if (hls && S.play === p) hls.startLoad(); }, 1000);
          return;
        }
        if (data.type === E.MEDIA_ERROR && p.mediaRetries < 3) {
          p.mediaRetries++;
          hls.recoverMediaError();
          return;
        }
        onPlayError();
      });
      hls.on(window.Hls.Events.FRAG_BUFFERED, function () { p.netRetries = 0; });
      hls.loadSource(u);
      hls.attachMedia(v);
    } else {
      v.src = u;
    }
    try {
      var pr = v.play();
      if (pr && pr['catch']) pr['catch'](function () { });
    } catch (e) { }
  }

  function onPlayError() {
    var p = S.play;
    if (!p) return;
    if (p.attempt + 1 < p.urls.length) {
      p.attempt++;
      playUrl();
    } else {
      $('spinner').className = 'hidden';
      if (p.live && !p.started) {
        // Nunca abriu: oculta sozinho. Se já estava passando e travou, não oculta (pode ser a internet).
        hideCurrent('"' + p.list[p.index].name + '" não abriu e foi ocultado. Para trazer de volta, use "Ocultos".');
      } else if (p.started && (p.errReconnects || 0) < 5) {
        // Já estava passando: tenta voltar sozinho algumas vezes antes de avisar.
        p.errReconnects = (p.errReconnects || 0) + 1;
        p.attempt = 0;
        setTimeout(function () { if (S.play === p) reconnect('Reconectando (' + p.errReconnects + '/5)...'); }, 2000);
      } else {
        toast(p.live ? 'O canal parou. Pode ser a internet ou o servidor: tente abrir de novo' : 'Não foi possível reproduzir este conteúdo', 6000);
      }
    }
  }

  function saveWebPos() {
    var p = S.play, v = $('video');
    if (p && !p.live && p.vod && p.started !== false && v.currentTime > 0) cwSave(p.vod, v.currentTime, v.duration || 0);
  }
  setInterval(function () { if (S.play && !S.play.live && !$('video').paused) saveWebPos(); }, 15000);
  function stopPlay() {
    saveWebPos();
    clearTimeout(stallTimer);
    keepAwake(false);
    S.play = null;
    destroyHls();
    var v = $('video');
    try { v.pause(); } catch (e) { }
    v.removeAttribute('src');
    try { v.load(); } catch (e2) { }
    $('spinner').className = 'hidden';
  }

  function fmt(t) {
    if (!isFinite(t) || t < 0) return '--:--';
    t = Math.floor(t);
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return (h ? h + ':' + pad(m) : m) + ':' + pad(s);
  }

  function osd() {
    var p = S.play;
    if (!p) return;
    var v = $('video');
    $('osdTitle').textContent = p.title || '';
    $('osdInfo').textContent = p.live ? p.info :
      (fmt(v.currentTime) + ' / ' + fmt(v.duration) + (v.paused ? '  ·  Pausado' : ''));
    $('osdHint').textContent = p.hint;
    $('osd').className = '';
    $('player').className = 'screen';
    clearTimeout(osdTimer);
    osdTimer = setTimeout(function () {
      if (!$('video').paused && S.play) { $('osd').className = 'off'; $('player').className = 'screen idle'; }
    }, 4000);
  }

  function togglePause() {
    var v = $('video');
    if (v.paused) { try { var pr = v.play(); if (pr && pr['catch']) pr['catch'](function () { }); } catch (e) { } }
    else v.pause();
    osd();
  }

  function seek(sec) {
    var v = $('video');
    if (!isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration - 1, v.currentTime + sec));
    osd();
  }

  function zap(step) {
    var p = S.play;
    var n = p.list.length;
    p.index = (p.index + step + n) % n;
    loadPlay();
  }

  function leavePlayer() {
    stopPlay();
    $('touchBar').className = 'hidden';
    show(S.prevScreen);
    if (S.dirty) { S.dirty = false; filter(); }
    var f = S.prevScreen === 'series' ? S.seriesFocus : S.homeFocus;
    if (f && f.offsetParent !== null) setFocus(f); else move('down');
  }

  function playerKey(k) {
    var p = S.play;
    if (has(UA_KEYS.BACK, k) || has(UA_KEYS.STOP, k)) { leavePlayer(); return; }
    if (!p) return;
    if (p.live) {
      if (k === 403) { hideCurrent(); return; }
      if (has(UA_KEYS.FAV, k)) { toggleFav('live', p.list[p.index]); osd(); return; }
      if (k === UA_KEYS.UP || has(UA_KEYS.CHUP, k)) { zap(1); return; }
      if (k === UA_KEYS.DOWN || has(UA_KEYS.CHDOWN, k)) { zap(-1); return; }
      osd();
      return;
    }
    if (k === UA_KEYS.ENTER || has(UA_KEYS.PLAYPAUSE, k)) { togglePause(); return; }
    if (has(UA_KEYS.PLAY, k)) { if ($('video').paused) togglePause(); return; }
    if (has(UA_KEYS.PAUSE, k)) { if (!$('video').paused) togglePause(); return; }
    if (k === UA_KEYS.RIGHT || has(UA_KEYS.FF, k)) { seek(10); return; }
    if (k === UA_KEYS.LEFT || has(UA_KEYS.RW, k)) { seek(-10); return; }
    osd();
  }

  // ---------- Voltar ----------
  function back() {
    var now = Date.now();
    if (!$('pinBox').className) { pinClose(); return; }
    if (SHD) { shDetClose(); return; }
    if (S.screen === 'shelf') {
      if (!$('shMenu').className) { shMenu(false); return; }
      if (SH.kind !== 'live') { openShelf('live', true); return; }
    }
    if (S.screen === 'series' && S.seriesFrom === 'shelf') { abortReq(); S.seriesFrom = ''; openShelf(S.kind, true); if (S.homeFocus && S.homeFocus.offsetParent !== null) setFocus(S.homeFocus); return; }
    if (S.screen === 'series') {
      abortReq();
      show('home');
      if (S.homeFocus && S.homeFocus.offsetParent !== null) setFocus(S.homeFocus); else move('down');
      return;
    }
    if (S.screen === 'home') { goBack(); return; }
    if (now - S.backTime < 2000) { exitApp(); return; }
    S.backTime = now;
    toast('Aperte Voltar de novo para fechar o app (sua conta continua conectada)', 2000);
  }

  // ---------- Cliques (controle, mouse da LG ou toque) ----------
  function closest(el, cls) {
    var re = new RegExp('\\b' + cls + '\\b');
    while (el && el !== document.body) {
      if (el.className && re.test(el.className)) return el;
      el = el.parentNode;
    }
    return null;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var el;
    if (atvClick(t)) return;
    if (pinClick(t)) return;
    if (shClick(t)) return;
    if (pasteClick(t)) return;
    if (t.id === 'lBtn') { doLogin(); return; }
    if (t.id === 'lEye') {
      var pw = $('lPass');
      var showing = pw.type === 'text';
      pw.type = showing ? 'password' : 'text';
      t.textContent = showing ? 'Mostrar' : 'Ocultar';
      return;
    }
    if (t.id === 'closeBtn') { leavePlayer(); return; }
    if (t.id === 'hideBtn') { hideCurrent(); return; }
    if (t.id === 'favBtn') { if (S.play && S.play.live) toggleFav('live', S.play.list[S.play.index]); return; }
    if (t.id === 'btnScan') { startScan(); return; }
    if (t.id === 'btnHidden') { toggleHidden(); return; }
    if (t.id === 'scanStop') { if (S.scan) S.scan.stop = true; finishScan(); return; }
    if (t.id === 'zapUp') { if (S.play && S.play.live) zap(1); return; }
    if (t.id === 'zapDown') { if (S.play && S.play.live) zap(-1); return; }
    if (t.id === 'homeBack') { openHome(); return; }
    if (t.id === 'closeApp' || t.id === 'startClose') { exitApp(); return; }
    if (t.id === 'startFav') { if (isPhone()) openShelf('live'); else openKind('live', FAV_ID); return; }
    if (t.id === 'contBtn' || closest(t, 'cont')) {
      S.homeFocus = $('contBtn');
      if (S.lastVod) playVod(S.lastVod);
      else if (S.lastCh) { S.kind = 'live'; startPlay({ live: true, list: [S.lastCh], index: 0 }); }
      return;
    }
    if ((el = closest(t, 'big'))) { var gk = el.getAttribute('data-go'); if (isPhone()) openShelf(gk); else openKind(gk); return; }
    if (t.id === 'sBack') { back(); return; }
    if (t.id === 'startEdit') { editAccount(); return; }
    if (t.id === 'lCancel') { cancelEdit(); return; }
    if (t.id === 'logout') {
      var now = Date.now();
      if (now - S.logoutTime < 3000) {
        clearCreds();
        stopPreview();
        try { localStorage.removeItem('mp_last'); } catch (e) { }
        if (ATV) { lsSet('mp_atv_off', ATV.code); ATV = null; atvSave(); }
        S.creds = null;
        abortReq();
        $('lPass').value = '';
        $('lStatus').textContent = '';
        show('login');
        if (cur) cur.className = cur.className.replace(/\s?focus\b/g, '');
        cur = null;
        setFocus($('lServer'));
      } else {
        S.logoutTime = now;
        toast('Aperte OK de novo para sair da conta', 3000);
      }
      return;
    }
    if ((el = closest(t, 'tab'))) {
      var kind = el.getAttribute('data-kind');
      if (kind && kind !== S.kind) { pushHist(); loadKind(kind); }
      return;
    }
    if ((el = closest(t, 'cat'))) {
      var ci = +el.getAttribute('data-i');
      if (ci !== S.catIndex) pushHist();
      selectCat(ci);
      return;
    }
    if ((el = closest(t, 'card'))) { setFocus(el); openItem(+el.getAttribute('data-i')); return; }
    if ((el = closest(t, 'season'))) { selectSeason(+el.getAttribute('data-i')); return; }
    if ((el = closest(t, 'ep'))) {
      var ep = S.seasons[+el.getAttribute('data-s')].eps[+el.getAttribute('data-n')];
      setFocus(el);
      playVod(vodEpisode(ep));
      return;
    }
    if (S.screen === 'player') osd();
  });

  // Ponteiro do Magic Remote (LG) / mouse: segue o foco
  document.addEventListener('mouseover', function (e) {
    var el = closest(e.target, 'f');
    if (el && el !== cur) setFocus(el);
  });

  $('search').addEventListener('input', function () { filter(); });
  // App Android: garante que o teclado apareça ao tocar/entrar num campo
  ['lServer', 'lUser', 'lPass', 'search'].forEach(function (id) {
    $(id).addEventListener('focus', function () {
      if (NATIVE && NATIVE.showKeyboard) { try { NATIVE.showKeyboard(); } catch (e) { } }
    });
  });
  $('player').addEventListener('mousemove', function () { if (S.play) osd(); });
  $('player').addEventListener('touchstart', function () { if (S.play) osd(); });

  // Carrega mais itens ao rolar: na TV quem rola é a grade; no celular rola a página inteira.
  function nearEnd() {
    if (S.screen !== 'home') return;
    var g = $('grid');
    if (g.scrollHeight > g.clientHeight + 5 && g.scrollTop + g.clientHeight > g.scrollHeight - 400) { renderMore(); return; }
    var de = document.documentElement, b = document.body;
    var y = window.pageYOffset || de.scrollTop || b.scrollTop || 0;
    if (y + window.innerHeight > Math.max(de.scrollHeight, b.scrollHeight) - 900) renderMore();
  }
  window.addEventListener('scroll', nearEnd, true);
  window.addEventListener('touchend', function () { setTimeout(nearEnd, 300); });

  var v = $('video');
  v.addEventListener('error', function () { if (S.play && !hls) onPlayError(); });
  v.addEventListener('loadedmetadata', function () {
    var p = S.play;
    if (p && !p.live && p.start && !p.seeked) { p.seeked = true; try { v.currentTime = p.start; } catch (e) { } }
  });
  v.addEventListener('playing', function () {
    $('spinner').className = 'hidden';
    clearTimeout(stallTimer);
    if (S.play) S.play.started = true;
  });
  v.addEventListener('waiting', function () {
    var p = S.play;
    if (!p) return;
    $('spinner').className = '';
    clearTimeout(stallTimer);
    // Travou por mais de 8 s num canal que já estava passando: reconecta sozinho (sem ocultar).
    stallTimer = setTimeout(function () {
      if (S.play !== p || !p.started || !$('video').paused && $('video').readyState > 2) return;
      reconnect('Reconectando o canal...');
    }, 8000);
  });

  // ---------- Proteções contra travamento ----------
  function qualityRank(name) {
    var n = name.toUpperCase();
    if (/\b(4K|UHD)\b/.test(n)) return 4;
    if (/\bFHD\b|FULL ?HD|1080/.test(n)) return 3;
    if (/\bSD\b|480/.test(n)) return 1;
    return 2; // HD ou sem indicação
  }
  function baseName(name) {
    return name.toUpperCase()
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/\b(4K|UHD|FHD|FULL ?HD|HD|SD|H\.?265|HEVC|1080P?|720P?|480P?|ALT|²|³)\b/g, ' ')
      .replace(/[^A-Z0-9À-Ú]+/g, ' ').trim();
  }
  // Procura o mesmo canal em qualidade menor (ex.: "Globo FHD" -> "Globo HD" ou "Globo SD").
  function lighterVersion(it) {
    var b = baseName(it.name), r = qualityRank(it.name), best = null, bestR = 0;
    for (var i = 0; i < S.items.length; i++) {
      var o = S.items[i];
      if (o.id === it.id || S.hidden.hasOwnProperty(o.id)) continue;
      var orr = qualityRank(o.name);
      if (orr < r && orr > bestR && baseName(o.name) === b) { best = o; bestR = orr; }
    }
    return best;
  }

  function reconnect(message) {
    var p = S.play;
    if (!p) return;
    var now = Date.now();
    p.recent = (p.recent || []).filter(function (t) { return now - t < 180000; });
    p.recent.push(now);
    // Travou 3 vezes em 3 minutos: tenta a versão mais leve do canal, se existir.
    if (p.live && p.recent.length >= 3) {
      var cur = p.list[p.index], alt = lighterVersion(cur);
      if (alt) {
        p.list.splice(p.index, 1, alt);
        toast('Sinal fraco: mudando para "' + alt.name + '"', 4500);
        p.recent = [];
        loadPlay();
        return;
      }
      if (hls && hls.levels && hls.levels.length > 1) {
        hls.autoLevelCapping = Math.max(0, (hls.currentLevel > 0 ? hls.currentLevel : hls.levels.length - 1) - 1);
      }
    }
    toast(message || 'Reconectando o canal...', 2500);
    var pos = p.live ? 0 : $('video').currentTime;
    playUrl();
    if (!p.live && pos) {
      $('video').addEventListener('loadedmetadata', function once() {
        $('video').removeEventListener('loadedmetadata', once);
        try { $('video').currentTime = pos; } catch (e) { }
      });
    }
  }

  // Vigia de imagem congelada: vídeo "tocando" mas o tempo não anda.
  var lastT = -1, frozenFor = 0;
  setInterval(function () {
    var p = S.play, v = $('video');
    if (!p || !p.started || v.paused || document.hidden || !navigator.onLine) { frozenFor = 0; lastT = -1; return; }
    if (v.currentTime === lastT) frozenFor += 3; else frozenFor = 0;
    lastT = v.currentTime;
    if (frozenFor >= 12) { frozenFor = 0; reconnect('Imagem parada: reconectando...'); }
  }, 3000);

  // Internet caiu / voltou
  window.addEventListener('offline', function () {
    if (S.play) toast('Sem internet. O canal volta sozinho quando a conexão voltar.', 6000);
  });
  window.addEventListener('online', function () {
    if (S.play) setTimeout(function () { reconnect('Internet de volta: reconectando...'); }, 1500);
  });

  // Voltou para o app depois de um tempo: puxa o canal de volta para o "ao vivo".
  document.addEventListener('visibilitychange', function () {
    var p = S.play, v = $('video');
    if (document.hidden || !p || !p.live) return;
    if (hls) {
      try {
        hls.startLoad();
        if (hls.liveSyncPosition && hls.liveSyncPosition - v.currentTime > 30) v.currentTime = hls.liveSyncPosition;
      } catch (e) { }
    }
    if (v.paused) { try { var pr = v.play(); if (pr && pr['catch']) pr['catch'](function () { }); } catch (e2) { } }
  });

  // Mantém a tela ligada enquanto assiste (quando o aparelho permite).
  var wakeLock = null;
  function keepAwake(on) {
    try {
      if (on && !wakeLock && navigator.wakeLock) {
        navigator.wakeLock.request('screen').then(function (w) { wakeLock = w; w.addEventListener('release', function () { wakeLock = null; }); })['catch'](function () { });
      } else if (!on && wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (e) { }
  }

  // ---------- Teclado na tela (controle remoto) ----------
  // Abre quando o campo é ativado pelo OK do controle. Funciona em TV Box, LG, Samsung e notebook.
  var OSK = null;
  var OSK_ROWS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '⌫'],
    ['⇧', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '.', '/'],
    ['http://', ':', '-', '_', '@', '?', '=', '&', '.com'],
    ['Espaço', 'Limpar', 'Concluir ✓']
  ];
  var OSK_NEXT = { lServer: 'lUser', lUser: 'lPass', lPass: 'lBtn' };
  function oskBuild() {
    var d = document.createElement('div');
    d.id = 'osk';
    var h = '<div class="osk-top"><span id="oskLbl"></span><div id="oskVal"></div></div>';
    for (var r = 0; r < OSK_ROWS.length; r++) {
      h += '<div class="osk-row">';
      for (var c = 0; c < OSK_ROWS[r].length; c++) {
        var key = OSK_ROWS[r][c];
        var w = key.length > 2 ? ' wide' : '';
        if (key === 'Concluir ✓') w += ' ok';
        h += '<div class="osk-k' + w + '" data-r="' + r + '" data-c="' + c + '">' + key + '</div>';
      }
      h += '</div>';
    }
    h += '<div class="osk-tip">Setas: mover · OK: digitar · Voltar: fechar · números do controle também digitam</div>';
    d.innerHTML = h;
    document.body.appendChild(d);
    d.addEventListener('mousedown', function (e) { e.preventDefault(); });
    d.addEventListener('click', function (e) {
      var t = e.target;
      if (!t.getAttribute || t.getAttribute('data-r') === null) return;
      OSK.r = +t.getAttribute('data-r'); OSK.c = +t.getAttribute('data-c');
      oskPress();
    });
    return d;
  }
  function oskKeyEl(r, c) { return document.querySelector('#osk .osk-k[data-r="' + r + '"][data-c="' + c + '"]'); }
  function oskPaint() {
    var all = document.querySelectorAll('#osk .osk-k');
    for (var i = 0; i < all.length; i++) {
      var r = +all[i].getAttribute('data-r'), c = +all[i].getAttribute('data-c');
      var key = OSK_ROWS[r][c];
      if (key.length === 1 && /[a-z]/.test(key)) all[i].textContent = OSK.up ? key.toUpperCase() : key;
      all[i].className = all[i].className.replace(/\s?sel\b/g, '') + (r === OSK.r && c === OSK.c ? ' sel' : '');
      if (key === '⇧') all[i].className = all[i].className.replace(/\s?on\b/g, '') + (OSK.up ? ' on' : '');
    }
    var inp = OSK.inp, v = inp.value;
    var masked = inp.type === 'password' ? v.replace(/./g, '•') : v;
    $('oskVal').textContent = masked + '▏';
    var lb = document.querySelector('label[for="' + inp.id + '"]');
    $('oskLbl').textContent = lb ? lb.textContent : (inp.placeholder || 'Digite');
  }
  function oskOpen(inp) {
    if (!$('osk')) oskBuild();
    OSK = { inp: inp, r: 1, c: 0, up: false };
    $('osk').className = 'show';
    try { inp.blur(); } catch (e) { }
    oskPaint();
  }
  function oskClose(next) {
    if (!OSK) return;
    var inp = OSK.inp;
    OSK = null;
    $('osk').className = '';
    try { inp.dispatchEvent(new Event('input')); } catch (e) { }
    var n = next && OSK_NEXT[inp.id] ? $(OSK_NEXT[inp.id]) : inp;
    setFocus(n);
  }
  function oskType(ch) {
    var inp = OSK.inp;
    inp.value = inp.value + ch;
    try { inp.dispatchEvent(new Event('input')); } catch (e) { }
    oskPaint();
  }
  function oskPress() {
    var key = OSK_ROWS[OSK.r][OSK.c], inp = OSK.inp;
    if (key === '⌫') { inp.value = inp.value.slice(0, -1); oskPaint(); }
    else if (key === '⇧') { OSK.up = !OSK.up; oskPaint(); }
    else if (key === 'Espaço') oskType(' ');
    else if (key === 'Limpar') { inp.value = ''; oskPaint(); }
    else if (key === 'Concluir ✓') oskClose(true);
    else oskType(key.length === 1 && OSK.up ? key.toUpperCase() : key);
  }
  function oskMove(dr, dc) {
    if (dc) {
      var n = OSK_ROWS[OSK.r].length;
      OSK.c = (OSK.c + dc + n) % n;
    } else {
      var from = oskKeyEl(OSK.r, OSK.c).getBoundingClientRect();
      var x = from.left + from.width / 2;
      var nr = OSK.r + dr;
      if (nr < 0 || nr >= OSK_ROWS.length) return;
      var best = 0, bd = 1e9;
      for (var c = 0; c < OSK_ROWS[nr].length; c++) {
        var b = oskKeyEl(nr, c).getBoundingClientRect();
        var dd = Math.abs(b.left + b.width / 2 - x);
        if (dd < bd) { bd = dd; best = c; }
      }
      OSK.r = nr; OSK.c = best;
    }
    oskPaint();
  }
  function oskKey(e, k) {
    if (k === UA_KEYS.LEFT) oskMove(0, -1);
    else if (k === UA_KEYS.RIGHT) oskMove(0, 1);
    else if (k === UA_KEYS.UP) oskMove(-1, 0);
    else if (k === UA_KEYS.DOWN) oskMove(1, 0);
    else if (k === UA_KEYS.ENTER) oskPress();
    else if (has(UA_KEYS.BACK, k)) oskClose(false);
    else if (k === 8) { OSK.inp.value = OSK.inp.value.slice(0, -1); oskPaint(); }
    else if (k >= 48 && k <= 57 && !e.shiftKey) oskType(String(k - 48));
    else if (k >= 96 && k <= 105) oskType(String(k - 96));
    else if (e.key && e.key.length === 1) oskType(e.key);   // teclado físico (notebook)
    else return;
    e.preventDefault();
  }

  // ---------- Teclas ----------
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (window.MITRE_KEYMAP && window.MITRE_KEYMAP[k]) k = window.MITRE_KEYMAP[k]; // TVs Samsung antigas
    if (S.scan) {
      if (has(UA_KEYS.BACK, k) || k === UA_KEYS.ENTER) { S.scan.stop = true; finishScan(); }
      e.preventDefault();
      return;
    }
    if (OSK) { oskKey(e, k); return; }
    if (S.screen === 'player') { playerKey(k); e.preventDefault(); return; }

    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT') {
      // Digitando: OK/Concluir fecha o teclado; seta cima/baixo sai do campo.
      if (k === UA_KEYS.ENTER || has(UA_KEYS.IME_DONE, k) || has(UA_KEYS.IME_CANCEL, k) || has(UA_KEYS.BACK, k)) {
        ae.blur();
        if (ae.id === 'lPass' && (k === UA_KEYS.ENTER || has(UA_KEYS.IME_DONE, k))) setFocus($('lBtn'));
        e.preventDefault();
      } else if (k === UA_KEYS.UP || k === UA_KEYS.DOWN) {
        ae.blur();
        move(k === UA_KEYS.UP ? 'up' : 'down');
        e.preventDefault();
      }
      return;
    }

    if (k === UA_KEYS.LEFT) { move('left'); e.preventDefault(); }
    else if (k === UA_KEYS.RIGHT) { move('right'); e.preventDefault(); }
    else if (k === UA_KEYS.UP) { move('up'); e.preventDefault(); }
    else if (k === UA_KEYS.DOWN) { move('down'); e.preventDefault(); }
    else if (k === UA_KEYS.ENTER) {
      if (cur && /\bcard\b/.test(cur.className) && !(S.kind === 'live' && S.showHidden)) {
        okDown(cur);
      } else if (cur) {
        if (cur.tagName === 'INPUT') oskOpen(cur);   // controle remoto: teclado na tela
        else cur.click();
      }
      e.preventDefault();
    } else if (has(UA_KEYS.FAV, k)) {
      if (cur && /\bcard\b/.test(cur.className)) favCard(cur);
      e.preventDefault();
    } else if (has(UA_KEYS.BACK, k)) { back(); e.preventDefault(); }
  });

  // OK rápido abre; OK segurado (~0,7 s) favorita.
  var ok = null;
  function favCard(el) {
    var it = S.filtered[+el.getAttribute('data-i')];
    if (it && it.cw) { toast('Para favoritar, abra o item pela categoria dele', 2500); return; }
    if (it) toggleFav(S.kind, it);
  }
  function okDown(el) {
    if (ok) { ok.repeats++; return; }
    ok = { el: el, repeats: 0, up: false };
    var my = ok;
    setTimeout(function () {
      if (ok !== my) return;
      ok = null;
      if (my.up) return;
      if (my.repeats >= 1) favCard(my.el);   // segurou o botão
      else my.el.click();                    // aparelho sem "soltar tecla": abre normalmente
    }, 700);
  }
  document.addEventListener('keyup', function (e) {
    var k = e.keyCode;
    if (window.MITRE_KEYMAP && window.MITRE_KEYMAP[k]) k = window.MITRE_KEYMAP[k];
    if (k !== UA_KEYS.ENTER || !ok || ok.up) return;
    ok.up = true;
    var el = ok.el;
    ok = null;
    el.click();
  });

  // Toque e segure (celular) ou botão direito (mouse): favoritar
  document.addEventListener('contextmenu', function (e) {
    var el = closest(e.target, 'card');
    if (!el || S.screen !== 'home' || (S.kind === 'live' && S.showHidden)) return;
    e.preventDefault();
    setFocus(el);
    favCard(el);
  });

  // ---------- Início ----------
  // Ponte com o app Android
  window.__probeDone = function (id, ok) { var cb = probeCbs[id]; if (cb) cb(!!ok); };
  window.__nativeHidden = function (arr) {
    if (!arr || !arr.length) return;
    // posição do filme/episódio informada pelo player nativo ("ms|ms")
    arr = arr.filter(function (it) {
      if (it.id !== '__pos') return true;
      var pr = String(it.name).split('|'), pos = +pr[0] / 1000, dur = +pr[1] / 1000;
      if (S.nativeVod) cwSave(S.nativeVod, pos, dur > 0 ? dur : 0);
      return false;
    });
    if (!arr.length) return;
    arr.forEach(function (it) { S.hidden[it.id] = it.name; });
    saveHidden();
    if (S.screen === 'home') {
      var f = S.homeFocus;
      filter();
      if (f && f.offsetParent !== null) setFocus(f); else move('down');
    }
    toast(arr.length === 1 ? '"' + arr[0].name + '" foi ocultado' : arr.length + ' canais foram ocultados', 4000);
  };
  window.__back = function () {
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT') { ae.blur(); return; }
    if (S.scan) { S.scan.stop = true; finishScan(); return; }
    if (S.screen === 'player') { leavePlayer(); return; }
    back();
  };

  // ---------- Correção automática: o app tinha ficado preso no servidor de vídeo do painel ----------
  // (versões 1.9.2 a 1.9.7 salvavam esse endereço no lugar do servidor da lista e as categorias davam erro 403)
  function serverStuck() {
    var c = S.creds;
    return !!(c && !c.m3u && c.server && c.stream && origin(c.server) === origin(c.stream));
  }
  function repairServer(done, onlyOrig) {
    var c = S.creds, cand = [], seen = {}, i = 0, l = onlyOrig ? [] : srvList();
    if (c.orig) cand.push(c.orig);
    for (var k = 0; k < l.length; k++) cand.push(l[k]);
    seen[origin(c.server)] = 1;
    (function next() {
      while (i < cand.length && seen[origin(cand[i])]) i++;
      if (i >= cand.length) { done(false); return; }
      var srv = String(cand[i++]).replace(/\/+$/, '');
      seen[origin(srv)] = 1;
      var url = srv + '/player_api.php?username=' + enc(c.user) + '&password=' + enc(c.pass) + '&t=' + Date.now();
      var x = new XMLHttpRequest(), fin = false;
      var bad = function () { if (!fin) { fin = true; next(); } };
      x.open('GET', url, true);
      x.timeout = 9000;
      x.onerror = bad; x.ontimeout = bad;
      x.onload = function () {
        if (fin) return; fin = true;
        var o = null; try { o = x.status === 200 ? JSON.parse(x.responseText) : null; } catch (e) { }
        if (o && o.user_info && +o.user_info.auth === 1) {
          c.server = srv; c.orig = srv; saveCreds(c);
          CACHE = {}; SRV_TRIED = {};
          done(true);
        } else next();
      };
      x.send();
    })();
  }

  // qrcode-generator 1.4.4 (c) Kazuhiko Arase, licença MIT — desenha o QR Code do PIX
  var qrcode=function(){var t=function(t,r){var e=t,n=g[r],o=null,i=0,a=null,u=[],f={},c=function(t,r){o=function(t){for(var r=new Array(t),e=0;e<t;e+=1){r[e]=new Array(t);for(var n=0;n<t;n+=1)r[e][n]=null}return r}(i=4*e+17),l(0,0),l(i-7,0),l(0,i-7),s(),h(),d(t,r),e>=7&&v(t),null==a&&(a=p(e,n,u)),w(a,r)},l=function(t,r){for(var e=-1;e<=7;e+=1)if(!(t+e<=-1||i<=t+e))for(var n=-1;n<=7;n+=1)r+n<=-1||i<=r+n||(o[t+e][r+n]=0<=e&&e<=6&&(0==n||6==n)||0<=n&&n<=6&&(0==e||6==e)||2<=e&&e<=4&&2<=n&&n<=4)},h=function(){for(var t=8;t<i-8;t+=1)null==o[t][6]&&(o[t][6]=t%2==0);for(var r=8;r<i-8;r+=1)null==o[6][r]&&(o[6][r]=r%2==0)},s=function(){for(var t=B.getPatternPosition(e),r=0;r<t.length;r+=1)for(var n=0;n<t.length;n+=1){var i=t[r],a=t[n];if(null==o[i][a])for(var u=-2;u<=2;u+=1)for(var f=-2;f<=2;f+=1)o[i+u][a+f]=-2==u||2==u||-2==f||2==f||0==u&&0==f}},v=function(t){for(var r=B.getBCHTypeNumber(e),n=0;n<18;n+=1){var a=!t&&1==(r>>n&1);o[Math.floor(n/3)][n%3+i-8-3]=a}for(n=0;n<18;n+=1){a=!t&&1==(r>>n&1);o[n%3+i-8-3][Math.floor(n/3)]=a}},d=function(t,r){for(var e=n<<3|r,a=B.getBCHTypeInfo(e),u=0;u<15;u+=1){var f=!t&&1==(a>>u&1);u<6?o[u][8]=f:u<8?o[u+1][8]=f:o[i-15+u][8]=f}for(u=0;u<15;u+=1){f=!t&&1==(a>>u&1);u<8?o[8][i-u-1]=f:u<9?o[8][15-u-1+1]=f:o[8][15-u-1]=f}o[i-8][8]=!t},w=function(t,r){for(var e=-1,n=i-1,a=7,u=0,f=B.getMaskFunction(r),c=i-1;c>0;c-=2)for(6==c&&(c-=1);;){for(var g=0;g<2;g+=1)if(null==o[n][c-g]){var l=!1;u<t.length&&(l=1==(t[u]>>>a&1)),f(n,c-g)&&(l=!l),o[n][c-g]=l,-1==(a-=1)&&(u+=1,a=7)}if((n+=e)<0||i<=n){n-=e,e=-e;break}}},p=function(t,r,e){for(var n=A.getRSBlocks(t,r),o=b(),i=0;i<e.length;i+=1){var a=e[i];o.put(a.getMode(),4),o.put(a.getLength(),B.getLengthInBits(a.getMode(),t)),a.write(o)}var u=0;for(i=0;i<n.length;i+=1)u+=n[i].dataCount;if(o.getLengthInBits()>8*u)throw"code length overflow. ("+o.getLengthInBits()+">"+8*u+")";for(o.getLengthInBits()+4<=8*u&&o.put(0,4);o.getLengthInBits()%8!=0;)o.putBit(!1);for(;!(o.getLengthInBits()>=8*u||(o.put(236,8),o.getLengthInBits()>=8*u));)o.put(17,8);return function(t,r){for(var e=0,n=0,o=0,i=new Array(r.length),a=new Array(r.length),u=0;u<r.length;u+=1){var f=r[u].dataCount,c=r[u].totalCount-f;n=Math.max(n,f),o=Math.max(o,c),i[u]=new Array(f);for(var g=0;g<i[u].length;g+=1)i[u][g]=255&t.getBuffer()[g+e];e+=f;var l=B.getErrorCorrectPolynomial(c),h=k(i[u],l.getLength()-1).mod(l);for(a[u]=new Array(l.getLength()-1),g=0;g<a[u].length;g+=1){var s=g+h.getLength()-a[u].length;a[u][g]=s>=0?h.getAt(s):0}}var v=0;for(g=0;g<r.length;g+=1)v+=r[g].totalCount;var d=new Array(v),w=0;for(g=0;g<n;g+=1)for(u=0;u<r.length;u+=1)g<i[u].length&&(d[w]=i[u][g],w+=1);for(g=0;g<o;g+=1)for(u=0;u<r.length;u+=1)g<a[u].length&&(d[w]=a[u][g],w+=1);return d}(o,n)};f.addData=function(t,r){var e=null;switch(r=r||"Byte"){case"Numeric":e=M(t);break;case"Alphanumeric":e=x(t);break;case"Byte":e=m(t);break;case"Kanji":e=L(t);break;default:throw"mode:"+r}u.push(e),a=null},f.isDark=function(t,r){if(t<0||i<=t||r<0||i<=r)throw t+","+r;return o[t][r]},f.getModuleCount=function(){return i},f.make=function(){if(e<1){for(var t=1;t<40;t++){for(var r=A.getRSBlocks(t,n),o=b(),i=0;i<u.length;i++){var a=u[i];o.put(a.getMode(),4),o.put(a.getLength(),B.getLengthInBits(a.getMode(),t)),a.write(o)}var g=0;for(i=0;i<r.length;i++)g+=r[i].dataCount;if(o.getLengthInBits()<=8*g)break}e=t}c(!1,function(){for(var t=0,r=0,e=0;e<8;e+=1){c(!0,e);var n=B.getLostPoint(f);(0==e||t>n)&&(t=n,r=e)}return r}())},f.createTableTag=function(t,r){t=t||2;var e="";e+='<table style="',e+=" border-width: 0px; border-style: none;",e+=" border-collapse: collapse;",e+=" padding: 0px; margin: "+(r=void 0===r?4*t:r)+"px;",e+='">',e+="<tbody>";for(var n=0;n<f.getModuleCount();n+=1){e+="<tr>";for(var o=0;o<f.getModuleCount();o+=1)e+='<td style="',e+=" border-width: 0px; border-style: none;",e+=" border-collapse: collapse;",e+=" padding: 0px; margin: 0px;",e+=" width: "+t+"px;",e+=" height: "+t+"px;",e+=" background-color: ",e+=f.isDark(n,o)?"#000000":"#ffffff",e+=";",e+='"/>';e+="</tr>"}return e+="</tbody>",e+="</table>"},f.createSvgTag=function(t,r,e,n){var o={};"object"==typeof arguments[0]&&(t=(o=arguments[0]).cellSize,r=o.margin,e=o.alt,n=o.title),t=t||2,r=void 0===r?4*t:r,(e="string"==typeof e?{text:e}:e||{}).text=e.text||null,e.id=e.text?e.id||"qrcode-description":null,(n="string"==typeof n?{text:n}:n||{}).text=n.text||null,n.id=n.text?n.id||"qrcode-title":null;var i,a,u,c,g=f.getModuleCount()*t+2*r,l="";for(c="l"+t+",0 0,"+t+" -"+t+",0 0,-"+t+"z ",l+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',l+=o.scalable?"":' width="'+g+'px" height="'+g+'px"',l+=' viewBox="0 0 '+g+" "+g+'" ',l+=' preserveAspectRatio="xMinYMin meet"',l+=n.text||e.text?' role="img" aria-labelledby="'+y([n.id,e.id].join(" ").trim())+'"':"",l+=">",l+=n.text?'<title id="'+y(n.id)+'">'+y(n.text)+"</title>":"",l+=e.text?'<description id="'+y(e.id)+'">'+y(e.text)+"</description>":"",l+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',l+='<path d="',a=0;a<f.getModuleCount();a+=1)for(u=a*t+r,i=0;i<f.getModuleCount();i+=1)f.isDark(a,i)&&(l+="M"+(i*t+r)+","+u+c);return l+='" stroke="transparent" fill="black"/>',l+="</svg>"},f.createDataURL=function(t,r){t=t||2,r=void 0===r?4*t:r;var e=f.getModuleCount()*t+2*r,n=r,o=e-r;return I(e,e,function(r,e){if(n<=r&&r<o&&n<=e&&e<o){var i=Math.floor((r-n)/t),a=Math.floor((e-n)/t);return f.isDark(a,i)?0:1}return 1})},f.createImgTag=function(t,r,e){t=t||2,r=void 0===r?4*t:r;var n=f.getModuleCount()*t+2*r,o="";return o+="<img",o+=' src="',o+=f.createDataURL(t,r),o+='"',o+=' width="',o+=n,o+='"',o+=' height="',o+=n,o+='"',e&&(o+=' alt="',o+=y(e),o+='"'),o+="/>"};var y=function(t){for(var r="",e=0;e<t.length;e+=1){var n=t.charAt(e);switch(n){case"<":r+="&lt;";break;case">":r+="&gt;";break;case"&":r+="&amp;";break;case'"':r+="&quot;";break;default:r+=n}}return r};return f.createASCII=function(t,r){if((t=t||1)<2)return function(t){t=void 0===t?2:t;var r,e,n,o,i,a=1*f.getModuleCount()+2*t,u=t,c=a-t,g={"██":"█","█ ":"▀"," █":"▄","  ":" "},l={"██":"▀","█ ":"▀"," █":" ","  ":" "},h="";for(r=0;r<a;r+=2){for(n=Math.floor((r-u)/1),o=Math.floor((r+1-u)/1),e=0;e<a;e+=1)i="█",u<=e&&e<c&&u<=r&&r<c&&f.isDark(n,Math.floor((e-u)/1))&&(i=" "),u<=e&&e<c&&u<=r+1&&r+1<c&&f.isDark(o,Math.floor((e-u)/1))?i+=" ":i+="█",h+=t<1&&r+1>=c?l[i]:g[i];h+="\n"}return a%2&&t>0?h.substring(0,h.length-a-1)+Array(a+1).join("▀"):h.substring(0,h.length-1)}(r);t-=1,r=void 0===r?2*t:r;var e,n,o,i,a=f.getModuleCount()*t+2*r,u=r,c=a-r,g=Array(t+1).join("██"),l=Array(t+1).join("  "),h="",s="";for(e=0;e<a;e+=1){for(o=Math.floor((e-u)/t),s="",n=0;n<a;n+=1)i=1,u<=n&&n<c&&u<=e&&e<c&&f.isDark(o,Math.floor((n-u)/t))&&(i=0),s+=i?g:l;for(o=0;o<t;o+=1)h+=s+"\n"}return h.substring(0,h.length-1)},f.renderTo2dContext=function(t,r){r=r||2;for(var e=f.getModuleCount(),n=0;n<e;n++)for(var o=0;o<e;o++)t.fillStyle=f.isDark(n,o)?"black":"white",t.fillRect(n*r,o*r,r,r)},f};t.stringToBytes=(t.stringToBytesFuncs={default:function(t){for(var r=[],e=0;e<t.length;e+=1){var n=t.charCodeAt(e);r.push(255&n)}return r}}).default,t.createStringToBytes=function(t,r){var e=function(){for(var e=S(t),n=function(){var t=e.read();if(-1==t)throw"eof";return t},o=0,i={};;){var a=e.read();if(-1==a)break;var u=n(),f=n()<<8|n();i[String.fromCharCode(a<<8|u)]=f,o+=1}if(o!=r)throw o+" != "+r;return i}(),n="?".charCodeAt(0);return function(t){for(var r=[],o=0;o<t.length;o+=1){var i=t.charCodeAt(o);if(i<128)r.push(i);else{var a=e[t.charAt(o)];"number"==typeof a?(255&a)==a?r.push(a):(r.push(a>>>8),r.push(255&a)):r.push(n)}}return r}};var r,e,n,o,i,a=1,u=2,f=4,c=8,g={L:1,M:0,Q:3,H:2},l=0,h=1,s=2,v=3,d=4,w=5,p=6,y=7,B=(r=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],e=1335,n=7973,i=function(t){for(var r=0;0!=t;)r+=1,t>>>=1;return r},(o={}).getBCHTypeInfo=function(t){for(var r=t<<10;i(r)-i(e)>=0;)r^=e<<i(r)-i(e);return 21522^(t<<10|r)},o.getBCHTypeNumber=function(t){for(var r=t<<12;i(r)-i(n)>=0;)r^=n<<i(r)-i(n);return t<<12|r},o.getPatternPosition=function(t){return r[t-1]},o.getMaskFunction=function(t){switch(t){case l:return function(t,r){return(t+r)%2==0};case h:return function(t,r){return t%2==0};case s:return function(t,r){return r%3==0};case v:return function(t,r){return(t+r)%3==0};case d:return function(t,r){return(Math.floor(t/2)+Math.floor(r/3))%2==0};case w:return function(t,r){return t*r%2+t*r%3==0};case p:return function(t,r){return(t*r%2+t*r%3)%2==0};case y:return function(t,r){return(t*r%3+(t+r)%2)%2==0};default:throw"bad maskPattern:"+t}},o.getErrorCorrectPolynomial=function(t){for(var r=k([1],0),e=0;e<t;e+=1)r=r.multiply(k([1,C.gexp(e)],0));return r},o.getLengthInBits=function(t,r){if(1<=r&&r<10)switch(t){case a:return 10;case u:return 9;case f:case c:return 8;default:throw"mode:"+t}else if(r<27)switch(t){case a:return 12;case u:return 11;case f:return 16;case c:return 10;default:throw"mode:"+t}else{if(!(r<41))throw"type:"+r;switch(t){case a:return 14;case u:return 13;case f:return 16;case c:return 12;default:throw"mode:"+t}}},o.getLostPoint=function(t){for(var r=t.getModuleCount(),e=0,n=0;n<r;n+=1)for(var o=0;o<r;o+=1){for(var i=0,a=t.isDark(n,o),u=-1;u<=1;u+=1)if(!(n+u<0||r<=n+u))for(var f=-1;f<=1;f+=1)o+f<0||r<=o+f||0==u&&0==f||a==t.isDark(n+u,o+f)&&(i+=1);i>5&&(e+=3+i-5)}for(n=0;n<r-1;n+=1)for(o=0;o<r-1;o+=1){var c=0;t.isDark(n,o)&&(c+=1),t.isDark(n+1,o)&&(c+=1),t.isDark(n,o+1)&&(c+=1),t.isDark(n+1,o+1)&&(c+=1),0!=c&&4!=c||(e+=3)}for(n=0;n<r;n+=1)for(o=0;o<r-6;o+=1)t.isDark(n,o)&&!t.isDark(n,o+1)&&t.isDark(n,o+2)&&t.isDark(n,o+3)&&t.isDark(n,o+4)&&!t.isDark(n,o+5)&&t.isDark(n,o+6)&&(e+=40);for(o=0;o<r;o+=1)for(n=0;n<r-6;n+=1)t.isDark(n,o)&&!t.isDark(n+1,o)&&t.isDark(n+2,o)&&t.isDark(n+3,o)&&t.isDark(n+4,o)&&!t.isDark(n+5,o)&&t.isDark(n+6,o)&&(e+=40);var g=0;for(o=0;o<r;o+=1)for(n=0;n<r;n+=1)t.isDark(n,o)&&(g+=1);return e+=Math.abs(100*g/r/r-50)/5*10},o),C=function(){for(var t=new Array(256),r=new Array(256),e=0;e<8;e+=1)t[e]=1<<e;for(e=8;e<256;e+=1)t[e]=t[e-4]^t[e-5]^t[e-6]^t[e-8];for(e=0;e<255;e+=1)r[t[e]]=e;var n={glog:function(t){if(t<1)throw"glog("+t+")";return r[t]},gexp:function(r){for(;r<0;)r+=255;for(;r>=256;)r-=255;return t[r]}};return n}();function k(t,r){if(void 0===t.length)throw t.length+"/"+r;var e=function(){for(var e=0;e<t.length&&0==t[e];)e+=1;for(var n=new Array(t.length-e+r),o=0;o<t.length-e;o+=1)n[o]=t[o+e];return n}(),n={getAt:function(t){return e[t]},getLength:function(){return e.length},multiply:function(t){for(var r=new Array(n.getLength()+t.getLength()-1),e=0;e<n.getLength();e+=1)for(var o=0;o<t.getLength();o+=1)r[e+o]^=C.gexp(C.glog(n.getAt(e))+C.glog(t.getAt(o)));return k(r,0)},mod:function(t){if(n.getLength()-t.getLength()<0)return n;for(var r=C.glog(n.getAt(0))-C.glog(t.getAt(0)),e=new Array(n.getLength()),o=0;o<n.getLength();o+=1)e[o]=n.getAt(o);for(o=0;o<t.getLength();o+=1)e[o]^=C.gexp(C.glog(t.getAt(o))+r);return k(e,0).mod(t)}};return n}var A=function(){var t=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],r=function(t,r){var e={};return e.totalCount=t,e.dataCount=r,e},e={};return e.getRSBlocks=function(e,n){var o=function(r,e){switch(e){case g.L:return t[4*(r-1)+0];case g.M:return t[4*(r-1)+1];case g.Q:return t[4*(r-1)+2];case g.H:return t[4*(r-1)+3];default:return}}(e,n);if(void 0===o)throw"bad rs block @ typeNumber:"+e+"/errorCorrectionLevel:"+n;for(var i=o.length/3,a=[],u=0;u<i;u+=1)for(var f=o[3*u+0],c=o[3*u+1],l=o[3*u+2],h=0;h<f;h+=1)a.push(r(c,l));return a},e}(),b=function(){var t=[],r=0,e={getBuffer:function(){return t},getAt:function(r){var e=Math.floor(r/8);return 1==(t[e]>>>7-r%8&1)},put:function(t,r){for(var n=0;n<r;n+=1)e.putBit(1==(t>>>r-n-1&1))},getLengthInBits:function(){return r},putBit:function(e){var n=Math.floor(r/8);t.length<=n&&t.push(0),e&&(t[n]|=128>>>r%8),r+=1}};return e},M=function(t){var r=a,e=t,n={getMode:function(){return r},getLength:function(t){return e.length},write:function(t){for(var r=e,n=0;n+2<r.length;)t.put(o(r.substring(n,n+3)),10),n+=3;n<r.length&&(r.length-n==1?t.put(o(r.substring(n,n+1)),4):r.length-n==2&&t.put(o(r.substring(n,n+2)),7))}},o=function(t){for(var r=0,e=0;e<t.length;e+=1)r=10*r+i(t.charAt(e));return r},i=function(t){if("0"<=t&&t<="9")return t.charCodeAt(0)-"0".charCodeAt(0);throw"illegal char :"+t};return n},x=function(t){var r=u,e=t,n={getMode:function(){return r},getLength:function(t){return e.length},write:function(t){for(var r=e,n=0;n+1<r.length;)t.put(45*o(r.charAt(n))+o(r.charAt(n+1)),11),n+=2;n<r.length&&t.put(o(r.charAt(n)),6)}},o=function(t){if("0"<=t&&t<="9")return t.charCodeAt(0)-"0".charCodeAt(0);if("A"<=t&&t<="Z")return t.charCodeAt(0)-"A".charCodeAt(0)+10;switch(t){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+t}};return n},m=function(r){var e=f,n=t.stringToBytes(r),o={getMode:function(){return e},getLength:function(t){return n.length},write:function(t){for(var r=0;r<n.length;r+=1)t.put(n[r],8)}};return o},L=function(r){var e=c,n=t.stringToBytesFuncs.SJIS;if(!n)throw"sjis not supported.";!function(){var t=n("友");if(2!=t.length||38726!=(t[0]<<8|t[1]))throw"sjis not supported."}();var o=n(r),i={getMode:function(){return e},getLength:function(t){return~~(o.length/2)},write:function(t){for(var r=o,e=0;e+1<r.length;){var n=(255&r[e])<<8|255&r[e+1];if(33088<=n&&n<=40956)n-=33088;else{if(!(57408<=n&&n<=60351))throw"illegal char at "+(e+1)+"/"+n;n-=49472}n=192*(n>>>8&255)+(255&n),t.put(n,13),e+=2}if(e<r.length)throw"illegal char at "+(e+1)}};return i},D=function(){var t=[],r={writeByte:function(r){t.push(255&r)},writeShort:function(t){r.writeByte(t),r.writeByte(t>>>8)},writeBytes:function(t,e,n){e=e||0,n=n||t.length;for(var o=0;o<n;o+=1)r.writeByte(t[o+e])},writeString:function(t){for(var e=0;e<t.length;e+=1)r.writeByte(t.charCodeAt(e))},toByteArray:function(){return t},toString:function(){var r="";r+="[";for(var e=0;e<t.length;e+=1)e>0&&(r+=","),r+=t[e];return r+="]"}};return r},S=function(t){var r=t,e=0,n=0,o=0,i={read:function(){for(;o<8;){if(e>=r.length){if(0==o)return-1;throw"unexpected end of file./"+o}var t=r.charAt(e);if(e+=1,"="==t)return o=0,-1;t.match(/^\s$/)||(n=n<<6|a(t.charCodeAt(0)),o+=6)}var i=n>>>o-8&255;return o-=8,i}},a=function(t){if(65<=t&&t<=90)return t-65;if(97<=t&&t<=122)return t-97+26;if(48<=t&&t<=57)return t-48+52;if(43==t)return 62;if(47==t)return 63;throw"c:"+t};return i},I=function(t,r,e){for(var n=function(t,r){var e=t,n=r,o=new Array(t*r),i={setPixel:function(t,r,n){o[r*e+t]=n},write:function(t){t.writeString("GIF87a"),t.writeShort(e),t.writeShort(n),t.writeByte(128),t.writeByte(0),t.writeByte(0),t.writeByte(0),t.writeByte(0),t.writeByte(0),t.writeByte(255),t.writeByte(255),t.writeByte(255),t.writeString(","),t.writeShort(0),t.writeShort(0),t.writeShort(e),t.writeShort(n),t.writeByte(0);var r=a(2);t.writeByte(2);for(var o=0;r.length-o>255;)t.writeByte(255),t.writeBytes(r,o,255),o+=255;t.writeByte(r.length-o),t.writeBytes(r,o,r.length-o),t.writeByte(0),t.writeString(";")}},a=function(t){for(var r=1<<t,e=1+(1<<t),n=t+1,i=u(),a=0;a<r;a+=1)i.add(String.fromCharCode(a));i.add(String.fromCharCode(r)),i.add(String.fromCharCode(e));var f,c,g,l=D(),h=(f=l,c=0,g=0,{write:function(t,r){if(t>>>r!=0)throw"length over";for(;c+r>=8;)f.writeByte(255&(t<<c|g)),r-=8-c,t>>>=8-c,g=0,c=0;g|=t<<c,c+=r},flush:function(){c>0&&f.writeByte(g)}});h.write(r,n);var s=0,v=String.fromCharCode(o[s]);for(s+=1;s<o.length;){var d=String.fromCharCode(o[s]);s+=1,i.contains(v+d)?v+=d:(h.write(i.indexOf(v),n),i.size()<4095&&(i.size()==1<<n&&(n+=1),i.add(v+d)),v=d)}return h.write(i.indexOf(v),n),h.write(e,n),h.flush(),l.toByteArray()},u=function(){var t={},r=0,e={add:function(n){if(e.contains(n))throw"dup key:"+n;t[n]=r,r+=1},size:function(){return r},indexOf:function(r){return t[r]},contains:function(r){return void 0!==t[r]}};return e};return i}(t,r),o=0;o<r;o+=1)for(var i=0;i<t;i+=1)n.setPixel(i,o,e(i,o));var a=D();n.write(a);for(var u=function(){var t=0,r=0,e=0,n="",o={},i=function(t){n+=String.fromCharCode(a(63&t))},a=function(t){if(t<0);else{if(t<26)return 65+t;if(t<52)return t-26+97;if(t<62)return t-52+48;if(62==t)return 43;if(63==t)return 47}throw"n:"+t};return o.writeByte=function(n){for(t=t<<8|255&n,r+=8,e+=1;r>=6;)i(t>>>r-6),r-=6},o.flush=function(){if(r>0&&(i(t<<6-r),t=0,r=0),e%3!=0)for(var o=3-e%3,a=0;a<o;a+=1)n+="="},o.toString=function(){return n},o}(),f=a.toByteArray(),c=0;c<f.length;c+=1)u.writeByte(f[c]);return u.flush(),"data:image/gif;base64,"+u};return t}();qrcode.stringToBytesFuncs["UTF-8"]=function(t){return function(t){for(var r=[],e=0;e<t.length;e++){var n=t.charCodeAt(e);n<128?r.push(n):n<2048?r.push(192|n>>6,128|63&n):n<55296||n>=57344?r.push(224|n>>12,128|n>>6&63,128|63&n):(e++,n=65536+((1023&n)<<10|1023&t.charCodeAt(e)),r.push(240|n>>18,128|n>>12&63,128|n>>6&63,128|63&n))}return r}(t)},function(t){"function"==typeof define&&define.amd?define([],t):"object"==typeof exports&&(module.exports=t())}(function(){return qrcode});
  // ---------- Controle dos pais: conteúdo adulto com senha ----------
  var ADULT_RX = /(\badult|\badulto|\bxxx\b|\+\s?18|\b18\s?\+|\bporn|\ber[oó]tic|\bsexy\b|\bsexo\b|\bplayboy|\bbrasileirinhas|\bhot\s?club|\bsextreme|\bvenus\b|\bprivate\b|\bred\s?lights?\b|\bbuttman|\bdorcel)/i;
  function isAdult(name) { return ADULT_RX.test(String(name || '')); }
  function pinGet() { return lsGet('mp_pin') || '0000'; }
  S.adultOk = false;
  var PIN_CB = null;
  function pinAsk(title, cb) {
    PIN_CB = cb;
    $('pinTitle').textContent = title || 'Conteúdo adulto';
    $('pinIn').value = '';
    $('pinMsg').textContent = 'Digite a senha de 4 números. A senha padrão é 0000.';
    $('pinBox').className = '';
    setTimeout(function () { try { $('pinIn').focus(); } catch (e) { } }, 80);
  }
  function pinClose() { $('pinBox').className = 'hidden'; PIN_CB = null; try { $('pinIn').blur(); } catch (e) { } }
  function pinOk() {
    var v = $('pinIn').value.replace(/\D/g, '');
    var cb = PIN_CB;
    if (cb && cb.raw) { pinClose(); cb(v); return; }
    if (v !== pinGet()) { $('pinMsg').textContent = 'Senha errada. Tente de novo.'; $('pinIn').value = ''; return; }
    S.adultOk = true;
    pinClose();
    if (cb) cb();
  }
  function pinChange() {
    pinAsk('Senha atual dos adultos', function () {
      var f = function (v1) {
        if (!/^\d{4}$/.test(v1)) { toast('A senha precisa ter 4 números.', 3000); return; }
        var g = function (v2) {
          if (v2 !== v1) { toast('As senhas não conferem. Tente de novo.', 3000); return; }
          lsSet('mp_pin', v1); toast('Senha dos adultos alterada.', 3000);
        };
        g.raw = true;
        setTimeout(function () { pinAsk('Repita a nova senha', g); }, 150);
      };
      f.raw = true;
      setTimeout(function () { pinAsk('Nova senha (4 números)', f); }, 150);
    });
  }
  function pinClick(t) {
    if (t.id === 'pinOk') { pinOk(); return true; }
    if (t.id === 'pinX' || t.id === 'pinBox') { pinClose(); return true; }
    if (t.id === 'mPin') { shMenu(false); pinChange(); return true; }
    return false;
  }
  (function () {
    var i = $('pinIn');
    if (i) i.addEventListener('keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); pinOk(); } });
    if (i) i.addEventListener('input', function () { if (i.value.replace(/\D/g, '').length >= 4 && !(PIN_CB && PIN_CB.raw)) pinOk(); });
  })();

  // ---------- Vitrine no celular (estilo Netflix): fileiras por gênero/grupo ----------
  function isPhone() { return TOUCH && (window.innerWidth || 9999) <= 900; }
  var SH = { kind: null, rows: [], shown: 0, req: null, scroll: {} };
  var SH_PER_ROW = 14;
  function shTitleOf(kind) { return { live: 'Canais ao vivo', movie: 'Filmes', series: 'Séries', mine: 'Minha lista' }[kind]; }
  // "Minha lista": tudo o que a pessoa guardou (não precisa de internet)
  function shBuildMine() {
    var rows = [];
    if (S.fav.movie.length) rows.push({ id: FAV_ID, name: 'Filmes', items: S.fav.movie.slice(), kind: 'movie', mine: true });
    if (S.fav.series.length) rows.push({ id: FAV_ID, name: 'Séries', items: S.fav.series.slice(), kind: 'series', mine: true });
    if (S.fav.live.length) rows.push({ id: FAV_ID, name: '★ Canais favoritos', items: S.fav.live.slice(), kind: 'live', mine: true, small: true });
    SH.rows = rows; SH.shown = 0;
    $('shRows').innerHTML = '';
    $('shMsg').innerHTML = rows.length ? '' : '<b>Sua lista está vazia.</b><br>Abra um filme ou uma série e toque em <b>+ Minha lista</b> para guardar e assistir depois.';
    shMore();
  }
  function openShelf(kind, keepScroll) {
    if (cur) cur.className = cur.className.replace(/\s?focus\b/g, '');
    cur = null;
    document.body.className = document.body.className.replace(/\s?gm\b/g, '');
    $('homeBack').innerHTML = '&#8592; Início'; $('closeApp').innerHTML = '&#9211; Fechar app'; $('search').placeholder = 'Buscar nesta categoria...';
    stopPreview();
    show('shelf');
    var same = SH.kind === kind && SH.rows.length;
    SH.kind = kind; S.kind = kind;
    $('shTitle').textContent = shTitleOf(kind);
    var tabs = document.querySelectorAll('.shTab');
    for (var i = 0; i < tabs.length; i++) tabs[i].className = 'f shTab' + (tabs[i].getAttribute('data-sk') === 'mine' ? ' mine' : '') + (tabs[i].getAttribute('data-sk') === kind ? ' sel' : '');
    if (same && keepScroll && kind !== 'mine') return;
    if (kind === 'mine') { if (SH.req) { try { SH.req.abort(); } catch (e) { } SH.req = null; } $('shRows').scrollTop = 0; shBuildMine(); return; }
    $('shRows').innerHTML = '';
    $('shRows').scrollTop = 0;
    SH.rows = []; SH.shown = 0;
    $('shMsg').textContent = 'Carregando...';
    if (SH.req) { try { SH.req.abort(); } catch (e) { } SH.req = null; }
    var catAct = { live: 'get_live_categories', movie: 'get_vod_categories', series: 'get_series_categories' }[kind];
    var allAct = { live: 'get_live_streams', movie: 'get_vod_streams', series: 'get_series' }[kind];
    SH.req = getCached(base() + '&action=' + catAct, function (cats) {
      if (SH.kind !== kind || S.screen !== 'shelf') return;
      SH.req = getCached(base() + '&action=' + allAct, function (arr) {
        if (SH.kind !== kind || S.screen !== 'shelf') return;
        shBuild(kind, cats || [], arr || []);
      }, function (err) { $('shMsg').textContent = 'Não foi possível carregar: ' + err + '. Toque em ' + shTitleOf(kind) + ' para tentar de novo.'; });
    }, function (err) { $('shMsg').textContent = 'Não foi possível carregar: ' + err; });
  }
  function shItem(kind, o) {
    var id = kind === 'series' ? str(o, 'series_id') : str(o, 'stream_id');
    if (!id) return null;
    var rt = parseFloat(str(o, 'rating')) || (parseFloat(str(o, 'rating_5based')) * 2) || 0;
    return { id: id, name: str(o, 'name') || 'Sem nome', icon: kind === 'series' ? str(o, 'cover') : str(o, 'stream_icon'), ext: str(o, 'container_extension'), rating: rt > 10 ? 0 : rt, cat: str(o, 'category_id') };
  }
  function shBuild(kind, cats, arr) {
    var by = {}, order = [], i;
    for (i = 0; i < cats.length; i++) {
      var cid = str(cats[i], 'category_id');
      if (cid && !by[cid]) { by[cid] = { id: cid, name: str(cats[i], 'category_name') || 'Sem nome', items: [] }; order.push(cid); }
    }
    for (i = 0; i < arr.length; i++) {
      var it = shItem(kind, arr[i]);
      if (!it) continue;
      if (kind === 'live' && S.hidden.hasOwnProperty(it.id)) continue;
      var c = str(arr[i], 'category_id');
      if (!by[c]) { by[c] = { id: c, name: 'Outros', items: [] }; order.push(c); }
      it.catName = by[c].name;
      by[c].items.push(it);
    }
    var rows = [], all = [];
    var adultCats = 0;
    for (i = 0; i < order.length; i++) if (isAdult(by[order[i]].name)) { by[order[i]].adult = true; adultCats++; }
    for (i = 0; i < order.length; i++) if (!by[order[i]].adult) all = all.concat(by[order[i]].items);
    if (kind !== 'live') {
      var cw = loadCW().filter(function (x) { return x.kind === kind; }).map(function (x) {
        return { id: x.key, name: x.name, icon: x.icon, cw: x, pct: x.dur ? Math.min(100, Math.round(x.pos / x.dur * 100)) : 0 };
      });
      if (cw.length) rows.push({ id: CW_ID, name: 'Continuar assistindo', items: cw });
      // Top 10: os mais bem avaliados da lista (o fornecedor não informa visualizações)
      var seenIds = {};
      var top = all.filter(function (x) { return x.rating > 0 && x.icon; }).sort(function (a, b) { return b.rating - a.rating; });
      var uniq = [], names = {};
      for (i = 0; i < top.length && uniq.length < 10; i++) { var key = top[i].name.toLowerCase().replace(/\s*\(.*?\)|\s*\[.*?\]|\s+(4k|fhd|hd|sd|legendado|dublado|dub|leg)\b/g, '').trim(); if (!names[key]) { names[key] = 1; uniq.push(top[i]); } }
      if (uniq.length >= 5) rows.push({ id: '__top', name: 'Top 10 ' + (kind === 'movie' ? 'filmes' : 'séries'), items: uniq, top: true });
      // Recomendados: gêneros que a pessoa mais assiste
      var seen = seenLoad().filter(function (x) { return x.k === kind; });
      if (seen.length) {
        var idx = {}; for (i = 0; i < all.length; i++) idx[all[i].id] = all[i];
        var score = {}, last = null;
        seen.forEach(function (x, j) { seenIds[x.id] = 1; var it = idx[x.id]; if (!it) return; if (!last) last = it; score[it.cat] = (score[it.cat] || 0) + (j < 5 ? 3 : 1); });
        var favCats = Object.keys(score).sort(function (a, b) { return score[b] - score[a]; }).slice(0, 3);
        var rec = all.filter(function (x) { return favCats.indexOf(x.cat) >= 0 && !seenIds[x.id]; })
          .sort(function (a, b) { return (score[b.cat] - score[a.cat]) || (b.rating - a.rating); }).slice(0, 20);
        if (rec.length >= 3) rows.push({ id: '__rec', name: 'Recomendados para você', sub: last ? 'Porque você assistiu ' + last.name : '', items: rec });
      }
      var mine = S.fav[kind].slice();
      if (mine.length) rows.push({ id: FAV_ID, name: 'Minha lista', items: mine, mine: true, small: true });
    } else {
      var fv = S.fav.live.slice();
      if (fv.length) rows.push({ id: FAV_ID, name: '★ Meus favoritos', items: fv, mine: true, small: true });
    }
    for (i = 0; i < order.length; i++) if (by[order[i]].items.length && (!by[order[i]].adult || S.adultOk)) rows.push(by[order[i]]);
    if (adultCats && !S.adultOk) rows.push({ id: '__lock', name: '\uD83D\uDD12 Conteúdo adulto', items: [], lock: true, small: true });
    SH.rows = rows; SH.shown = 0;
    $('shMsg').textContent = rows.length > 1 ? '' : 'Nenhum item nesta lista.';
    shMore();
  }
  function shCard(kind, it, r, c) {
    var d = document.createElement('div');
    d.className = 'f shCard ' + (kind === 'live' ? 'ch' : 'po');
    d.setAttribute('data-r', r); d.setAttribute('data-c', c);
    var img = document.createElement('div'); img.className = 'img';
    if (it.icon) img.style.backgroundImage = 'url("' + it.icon.replace(/"/g, '%22') + '")';
    else { img.className = 'img ini'; img.textContent = initials(it.name); img.style.backgroundColor = colorFor(it.name); }
    d.appendChild(img);
    var nm = document.createElement('div'); nm.className = 'name'; nm.textContent = it.name;
    d.appendChild(nm);
    if (it.cw) { var pb = document.createElement('div'); pb.className = 'cwbar'; var pf = document.createElement('i'); pf.style.width = (it.pct || 2) + '%'; pb.appendChild(pf); d.appendChild(pb); }
    if (kind !== 'live') { var tg = shTags(it); var au = tg.indexOf('Dublado') >= 0 ? 'DUB' : (tg.indexOf('Legendado') >= 0 ? 'LEG' : (tg.indexOf('Nacional') >= 0 ? 'NAC' : '')); if (au) { var bd = document.createElement('span'); bd.className = 'aud ' + au.toLowerCase(); bd.textContent = au; d.appendChild(bd); } }
    return d;
  }
  function shRowEl(r) {
    var row = SH.rows[r], kind = row.kind || SH.kind;
    var sec = document.createElement('div'); sec.className = 'shRow' + (row.small ? ' small' : '') + (row.top ? ' top' : ''); sec.setAttribute('data-r', r);
    var hd = document.createElement('div'); hd.className = 'f shHead'; hd.setAttribute('data-r', r);
    var t = document.createElement('span'); t.className = 't'; t.textContent = row.name;
    var n = document.createElement('span'); n.className = 'n'; n.textContent = row.items.length ? ' · ' + fmtN(row.items.length) : '';
    t.appendChild(n);
    var more = document.createElement('span'); more.className = 'more'; more.textContent = row.items.length ? (kind === 'live' ? 'Abrir ›' : 'Ver tudo ›') : '';
    if (row.top || row.id === '__rec' || SH.kind === 'mine') more.textContent = '';
    hd.appendChild(t); hd.appendChild(more);
    sec.appendChild(hd);
    if (row.sub) { var sb = document.createElement('div'); sb.className = 'shSub'; sb.textContent = row.sub; sec.appendChild(sb); }
    var strip = document.createElement('div'); strip.className = 'shStrip';
    if (row.lock) {
      var lk = document.createElement('div'); lk.className = 'f shLock'; lk.setAttribute('data-r', r);
      lk.textContent = 'Protegido por senha. Toque para desbloquear.';
      strip.appendChild(lk); sec.appendChild(strip); return sec;
    }
    if (!row.items.length) {
      var e = document.createElement('div'); e.className = 'shEmpty';
      e.textContent = kind === 'live' ? 'Abra um grupo e toque e segure um canal para favoritar.' : 'Abra um filme ou série e toque em "+ Minha lista" para guardar aqui.';
      strip.appendChild(e);
    }
    var lim = Math.min(row.items.length, SH_PER_ROW);
    for (var c = 0; c < lim; c++) {
      var cd = shCard(kind, row.items[c], r, c);
      if (row.top) { var num = document.createElement('span'); num.className = 'rank'; num.textContent = c + 1; cd.insertBefore(num, cd.firstChild); cd.className += ' ranked'; }
      strip.appendChild(cd);
    }
    sec.appendChild(strip);
    return sec;
  }
  function shMore() {
    var box = $('shRows'), end = Math.min(SH.shown + 8, SH.rows.length);
    if (end <= SH.shown) return;
    var frag = document.createDocumentFragment();
    for (var r = SH.shown; r < end; r++) frag.appendChild(shRowEl(r));
    box.appendChild(frag);
    SH.shown = end;
    setTimeout(shFill, 50);
  }
  // carrega mais fileiras ao rolar (e se a tela ainda não estiver cheia)
  function shFill() {
    var b = $('shRows');
    if (!b || S.screen !== 'shelf') return;
    if (b.scrollTop + b.clientHeight > b.scrollHeight - 900) shMore();
  }
  (function () {
    if ($('shDet')) document.body.appendChild($('shDet'));
    var b = $('shRows');
    if (b) { b.addEventListener('scroll', shFill); b.addEventListener('touchend', function () { setTimeout(shFill, 300); }); }
  })();
  function shRefreshMine() {                   // atualiza a fileira "Minha lista" sem recarregar tudo
    for (var r = 0; r < SH.rows.length; r++) if (SH.rows[r].mine) {
      SH.rows[r].items = S.fav[SH.rows[r].kind || SH.kind].slice();
      var old = document.querySelector('#shRows .shRow[data-r="' + r + '"]');
      if (old) old.parentNode.replaceChild(shRowEl(r), old);
    }
  }
  // abre o grupo inteiro em grade de 3, sem a coluna lateral
  function shOpenGroup(r) {
    var row = SH.rows[r];
    if (!row) return;
    SH.scroll[SH.kind] = $('shRows').scrollTop;
    document.body.className += ' gm';
    openKind(SH.kind, row.id);
    $('homeBack').innerHTML = '&#8249; ' + (SH.kind === 'live' ? 'Grupos' : 'Voltar'); $('closeApp').innerHTML = '&#8962; Início';
    $('homeTitle').textContent = row.name;
    $('search').placeholder = SH.kind === 'live' ? 'Buscar neste grupo' : 'Buscar em ' + row.name;
  }
  function shBackFromGroup() {
    openShelf(S.kind, true);
    var y = SH.scroll[S.kind];
    if (y) $('shRows').scrollTop = y;
  }
  // Dublado / Legendado / Nacional / qualidade, pelo nome do título ou da categoria
  function shTags(it) {
    var n = ' ' + String(it.name || '') + ' ', c = ' ' + String(it.catName || '') + ' ', t = [];
    var both = n + c;
    if (/[\[\(\s\-|](dub|dublado|dublados|dual|dual audio|pt-?br)[\]\)\s\-|]/i.test(both) || /\bdublad/i.test(both)) t.push('Dublado');
    if (/[\[\(\s\-|](leg|legendado|legendados|sub|subtitulado)[\]\)\s\-|]/i.test(both) || /\blegendad/i.test(both)) t.push('Legendado');
    if (/\bnaciona(l|is)\b/i.test(c) && t.indexOf('Dublado') < 0) t.push('Nacional');
    if (/\b(4k|uhd)\b/i.test(n)) t.push('4K'); else if (/\bfhd|1080p?\b/i.test(n)) t.push('Full HD'); else if (/\bhd\b|720p?/i.test(n)) t.push('HD');
    return t;
  }
  // tela de detalhe (filme ou série) com "+ Minha lista"
  var SHD = null;
  function shDetail(it, kind) {
    SHD = { it: it, kind: kind };
    $('shDPoster').style.backgroundImage = it.icon ? 'url("' + it.icon.replace(/"/g, '%22') + '")' : '';
    $('shDPoster').style.backgroundColor = it.icon ? '' : colorFor(it.name);
    $('shDName').textContent = it.name;
    $('shDPlay').textContent = kind === 'series' ? '▶  Ver episódios' : (it.cw ? '▶  Continuar' : '▶  Assistir');
    shDetMark();
    $('shDMeta').textContent = it.rating ? '★ ' + (+it.rating).toFixed(1) : '';
    var tg = shTags(it), tb = $('shDTags'); tb.innerHTML = '';
    tg.forEach(function (x) { var sp = document.createElement('span'); sp.className = 'tag ' + x.toLowerCase().replace(/\s/g, ''); sp.textContent = x; tb.appendChild(sp); });
    $('shDPlot').textContent = 'Carregando sinopse...';
    $('shDPlot').className = 'wait';
    $('shDet').className = '';
    $('shDBox').scrollTop = 0;
    setFocus($('shDPlay'));
    shInfo(it, kind);
  }
  // sinopse, ano, duração, gênero e elenco vindos da própria lista
  function shInfo(it, kind) {
    var id = it.cw ? (it.cw.seriesId || it.cw.id) : it.id;
    var url = base() + (kind === 'series' ? '&action=get_series_info&series_id=' : '&action=get_vod_info&vod_id=') + enc(id);
    var mine = SHD;
    getCached(url, function (o) {
      if (SHD !== mine) return;
      var inf = (o && (o.info || o.movie_data)) || {};
      if (o && o.info && o.movie_data) inf = o.info;
      var plot = str(inf, 'plot') || str(inf, 'description') || str(inf, 'overview');
      var yr = String(str(inf, 'releasedate') || str(inf, 'releaseDate') || str(inf, 'release_date') || str(inf, 'year') || '').slice(0, 4);
      var dur = str(inf, 'duration') || (str(inf, 'episode_run_time') ? str(inf, 'episode_run_time') + ' min por episódio' : '');
      if (/^\d\d:\d\d:\d\d$/.test(dur)) { var p = dur.split(':'); dur = (+p[0] ? +p[0] + 'h ' : '') + (+p[1]) + 'min'; }
      var gen = str(inf, 'genre');
      var rt = parseFloat(str(inf, 'rating')) || it.rating || 0;
      var nT = kind === 'series' && o && o.seasons && o.seasons.length ? o.seasons.length + (o.seasons.length > 1 ? ' temporadas' : ' temporada') : '';
      var meta = [rt ? '★ ' + (+rt).toFixed(1) : '', yr, dur, nT, gen].filter(function (x) { return x; }).join('  ·  ');
      $('shDMeta').textContent = meta;
      var cast = str(inf, 'cast') || str(inf, 'actors'), dir = str(inf, 'director');
      $('shDPlot').className = '';
      $('shDPlot').textContent = plot || 'Sinopse não informada pela lista.';
      $('shDCast').textContent = (dir ? 'Direção: ' + dir : '') + (dir && cast ? '\n' : '') + (cast ? 'Elenco: ' + cast : '');
      var bg = str(inf, 'cover_big') || str(inf, 'movie_image') || '';
      if (!it.icon && bg) $('shDPoster').style.backgroundImage = 'url("' + bg.replace(/"/g, '%22') + '")';
    }, function () {
      if (SHD !== mine) return;
      $('shDPlot').className = '';
      $('shDPlot').textContent = 'Não foi possível carregar a sinopse agora.';
    });
  }
  function shDetMark() {
    if (!SHD) return;
    var on = isFav(SHD.kind, SHD.it.id);
    $('shDList').textContent = on ? '✓ Na minha lista' : '+ Minha lista';
    $('shDList').className = 'f shDBtn ghost' + (on ? ' on' : '');
  }
  function shMenu(on) {
    $('shMenu').className = on ? '' : 'hidden';
    if (on) { $('mVer').textContent = $('appVer') ? $('appVer').textContent : ''; setFocus($('mEdit')); }
  }
  function shDetClose() { $('shDet').className = 'hidden'; SHD = null; }
  function shOpenCard(r, c, el) {
    var row = SH.rows[r]; if (!row) return;
    var it = row.items[c]; if (!it) return;
    var kind = row.kind || SH.kind;
    S.homeFocus = el;
    if (kind === 'live') { S.kind = 'live'; startPlay({ live: true, list: row.items.slice(), index: c }); return; }
    if (it.cw) { S.kind = kind; playVod(it.cw); return; }
    shDetail(it, kind);
  }
  function shClick(t) {
    var el;
    if (t.id === 'shBack') { shMenu(true); return true; }
    if (t.id === 'shMenu' || t.id === 'mX') { shMenu(false); return true; }
    if (t.id === 'mEdit') { shMenu(false); editAccount(); return true; }
    if (t.id === 'mClose') { exitApp(); return true; }
    if (t.id === 'mOut') { $('logout').click(); if (S.screen === 'login') shMenu(false); return true; }
    if (t.id === 'shSearch') { SH.scroll[SH.kind] = $('shRows').scrollTop; document.body.className += ' gm'; openKind(SH.kind, ''); $('homeTitle').textContent = 'Buscar'; setTimeout(function () { try { $('search').focus(); } catch (e) { } }, 300); return true; }
    if ((el = closest(t, 'shTab'))) {
      var k = el.getAttribute('data-sk');
      if (k === 'mine') { openShelf('mine'); return true; }
      openShelf(k); return true;
    }
    if ((el = closest(t, 'shLock')) || ((el = closest(t, 'shHead')) && SH.rows[+el.getAttribute('data-r')] && SH.rows[+el.getAttribute('data-r')].lock)) {
      pinAsk('Conteúdo adulto', function () { var k = SH.kind; SH.rows = []; SH.kind = null; openShelf(k); });
      return true;
    }
    if ((el = closest(t, 'shHead'))) { var rr = +el.getAttribute('data-r'); if (SH.rows[rr] && SH.rows[rr].items.length && !SH.rows[rr].top && SH.rows[rr].id !== '__rec' && SH.kind !== 'mine') shOpenGroup(rr); return true; }
    if ((el = closest(t, 'shCard'))) { shOpenCard(+el.getAttribute('data-r'), +el.getAttribute('data-c'), el); return true; }
    if (t.id === 'shDClose' || t.id === 'shDet') { shDetClose(); return true; }
    if (t.id === 'shDList') { if (SHD) { var had = SH.rows.some(function (x) { return x.mine; }); toggleFav(SHD.kind, SHD.it); shDetMark(); if (SH.kind === 'mine') shBuildMine(); else if (had) shRefreshMine(); else SH.rows = []; } return true; }
    if (t.id === 'shDPlay') {
      if (!SHD) return true;
      var d = SHD; shDetClose(); S.kind = d.kind;
      if (d.it.cw) playVod(d.it.cw);
      else if (d.kind === 'movie') playVod(vodMovie(d.it));
      else { S.seriesFrom = S.screen === 'shelf' ? 'shelf' : ''; openSeries(d.it); }
      return true;
    }
    if (t.id === 'homeBack' && /\bgm\b/.test(document.body.className)) { shBackFromGroup(); return true; }
    if (t.id === 'closeApp' && /\bgm\b/.test(document.body.className)) { openHome(); return true; }
    return false;
  }

  // ---------- Ativação pelo link do cliente (cadastro no painel) ----------
  // O cliente recebe um link com um código. O app busca no servidor a lista, o usuário e a senha dele
  // e entra sozinho. No vencimento, mostra a tela de renovação (PIX) até o pagamento ser liberado no painel.
  // Banco próprio do Mitre IPTV (Firebase), separado de qualquer outro sistema.
  var FS_BASE = 'https://firestore.googleapis.com/v1/projects/mitre-iptv/databases/(default)/documents/';
  var FS_KEY = 'AIzaSyC-WDfjnUQ4b-Nfc3t9q7320cRr1un_qMc';
  var ATV = null, ATV_BUSY = false, ATV_SEEN = '';
  function atvLoad() { try { var a = JSON.parse(lsGet('mp_atv') || 'null'); return a && a.code ? a : null; } catch (e) { return null; } }
  function atvSave() { try { if (ATV) localStorage.setItem('mp_atv', JSON.stringify(ATV)); else localStorage.removeItem('mp_atv'); } catch (e) { } }
  function atvClean(c) {
    c = String(c || '');
    var m = c.match(/(?:^|[?&])c(?:=|%3D)([A-Za-z0-9]{4,20})/i);
    if (m) c = m[1];
    c = c.replace(/\s+/g, '').toUpperCase();
    return /^[A-Z0-9]{4,20}$/.test(c) ? c : '';
  }
  function atvIncoming() {                     // código novo que chegou pelo link ou pela instalação
    var c = '';
    try { if (NATIVE && NATIVE.refCode) c = NATIVE.refCode() || ''; } catch (e) { }
    if (!c) { var m = String(location.search || '').match(/[?&]c=([A-Za-z0-9]{4,20})/); if (m) c = m[1]; }
    return atvClean(c);
  }
  function atvToday() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function atvDateBR(s) { var p = String(s || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  function atvExpiredLocal() { return !!(ATV && ATV.vence && (ATV.vence < atvToday() || ATV.ativo === false)); }
  function fsVal(v) {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return +v.integerValue;
    if ('doubleValue' in v) return +v.doubleValue;
    if ('timestampValue' in v) return v.timestampValue;
    return null;
  }
  function fsReq(method, path, body, cb) {     // cb(status, objeto)
    var x = new XMLHttpRequest();
    try {
      x.open(method, FS_BASE + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'key=' + FS_KEY, true);
      x.timeout = 15000;
      if (body) x.setRequestHeader('Content-Type', 'application/json');
    } catch (e) { cb(0, null); return; }
    x.onload = function () { var o = null; try { o = JSON.parse(x.responseText); } catch (e) { } cb(x.status, o); };
    x.onerror = function () { cb(0, null); };
    x.ontimeout = function () { cb(0, null); };
    x.send(body ? JSON.stringify(body) : null);
  }
  function fsDoc(o) { var r = {}, f = (o && o.fields) || {}; for (var k in f) r[k] = fsVal(f[k]); return r; }
  // Busca o cliente pelo código: dados básicos, a lista (só se estiver em dia) e a cobrança.
  function atvCall(code, ok, fail) {
    fsReq('GET', 'clientes/' + encodeURIComponent(code), null, function (st, o) {
      if (st === 404) { ok({ erro: 'codigo' }); return; }
      if (st !== 200 || !o) { fail(st ? 'código ' + st : 'sem internet'); return; }
      var c = fsDoc(o);
      var em = c.ativo !== false && c.vence && c.vence >= atvToday();
      var r = { ok: false, nome: c.nome, codigo: code, vence: c.vence, ativo: c.ativo !== false };
      fsReq('PATCH', 'clientes/' + encodeURIComponent(code) + '?updateMask.fieldPaths=ultimo_acesso&updateMask.fieldPaths=acessos',
        { fields: { ultimo_acesso: { timestampValue: new Date().toISOString() }, acessos: { integerValue: String((+c.acessos || 0) + 1) } } }, function () { });
      fsReq('GET', 'config/geral', null, function (st2, o2) {
        var g = st2 === 200 ? fsDoc(o2) : {};
        r.pix_chave = g.pix_chave || ''; r.pix_nome = g.pix_nome || ''; r.pix_cidade = g.pix_cidade || '';
        r.valor = +g.valor || 0; r.whatsapp = g.whatsapp || ''; r.pix_na_play = !!g.pix_na_play;
        if (!em) { ok(r); return; }
        fsReq('GET', 'acessos/' + encodeURIComponent(code), null, function (st3, o3) {
          if (st3 === 200) { var a = fsDoc(o3); r.ok = true; r.servidor = a.servidor; r.usuario = a.usuario || ''; r.senha = a.senha || ''; ok(r); }
          else if (st3 === 403) ok(r);          // o servidor considerou vencido/pausado
          else fail(st3 ? 'código ' + st3 : 'sem internet');
        });
      });
    });
  }
  function atvSame(c) {
    var o = S.creds;
    return !!(o && c && (o.m3u || '') === (c.m3u || '') && (o.user || '') === (c.user || '') &&
      (o.pass || '') === (c.pass || '') && origin(o.orig || o.server) === origin(c.server));
  }
  // fg = o cliente está esperando (primeira ativação ou tela de renovação)
  function atvRun(fg) {
    if (!ATV || ATV_BUSY) return;
    ATV_BUSY = true;
    var st = $('lStatus');
    if (fg && S.screen === 'login' && st) { st.className = 'status busy'; st.textContent = 'Ativando sua conta…'; }
    atvCall(ATV.code, function (o) {
      ATV_BUSY = false;
      if (o.erro) {
        if (fg && st) { st.className = 'status err'; st.textContent = 'Código de ativação ' + ATV.code + ' não encontrado. Fale com quem te enviou o link.'; }
        if (fg) { ATV = null; atvSave(); }
        return;
      }
      ATV.nome = o.nome; ATV.vence = o.vence; ATV.ativo = o.ativo !== false;
      ATV.pix = { chave: o.pix_chave || '', nome: o.pix_nome || '', cidade: o.pix_cidade || '', valor: +o.valor || 0, whats: o.whatsapp || '', play: !!o.pix_na_play };
      atvSave();
      setTimeout(atvWarn, 2500);
      if (!o.ok) {                             // venceu ou foi pausado: tira o acesso deste aparelho
        clearCreds(); S.creds = null;
        try { localStorage.removeItem('mp_last'); } catch (e) { }
        atvBlock();
        return;
      }
      var c = parseInput(o.servidor, o.usuario || '', o.senha || '');
      if (!c) { if (fg && st) { st.className = 'status err'; st.textContent = 'Os dados da sua lista estão incompletos. Fale com o suporte.'; } return; }
      if (S.screen === 'block') { show('login'); }
      if (atvSame(c) && S.creds) { if (fg || S.screen === 'login') openHome(); return; }
      // dados novos (primeira vez, ou o fornecedor trocou servidor/usuário/senha): entra sozinho
      clearCreds(); S.creds = null; EDIT_OLD = null;
      $('lServer').value = c.m3u || o.servidor || '';
      $('lUser').value = c.user || '';
      $('lPass').value = c.pass || '';
      show('login');
      doLogin();
      setTimeout(function () { if (S.creds && S.screen !== 'login') toast('Bem-vindo(a), ' + (ATV.nome || '') + '! Acesso válido até ' + atvDateBR(ATV.vence), 6000); }, 4000);
    }, function (err) {
      ATV_BUSY = false;
      if (!fg) return;
      if (S.screen === 'block') { toast('Sem conexão para verificar (' + err + '). Tente de novo.', 4000); return; }
      if (st) { st.className = 'status err'; st.textContent = 'Sem internet para ativar (' + err + '). Tentando de novo…'; }
      setTimeout(function () { atvRun(true); }, 6000);
    });
  }
  function atvStart(code, fg) {
    ATV = { code: code };
    atvSave();
    atvRun(fg);
  }

  // ---------- PIX "copia e cola" (padrão do Banco Central) ----------
  function pixTLV(id, v) { v = String(v); return id + (v.length < 10 ? '0' : '') + v.length + v; }
  function pixCRC(s) {
    var c = 0xFFFF;
    for (var i = 0; i < s.length; i++) {
      c ^= s.charCodeAt(i) << 8;
      for (var j = 0; j < 8; j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
    }
    return ('000' + c.toString(16).toUpperCase()).slice(-4);
  }
  function pixAscii(s, n) {
    s = String(s || '');
    var a = 'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ', b = 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn', r = '';
    for (var i = 0; i < s.length; i++) { var k = a.indexOf(s.charAt(i)); r += k >= 0 ? b.charAt(k) : s.charAt(i); }
    return r.replace(/[^A-Za-z0-9 .\-]/g, '').toUpperCase().slice(0, n).trim();
  }
  function pixCode(p, txid) {
    var s = pixTLV('00', '01') + pixTLV('26', pixTLV('00', 'br.gov.bcb.pix') + pixTLV('01', p.chave)) +
      pixTLV('52', '0000') + pixTLV('53', '986') + (p.valor > 0 ? pixTLV('54', p.valor.toFixed(2)) : '') +
      pixTLV('58', 'BR') + pixTLV('59', pixAscii(p.nome, 25) || 'MITRE IPTV') + pixTLV('60', pixAscii(p.cidade, 15) || 'MOSSORO') +
      pixTLV('62', pixTLV('05', String(txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***')) + '6304';
    return s + pixCRC(s);
  }
  function qrSvg(text) {
    try {
      var q = qrcode(0, 'M'); q.addData(text); q.make();
      var n = q.getModuleCount(), d = '';
      for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + 4) + ' ' + (r + 4) + 'h1v1h-1z';
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (n + 8) + ' ' + (n + 8) + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
    } catch (e) { return ''; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }

  // ---------- Tela de renovação ----------
  function atvBlock(soft) {
    var b = $('block');
    if (!b) {
      b = document.createElement('div');
      b.id = 'block';
      b.className = 'screen hidden';
      document.body.appendChild(b);
    }
    var p = (ATV && ATV.pix) || {};
    var showPix = p.chave && (!IS_PLAY || p.play);
    var pc = showPix ? pixCode(p, ATV.code) : '';
    var pausado = ATV && ATV.ativo === false;
    var wa = p.whats ? String(p.whats).replace(/\D/g, '') : '';
    if (wa && wa.length <= 11) wa = '55' + wa;
    var h = '<div class="blkBox">' +
      '<div class="blkLogo">Mitre <b>IPTV</b></div>' +
      '<h2>' + (ATV && ATV.nome ? 'Olá, ' + esc(String(ATV.nome).split(' ')[0]) + '!' : 'Olá!') + '</h2>' +
      '<p class="blkMsg">' + (soft ? 'Seu acesso <b>' + esc(atvLeftTxt()) + '</b> (' + esc(atvDateBR(ATV && ATV.vence)) + ').<br>Renove agora para não ficar sem canais, filmes e séries.' :
        (pausado ? 'Seu acesso está <b>pausado</b>.' : 'Seu acesso venceu em <b>' + esc(atvDateBR(ATV && ATV.vence)) + '</b>.') + '<br>Renove para voltar a assistir canais, filmes e séries.') + '</p>';
    if (showPix) {
      h += '<div class="blkPix"><div class="blkQr">' + qrSvg(pc) + '</div><div class="blkInfo">' +
        (p.valor > 0 ? '<div class="blkVal">R$ ' + p.valor.toFixed(2).replace('.', ',') + '</div>' : '') +
        '<div>Pague com o PIX: abra o app do seu banco, toque em <b>PIX › Ler QR Code</b> e aponte para a tela.</div>' +
        '<div class="blkCode">' + esc(pc) + '</div>' +
        '<div id="atvCopy" class="f btn ghost">Copiar código PIX</div></div></div>';
    } else {
      h += '<p>Fale com quem te enviou o acesso para renovar.</p>';
    }
    if (wa) h += '<div id="atvWa" class="f btn ghost" data-wa="' + wa + '">' + (showPix ? 'Já paguei: enviar comprovante no WhatsApp' : 'Falar no WhatsApp') + '</div>';
    if (soft) h += '<div id="atvLater" class="f btn">Continuar assistindo</div>';
    else h += '<div id="atvCheck" class="f btn">Já renovei: liberar meu acesso</div>';
    h += '' +
      '<p class="blkSmall">Código do cliente: ' + esc(ATV ? ATV.code : '') + '</p></div>';
    b.innerHTML = h;
    if (soft) { ATV_PREV = S.screen; }
    show('block');
    setFocus($('atvLater') || $('atvCheck'));
  }
  // ---------- Aviso de vencimento: 3 dias, 2 dias, amanhã, hoje ----------
  var ATV_PREV = null;
  function atvDaysLeft() {
    if (!ATV || !ATV.vence || ATV.ativo === false) return null;
    var p = ATV.vence.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]), t = new Date();
    t = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    return Math.round((d - t) / 864e5);
  }
  function atvLeftTxt() {
    var n = atvDaysLeft();
    return n === 0 ? 'vence hoje' : n === 1 ? 'vence amanhã' : 'vence em ' + n + ' dias';
  }
  function atvWarn() {
    var n = atvDaysLeft(), bar = $('renewBar');
    if (n === null || n < 0 || n > 3) { if (bar) bar.className = 'hidden'; return; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'renewBar'; bar.className = 'f';
      document.body.appendChild(bar);
    }
    bar.innerHTML = '&#9888; Seu acesso <b>' + esc(atvLeftTxt()) + '</b> · <u>Renovar agora</u>';
    bar.className = 'f' + (n <= 1 ? ' urgent' : '');
    var key = 'mp_warn_' + ATV.vence + '_' + n;
    if (!lsGet(key) && S.screen !== 'player' && S.screen !== 'block') { lsSet(key, '1'); setTimeout(function () { if (S.screen !== 'player') atvBlock(true); }, 1500); }
  }
  function atvClick(t) {
    if (t.id === 'atvCheck') { toast('Verificando…', 2000); atvRun(true); return true; }
    if (t.id === 'atvLater') { var pv = ATV_PREV || 'start'; ATV_PREV = null; if (pv === 'shelf') openShelf(S.kind || 'live', true); else if (pv === 'home' || pv === 'series') show(pv); else openHome(); return true; }
    if (t.id === 'renewBar') { atvBlock(true); return true; }
    if (t.id === 'atvCopy') {
      var p = (ATV && ATV.pix) || {}, pc = pixCode(p, ATV.code), ok = false;
      try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(pc); ok = true; } } catch (e) { }
      if (!ok) {
        try { var ta = document.createElement('textarea'); ta.value = pc; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); document.body.removeChild(ta); } catch (e2) { }
      }
      toast(ok ? 'Código PIX copiado. Cole no app do seu banco.' : 'Não deu para copiar. Use o QR Code.', 4000);
      return true;
    }
    if (t.id === 'atvWa') {
      var msg = 'Olá! Paguei a renovação do Mitre IPTV. Código do cliente: ' + (ATV ? ATV.code : '') + (ATV && ATV.nome ? ' (' + ATV.nome + ')' : '');
      var url = 'https://wa.me/' + t.getAttribute('data-wa') + '?text=' + encodeURIComponent(msg);
      try { if (NATIVE && NATIVE.openUrl) { NATIVE.openUrl(url); return true; } } catch (e) { }
      try { window.open(url, '_blank'); } catch (e3) { location.href = url; }
      return true;
    }
    return false;
  }
  function atvTick() {                         // novo link aberto com o app ligado, e checagem do vencimento
    var c = atvIncoming();
    if (c && c === lsGet('mp_atv_off')) c = '';   // o cliente saiu da conta: não entra de novo sozinho com o mesmo link
    if (c && c !== ATV_SEEN) {
      ATV_SEEN = c;
      if (!ATV || ATV.code !== c) { atvStart(c, true); return; }
    }
    if (ATV && S.screen !== 'block' && S.screen !== 'player' && atvExpiredLocal()) {
      clearCreds(); S.creds = null; atvBlock();
      atvRun(false);                           // se já foi renovado no painel, libera sozinho
    }
  }

  S.hidden = loadHidden();
  S.fav = loadFav();
  S.creds = loadCreds();
  fetchSrvList();
  if (IS_PLAY && $('lServer')) $('lServer').placeholder = 'Servidor ou link da lista M3U';
  // Play Store: já deixa uma lista grátis de canais abertos preenchida para quem abre o app pela primeira vez
  ATV = atvLoad();
  var ATV_NEW = atvIncoming();
  if (ATV_NEW && ATV_NEW === lsGet('mp_atv_off')) ATV_NEW = '';
  ATV_SEEN = ATV_NEW;
  if (ATV_NEW && (!ATV || ATV.code !== ATV_NEW)) { ATV = { code: ATV_NEW }; atvSave(); S.creds = null; clearCreds(); }
  // ---------- Colar dados (celular) e Conectar pelo celular (TV) ----------
  // Lê a mensagem do fornecedor (WhatsApp), um link M3U/get.php ou "Usuário: / Senha:" e devolve os dados.
  function credsFromText(t) {
    t = String(t || '').replace(/\r/g, '');
    var link = (t.match(/https?:\/\/[^\s<>"'*]+/ig) || []).map(function (l) { return l.replace(/[_~.,;]+$/, ''); });
    t = t.replace(/[*_~`]/g, ' ').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ' ').replace(/[\u2600-\u27BF\uFE0F\u200D]/g, ' ');
    for (var i = 0; i < link.length; i++) if (/[?&]username=/i.test(link[i]) && /[?&]password=/i.test(link[i])) return { server: link[i], user: '', pass: '' };
    function grab(rx) { var m = t.match(rx); return m ? m[1].replace(/[.,;]+$/, '') : ''; }
    var u = grab(/(?:usu[aá]rio|username|user|login)\s*:\s*([^\s]+)/i);
    var p = grab(/(?:senha|password|pass)\s*:\s*([^\s]+)/i);
    var sv = grab(/(?:servidor|server|dns|url|host|portal)\s*:\s*([^\s]+)/i);
    if (!sv) for (var j = 0; j < link.length; j++) if (!/checkout|painel|wa\.me|whatsapp|renov|assin|play\.google/i.test(link[j])) { sv = link[j]; break; }
    if (!u && !p) {
      for (var k = 0; k < link.length; k++) if (/\.m3u8?(\?|$)|get\.php|\/playlist/i.test(link[k])) return { server: link[k], user: '', pass: '' };
      return null;
    }
    return { server: sv, user: u, pass: p };
  }
  function fillLogin(c, from) {
    $('lServer').value = c.server || '';
    $('lUser').value = c.user || '';
    $('lPass').value = c.pass || '';
    var st = $('lStatus');
    if (st) { st.className = 'status busy'; st.textContent = from + ' Conectando…'; }
    doLogin();
  }
  function pasteBox(open) {
    var b = $('pasteBox');
    if (!b) {
      b = document.createElement('div'); b.id = 'pasteBox'; b.className = 'pasteBox hidden';
      b.innerHTML = '<div class="pasteCard"><div class="pasteT">Cole os dados da sua lista</div>' +
        '<div class="pasteS">Pode colar a mensagem inteira que você recebeu no WhatsApp ou o link da lista. O app separa servidor, usuário e senha sozinho.</div>' +
        '<textarea id="pasteTa" rows="6" placeholder="Toque e segure aqui e escolha Colar"></textarea>' +
        '<p id="pasteErr" class="status err"></p>' +
        '<div id="pasteOk" class="f btn">Usar estes dados</div><div id="pasteNo" class="f btn ghost">Cancelar</div></div>';
      $('login').appendChild(b);
    }
    b.className = 'pasteBox' + (open ? '' : ' hidden');
    if (open) { $('pasteTa').value = ''; $('pasteErr').textContent = ''; setTimeout(function () { try { $('pasteTa').focus(); } catch (e) { } }, 60); }
  }
  function pasteUse(text) {
    var code = String(text || '').replace(/[^A-Za-z0-9]/g, '');
    if (/^[A-Za-z0-9]{6,12}$/.test(code) && /[A-Za-z]/.test(code) && /[0-9]/.test(code) && String(text).trim().length <= 16) {
      pasteBox(false); $('lServer').value = code.toUpperCase(); $('lUser').value = ''; $('lPass').value = ''; doLogin(); return true;   // código de ativação
    }
    var c = credsFromText(text);
    if (!c) { if ($('pasteErr')) $('pasteErr').textContent = 'Não encontrei usuário e senha nesse texto. Confira se copiou a mensagem inteira.'; return false; }
    pasteBox(false);
    fillLogin(c, 'Dados colados.');
    return true;
  }
  function pasteStart() {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then(function (t) { if (!(t && pasteUse(t))) pasteBox(true); }, function () { pasteBox(true); });
        return;
      }
    } catch (e) { }
    pasteBox(true);
  }
  function pasteClick(t) {
    if (!t) return false;
    if (t.id === 'lPaste' || (t.parentNode && t.parentNode.id === 'lPaste')) { pasteStart(); return true; }
    if (t.id === 'pasteOk') { pasteUse($('pasteTa').value); return true; }
    if (t.id === 'pasteNo') { pasteBox(false); return true; }
    return false;
  }
  if ($('lBtn') && !$('lPaste')) {
    var pb = document.createElement('div');
    pb.id = 'lPaste'; pb.className = 'f btn ghost lPaste';
    pb.innerHTML = '<svg viewBox="0 0 24 24"><path d="M16 3h-1.2a3 3 0 0 0-5.6 0H8a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-4-.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM15 18H9v-2h6v2zm0-4H9v-2h6v2zm0-4H9V8h6v2z"/></svg>Colar dados da lista';
    var hn = document.querySelector('#login .card-login .hint');
    if (hn) hn.parentNode.insertBefore(pb, hn.nextSibling);
    ['lServer', 'lUser', 'lPass'].forEach(function (id) {   // colou a mensagem inteira num campo: separa sozinho
      var el = $(id); if (!el) return;
      el.addEventListener('paste', function (e) {
        var tx = ''; try { tx = (e.clipboardData || window.clipboardData).getData('text'); } catch (e2) { }
        if (tx && /[\n:]/.test(tx) && credsFromText(tx)) { e.preventDefault(); pasteUse(tx); }
      });
    });
  }

  // TV: mostra um QR Code; o celular abre a página /tv/, a pessoa coloca a lista lá e a TV entra sozinha.
  var PAIR = { code: '', exp: 0, busy: false };
  var PAIR_URL = 'https://mitreimoveisvictor-pixel.github.io/mitreiptv/tv/';
  function pairCode() { var a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = ''; for (var i = 0; i < 8; i++) r += a.charAt(Math.floor(Math.random() * a.length)); return r; }
  function pairCard() {
    var c = $('pairCard');
    if (!c) {
      c = document.createElement('div'); c.id = 'pairCard'; c.className = 'pairCard';
      c.innerHTML = '<div class="pairT">Conectar pelo celular</div>' +
        '<div class="pairS">Aponte a câmera do celular para o código e coloque os dados da sua lista no celular. A TV entra sozinha.</div>' +
        '<div id="pairQr" class="pairQr"></div>' +
        '<div class="pairS">Ou abra <b>' + PAIR_URL.replace(/^https:\/\//, '') + '</b> e digite:</div>' +
        '<div id="pairNum" class="pairNum">····-····</div><div id="pairSt" class="pairSt">Gerando código…</div>';
      var box = document.querySelector('#login .box');
      $('login').insertBefore(c, box);
    }
    return c;
  }
  function pairSt(t) { if ($('pairSt')) $('pairSt').textContent = t; }
  function pairNew() {
    if (PAIR.busy) return;
    if (PAIR.code) fsReq('DELETE', 'parear/' + PAIR.code, null, function () { });
    var code = pairCode(), exp = Date.now() + 15 * 60 * 1000;
    PAIR.busy = true;
    fsReq('PATCH', 'parear/' + code + '?currentDocument.exists=false', { fields: { st: { stringValue: 'aguardando' }, exp: { timestampValue: new Date(exp).toISOString() } } }, function (s) {
      PAIR.busy = false;
      if (s !== 200) { PAIR.code = ''; pairSt('Sem conexão com a internet. Tentando de novo…'); return; }
      PAIR.code = code; PAIR.exp = exp;
      $('pairQr').innerHTML = qrSvg(PAIR_URL + '?c=' + code);
      $('pairNum').textContent = code.slice(0, 4) + '-' + code.slice(4);
      pairSt('Aguardando o celular…');
    });
  }
  function pairPoll() {
    if (PAIR.busy || !PAIR.code) return;
    var code = PAIR.code;
    PAIR.busy = true;
    fsReq('GET', 'parear/' + code, null, function (s, o) {
      PAIR.busy = false;
      if (code !== PAIR.code) return;
      if (s === 404) { PAIR.code = ''; return; }
      if (s !== 200) return;
      var d = fsDoc(o);
      if (d.st !== 'enviado' || !d.usuario && !d.servidor) return;
      fsReq('DELETE', 'parear/' + code, null, function () { });   // os dados não ficam guardados
      PAIR.code = '';
      pairSt('Dados recebidos do celular!');
      fillLogin({ server: d.servidor || '', user: d.usuario || '', pass: d.senha || '' }, 'Dados recebidos do celular.');
    });
  }
  function pairTick() {
    var need = S.screen === 'login' && !isPhone() && !(ATV && ATV_BUSY);
    var c = $('pairCard');
    if (!need) { if (c) { c.style.display = 'none'; $('login').className = $('login').className.replace(/\s?pairOn\b/g, ''); } return; }
    c = pairCard(); c.style.display = '';
    if (!/\bpairOn\b/.test($('login').className)) $('login').className += ' pairOn';
    if (!PAIR.code || Date.now() > PAIR.exp - 30000) pairNew(); else pairPoll();
  }
  setInterval(pairTick, 3000);
  setTimeout(pairTick, 600);

  if ($('lBtn') && !$('lHint')) {
    var hint = document.createElement('p');
    hint.id = 'lHint'; hint.className = 'lHint';
    hint.textContent = 'Recebeu um código de ativação? Digite só o código no primeiro campo e toque em Entrar.';
    $('lBtn').parentNode.insertBefore(hint, $('lBtn').nextSibling);
  }
  if ($('appVer')) {
    var nv = '';
    if (NATIVE) { try { nv = NATIVE.nativeVersion ? ' · app ' + NATIVE.nativeVersion() : (IS_PLAY ? ' · Play Store' + (NATIVE.refCode ? '' : ' (atualize)') : ' · app antigo'); } catch (e) { nv = ''; } }
    $('appVer').textContent = 'versão ' + CUR_VER + nv;
  }
  lsSet('mp_ota_ok', CUR_VER);               // abriu sem erro: esta versão é confiável
  window.onerror = null;
  setTimeout(otaCheck, 8000);
  setTimeout(lgKeepAlive, 5000);
  setTimeout(apkCheck, 4000);
  setInterval(atvTick, 3000);
  setTimeout(atvWarn, 4000);
  setInterval(atvWarn, 3600 * 1000);
  setInterval(function () { if (ATV && S.screen !== 'player') atvRun(false); }, 6 * 3600 * 1000);
  if (ATV && (!S.creds || atvExpiredLocal())) {
    if (atvExpiredLocal()) { clearCreds(); S.creds = null; atvBlock(); atvRun(false); }
    else { show('login'); atvRun(true); }
  } else if (S.creds && serverStuck()) {
    toast('Ajustando o servidor da sua lista…', 6000);
    repairServer(function () { openHome(); });   // volta sozinho para um servidor da lista que funcione
  } else if (S.creds) {
    openHome();
    if (ATV) setTimeout(function () { atvRun(false); }, 3000);   // confere vencimento e se a lista mudou
    // estava num servidor reserva: se o original voltou, retorna para ele (em segundo plano)
    if (S.creds.orig && !S.creds.m3u && origin(S.creds.orig) !== origin(S.creds.server)) {
      setTimeout(function () { repairServer(function (ok) { if (ok) toast('Servidor principal de volta', 3000); }, true); }, 6000);
    }
  } else {
    show('login');
    setFocus($('lServer'));
  }
})();
