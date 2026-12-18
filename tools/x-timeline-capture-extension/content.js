/**
 * content.js — runs on x.com pages (isolated world). Same-origin fetch to X's GraphQL API carries
 * the page's own session cookies; nothing is read out or stored. background.js drives it page by page.
 */
(function () {
  if (globalThis.__xcapContent) return;
  globalThis.__xcapContent = true;
  const C = globalThis.XCap;
  let meta = null; // { [op]: {q, fs, ft} }, scraped lazily from X's bundle (ids rotate)

  const XWEB_ROUTES = {
    UserOriginalsTimeline: '/$username/_profile/',
    UserRepliesTimeline: '/$username/_profile/with_replies',
    UserRepostsTimeline: '/$username/_profile/reposts',
    UserArticlesTweets: '/$username/_profile/articles',
  };

  async function fetchText(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status} fetching ${url}`);
    return r.text();
  }

  async function loadXWebMeta(entryUrl) {
    const base = entryUrl.replace(/[^/]+$/, '');
    const entryJs = await fetchText(entryUrl);
    const topChunks = [
      ...new Set(
        [...entryJs.matchAll(/["'`](?:\.\/)?(assets\/[^"'`]+\.js)["'`]/g)].map((x) => x[1])
      ),
    ];
    const startupFile = topChunks.find(
      (f) => /^assets\/startup-/.test(f) && !f.includes('vendor') && !f.includes('dynamic')
    );
    const dynamicFile = topChunks.find((f) => /^assets\/startup-dynamic-/.test(f));
    if (!startupFile || !dynamicFile) throw new Error('could not locate x-web startup chunks');

    const [startupJs, dynamicJs] = await Promise.all([
      fetchText(base + startupFile),
      fetchText(base + dynamicFile),
    ]);
    const m = { UserByScreenName: C.parseOperationMeta(startupJs, 'UserByScreenName') };

    await Promise.all(
      Object.entries(XWEB_ROUTES).map(async ([op, routePath]) => {
        const routeIdx = dynamicJs.indexOf(`\`${routePath}\``);
        if (routeIdx < 0) return;
        const win = dynamicJs.slice(Math.max(0, routeIdx - 220), routeIdx);
        const loaderFile = [...win.matchAll(/import\([`"']\.\/([^`"']+\.js)[`"']\)/g)].at(-1)?.[1];
        if (!loaderFile) return;
        const loaderJs = await fetchText(base + 'assets/' + loaderFile);
        const compFile = loaderJs.match(/import\([`"']\.\/([^`"']+\.js)[`"']\)/)?.[1];
        const compJs = compFile ? await fetchText(base + 'assets/' + compFile) : loaderJs;
        const qChunks = [...compJs.matchAll(/from\s*["']\.\/([^"']+\.js)["']/g)]
          .map((x) => x[1])
          .filter((f) => !f.startsWith('startup') && f !== loaderFile);
        for (const qf of qChunks) {
          const qJs = await fetchText(base + 'assets/' + qf);
          const parsed = C.parseOperationMeta(qJs, op);
          if (parsed) {
            m[op] = parsed;
            break;
          }
        }
      })
    );
    return m;
  }

  async function loadMeta() {
    if (meta) return meta;
    const scriptSrcs = [...document.querySelectorAll('script[src]')].map((s) => s.src);
    const main = scriptSrcs.find((s) => /client-web\/main\./.test(s));
    if (main) {
      const js = await fetchText(main);
      const m = { UserByScreenName: C.parseOperationMeta(js, 'UserByScreenName') };
      for (const op of Object.values(C.OPS)) m[op] = C.parseOperationMeta(js, op);
      if (!m[C.OP] || !m.UserByScreenName)
        throw new Error('could not read GraphQL ids from X bundle (X changed its bundle?)');
      meta = m;
      return meta;
    }
    const linkHrefs = [...document.querySelectorAll('link[rel="modulepreload"][href]')].map(
      (l) => l.href
    );
    const xwebEntry = [...scriptSrcs, ...linkHrefs].find((s) => /\/x-web\/.*entry-client/.test(s));
    if (!xwebEntry) throw new Error('x.com main bundle not found on this page');
    const m = await loadXWebMeta(xwebEntry);
    if (!m[C.OP] || !m.UserByScreenName)
      throw new Error('could not read GraphQL ids from x-web bundle (X changed its bundle?)');
    meta = m;
    return meta;
  }

  const ct0 = () => (document.cookie.match(/ct0=([^;]+)/) || [])[1];

  async function gql(op, vars) {
    const m = await loadMeta();
    if (!m[op]) throw new Error(`X no longer exposes ${op} (bundle changed?)`);
    const r = await fetch(C.buildUrl(op, m[op], m[op], vars, !!ct0()), {
      credentials: 'include',
      headers: {
        authorization: 'Bearer ' + C.BEARER,
        'x-csrf-token': ct0(),
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
      },
    });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {}
    return {
      status: r.status,
      json,
      snippet: text.slice(0, 120),
      resetAt: Number(r.headers.get('x-rate-limit-reset')) || null,
    };
  }

  async function fetchPage({ handle, userId, cursor, stream }) {
    if (!ct0()) return { error: 'login-required' };
    const m = await loadMeta();
    const isXWeb = m.UserByScreenName?.mode === 'xweb';
    let statusesCount = null;
    if (!userId) {
      const u = await gql(
        'UserByScreenName',
        isXWeb
          ? { screenName: handle, withIdentity: false }
          : { screen_name: handle, withSafetyModeUserFields: true }
      );
      if (u.status === 429) return { status: 429, resetAt: u.resetAt };
      const ures = u.json?.data?.user_result_by_screen_name?.result ?? u.json?.data?.user?.result;
      userId = ures?.rest_id;
      // X moved the total-post counter: legacy.statuses_count is gone, it is now tweet_counts.tweets
      statusesCount = ures?.tweet_counts?.tweets ?? ures?.legacy?.statuses_count ?? null;
      if (!userId) return { error: `unresolved handle @${handle} (HTTP ${u.status})` };
    }
    const op = C.OPS[stream || 'main'];
    const vars = isXWeb
      ? {
          screenName: handle,
          count: 100,
          cursor: cursor || null,
          ...(op === 'UserOriginalsTimeline' ? { sortByMostLiked: false } : {}),
        }
      : {
          userId,
          count: 100,
          includePromotedContent: false,
          withCommunity: true,
          withVoice: true,
          ...(cursor ? { cursor } : {}),
        };
    const r = await gql(op, vars);
    if (r.status === 429) return { status: 429, resetAt: r.resetAt, userId };
    if (r.status !== 200 || !r.json) return { error: `HTTP ${r.status} ${r.snippet}`, userId };
    const { rows, next, end } = C.parseTimeline(r.json);
    return { status: 200, userId, rows, next, end, statusesCount };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (msg?.type === 'XCAP_PING') {
      send({ ok: true, loggedIn: !!ct0() });
      return false;
    }
    if (msg?.type === 'XCAP_FETCH_PAGE') {
      fetchPage(msg)
        .then(send)
        .catch((e) => send({ error: String(e?.message || e) }));
      return true; // async response
    }
    return false;
  });
})();
