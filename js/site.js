/* Human Error: shared player for every page.
   Markup it understands:
     <div class="he-player" data-track="action-1" data-wave="bars|blocks|line|ticks"></div>
     <button data-play="action-1">        toggles one track
     <button data-reel>                   plays every track in order
     <span data-dur="action-1">           filled with the track length
     <span data-genre-info="action">      filled with "2 tracks · 2:14"
     <nav class="he-nav" data-genre="action"></nav>   previous / all / next links
     <div class="he-dock"></div>          now-playing bar (home page)
   While music plays <body> has the class "is-playing" and the CSS variable
   --level (0 to 1) follows the loudness, so pages can move with the music. */
(function () {
  "use strict";

  var TRACKS = window.HE_TRACKS || [];
  var GENRES = window.HE_GENRES || [];
  var PEAKS = window.HE_PEAKS || {};
  var CONTACT = window.HE_CONTACT || {};
  var root = document.documentElement;
  var body = document.body;

  var byId = {};
  TRACKS.forEach(function (t) {
    byId[t.id] = t;
    if (PEAKS[t.id] && PEAKS[t.id].d) t.dur = PEAKS[t.id].d;
    t.state = "unknown"; // unknown | ok | missing
  });

  /* Opening a page never reloads the site: it opens over the page you are on, and the one
     sound keeps running underneath. "host" is that page, when this one was opened from it. */
  var host = null;
  try { if (window.parent !== window && window.parent.HE && window.parent.HE.go) host = window.parent.HE; } catch (e) {}
  var shown = null; // the page opened over this one: {page, frame}
  var held = [], nativeRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function (fn) { /* a covered page rests */
    if (shown) { held.push(fn); return 0; }
    return nativeRaf(fn);
  };

  var audio = host ? host.audio : new Audio();
  if (!host) audio.preload = "metadata";
  var current = host && host.current() ? byId[host.current().id] || null : null; // track object
  var wired = [];
  function onAudio(type, fn) {
    var f = function () { if (!shown) fn(); };
    wired.push([type, f]); audio.addEventListener(type, f);
  }
  function unwire() { wired.forEach(function (w) { audio.removeEventListener(w[0], w[1]); }); wired = []; }
  var queue = null; // list of ids when playing a run of tracks
  var reel = false; // true while the whole reel is playing
  var level = 0;
  var players = []; // {el, track, canvas, cur, wave}
  var dock = null;

  function fmt(s) {
    s = Math.max(0, Math.round(s || 0));
    return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
  }
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }
  function genreOf(t) { return GENRES.filter(function (g) { return g.id === t.genre; })[0]; }

  /* ---------- availability: is the mp3 actually there? ---------- */
  function probe(t) {
    if (t.state !== "unknown") return;
    t.state = "probing";
    var a = new Audio();
    a.preload = "metadata";
    a.addEventListener("loadedmetadata", function () {
      t.state = "ok";
      if (isFinite(a.duration) && a.duration > 0) t.dur = a.duration;
      a.removeAttribute("src");
      refresh();
    });
    a.addEventListener("error", function () { t.state = "missing"; refresh(); });
    a.src = t.file;
  }

  /* ---------- playback ---------- */
  function play(id, from) {
    var t = byId[id];
    if (!t || t.state === "missing") return;
    if (current !== t) {
      current = t;
      if (host) host.sync(t.id);
      audio.src = new URL(t.file, location.href).href;
      if (from) audio.currentTime = from;
      setMedia(t);
    } else if (from != null) {
      audio.currentTime = from;
    }
    var p = audio.play();
    if (p && p.catch) p.catch(function () {});
    refresh();
  }
  function toggle(id) {
    var t = byId[id];
    if (!t) return;
    if (current === t && !audio.paused) audio.pause();
    else play(id);
  }
  function available(ids) {
    return ids.filter(function (id) { return byId[id] && byId[id].state !== "missing"; });
  }
  function step(dir) {
    var ids = available(queue || pageTrackIds());
    if (!ids.length) return;
    var i = current ? ids.indexOf(current.id) : -1;
    var n = i + dir;
    if (n < 0 || n >= ids.length) return false;
    play(ids[n]);
    return true;
  }
  function pageTrackIds() {
    var seen = {}, out = [];
    $all("[data-track],[data-play]").forEach(function (el) {
      var id = el.getAttribute("data-track") || el.getAttribute("data-play");
      if (byId[id] && !seen[id]) { seen[id] = 1; out.push(id); }
    });
    return out.length ? out : TRACKS.map(function (t) { return t.id; });
  }
  function setMedia(t) {
    var w = host ? window.parent : window;
    if (!("mediaSession" in w.navigator) || !w.MediaMetadata) return;
    var g = genreOf(t);
    w.navigator.mediaSession.metadata = new w.MediaMetadata({
      title: t.title, artist: "Human Error", album: g ? g.name : ""
    });
  }

  onAudio("play", refresh);
  onAudio("pause", refresh);
  onAudio("ended", function () {
    if (!step(1)) { queue = null; reel = false; refresh(); }
  });
  onAudio("error", function () {
    if (current) { current.state = "missing"; }
    if (!step(1)) refresh();
  });
  onAudio("loadedmetadata", function () {
    if (current && isFinite(audio.duration)) { current.dur = audio.duration; refresh(); }
  });

  /* ---------- building the players ---------- */
  function buildPlayer(el) {
    var t = byId[el.getAttribute("data-track")];
    if (!t) return;
    if (!el.children.length) {
      el.innerHTML =
        '<button class="he-play" type="button"></button>' +
        '<div class="he-meta"><span class="he-title"></span><span class="he-note"></span></div>' +
        '<span class="he-time"><span class="he-cur">0:00</span><span class="he-sep"> / </span><span class="he-dur"></span></span>' +
        '<div class="he-wave" tabindex="0" role="slider" aria-label="Seek"><canvas></canvas></div>' +
        '<p class="he-missing-msg">Track coming soon</p>';
    }
    var p = {
      el: el, track: t,
      btn: $(".he-play", el), title: $(".he-title", el), note: $(".he-note", el),
      cur: $(".he-cur", el), dur: $(".he-dur", el), wave: $(".he-wave", el), canvas: $("canvas", el)
    };
    if (p.title && !p.title.textContent) p.title.textContent = t.title;
    if (p.note && !p.note.textContent) p.note.textContent = t.note || "";
    if (p.btn) p.btn.addEventListener("click", function () { queue = null; reel = false; toggle(t.id); });
    if (p.wave) bindSeek(p.wave, function () { return t; });
    players.push(p);
    probe(t);
  }

  function bindSeek(wave, getTrack) {
    function at(ev) {
      var r = wave.getBoundingClientRect();
      return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    }
    var dragging = false;
    function seek(ev) {
      var t = getTrack();
      if (!t || t.state === "missing") return;
      var pos = at(ev) * (t.dur || 0);
      if (current === t) { audio.currentTime = pos; if (audio.paused) play(t.id); }
      else play(t.id, pos);
    }
    wave.addEventListener("pointerdown", function (ev) {
      dragging = true; wave.setPointerCapture && wave.setPointerCapture(ev.pointerId); seek(ev);
    });
    wave.addEventListener("pointermove", function (ev) { if (dragging) seek(ev); });
    wave.addEventListener("pointerup", function () { dragging = false; });
    wave.addEventListener("pointercancel", function () { dragging = false; });
    wave.addEventListener("keydown", function (ev) {
      var t = getTrack();
      if (!t || current !== t) return;
      if (ev.key === "ArrowRight") { audio.currentTime = Math.min(t.dur, audio.currentTime + 5); ev.preventDefault(); }
      if (ev.key === "ArrowLeft") { audio.currentTime = Math.max(0, audio.currentTime - 5); ev.preventDefault(); }
    });
  }

  /* ---------- drawing ---------- */
  function cssVar(el, name, fallback) {
    var v = getComputedStyle(el).getPropertyValue(name).trim();
    return v || fallback;
  }
  function resample(src, n) {
    var out = new Array(n);
    if (!src || !src.length) { for (var i = 0; i < n; i++) out[i] = 0.12; return out; }
    for (var j = 0; j < n; j++) {
      var a = Math.floor(j * src.length / n), b = Math.max(a + 1, Math.floor((j + 1) * src.length / n)), m = 0;
      for (var k = a; k < b && k < src.length; k++) if (src[k] > m) m = src[k];
      out[j] = m / 99;
    }
    return out;
  }
  function draw(canvas, t, progress, host) {
    if (!canvas) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    var c = canvas.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    var style = host.getAttribute("data-wave") || "bars";
    var colA = cssVar(host, "--wave", "rgba(128,128,128,.45)");
    var colB = cssVar(host, "--wave-played", "currentColor");
    var bar = parseFloat(cssVar(host, "--wave-bar", style === "ticks" ? "2" : style === "blocks" ? "8" : "3"));
    var gap = parseFloat(cssVar(host, "--wave-gap", style === "blocks" ? "2" : "2"));
    var n = Math.max(8, Math.floor((w + gap) / (bar + gap)));
    var data = resample(PEAKS[t.id] && PEAKS[t.id].w, n);
    var split = progress * w;

    if (style === "line") {
      var mid = h / 2;
      [colA, colB].forEach(function (col, pass) {
        c.save();
        c.beginPath();
        if (pass === 0) c.rect(split, 0, w - split, h); else c.rect(0, 0, split, h);
        c.clip();
        c.beginPath();
        for (var i = 0; i < n; i++) {
          var x = i / (n - 1) * w, y = mid - data[i] * (mid - 1);
          if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
        }
        for (var q = n - 1; q >= 0; q--) c.lineTo(q / (n - 1) * w, mid + data[q] * (mid - 1));
        c.closePath();
        c.fillStyle = col; c.globalAlpha = pass === 0 ? 1 : 1; c.fill();
        c.restore();
      });
      return;
    }
    for (var i2 = 0; i2 < n; i2++) {
      var x2 = i2 * (bar + gap);
      var v = Math.max(0.04, data[i2]);
      c.fillStyle = x2 + bar / 2 <= split ? colB : colA;
      if (style === "blocks") {
        var cell = bar + gap, rows = Math.max(1, Math.round(v * Math.floor(h / cell)));
        for (var r = 0; r < rows; r++) c.fillRect(x2, h - (r + 1) * cell + gap, bar, bar);
      } else if (style === "ticks") {
        var th = Math.max(2, v * h);
        c.fillRect(x2, (h - th) / 2, bar, th);
      } else {
        var bh = Math.max(bar, v * h), y2 = (h - bh) / 2, rad = bar / 2;
        c.beginPath();
        if (c.roundRect) c.roundRect(x2, y2, bar, bh, rad); else c.rect(x2, y2, bar, bh);
        c.fill();
      }
    }
  }

  /* ---------- keeping the page in step ---------- */
  function refresh() {
    var playing = !!current && !audio.paused;
    body.classList.toggle("is-playing", playing);
    body.classList.toggle("has-track", !!current);
    body.setAttribute("data-now", current ? current.id : "");

    players.forEach(function (p) {
      var t = p.track, mine = current === t;
      p.el.classList.toggle("is-current", mine);
      p.el.classList.toggle("is-playing", mine && playing);
      p.el.classList.toggle("is-missing", t.state === "missing");
      if (p.btn) {
        p.btn.disabled = t.state === "missing";
        p.btn.setAttribute("aria-label", (mine && playing ? "Pause " : "Play ") + t.title);
      }
      if (p.dur) p.dur.textContent = fmt(t.dur);
      paint(p);
    });

    $all("[data-play]").forEach(function (b) {
      var t = byId[b.getAttribute("data-play")];
      if (!t) return;
      /* a key that plays a whole genre stays lit for every track of that genre */
      var mine = current === t || (!!current && b.getAttribute("data-queue") === "genre" && current.genre === t.genre);
      b.classList.toggle("is-playing", mine && playing);
      b.classList.toggle("is-missing", t.state === "missing");
      b.disabled = t.state === "missing";
      var card = b.closest("[data-card]");
      if (card) {
        card.classList.toggle("is-playing", mine && playing);
        card.classList.toggle("is-missing", t.state === "missing");
      }
      if (!b.hasAttribute("data-keep-label")) b.setAttribute("aria-label", (mine && playing ? "Pause " : "Play ") + t.title);
    });
    $all("[data-dur]").forEach(function (s) {
      var t = byId[s.getAttribute("data-dur")];
      if (t) s.textContent = t.state === "missing" ? "soon" : fmt(t.dur);
    });
    $all("[data-genre-info]").forEach(function (s) {
      var g = s.getAttribute("data-genre-info");
      var list = TRACKS.filter(function (t) { return t.genre === g; });
      var ok = list.filter(function (t) { return t.state !== "missing"; });
      if (!ok.length) { s.textContent = "Track coming soon"; return; }
      var total = ok.reduce(function (a, t) { return a + (t.dur || 0); }, 0);
      s.textContent = ok.length + (ok.length === 1 ? " track" : " tracks") + " · " + fmt(total);
    });
    $all("[data-reel]").forEach(function (b) { b.classList.toggle("is-playing", playing && reel); });
    refreshDock(playing);
  }

  function paint(p) {
    var mine = current === p.track;
    var prog = mine && p.track.dur ? Math.min(1, audio.currentTime / p.track.dur) : 0;
    if (p.cur) p.cur.textContent = fmt(mine ? audio.currentTime : 0);
    if (p.wave) {
      p.wave.setAttribute("aria-valuemin", "0");
      p.wave.setAttribute("aria-valuemax", String(Math.round(p.track.dur || 0)));
      p.wave.setAttribute("aria-valuenow", String(Math.round(mine ? audio.currentTime : 0)));
      p.wave.setAttribute("aria-valuetext", fmt(mine ? audio.currentTime : 0) + " of " + fmt(p.track.dur));
    }
    p.el.style.setProperty("--progress", prog.toFixed(4));
    draw(p.canvas, p.track, prog, p.el);
  }

  /* ---------- now-playing dock (home page) ---------- */
  var ICO = {
    play: '<svg class="ico ico-play" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.6 2.3v11.4L14 8z"/></svg>',
    pause: '<svg class="ico ico-pause" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.6 2.6h3.1v10.8H3.6zM9.3 2.6h3.1v10.8H9.3z"/></svg>',
    prev: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.8 2.6h2.4v10.8H2.8zM13.6 2.6v10.8L6 8z"/></svg>',
    next: '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.8 2.6h2.4v10.8h-2.4zM2.4 2.6v10.8L10 8z"/></svg>'
  };
  function buildDock(el) {
    el.innerHTML =
      '<div class="he-dock-keys">' +
      '<button class="he-dock-btn he-dock-prev" type="button" aria-label="Previous track"><span class="key-cap">' + ICO.prev + '</span></button>' +
      '<button class="he-play he-dock-play" type="button" aria-label="Play"><span class="key-cap">' + ICO.play + ICO.pause + '</span></button>' +
      '<button class="he-dock-btn he-dock-next" type="button" aria-label="Next track"><span class="key-cap">' + ICO.next + '</span></button>' +
      '</div>' +
      '<a class="he-dock-meta" href="#"><span class="he-dock-title"></span><span class="he-dock-genre"></span></a>' +
      '<div class="he-wave" tabindex="0" role="slider" aria-label="Seek"><canvas></canvas></div>' +
      '<span class="he-time"><span class="he-cur">0:00</span> / <span class="he-dur">0:00</span></span>';
    dock = {
      el: el, play: $(".he-dock-play", el), title: $(".he-dock-title", el), genre: $(".he-dock-genre", el),
      meta: $(".he-dock-meta", el), wave: $(".he-wave", el), canvas: $("canvas", el),
      cur: $(".he-cur", el), dur: $(".he-dur", el)
    };
    dock.play.addEventListener("click", function () { if (current) toggle(current.id); });
    $(".he-dock-prev", el).addEventListener("click", function () { if (!queue) queue = TRACKS.map(function (t) { return t.id; }); step(-1); });
    $(".he-dock-next", el).addEventListener("click", function () { if (!queue) queue = TRACKS.map(function (t) { return t.id; }); step(1); });
    bindSeek(dock.wave, function () { return current; });
  }
  function refreshDock(playing) {
    if (!dock) return;
    dock.el.classList.toggle("is-open", !!current);
    dock.el.classList.toggle("is-playing", playing);
    if (!current) return;
    var g = genreOf(current);
    dock.title.textContent = current.title;
    dock.genre.textContent = g ? g.name : "";
    dock.meta.setAttribute("href", g ? g.page : "#");
    dock.play.setAttribute("aria-label", (playing ? "Pause " : "Play ") + current.title);
    dock.dur.textContent = fmt(current.dur);
    paintDock();
  }
  function paintDock() {
    if (!dock || !current) return;
    var prog = current.dur ? Math.min(1, audio.currentTime / current.dur) : 0;
    dock.cur.textContent = fmt(audio.currentTime);
    draw(dock.canvas, current, prog, dock.el);
  }

  /* ---------- the loop: progress + loudness ---------- */
  var vuA = 0, vuB = 0, lastSig = "", wasResting = null;
  var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function tick() {
    var target = 0;
    if (current && !audio.paused) {
      var env = PEAKS[current.id] && PEAKS[current.id].e;
      if (env && env.length) {
        var pos = audio.currentTime * 20, i = Math.floor(pos), f = pos - i;
        var a = env[Math.min(env.length - 1, i)] || 0, b = env[Math.min(env.length - 1, i + 1)] || 0;
        target = (a + (b - a) * f) / 99;
      }
      players.forEach(function (p) { if (p.track === current) paint(p); });
      paintDock();
    } else if (!calm) {
      /* at rest the page moves quietly to its own track, without sound, so no dial stands still */
      var rest = PEAKS[body.getAttribute("data-rest") || (players[0] && players[0].track && players[0].track.id)];
      if (rest && rest.e && rest.e.length) target = (rest.e[Math.floor(performance.now() / 50 + rest.e.length * 0.4) % rest.e.length] || 0) / 99 * 0.6; /* starts in the thick of it, not on a quiet intro */
    }
    var resting = !calm && audio.paused;
    if (resting !== wasResting) { wasResting = resting; body.classList.toggle("is-resting", resting); }
    level += (target - level) * (target > level ? 0.45 : 0.12);
    if (level < 0.002) level = 0;
    /* meter needles have weight: they swing up and fall back slower than the signal */
    vuA += (level - vuA) * (level > vuA ? 0.15 : 0.06);
    var wob = level * (0.93 + 0.07 * Math.sin(performance.now() / 610));
    vuB += (wob - vuB) * (wob > vuB ? 0.12 : 0.05);
    if (vuA < 0.001) vuA = 0;
    if (vuB < 0.001) vuB = 0;
    var sig = level.toFixed(3) + "|" + vuA.toFixed(3) + "|" + vuB.toFixed(3);
    if (sig !== lastSig) {
      lastSig = sig;
      root.style.setProperty("--level", level.toFixed(3));
      root.style.setProperty("--vu", vuA.toFixed(4));
      root.style.setProperty("--vu2", vuB.toFixed(4));
    }
    window.HE_LEVEL = level;
    requestAnimationFrame(tick);
  }

  /* ---------- genre nav ---------- */
  function buildNav(nav) {
    var id = nav.getAttribute("data-genre");
    var i = GENRES.map(function (g) { return g.id; }).indexOf(id);
    if (i < 0) return;
    var prev = GENRES[(i - 1 + GENRES.length) % GENRES.length];
    var next = GENRES[(i + 1) % GENRES.length];
    nav.setAttribute("aria-label", "Genres");
    nav.innerHTML =
      '<a class="he-nav-prev" href="' + prev.page + '"><span aria-hidden="true">&larr;</span> ' + prev.name + "</a>" +
      '<a class="he-nav-all" href="index.html#genres">All genres</a>' +
      '<a class="he-nav-next" href="' + next.page + '">' + next.name + ' <span aria-hidden="true">&rarr;</span></a>';
  }

  /* ---------- contact ---------- */
  function buildContact() {
    $all("[data-contact-email]").forEach(function (a) {
      if (CONTACT.email) { a.setAttribute("href", "mailto:" + CONTACT.email); a.hidden = false; }
      else a.hidden = true;
    });
    $all("[data-contact-youtube]").forEach(function (a) {
      if (CONTACT.youtube) a.setAttribute("href", CONTACT.youtube); else a.hidden = true;
    });
  }

  /* ---------- VU meter: <div class="he-vu"></div> ---------- */
  function buildVU(el, n) {
    var R = 112, cx = 100, cy = 150, sweep = 44;
    function pt(f, r) {
      var a = (-sweep + 2 * sweep * f) * Math.PI / 180;
      return [(cx + r * Math.sin(a)).toFixed(2), (cy - r * Math.cos(a)).toFixed(2)];
    }
    function arc(f0, f1, r) {
      var a = pt(f0, r), b = pt(f1, r);
      return "M" + a[0] + " " + a[1] + " A" + r + " " + r + " 0 0 1 " + b[0] + " " + b[1];
    }
    /* where the marks sit on a real VU face: the scale is not even */
    var marks = [[0, "20"], [0.185, "10"], [0.31, "7"], [0.42, "5"], [0.55, "3"], [0.63, ""], [0.715, ""], [0.8, "0"], [0.87, ""], [0.935, ""], [1, "3"]];
    var s = "";
    marks.forEach(function (m) {
      var hot = m[0] > 0.8 ? " vu-hot" : "", a = pt(m[0], R), b = pt(m[0], R + (m[1] ? 8 : 5)), t = pt(m[0], R + 16);
      s += '<line class="vu-tick' + hot + '" x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '"/>';
      if (m[1]) s += '<text class="vu-num' + hot + '" x="' + t[0] + '" y="' + t[1] + '">' + m[1] + "</text>";
    });
    var minus = pt(0.03, R - 10), plus = pt(0.97, R - 10);
    el.setAttribute("aria-hidden", "true");
    el.classList.add(n % 2 ? "he-vu--b" : "he-vu--a");
    el.innerHTML =
      '<svg viewBox="0 0 200 124" preserveAspectRatio="xMidYMid slice">' +
      '<path class="vu-arc" d="' + arc(0, 0.8, R) + '"/>' +
      '<path class="vu-red" d="' + arc(0.8, 1, R + 2.2) + '"/>' + s +
      '<text class="vu-num" x="' + minus[0] + '" y="' + minus[1] + '">&#8722;</text>' +
      '<text class="vu-num vu-hot" x="' + plus[0] + '" y="' + plus[1] + '">+</text>' +
      '<text class="vu-txt" x="100" y="90">VU</text>' +
      '<g class="vu-sh"><line class="vu-needle vu-needle-sh" x1="100" y1="150" x2="100" y2="27"/></g>' +
      '<line class="vu-needle" x1="100" y1="150" x2="100" y2="27"/>' +
      '<path class="vu-cover" d="M0 124V110H66Q100 94 134 110H200V124Z"/>' +
      '<path class="vu-cover-hi" d="M0 110H66Q100 94 134 110H200"/></svg>';
  }
  $all(".he-vu").forEach(buildVU);

  /* ---------- start ---------- */
  $all(".he-player[data-track]").forEach(buildPlayer);
  $all("[data-play]").forEach(function (b) {
    var t = byId[b.getAttribute("data-play")];
    if (!t) return;
    probe(t);
    b.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var g = b.getAttribute("data-queue");
      reel = false;
      queue = g === "genre" ? TRACKS.filter(function (x) { return x.genre === t.genre; }).map(function (x) { return x.id; }) : null;
      toggle(g === "genre" && current && current.genre === t.genre ? current.id : t.id);
    });
  });
  $all("[data-reel]").forEach(function (b) {
    TRACKS.forEach(probe);
    b.addEventListener("click", function () {
      if (reel && current) { toggle(current.id); return; }
      reel = true;
      queue = TRACKS.map(function (t) { return t.id; });
      var ids = available(queue);
      if (ids.length) play(ids[0]);
    });
  });
  $all("[data-genre-info]").forEach(function () { TRACKS.forEach(probe); });
  var dockEl = $(".he-dock");
  if (dockEl) buildDock(dockEl);
  $all(".he-nav[data-genre]").forEach(buildNav);
  buildContact();

  document.addEventListener("keydown", function (ev) {
    if (ev.code !== "Space" || ev.target.closest("button,a,input,textarea,[role=slider]")) return;
    var id = current ? current.id : available(pageTrackIds())[0];
    if (id) { ev.preventDefault(); toggle(id); }
  });
  var rz;
  window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(refresh, 80); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);

  refresh();
  requestAnimationFrame(tick);

  /* ---------- opening pages without stopping the music ----------
     Opening a genre page plays its music, or lets it run on if it is already playing.
     The address, the back button and reloading work as on any other site. */
  var HOME = "index.html", VERSION = "5", homeScroll = 0, homeTitle = document.title;
  function fileOf(path) { return path.split(/[?#]/)[0].split("/").pop() || HOME; }
  function known(page) { return page === HOME || GENRES.some(function (g) { return g.page === page; }); }
  var own = fileOf(location.pathname);
  function soundFor(page) {
    var g = GENRES.filter(function (x) { return x.page === page; })[0];
    if (!g || (current && current.genre === g.id && !audio.paused)) return;
    queue = null; reel = false;
    if (current && current.genre === g.id) { play(current.id); return; }
    var first = TRACKS.filter(function (t) { return t.genre === g.id && t.state !== "missing"; })[0];
    if (first) play(first.id);
  }
  function go(page, hash, push) {
    if (page === (shown ? shown.page : own)) return;
    soundFor(page); /* first, while the tap still counts */
    queue = null; reel = false;
    if (push) history.pushState(null, "", page + (hash || ""));
    if (shown) {
      try { shown.frame.contentWindow.HE.unwire(); } catch (e) {}
      shown.frame.remove();
    } else homeScroll = window.pageYOffset;
    if (page === own) {
      shown = null;
      root.classList.remove("he-covered");
      document.title = homeTitle;
      var at = hash && document.getElementById(hash.slice(1));
      if (at) at.scrollIntoView(); else window.scrollTo({ top: push ? 0 : homeScroll, behavior: "instant" });
      window.dispatchEvent(new Event("resize"));
      refresh();
      held.splice(0).forEach(function (fn) { nativeRaf(fn); });
      return;
    }
    var f = document.createElement("iframe");
    f.className = "he-page";
    f.title = "Human Error";
    f.allow = "autoplay";
    f.addEventListener("load", function () {
      try { document.title = f.contentDocument.title; f.contentWindow.focus(); } catch (e) {}
    });
    f.src = page + "?v=" + VERSION + (hash || "");
    shown = { page: page, frame: f };
    root.classList.add("he-covered");
    body.appendChild(f);
  }
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest && ev.target.closest("a[href]");
    if (!a || ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || a.target === "_blank") return;
    if (a.origin !== location.origin || a.getAttribute("href").charAt(0) === "#" || !known(fileOf(a.pathname))) return;
    ev.preventDefault();
    (host ? host.go : go)(fileOf(a.pathname), a.hash, true);
  });
  if (!host) window.addEventListener("popstate", function () {
    var page = fileOf(location.pathname);
    if (known(page)) go(page, "", false);
  });

  /* ---------- knob: HE.knob(el, { metal, scale, time, touch, get, move, done }) ----------
     time: true marks the scale in minutes and seconds: call el.setTime(seconds) with the track length.
     touch: true lets a finger turn it anywhere, "cap" only on the knob itself so the page still scrolls.
     Draws a knob in el. Its position is the CSS variable --p (0 to 1) on el or any parent.
     With get/move/done it can be turned by hand: get() gives the start position (null = locked),
     move(v) runs while it turns, done(v) when it is let go (v is null if it was not turned). */
  var knobDefs = false;
  function kAt(r, deg) { var a = deg * Math.PI / 180; return (70 + r * Math.sin(a)).toFixed(2) + " " + (70 - r * Math.cos(a)).toFixed(2); }
  function knob(el, o) {
    o = o || {};
    if (!knobDefs) {
      knobDefs = true;
      var holder = document.createElement("div");
      holder.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
        '<filter id="he-k-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.2"/></filter>' +
        '<filter id="he-k-soft2" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.6"/></filter>' +
        '<clipPath id="he-k-clip"><circle cx="70" cy="70" r="24.5"/></clipPath>' +
        '<linearGradient id="he-k-skirt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#474747"/><stop offset=".42" stop-color="#1d1d1d"/><stop offset="1" stop-color="#060606"/></linearGradient>' +
        '<linearGradient id="he-k-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></linearGradient>' +
        '<linearGradient id="he-k-grip" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>' +
        '<radialGradient id="he-k-gloss" cx=".36" cy=".24" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".18" stop-color="#fff" stop-opacity=".3"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></radialGradient>' +
        '<radialGradient id="he-k-edge"><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset=".93" stop-color="#fff" stop-opacity=".4"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>' +
        '</defs></svg>';
      body.appendChild(holder.firstChild);
    }
    var s = '<svg viewBox="' + (o.scale === false ? "23 23 94 104" : "0 0 140 140") + '" focusable="false">', i, xy;
    if (o.time) s += '<path class="k-arc-bg" d="M' + kAt(44, -135) + "A44 44 0 1 1 " + kAt(44, 135) + '"/><path class="k-arc" pathLength="1" d="M' + kAt(44, -135) + "A44 44 0 1 1 " + kAt(44, 135) + '"/><g class="k-scale"></g>';
    else if (o.scale !== false) {
      s += '<g class="k-scale">';
      for (i = 0; i <= 20; i++) s += '<path class="' + (i % 2 ? "k-min" : "k-maj") + '" d="M' + kAt(46.5, -135 + i * 13.5) + "L" + kAt(i % 2 ? 49.5 : 52.5, -135 + i * 13.5) + '"/>';
      for (i = 0; i <= 10; i++) { xy = kAt(60.5, -135 + i * 27).split(" "); s += '<text x="' + xy[0] + '" y="' + xy[1] + '">' + i + "</text>"; }
      s += "</g>";
    }
    s += '<ellipse cx="71" cy="80" rx="41" ry="40" fill="#000" opacity=".62" filter="url(#he-k-soft)"/>' +
      '<circle cx="70" cy="70" r="40.6" fill="#040404"/><circle cx="70" cy="70" r="40" fill="url(#he-k-skirt)"/>' +
      '<circle cx="70" cy="70" r="39.3" fill="none" stroke="url(#he-k-rim)" stroke-width="1.3"/>' +
      '<g class="k-turn"><circle cx="70" cy="70" r="31.7" fill="#060606"/><circle cx="70" cy="70" r="30.6" fill="#1e1e1e"/>' +
      '<circle class="k-knurl" cx="70" cy="70" r="28.7"/><path class="k-ptr" d="M70 ' + (o.metal ? 27 : 32.8) + 'V38.6"/>' +
      (o.metal ? "" : '<circle class="k-cap" cx="70" cy="70" r="24.5"/><path class="k-line" d="M70 47.5V60.5"/>') + "</g>" +
      '<circle cx="70" cy="70" r="30.6" fill="url(#he-k-grip)"/>';
    if (o.metal) {
      s += '<circle cx="70" cy="70" r="24.5" fill="#b9b9b9"/><g clip-path="url(#he-k-clip)"><g filter="url(#he-k-soft2)">';
      [[-42, 15, "#fff", 0.95], [138, 15, "#fff", 0.9], [48, 20, "#3f3f3f", 0.7], [228, 20, "#3f3f3f", 0.7]].forEach(function (w) {
        s += '<path d="M70 70L' + kAt(44, w[0] - w[1]) + "L" + kAt(44, w[0] + w[1]) + 'Z" fill="' + w[2] + '" opacity="' + w[3] + '"/>';
      });
      s += "</g></g>";
      for (i = 4; i < 24; i += 3.4) s += '<circle cx="70" cy="70" r="' + i.toFixed(1) + '" fill="none" stroke="#000" stroke-opacity=".08" stroke-width=".6"/>';
      s += '<circle cx="70" cy="70" r="24.5" fill="url(#he-k-edge)"/>';
    } else s += '<circle cx="70" cy="70" r="24.5" fill="url(#he-k-gloss)"/>';
    el.classList.add("he-knob");
    el.innerHTML = s + '<circle cx="70" cy="70" r="24.5" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="1.1"/></svg>';
    if (o.time) el.setTime = function (sec) {
      var out = "", step = sec > 150 ? 30 : 15, t, xy, deg;
      var mark = function (t) { deg = -135 + t / sec * 270; xy = kAt(62.5, deg).split(" "); out += '<path class="k-maj" d="M' + kAt(47, deg) + "L" + kAt(52.5, deg) + '"/><text x="' + xy[0] + '" y="' + xy[1] + '">' + Math.floor(t / 60) + ":" + ("0" + Math.round(t % 60)).slice(-2) + "</text>"; };
      sec = Math.round(sec);
      for (t = step / 3; t < sec; t += step / 3) if (t % step) out += '<path class="k-min" d="M' + kAt(47, -135 + t / sec * 270) + "L" + kAt(50, -135 + t / sec * 270) + '"/>';
      for (t = 0; t < sec; t += step) if ((sec - t) / sec * 270 > 22) mark(t);
      mark(sec);
      el.querySelector(".k-scale").innerHTML = out;
    };
    if (!o.get) return;

    el.classList.add("is-live");
    var cap = null;
    if (o.touch === "cap") { cap = document.createElement("i"); cap.className = "k-grab"; el.appendChild(cap); }
    else if (o.touch) el.classList.add("is-touch");
    var drag = null;
    function where(ev) {
      var r = el.getBoundingClientRect(), dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
      return Math.sqrt(dx * dx + dy * dy) < r.width * 0.07 ? null : Math.atan2(dx, -dy) * 180 / Math.PI;
    }
    el.addEventListener("pointerdown", function (ev) {
      if ((ev.pointerType === "touch" && (!o.touch || (cap && ev.target !== cap))) || ev.button) return;
      var v = o.get();
      if (v == null) return;
      ev.preventDefault();
      drag = { v: v, last: where(ev), moved: false };
      try { el.setPointerCapture(ev.pointerId); } catch (e) {}
      el.classList.add("is-drag");
    });
    el.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      var a = where(ev);
      if (a == null) return;
      if (drag.last == null) { drag.last = a; return; }
      var d = a - drag.last;
      if (d > 180) d -= 360; else if (d < -180) d += 360;
      drag.last = a;
      drag.v = Math.max(0, Math.min(1, drag.v + d / 270));
      drag.moved = true;
      if (o.move) o.move(drag.v);
    });
    function end() {
      if (!drag) return;
      var d = drag; drag = null;
      el.classList.remove("is-drag");
      if (o.done) o.done(d.moved ? d.v : null);
    }
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }
  /* some phones do not let a page set the volume: pages can hide or lock their volume knob */
  var canVolume = (function () { try { var a = document.createElement("audio"); a.volume = 0.5; return a.volume === 0.5; } catch (e) { return false; } })();
  if (!canVolume) root.classList.add("he-no-volume");

  window.HE = {
    go: host ? null : go, unwire: unwire,
    sync: function (id) { current = byId[id] || null; },
    play: play, toggle: toggle, audio: audio, current: function () { return current; }, knob: knob, icons: ICO, canVolume: canVolume };
})();
