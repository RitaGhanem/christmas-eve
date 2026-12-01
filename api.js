// Data layer: talks to Supabase, or to a fake in-browser backend when config.js is empty (demo mode).
(function () {
  const C = window.XMAS_CONFIG || {};
  const DEMO = !C.SUPABASE_URL;
  let sb = null;
  if (!DEMO) sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { auth: { persistSession: false } });

  async function rpc(fn, args) {
    const { data, error } = await sb.rpc(fn, args || {});
    if (error) throw error;
    return data;
  }

  // ---------------- image compression (runs on the phone before upload) ----------------
  function loadImg(file) {
    return new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = URL.createObjectURL(file);
    });
  }
  function toBlob(c, type, q) { return new Promise(r => c.toBlob(r, type, q)); }
  async function shrink(file, maxEdge, quality) {
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { src = await loadImg(file); }
    const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
    const s = Math.min(1, maxEdge / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    let b = await toBlob(c, 'image/webp', quality);
    if (!b || b.type !== 'image/webp') b = await toBlob(c, 'image/jpeg', quality); // older iPhones can't make WebP
    return b;
  }
  async function compress(file) {
    let full = await shrink(file, 1600, 0.72);
    if (full.size > 450000) full = await shrink(file, 1280, 0.62);
    if (full.size > 580000) full = await shrink(file, 1024, 0.55);
    const thumb = await shrink(file, 420, 0.6);
    return { full, thumb };
  }
  const ext = b => (b.type === 'image/webp' ? 'webp' : 'jpg');
  const rid = () => Math.random().toString(36).slice(2, 8);

  // ---------------- real backend ----------------
  const real = {
    me: t => rpc('xmas_me', { p_token: t }),
    claim: (t, n) => rpc('xmas_claim_tree', { p_token: t, p_num: n }),
    unclaim: (t, n) => rpc('xmas_unclaim_tree', { p_token: t, p_num: n }),
    setChallenge: (t, d) => rpc('xmas_set_challenge', { p_token: t, p_done: d }),
    setLang: (t, l) => rpc('xmas_set_lang', { p_token: t, p_lang: l }),
    board: () => rpc('xmas_board'),
    photos: () => rpc('xmas_photos', { p_limit: 150 }),
    deletePhoto: (t, id) => rpc('xmas_delete_photo', { p_token: t, p_id: id }),
    admin: (k, a, args) => rpc('xmas_admin', { p_key: k, p_action: a, p_args: args || {} }),
    url: p => `${C.SUPABASE_URL}/storage/v1/object/public/${C.BUCKET}/${p}`,
    async upload(t, me, file, caption) {
      const { full, thumb } = await compress(file);
      const base = `${me.id}/${Date.now()}-${rid()}`;
      const p1 = `${base}.${ext(full)}`, p2 = `${base}_t.${ext(thumb)}`;
      const st = sb.storage.from(C.BUCKET);
      let r = await st.upload(p1, full, { contentType: full.type, cacheControl: '31536000', upsert: false });
      if (r.error) throw r.error;
      r = await st.upload(p2, thumb, { contentType: thumb.type, cacheControl: '31536000', upsert: false });
      if (r.error) throw r.error;
      return rpc('xmas_add_photo', { p_token: t, p_path: p1, p_thumb: p2, p_caption: caption || null });
    }
  };

  // ---------------- demo backend (localStorage) ----------------
  const NAMES = ['Georges','Minoda','Grace','Chris','Michel','Rima','Maritta','Jackie','Miguel','Maroun','Manal','Karl','Marc'];
  const HOUSE = ['Maroun','Manal','Karl','Marc'];
  function dload() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem('xmas_demo')); } catch (e) {}
    if (d) return d;
    d = { open: true, total: 100, pts: 5, players: NAMES.map((n, i) => ({
            id: 'p' + i, token: n.toLowerCase(), name: n, eligible: !HOUSE.includes(n), lang: 'en',
            challenge_en: 'Demo challenge: get three people to say “Ho ho ho!” without asking them to.',
            challenge_ar: 'تحدٍّ تجريبي: اجعل ثلاثة أشخاص يقولون «هو هو هو!» من دون أن تطلب منهم.',
            challenge_done: i % 4 === 1 })),
          trees: [], photos: [], pid: 1 };
    const now = Date.now();
    for (let n = 1; n <= 37; n++) d.trees.push({ num: n * 2 + (n % 3), pid: 'p' + ((n * 7) % 13), at: now - (40 - n) * 60000 });
    d.trees = d.trees.filter(t => t.num <= 100);
    dsave(d); return d;
  }
  function dsave(d) { try { localStorage.setItem('xmas_demo', JSON.stringify(d)); } catch (e) {} }
  const wait = v => new Promise(r => setTimeout(() => r(v), 120));
  function dataUrl(b) { return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }

  const demo = {
    async me(t) {
      const d = dload(); const p = d.players.find(x => x.token === t) || (t === 'demo' ? d.players[0] : null);
      if (!p) return wait(null);
      return wait(Object.assign({}, p, { trees: d.trees.filter(x => x.pid === p.id).sort((a, b) => b.at - a.at).map(x => x.num),
        tree_count: d.total, challenge_points: d.pts, game_open: d.open, _token: p.token }));
    },
    async claim(t, n) {
      const d = dload(); const p = d.players.find(x => x.token === t) || d.players[0];
      if (!d.open) return wait({ ok: false, error: 'closed' });
      if (n < 1 || n > d.total) return wait({ ok: false, error: 'invalid' });
      const ex = d.trees.find(x => x.num === n);
      if (ex) return wait({ ok: false, error: 'taken', by: d.players.find(x => x.id === ex.pid).name });
      d.trees.push({ num: n, pid: p.id, at: Date.now() }); dsave(d); return wait({ ok: true });
    },
    async unclaim(t, n) {
      const d = dload(); const p = d.players.find(x => x.token === t) || d.players[0];
      const before = d.trees.length;
      d.trees = d.trees.filter(x => !(x.num === n && x.pid === p.id && Date.now() - x.at < 600000));
      dsave(d); return wait({ ok: d.trees.length < before });
    },
    async setChallenge(t, v) { const d = dload(); const p = d.players.find(x => x.token === t) || d.players[0]; p.challenge_done = v; dsave(d); return wait({ ok: true }); },
    async setLang() { return wait(null); },
    async board() {
      const d = dload();
      const pl = d.players.map((p, i) => { const trees = d.trees.filter(x => x.pid === p.id).length;
        return { id: p.id, name: p.name, eligible: p.eligible, challenge: p.challenge_done, trees, score: trees + (p.challenge_done ? d.pts : 0), sort: i }; })
        .sort((a, b) => b.score - a.score || a.sort - b.sort);
      const recent = d.trees.slice().sort((a, b) => b.at - a.at).slice(0, 6)
        .map(x => ({ name: d.players.find(p => p.id === x.pid).name, num: x.num, at: new Date(x.at).toISOString() }));
      return wait({ players: pl, found: d.trees.length, total: d.total, game_open: d.open, recent });
    },
    async photos() {
      const d = dload();
      return wait(d.photos.filter(p => !p.hidden).slice().reverse().map(p => Object.assign({}, p, { name: d.players.find(x => x.id === p.player_id).name })));
    },
    async deletePhoto(t, id) { const d = dload(); const ph = d.photos.find(p => p.id === id); if (ph) ph.hidden = true; dsave(d); return wait({ ok: true }); },
    url: p => p,
    async upload(t, me, file, caption) {
      const { thumb } = await compress(file);
      const d = dload(); const u = await dataUrl(thumb);
      d.photos.push({ id: d.pid++, path: u, thumb: u, caption: caption || null, at: new Date().toISOString(), player_id: me.id });
      d.photos = d.photos.slice(-12); // keep demo storage tiny
      dsave(d); return { ok: true };
    },
    async admin(k, a, args) {
      if (k !== 'demo') return { ok: false, error: 'forbidden' };
      const d = dload(); args = args || {};
      if (a === 'players') return d.players.map(p => Object.assign({}, p, { trees: d.trees.filter(x => x.pid === p.id).map(x => x.num).sort((a, b) => a - b) }));
      const p = d.players.find(x => x.id === args.id);
      if (a === 'set_challenge') p.challenge_done = args.done;
      if (a === 'set_eligible') p.eligible = args.eligible;
      if (a === 'release_tree') d.trees = d.trees.filter(x => x.num !== +args.num);
      if (a === 'give_tree') { d.trees = d.trees.filter(x => x.num !== +args.num); d.trees.push({ num: +args.num, pid: args.id, at: Date.now() }); }
      if (a === 'hide_photo') { const ph = d.photos.find(x => x.id === args.id); if (ph) ph.hidden = true; }
      if (a === 'set_open') d.open = args.open;
      if (a === 'reset_game') { d.trees = []; d.players.forEach(x => x.challenge_done = false); }
      dsave(d); return { ok: true };
    }
  };

  window.XMAS = Object.assign({ DEMO, _compress: compress }, DEMO ? demo : real);
})();
