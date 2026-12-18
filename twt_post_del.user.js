// ==UserScript==
// @name         twt_post_del
// @namespace    twt_post_del
// @version      0.10.2
// @description  Bulk-delete your own X/Twitter posts by date range and type (from posts loaded in the page, or the official archive's tweets.js)
// @description:zh-CN  按日期范围和类型批量删除自己的 X/Twitter 历史帖子（数据来自页面加载的内容，或官方存档 tweets.js）
// @description:ja  日付範囲と種類を指定して自分の X/Twitter のポストを一括削除（ページに読み込まれたデータ、または公式アーカイブの tweets.js を使用）
// @license      MIT
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://mobile.x.com/*
// @match        https://mobile.twitter.com/*
// @grant        none
// @inject-into  page
// @noframes
// @run-at       document-start
// ==/UserScript==

// Notes for userscript managers (Tampermonkey, Violentmonkey):
// - "@grant none" is required. The script must run in the page's own context to see the
//   page's fetch/XHR responses; granting any GM_* API would move it into a sandbox and the
//   collection would silently stop working.
// - "@run-at document-start" lets it start listening before the page loads its first posts.

(function () {
  'use strict';

  // queryId and bearer are X's internal web API parameters. The two values here are only
  // built-in defaults: the script picks up the live ones from the page's own requests and, if
  // deletes start returning 404, looks the new queryId up in X's script bundle (see "Live API
  // parameters" below). If every delete still fails after an X redesign: delete one post by
  // hand on x.com with this script running, which lets it learn the current values.
  const CONFIG = {
    queryId: 'VaenaVgh5q5ih7kvyVjgtg',
    bearer: 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
    delayMs: 1200, // pause between deletes
    maxConsecutiveFailures: 5, // stop automatically after this many failures in a row
    previewLimit: 300, // max rows shown in the preview list
    scrollIntervalMs: 1500, // auto-scroll interval
    scrollIdleRounds: 8, // this many rounds without new content means the end was reached
    retryBaseMs: 15000, // wait before the first retry on network/server errors; doubles each time
    retryMaxMs: 5 * 60000, // cap for a single retry wait
    maxRetries: 10, // give up on a post after this many retries in a row (about half an hour)
  };

  const TYPE_KEYS = ['original', 'reply', 'self_reply', 'retweet', 'quote'];

  const STATUS_URL = /^https?:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/[^/]+\/status\/\d+/i;

  // ---------- UI text ----------
  // To add a language: add one entry to LANGS and one table here. Missing keys fall back to English.

  const LANGS = { en: 'English', zh: '中文', ja: '日本語' };

  const I18N = {
    en: {
      type_original: 'Original',
      type_reply: 'Reply to others',
      type_self_reply: 'Reply to self (thread)',
      type_retweet: 'Repost',
      type_quote: 'Quote',
      list_sep: ', ',
      none: 'none',
      lang_auto: 'Auto',
      err_bad_archive: 'Not a valid tweets.js: no array found',
      err_code: 'error code {code}',
      dur_lt1: 'less than 1 minute',
      dur_min: 'about {m} min',
      dur_hm: 'about {h} h {m} min',
      btn_scroll: 'Auto-scroll & collect',
      btn_scroll_stop: 'Stop scrolling',
      btn_preview: 'Preview',
      btn_delete: 'Delete',
      btn_delete_n: 'Delete these {n}',
      btn_stop: 'Stop',
      btn_resume: 'Resume unfinished deletion ({n})',
      btn_discard: 'Discard',
      archive_label: 'Or load the archive tweets.js: ',
      date_from: 'From ',
      date_to: ' to ',
      date_hint: ' (inclusive; blank = no limit)',
      source_empty: 'No data yet. Click "Auto-scroll & collect": it opens the "Replies" tab of your profile and starts collecting.',
      nav_failed: '⚠️ Could not open your profile automatically; collecting from the current page. For your own posts, open the "Replies" tab of your profile and click again.',
      source_count: 'Loaded {n}: {summary}',
      source_span: 'Date span {from} ~ {to}',
      need_login: 'Could not read your user ID. Log in to x.com first.',
      scroll_past: 'Scrolled past {date}; collection finished.',
      scroll_end: 'No more content on this page; collection finished.',
      archive_read: 'Read {n} posts from the archive.',
      archive_read_skipped: 'Read {n} posts from the archive; {m} were deleted earlier and skipped.',
      archive_none: 'No posts found in these files. Make sure you selected data/tweets.js.',
      warn_no_id: '⚠️ Could not read your user ID; thread replies will be counted as "Reply to others".',
      read_failed: 'Failed to read: {msg}',
      no_data: 'No data yet. Collect posts or load an archive first.',
      preview_count: '{n} match: {summary}',
      preview_gap: '⚠️ The oldest loaded post is from {date}, later than the start date. This range may be incomplete.',
      preview_more: '… {n} more not shown',
      confirm_delete: 'Permanently delete {n} posts ({summary})? This cannot be undone.',
      confirm_resume: 'Resume the unfinished deletion: {n} posts left. They will be permanently deleted and cannot be recovered. Continue?',
      progress: 'Progress {n}/{total}, deleted {ok}',
      progress_gone: ', already gone {n}',
      progress_failed: ', failed {n}',
      eta: 'Estimated time left at the current pace: {d}',
      wait: '{label}, continuing in {s} s',
      wait_rate: 'Rate limited',
      api_updated: 'The delete API parameter was out of date and has been updated automatically. Retrying…',
      wait_retry: 'Network or server error ({detail}), retry {n}',
      stop_retry: 'Network or server errors persist ({detail}). Stopped. Once it recovers, click "Resume unfinished deletion".',
      stop_auth: 'Request rejected ({detail}). Stopped. Your login may have expired or the API parameters may have changed.',
      stop_streak: '{n} failures in a row (last: {detail}). Stopped.',
      done_all: 'Finished.',
      done_failed: 'Finished. Failed posts can be retried with "Resume unfinished deletion".',
      stopped_manual: 'Stopped manually. Preview again to continue.',
    },
    zh: {
      type_original: '原创',
      type_reply: '回复他人',
      type_self_reply: '回复自己（串推）',
      type_retweet: '转推',
      type_quote: '引用',
      list_sep: '，',
      none: '无',
      lang_auto: '自动',
      err_bad_archive: '不是有效的 tweets.js：找不到数组',
      err_code: '错误码 {code}',
      dur_lt1: '不到 1 分钟',
      dur_min: '约 {m} 分钟',
      dur_hm: '约 {h} 小时 {m} 分钟',
      btn_scroll: '自动滚动收集',
      btn_scroll_stop: '停止滚动',
      btn_preview: '预览',
      btn_delete: '删除',
      btn_delete_n: '删除这 {n} 条',
      btn_stop: '停止',
      btn_resume: '继续上次未完成的删除（{n} 条）',
      btn_discard: '放弃',
      archive_label: '或读入存档 tweets.js：',
      date_from: '从 ',
      date_to: ' 到 ',
      date_hint: '（含首尾，留空不限）',
      source_empty: '还没有数据。点"自动滚动收集"，会自动打开你主页的"回复"标签页并开始收集。',
      nav_failed: '⚠️ 没能自动打开你的主页，正在收集当前页面。要收集自己的帖子，请手动打开主页的"回复"标签页后再点一次。',
      source_count: '已有 {n} 条：{summary}',
      source_span: '时间跨度 {from} ~ {to}',
      need_login: '没读到登录用户 ID，请先登录 x.com。',
      scroll_past: '已滚动到 {date} 之前，收集结束。',
      scroll_end: '页面没有更多内容了，收集结束。',
      archive_read: '存档里读到 {n} 条。',
      archive_read_skipped: '存档里读到 {n} 条，其中 {m} 条之前已删，已跳过。',
      archive_none: '这些文件里没有找到帖子，请确认选的是 data/tweets.js。',
      warn_no_id: '⚠️ 没读到登录用户 ID，串推会被归为"回复他人"',
      read_failed: '读取失败：{msg}',
      no_data: '还没有数据，先收集或读入存档。',
      preview_count: '符合条件 {n} 条：{summary}',
      preview_gap: '⚠️ 已有数据最早只到 {date}，晚于起始日期，这个范围可能没收集全。',
      preview_more: '…… 其余 {n} 条未显示',
      confirm_delete: '将永久删除 {n} 条帖子（{summary}），无法恢复。确定吗？',
      confirm_resume: '继续上次未完成的删除：还剩 {n} 条，将永久删除，无法恢复。确定吗？',
      progress: '进度 {n}/{total}，成功 {ok}',
      progress_gone: '，本来就不存在 {n}',
      progress_failed: '，失败 {n}',
      eta: '按目前速度预计还需{d}',
      wait: '{label}，{s} 秒后继续',
      wait_rate: '触发限流',
      api_updated: '删除接口的参数已过期，已自动更新，正在重试……',
      wait_retry: '网络或服务器出错（{detail}），第 {n} 次重试',
      stop_retry: '网络或服务器持续出错（{detail}），已停止。恢复后点"继续上次未完成的删除"即可。',
      stop_auth: '接口拒绝请求（{detail}），已停止。可能是登录失效或接口参数已变。',
      stop_streak: '连续 {n} 次失败（最后一次：{detail}），已停止。',
      done_all: '已完成。',
      done_failed: '已完成，失败的帖子可点"继续上次未完成的删除"重试。',
      stopped_manual: '已手动停止，重新预览后可继续。',
    },
    ja: {
      type_original: 'オリジナル',
      type_reply: '他人への返信',
      type_self_reply: '自分への返信（スレッド）',
      type_retweet: 'リポスト',
      type_quote: '引用',
      list_sep: '、',
      none: 'なし',
      lang_auto: '自動',
      err_bad_archive: '有効な tweets.js ではありません：配列が見つかりません',
      err_code: 'エラーコード {code}',
      dur_lt1: '1 分未満',
      dur_min: '約 {m} 分',
      dur_hm: '約 {h} 時間 {m} 分',
      btn_scroll: '自動スクロールで収集',
      btn_scroll_stop: 'スクロール停止',
      btn_preview: 'プレビュー',
      btn_delete: '削除',
      btn_delete_n: 'この {n} 件を削除',
      btn_stop: '停止',
      btn_resume: '未完了の削除を再開（{n} 件）',
      btn_discard: '破棄',
      archive_label: 'またはアーカイブの tweets.js を読み込む：',
      date_from: '開始 ',
      date_to: ' 終了 ',
      date_hint: '（両端を含む、空欄は無制限）',
      source_empty: 'まだデータがありません。「自動スクロールで収集」を押すと、プロフィールの「返信」タブを開いて収集を始めます。',
      nav_failed: '⚠️ プロフィールを自動で開けませんでした。現在のページから収集しています。自分のポストを収集するには、プロフィールの「返信」タブを開いてからもう一度押してください。',
      source_count: '読み込み済み {n} 件：{summary}',
      source_span: '期間 {from} ~ {to}',
      need_login: 'ユーザー ID を取得できません。先に x.com にログインしてください。',
      scroll_past: '{date} より前までスクロールしました。収集を終了します。',
      scroll_end: 'これ以上読み込める内容がありません。収集を終了します。',
      archive_read: 'アーカイブから {n} 件を読み込みました。',
      archive_read_skipped: 'アーカイブから {n} 件を読み込みました。うち {m} 件は削除済みのためスキップしました。',
      archive_none: 'これらのファイルにポストが見つかりません。data/tweets.js を選択したか確認してください。',
      warn_no_id: '⚠️ ユーザー ID を取得できないため、スレッドは「他人への返信」として扱われます。',
      read_failed: '読み込みに失敗しました：{msg}',
      no_data: 'まだデータがありません。先に収集するか、アーカイブを読み込んでください。',
      preview_count: '該当 {n} 件：{summary}',
      preview_gap: '⚠️ 読み込み済みの最も古いポストは {date} で、開始日より後です。この範囲は不完全な可能性があります。',
      preview_more: '…… 残り {n} 件は非表示',
      confirm_delete: '{n} 件のポスト（{summary}）を完全に削除します。元に戻せません。よろしいですか？',
      confirm_resume: '未完了の削除を再開します：残り {n} 件。完全に削除され、元に戻せません。よろしいですか？',
      progress: '進捗 {n}/{total}、成功 {ok}',
      progress_gone: '、すでに存在しない {n}',
      progress_failed: '、失敗 {n}',
      eta: '現在のペースでの残り時間：{d}',
      wait: '{label}、{s} 秒後に再開',
      wait_rate: 'レート制限中',
      api_updated: '削除 API のパラメータが古くなっていたため、自動で更新しました。再試行しています……',
      wait_retry: 'ネットワークまたはサーバーのエラー（{detail}）、{n} 回目の再試行',
      stop_retry: 'ネットワークまたはサーバーのエラーが続いています（{detail}）。停止しました。復旧後に「未完了の削除を再開」を押してください。',
      stop_auth: 'リクエストが拒否されました（{detail}）。停止しました。ログインが切れたか、API パラメータが変更された可能性があります。',
      stop_streak: '{n} 回連続で失敗しました（最後：{detail}）。停止しました。',
      done_all: '完了しました。',
      done_failed: '完了しました。失敗したポストは「未完了の削除を再開」で再試行できます。',
      stopped_manual: '手動で停止しました。もう一度プレビューすると続行できます。',
    },
  };

  let lang = 'en';

  const supported = (code) => Object.prototype.hasOwnProperty.call(I18N, code);

  // Pick the first supported language from a list of locales such as "zh-CN" or "ja".
  // Callers pass the page's language first, then the browser's; English is the fallback.
  function detectLang(candidates) {
    for (const c of candidates) {
      const code = String(c || '').toLowerCase().split('-')[0];
      if (supported(code)) return code;
    }
    return 'en';
  }

  function setLang(code) {
    lang = supported(code) ? code : 'en';
  }

  function t(key, vars) {
    const text = I18N[lang][key] || I18N.en[key] || key;
    return text.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
  }

  // ---------- Pure logic: parsing, classification, filtering ----------

  // tw is one post's raw fields: the tweet object from the archive, or the legacy object
  // from the page's API responses. The two use nearly the same field names.
  function normalize(tw, myId) {
    return {
      id: String(tw.id_str || tw.id),
      text: tw.full_text || tw.text || '',
      date: new Date(tw.created_at),
      type: classify(tw, myId),
    };
  }

  // Each post gets exactly one type. Priority: repost > reply > quote > original
  function classify(tw, myId) {
    const text = tw.full_text || tw.text || '';
    // Page data carries retweeted_status_result. The archive does not, and its `retweeted`
    // field is always false, so the "RT @user:" prefix is the only signal there.
    if (tw.retweeted_status_result || /^RT @\w+:/.test(text)) return 'retweet';
    if (tw.in_reply_to_status_id_str || tw.in_reply_to_user_id_str) {
      return myId && tw.in_reply_to_user_id_str === myId ? 'self_reply' : 'reply';
    }
    // Page data carries is_quote_status; in the archive we guess from links in the text
    const urls = (tw.entities && tw.entities.urls) || [];
    if (tw.is_quote_status || urls.some((u) => STATUS_URL.test(u.expanded_url || ''))) return 'quote';
    return 'original';
  }

  // The archive's tweets.js looks like `window.YTD.tweets.part0 = [ {tweet:{...}}, ... ]`
  function parseArchive(text, myId) {
    const start = text.indexOf('[');
    if (start < 0) throw new Error(t('err_bad_archive'));
    return JSON.parse(text.slice(start)).map((item) => normalize(item.tweet || item, myId));
  }

  // Find the user's own posts in a page API response. This does not depend on the exact
  // nesting: any object with a `legacy` child that has post fields counts, so timeline,
  // search and post-detail responses all work.
  function extractTweets(json, myId) {
    const out = [];
    if (!myId) return out;
    const stack = [json];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      const l = node.legacy;
      if (l && l.id_str && l.created_at && typeof l.full_text === 'string' && l.user_id_str === myId) {
        out.push(normalize(l, myId));
      }
      for (const key in node) stack.push(node[key]);
    }
    return out;
  }

  // from / to are 'YYYY-MM-DD' in the local time zone, both days inclusive; blank = no limit
  function filterTweets(tweets, { from, to, types }) {
    const lo = from ? localDay(from, 0) : -Infinity;
    const hi = to ? localDay(to, 1) : Infinity;
    return tweets
      .filter((tw) => types.includes(tw.type) && tw.date >= lo && tw.date < hi)
      .sort((a, b) => a.date - b.date);
  }

  function localDay(s, addDays) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d + addDays).getTime();
  }

  // Whether every post in this batch is older than the start date. Timelines run newest
  // to oldest, so consecutive batches like this mean we have scrolled past the range.
  function isBatchBefore(tweets, from) {
    if (!from || !tweets.length) return false;
    const lo = localDay(from, 0);
    return tweets.every((tw) => tw.date < lo);
  }

  // Sanity checks, so a malformed value is never adopted as an API parameter
  const validQueryId = (v) => typeof v === 'string' && /^[\w-]{10,40}$/.test(v);
  const validBearer = (v) => typeof v === 'string' && /^Bearer [\w%.-]{40,}$/.test(v);

  // The queryId in a DeleteTweet request URL, e.g. /i/api/graphql/<queryId>/DeleteTweet
  function queryIdFromUrl(url) {
    const m = /\/i\/api\/graphql\/([\w-]+)\/DeleteTweet(?:[/?#]|$)/.exec(String(url));
    return m && validQueryId(m[1]) ? m[1] : '';
  }

  // The DeleteTweet queryId as it appears in X's script bundle:
  // {queryId:"...",operationName:"DeleteTweet",...}
  function queryIdFromBundle(text) {
    const m = /queryId:\s*"([\w-]+)"\s*,\s*operationName:\s*"DeleteTweet"/.exec(text);
    return m && validQueryId(m[1]) ? m[1] : '';
  }

  function fmtDuration(ms) {
    const min = Math.round(ms / 60000);
    if (min < 1) return t('dur_lt1');
    if (min < 60) return t('dur_min', { m: min });
    return t('dur_hm', { h: Math.floor(min / 60), m: min % 60 });
  }

  function countByType(tweets) {
    const c = {};
    for (const tw of tweets) c[tw.type] = (c[tw.type] || 0) + 1;
    return c;
  }

  if (typeof document === 'undefined') {
    // Outside a browser, only export the pure logic (used by tests)
    if (typeof module !== 'undefined') {
      module.exports = {
        parseArchive,
        extractTweets,
        classify,
        filterTweets,
        isBatchBefore,
        fmtDuration,
        validQueryId,
        validBearer,
        queryIdFromUrl,
        queryIdFromBundle,
        countByType,
        detectLang,
        setLang,
        t,
        I18N,
      };
    }
    return;
  }

  // ---------- Browser part ----------

  if (window.__twtPostDelLoaded) return;
  window.__twtPostDelLoaded = true;

  const DONE_KEY = 'twt_post_del.done';
  const LANG_KEY = 'twt_post_del.lang';
  const cookie = (name) => {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  };
  const getMyId = () => (cookie('twid').match(/u=(\d+)/) || [])[1] || '';

  // Language preference: 'auto' (the default) or a fixed language picked in the panel.
  // Auto follows the language X itself is displayed in (the page's <html lang>), then the
  // browser's languages.
  let langPref = 'auto';
  try {
    langPref = localStorage.getItem(LANG_KEY) || 'auto';
  } catch {
    /* storage blocked: stay on auto */
  }
  const autoLang = () =>
    detectLang([
      document.documentElement && document.documentElement.lang,
      ...(navigator.languages || []),
      navigator.language,
    ]);
  const resolveLang = () => setLang(langPref === 'auto' ? autoLang() : langPref);
  resolveLang();

  // Browsers slow setTimeout down heavily in background tabs; timers inside a Worker are not
  // affected. Whichever timer fires first wins, so if the Worker cannot be created (for
  // example, blocked by the page's security policy) we just fall back to the plain timer.
  let ticker = null;
  let waitSeq = 0;
  const waiters = new Map();
  function startTicker() {
    if (ticker) return;
    try {
      const src = 'onmessage = (e) => setTimeout(() => postMessage(e.data.id), e.data.ms);';
      ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      ticker.onmessage = (e) => {
        const finish = waiters.get(e.data);
        if (finish) finish();
      };
      ticker.onerror = () => {
        ticker = null;
      };
    } catch {
      ticker = null;
    }
  }
  const sleep = (ms) =>
    new Promise((resolve) => {
      const id = ++waitSeq;
      const finish = () => {
        if (waiters.delete(id)) resolve();
      };
      waiters.set(id, finish);
      setTimeout(finish, ms);
      if (ticker) ticker.postMessage({ id, ms });
    });

  const loadDone = () => {
    try {
      return new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]'));
    } catch {
      return new Set();
    }
  };
  const saveDone = (set) => {
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify([...set]));
    } catch {
      /* out of space: only resuming is affected */
    }
  };

  const store = new Map(); // id -> post; holds both page-collected and archive-loaded posts
  const state = { matched: null, running: false, scrolling: false, pastBatches: 0 };
  // IDs already deleted. If they show up again (cached responses, reloading the archive) they are ignored.
  const done = loadDone();

  // IDs the user confirmed but that are not deleted yet. Stored together with the account,
  // so the list is not offered after switching accounts.
  const PENDING_KEY = 'twt_post_del.pending';
  const loadPending = () => {
    try {
      const p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
      if (!p || p.user !== getMyId()) return [];
      return p.ids.filter((id) => !done.has(id));
    } catch {
      return [];
    }
  };
  const savePending = (ids) => {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ user: getMyId(), ids }));
    } catch {
      /* out of space: only resuming after a reload is affected */
    }
  };
  const clearPending = () => localStorage.removeItem(PENDING_KEY);

  function addTweets(tweets) {
    const before = store.size;
    for (const tw of tweets) if (!isNaN(tw.date) && !done.has(tw.id)) store.set(tw.id, tw);
    if (store.size !== before) refreshSource();
  }

  // ---------- Live API parameters ----------
  // Starts from the built-in defaults, then follows what the page itself uses:
  // - bearer: the authorization header the page sends with its own API requests
  // - queryId: taken from the URL whenever the user deletes a post by hand, or looked up in
  //   X's script bundle when deletes return 404
  // Learned values are remembered, so they are in effect from the start of the next visit.
  const API_KEY = 'twt_post_del.api';
  const api = { queryId: CONFIG.queryId, bearer: CONFIG.bearer };
  function learnApi(patch, save) {
    let changed = false;
    if (validQueryId(patch.queryId) && patch.queryId !== api.queryId) {
      api.queryId = patch.queryId;
      changed = true;
    }
    if (validBearer(patch.bearer) && patch.bearer !== api.bearer) {
      api.bearer = patch.bearer;
      changed = true;
    }
    if (!changed || save === false) return;
    console.info('[twt_post_del] API parameters updated from the page');
    try {
      localStorage.setItem(API_KEY, JSON.stringify(api));
    } catch {
      /* out of space: the values are simply learned again next time */
    }
  }
  try {
    learnApi(JSON.parse(localStorage.getItem(API_KEY) || '{}'), false);
  } catch {
    /* nothing usable saved */
  }

  // Called for every API request the page makes: url always, auth when the header is visible
  function learnFromRequest(url, auth) {
    if (!String(url).includes('/i/api/')) return;
    learnApi({ queryId: queryIdFromUrl(url), bearer: auth });
  }

  // Find the current DeleteTweet queryId in X's main script bundle. Returns '' if not found.
  async function findQueryId() {
    try {
      const urls = [...document.querySelectorAll('script[src]')]
        .map((sc) => sc.src)
        .filter((u) => /\/main\.[\w-]+\.js/.test(u));
      for (const u of urls) {
        const id = queryIdFromBundle(await (await origFetch(u)).text());
        if (id) return id;
      }
    } catch (e) {
      console.warn('[twt_post_del] queryId lookup failed', e);
    }
    return '';
  }

  // ---------- Listen to the page's own API requests ----------
  // The page requests post data by itself while you browse. We only read those responses
  // and send no extra requests.

  const isApi = (url) => url.includes('/i/api/graphql/') && !url.includes('/DeleteTweet');
  const onApiJson = (json) => {
    try {
      const batch = extractTweets(json, getMyId());
      addTweets(batch);
      if (state.scrolling && batch.length) {
        state.pastBatches = isBatchBefore(batch, fromInput.value) ? state.pastBatches + 1 : 0;
      }
    } catch (e) {
      console.warn('[twt_post_del] failed to parse page data', e);
    }
  };

  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__twtPostDelUrl = String(url);
    return xhrOpen.apply(this, arguments);
  };
  const xhrSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    try {
      if (String(name).toLowerCase() === 'authorization') learnFromRequest(this.__twtPostDelUrl || '', String(value));
    } catch {
      /* never let learning break the page's request */
    }
    return xhrSetHeader.apply(this, arguments);
  };
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    if (isApi(this.__twtPostDelUrl || '')) {
      this.addEventListener('load', () => {
        try {
          const r = this.response;
          onApiJson(typeof r === 'string' ? JSON.parse(r) : r);
        } catch {
          /* not JSON, ignore */
        }
      });
    }
    return xhrSend.apply(this, arguments);
  };

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const p = origFetch.apply(this, arguments);
    const url = input && typeof input.url === 'string' ? input.url : String(input); // string, URL object or Request
    try {
      const h = (init && init.headers) || (input && input.headers); // a Headers object or a plain object
      const auth = h && (typeof h.get === 'function' ? h.get('authorization') : h.authorization || h.Authorization);
      learnFromRequest(url, auth);
    } catch {
      /* never let learning break the page's request */
    }
    if (isApi(url)) {
      p.then((r) => r.clone().json())
        .then(onApiJson)
        .catch(() => {});
    }
    return p;
  };

  // Returns { result: 'ok' | 'gone' | 'rate' | 'retry' | 'auth' | 'stale' | 'fail' }; 'gone' means the post no longer existed
  async function deleteTweet(id) {
    const res = await origFetch(`/i/api/graphql/${api.queryId}/DeleteTweet`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        authorization: api.bearer,
        'content-type': 'application/json',
        'x-csrf-token': cookie('ct0'),
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-active-user': 'yes',
      },
      body: JSON.stringify({ variables: { tweet_id: id, dark_request: false }, queryId: api.queryId }),
    });
    if (res.status === 429) {
      const reset = Number(res.headers.get('x-rate-limit-reset')) * 1000;
      return { result: 'rate', waitMs: Math.min(Math.max(reset - Date.now(), 60000), 16 * 60000) };
    }
    if (res.status === 401 || res.status === 403) return { result: 'auth', detail: `HTTP ${res.status}` };
    if (res.status === 404) return { result: 'stale', detail: 'HTTP 404' }; // usually an outdated queryId
    if (res.status >= 500) return { result: 'retry', detail: `HTTP ${res.status}` }; // temporary server trouble, retry later
    if (!res.ok) return { result: 'fail', detail: `HTTP ${res.status}` };
    const json = await res.json().catch(() => ({}));
    if (json.errors && json.errors.length) {
      const e = json.errors[0];
      // 144 is "no status found": deleted by hand earlier, or deleted last time before it could be recorded
      if (e.code === 144 || /no status found|not found/i.test(e.message || '')) return { result: 'gone' };
      return { result: 'fail', detail: e.message || t('err_code', { code: e.code }) };
    }
    return { result: 'ok' };
  }

  // ---------- UI ----------

  function el(tag, style, props, children) {
    const node = document.createElement(tag);
    Object.assign(node.style, style || {});
    Object.assign(node, props || {});
    for (const c of children || []) node.append(c);
    return node;
  }

  const btnStyle = {
    padding: '6px 12px',
    border: '1px solid #536471',
    borderRadius: '6px',
    background: '#fff',
    color: '#0f1419',
    cursor: 'pointer',
    font: 'inherit',
  };

  // Text for these elements is filled in by applyLang(), so switching language can redo it
  const scrollBtn = el('button', btnStyle);
  const fileInput = el('input', {}, { type: 'file', accept: '.js', multiple: true });
  const archiveLabel = el('span');
  const sourceInfo = el('div', { margin: '8px 0', whiteSpace: 'pre-wrap' });
  const fromInput = el('input', {}, { type: 'date' });
  const toInput = el('input', {}, { type: 'date' });
  const fromLabel = el('span');
  const toLabel = el('span');
  const dateHint = el('span');
  const typeBoxes = TYPE_KEYS.map((key) => {
    const box = el('input', {}, { type: 'checkbox', checked: true, value: key });
    const text = el('span');
    return { key, box, text, label: el('label', { display: 'block' }, {}, [box, ' ', text]) };
  });
  const previewBtn = el('button', btnStyle);
  const deleteBtn = el(
    'button',
    { ...btnStyle, background: '#f4212e', borderColor: '#f4212e', color: '#fff' },
    { disabled: true }
  );
  const stopBtn = el('button', btnStyle, { disabled: true });
  const resumeBtn = el('button', btnStyle);
  const discardBtn = el('button', btnStyle);
  const resumeRow = el('div', { display: 'none', gap: '8px', marginTop: '8px' }, {}, [resumeBtn, discardBtn]);
  const status = el('div', { margin: '8px 0', whiteSpace: 'pre-wrap' });
  const list = el('div', {
    maxHeight: '200px',
    overflow: 'auto',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    fontSize: '12px',
    borderTop: '1px solid #cfd9de',
    paddingTop: '6px',
  });
  const titleEl = el('span');
  const autoOption = el('option', {}, { value: 'auto' });
  const langSelect = el(
    'select',
    { font: 'inherit', fontWeight: 'normal', fontSize: '12px' },
    {},
    [autoOption, ...Object.entries(LANGS).map(([value, textContent]) => el('option', {}, { value, textContent }))]
  );
  langSelect.value = langPref === 'auto' || supported(langPref) ? langPref : 'en';

  const body = el('div', { padding: '10px 12px' }, {}, [
    el('div', {}, {}, [scrollBtn]),
    el('div', { marginTop: '6px' }, {}, [archiveLabel, fileInput]),
    sourceInfo,
    el('div', { margin: '8px 0' }, {}, [fromLabel, fromInput, toLabel, toInput, dateHint]),
    el('div', {}, {}, typeBoxes.map((b) => b.label)),
    el('div', { display: 'flex', gap: '8px', marginTop: '8px' }, {}, [previewBtn, deleteBtn, stopBtn]),
    resumeRow,
    status,
    list,
  ]);
  const header = el(
    'div',
    {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: '8px 12px',
      background: '#0f1419',
      color: '#fff',
      cursor: 'pointer',
      fontWeight: 'bold',
    },
    {},
    [titleEl, langSelect]
  );
  langSelect.onclick = (e) => e.stopPropagation(); // do not collapse the panel when picking a language
  const panel = el(
    'div',
    {
      position: 'fixed',
      right: '16px',
      bottom: '16px',
      width: '380px',
      zIndex: 2147483647,
      background: '#fff',
      color: '#0f1419',
      border: '1px solid #536471',
      borderRadius: '8px',
      overflow: 'hidden',
      font: '13px/1.5 -apple-system, "PingFang SC", "Hiragino Sans", sans-serif',
      boxShadow: '0 4px 16px rgba(0,0,0,.25)',
    },
    {},
    [header, body]
  );
  // Collapsed, the panel is just a small "twt_post_del" tab in the corner. The state is remembered.
  // First-time default: collapsed when installed in a userscript manager (the script then runs
  // on every visit to X), open when pasted into the console. An unfinished deletion opens it,
  // so the resume button is not missed.
  const COLLAPSED_KEY = 'twt_post_del.collapsed';
  function setCollapsed(collapsed) {
    state.collapsed = collapsed;
    body.style.display = collapsed ? 'none' : '';
    langSelect.style.display = collapsed ? 'none' : '';
    panel.style.width = collapsed ? 'auto' : '380px';
    titleEl.textContent = collapsed ? 'twt_post_del ▸' : 'twt_post_del ▾';
  }
  header.onclick = () => {
    setCollapsed(!state.collapsed);
    try {
      localStorage.setItem(COLLAPSED_KEY, state.collapsed ? '1' : '0');
    } catch {
      /* storage blocked: the state just will not be remembered */
    }
  };
  {
    let saved = null;
    try {
      saved = localStorage.getItem(COLLAPSED_KEY);
    } catch {
      /* storage blocked */
    }
    const installed = typeof GM_info !== 'undefined'; // defined by userscript managers even with @grant none
    setCollapsed(loadPending().length ? false : saved === null ? installed : saved === '1');
  }

  // At document-start the body does not exist yet
  if (document.body) document.body.append(panel);
  else document.addEventListener('DOMContentLoaded', () => document.body.append(panel));

  const fmtDate = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const summary = (tweets) =>
    Object.entries(countByType(tweets))
      .map(([k, n]) => `${t('type_' + k)} ${n}`)
      .join(t('list_sep')) || t('none');

  function refreshSource() {
    const all = [...store.values()];
    if (!all.length) {
      sourceInfo.textContent = t('source_empty');
      return;
    }
    let min = Infinity;
    let max = -Infinity;
    for (const tw of all) {
      if (tw.date < min) min = tw.date.getTime();
      if (tw.date > max) max = tw.date.getTime();
    }
    sourceInfo.textContent =
      t('source_count', { n: all.length, summary: summary(all) }) +
      '\n' +
      t('source_span', { from: fmtDate(new Date(min)), to: fmtDate(new Date(max)) });
  }

  function refreshDeleteBtn() {
    const n = state.matched ? state.matched.length : 0;
    deleteBtn.textContent = n ? t('btn_delete_n', { n }) : t('btn_delete');
  }

  function refreshResume() {
    const n = loadPending().length;
    resumeRow.style.display = n && !state.running ? 'flex' : 'none';
    resumeBtn.textContent = t('btn_resume', { n });
  }

  // (Re)fill every fixed label. Status messages already on screen keep their language until they next change.
  function applyLang() {
    scrollBtn.textContent = t(state.scrolling ? 'btn_scroll_stop' : 'btn_scroll');
    archiveLabel.textContent = t('archive_label');
    fromLabel.textContent = t('date_from');
    toLabel.textContent = t('date_to');
    dateHint.textContent = t('date_hint');
    for (const b of typeBoxes) b.text.textContent = t('type_' + b.key);
    previewBtn.textContent = t('btn_preview');
    stopBtn.textContent = t('btn_stop');
    discardBtn.textContent = t('btn_discard');
    autoOption.textContent = t('lang_auto');
    refreshDeleteBtn();
    refreshResume();
    refreshSource();
  }
  applyLang();

  langSelect.addEventListener('change', () => {
    langPref = langSelect.value;
    try {
      localStorage.setItem(LANG_KEY, langPref);
    } catch {
      /* storage blocked: the choice just will not be remembered */
    }
    resolveLang();
    applyLang();
  });

  // In auto mode, switch along when X's display language changes. This also covers the page
  // setting <html lang> only after this script has started.
  if (document.documentElement && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      if (langPref !== 'auto') return;
      const before = lang;
      resolveLang();
      if (lang !== before) applyLang();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  // Any change to the filters invalidates the last preview, so nothing un-previewed gets deleted
  function invalidate() {
    state.matched = null;
    deleteBtn.disabled = true;
    refreshDeleteBtn();
  }
  [fromInput, toInput, ...typeBoxes.map((b) => b.box)].forEach((n) => n.addEventListener('change', invalidate));

  // Open the "Replies" tab of the user's own profile, which lists originals, replies and
  // reposts together. This clicks X's own links, so the page is not reloaded and the script
  // keeps running. Search results are left alone: they are collected where they are.
  // Returns false if the profile could not be opened.
  async function goToReplies() {
    const path = () => location.pathname.toLowerCase();
    if (path().startsWith('/search')) return true;
    const link = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    const handle = link && (link.getAttribute('href') || '').split('/')[1];
    if (!handle || !/^\w+$/.test(handle)) return false;
    const profile = `/${handle}`.toLowerCase();
    const target = `${profile}/with_replies`;
    if (path() === target) return true;
    if (path() !== profile) link.click();
    // The tab only exists once the profile has rendered, so keep looking for a few seconds
    for (let i = 0; i < 40 && state.scrolling && path() !== target; i++) {
      const tab = path() === profile && document.querySelector(`a[href="${target}" i]`);
      if (tab) tab.click();
      else await sleep(250);
    }
    return path() === target;
  }

  scrollBtn.onclick = async () => {
    if (state.scrolling) {
      state.scrolling = false;
      return;
    }
    if (!getMyId()) {
      status.textContent = t('need_login');
      return;
    }
    state.scrolling = true;
    scrollBtn.textContent = t('btn_scroll_stop');
    const arrived = await goToReplies();
    if (!state.scrolling) {
      scrollBtn.textContent = t('btn_scroll'); // stopped while the profile was opening
      return;
    }
    // If the profile could not be opened, say so and collect from the current page as before
    const navNote = arrived ? '' : t('nav_failed');
    status.textContent = navNote;
    state.pastBatches = 0;
    let idle = 0;
    let lastHeight = 0;
    let lastCount = store.size;
    // Stop only after two consecutive batches older than the start date, so a pinned post
    // or old posts inside a thread do not trigger it by mistake
    const pastStart = () => state.pastBatches >= 2;
    while (state.scrolling && idle < CONFIG.scrollIdleRounds && !pastStart()) {
      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(CONFIG.scrollIntervalMs);
      const height = document.documentElement.scrollHeight;
      idle = height === lastHeight && store.size === lastCount ? idle + 1 : 0;
      lastHeight = height;
      lastCount = store.size;
    }
    const stoppedByUser = !state.scrolling;
    state.scrolling = false;
    scrollBtn.textContent = t('btn_scroll');
    if (stoppedByUser) return;
    // Keep the warning visible after the run, otherwise the result would hide it
    status.textContent =
      (pastStart() ? t('scroll_past', { date: fromInput.value }) : t('scroll_end')) + (navNote ? '\n' + navNote : '');
  };

  fileInput.addEventListener('change', async () => {
    try {
      let total = 0;
      let skipped = 0;
      for (const f of fileInput.files) {
        const parsed = parseArchive(await f.text(), getMyId()).filter((tw) => !isNaN(tw.date));
        total += parsed.length;
        skipped += parsed.filter((tw) => done.has(tw.id)).length;
        addTweets(parsed);
      }
      refreshSource();
      status.textContent =
        (!total
          ? t('archive_none')
          : skipped
            ? t('archive_read_skipped', { n: total, m: skipped })
            : t('archive_read', { n: total })) + (getMyId() ? '' : '\n' + t('warn_no_id'));
    } catch (e) {
      status.textContent = t('read_failed', { msg: e.message });
    }
  });

  previewBtn.onclick = () => {
    if (state.running) return;
    if (!store.size) {
      status.textContent = t('no_data');
      return;
    }
    const types = typeBoxes.filter((b) => b.box.checked).map((b) => b.key);
    const everything = [...store.values()];
    const matched = filterTweets(everything, { from: fromInput.value, to: toInput.value, types });
    state.matched = matched;
    // If even the oldest loaded post is later than the start date, the days near the start
    // date may not have been collected yet
    const oldest = everything.reduce((m, tw) => (tw.date < m ? tw.date : m), everything[0].date);
    const gap = fromInput.value && fmtDate(oldest) > fromInput.value; // both YYYY-MM-DD, so string comparison works
    status.textContent =
      t('preview_count', { n: matched.length, summary: summary(matched) }) +
      (gap ? '\n' + t('preview_gap', { date: fmtDate(oldest) }) : '');
    list.textContent =
      matched
        .slice(0, CONFIG.previewLimit)
        .map((tw) => `${fmtDate(tw.date)} [${t('type_' + tw.type)}] ${tw.text.replace(/\s+/g, ' ').slice(0, 60)}`)
        .join('\n') +
      (matched.length > CONFIG.previewLimit
        ? '\n' + t('preview_more', { n: matched.length - CONFIG.previewLimit })
        : '');
    deleteBtn.disabled = matched.length === 0;
    refreshDeleteBtn();
  };

  stopBtn.onclick = () => {
    state.running = false;
  };

  // Closing or reloading the page mid-run asks for confirmation first, and saves progress
  window.addEventListener('beforeunload', (e) => {
    if (!state.running) return;
    saveDone(done);
    e.preventDefault();
    e.returnValue = '';
  });
  window.addEventListener('pagehide', () => {
    if (state.running) saveDone(done);
  });

  // Try to keep the screen awake during a run. This only works while the tab is visible and
  // must be requested again after switching back; unsupported browsers simply skip it.
  let wakeLock = null;
  async function holdWakeLock() {
    try {
      if (state.running && navigator.wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {
      /* unsupported or denied: deleting is not affected */
    }
  }
  document.addEventListener('visibilitychange', holdWakeLock);

  discardBtn.onclick = () => {
    clearPending();
    refreshResume();
  };

  resumeBtn.onclick = () => {
    const ids = loadPending();
    if (state.running || !ids.length) return;
    if (!confirm(t('confirm_resume', { n: ids.length }))) return;
    runDelete(ids);
  };

  deleteBtn.onclick = () => {
    const queue = state.matched;
    if (state.running || !queue || !queue.length) return;
    if (!confirm(t('confirm_delete', { n: queue.length, summary: summary(queue) }))) return;
    runDelete(queue.map((tw) => tw.id));
  };

  async function runDelete(ids) {
    state.running = true;
    state.scrolling = false;
    savePending(ids); // lets the run continue from this list after an accidental reload, without reloading the data
    startTicker();
    holdWakeLock();
    deleteBtn.disabled = true;
    previewBtn.disabled = true;
    stopBtn.disabled = false;
    refreshResume();

    const startedAt = Date.now();
    let ok = 0;
    let gone = 0;
    let failed = 0;
    let streak = 0; // failures in a row
    let retries = 0; // retries so far for the current post after network/server errors
    let note = '';
    let lookedUp = false; // whether this run already tried to find a new queryId
    const processed = () => ok + gone + failed;
    const report = (extra) => {
      const n = processed();
      // Estimated from the actual pace, so rate-limit waits are included
      const eta =
        n >= 20 && n < ids.length
          ? '\n' + t('eta', { d: fmtDuration(((Date.now() - startedAt) / n) * (ids.length - n)) })
          : '';
      status.textContent =
        t('progress', { n, total: ids.length, ok }) +
        (gone ? t('progress_gone', { n: gone }) : '') +
        t('progress_failed', { n: failed }) +
        eta +
        (extra ? '\n' + extra : '');
    };
    const wait = async (ms, label) => {
      const until = Date.now() + ms;
      while (state.running && Date.now() < until) {
        report(t('wait', { label, s: Math.ceil((until - Date.now()) / 1000) }));
        await sleep(1000);
      }
    };

    for (let i = 0; i < ids.length && state.running; ) {
      const id = ids[i];
      let r;
      try {
        r = await deleteTweet(id);
      } catch (e) {
        r = { result: 'retry', detail: e.message }; // fetch throwing almost always means the network is down
      }
      if (r.result === 'rate') {
        retries = 0;
        await wait(r.waitMs, t('wait_rate'));
        continue; // retry the same post
      }
      if (r.result === 'retry') {
        retries++;
        if (retries > CONFIG.maxRetries) {
          note = t('stop_retry', { detail: r.detail });
          break;
        }
        const ms = Math.min(CONFIG.retryBaseMs * 2 ** (retries - 1), CONFIG.retryMaxMs);
        await wait(ms, t('wait_retry', { detail: r.detail, n: retries }));
        continue; // retry the same post; not counted as a failure
      }
      retries = 0;
      if (r.result === 'stale') {
        // X probably changed the delete operation's ID. Look the new one up, once per run;
        // if that finds nothing new, this is an ordinary failure.
        const found = lookedUp ? '' : await findQueryId();
        lookedUp = true;
        if (found && found !== api.queryId) {
          learnApi({ queryId: found });
          report(t('api_updated'));
          continue; // retry the same post with the new ID
        }
        r = { result: 'fail', detail: r.detail };
      }
      if (r.result === 'auth') {
        note = t('stop_auth', { detail: r.detail });
        break;
      }
      if (r.result === 'ok' || r.result === 'gone') {
        if (r.result === 'ok') ok++;
        else gone++;
        streak = 0;
        done.add(id);
        store.delete(id);
        if ((ok + gone) % 20 === 0) saveDone(done);
      } else {
        failed++;
        streak++;
        console.warn('[twt_post_del] delete failed', id, r.detail);
        if (streak >= CONFIG.maxConsecutiveFailures) {
          note = t('stop_streak', { n: streak, detail: r.detail });
          break;
        }
      }
      i++;
      report();
      await sleep(CONFIG.delayMs);
    }

    saveDone(done);
    const finished = processed() === ids.length;
    // Drop the list after a manual stop or a clean finish. Keep it after an error stop or
    // when some posts failed, so "Resume unfinished deletion" can pick it up.
    if ((finished && !failed) || (!finished && !note)) clearPending();
    state.running = false;
    if (wakeLock) wakeLock.release().catch(() => {});
    wakeLock = null;
    refreshSource();
    report(note || (finished ? (failed ? t('done_failed') : t('done_all')) : t('stopped_manual')));
    previewBtn.disabled = false;
    stopBtn.disabled = true;
    invalidate();
    refreshResume();
  }
})();
