import openNextWorker from './.open-next/worker.js';
export * from './.open-next/worker.js';

const BLOCKED_SCRAPER_UA_RE =
  /ClaudeBot|anthropic-ai|KeenableBot|Reflectionbot|Bytespider|CCBot|meta-webindexer|AhrefsBot|ExaSearchBot|SemrushBot|MJ12bot|DotBot|GPTBot|ShapBot|BuiltWith|\bcurl\/|\bwget\/|python-requests|python-urllib|httpx\/|aiohttp\/|go-http-client|scrapy|libwww-perl|nuclei|nikto|sqlmap|zgrab|masscan/i;

const SCANNER_PREFIX_RE =
  /^\/(?:wp-admin|wp-content|wp-includes|wp-login|wp-json|wp-config|wordpress|vendor\/composer|actuator|phpmyadmin|pma|mysql|adminer|cgi-bin|reconx-[a-z0-9]+|backup|logs)(?:\/|$)/i;

const SCANNER_EXACT_RE =
  /^\/(?:env\.js|config\.js|serviceaccount\.json|server-info(?:\.php)?|phpinfo(?:\.php)?)$/i;

const SCANNER_EXT_RE =
  /\.(?:php\d*|phtml|phar|asp|aspx|jsp|jspx|cgi|pl|sh|bash|bat|cmd|sql|sqlite|sqlite3|db|mdb|env|ini|conf|cfg|yml|yaml|toml|tfstate|tf|bak|old|orig|save|swp|swo|log|map|htaccess|htpasswd)(?:$|\/)/i;

/**
 * Returns true for automated exploit/dotfile/secret probes so we can return a
 * zero-SSR 404 at the edge without touching Next.js or D1.
 */
function isScannerProbePath(pathname) {
  let lower;
  try {
    lower = decodeURIComponent(pathname).toLowerCase();
  } catch {
    lower = pathname.toLowerCase();
  }
  if (lower.startsWith('/_next/') || lower.startsWith('/.well-known/')) {
    return false;
  }
  // Hidden dotfiles/dotdirs (e.g. /.env, /.git/HEAD, /public/.git, /.npmrc, /.kube/config)
  if (/(?:^|\/)\.[^/]+/.test(lower) || /\/[^/]*\.git(?:\/|$)/.test(lower)) {
    return true;
  }
  return SCANNER_PREFIX_RE.test(lower) || SCANNER_EXACT_RE.test(lower) || SCANNER_EXT_RE.test(lower);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const ua = request.headers.get('user-agent') || '';

    // 0. Block automated exploit/scanner probes & non-search AI/CLI scrapers at the edge (~0.2-1ms CPU)
    if (isScannerProbePath(pathname)) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }

    const isBlockedScraper = !ua.trim() || BLOCKED_SCRAPER_UA_RE.test(ua);
    if (pathname !== '/robots.txt' && isBlockedScraper) {
      return new Response('Forbidden by robots.txt policy', {
        status: 403,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    // 1. Fast-path: Only cache GET and HEAD requests
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return openNextWorker.fetch(request, env, ctx);
    }

    // 2. Bypass cache for AI generation, internal cron, and authenticated requests
    // (Note: POST/PATCH/DELETE mutations to /api/metrics, /api/comments, /api/reactions are already bypassed in step 1,
    // allowing GET reads to be safely edge-cached to protect D1 and Worker CPU from crawler bursts)
    if (
      request.headers.get('authorization') ||
      pathname.startsWith('/api/synthesize') ||
      pathname.startsWith('/api/cron/')
    ) {
      return openNextWorker.fetch(request, env, ctx);
    }

    const cache = typeof caches !== 'undefined' ? caches.default : null;
    if (!cache) {
      return openNextWorker.fetch(request, env, ctx);
    }

    // 3. Next.js App Router RSC handling & clean normalized edge cache key:
    // Client-side router transitions send 'rsc: 1' or prefetch headers.
    // Strip volatile campaign query params & unrelated headers (Cookie, User-Agent, next-router-state-tree)
    // so visitors and bots share one edge cache entry instead of triggering fresh SSR per request.
    const isRsc = request.headers.get('rsc') === '1';
    const isPrefetch = request.headers.has('next-router-prefetch');
    const isSegmentPrefetch = request.headers.has('next-router-segment-prefetch');

    const keyUrl = new URL(request.url);
    for (const trackingParam of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'fbclid',
      'gclid',
      'mc_cid',
      'mc_eid',
      '__cf_chl_tk',
    ]) {
      keyUrl.searchParams.delete(trackingParam);
    }
    if (isRsc) keyUrl.searchParams.set('__cf_rsc', '1');
    if (isPrefetch) keyUrl.searchParams.set('__cf_pre', '1');
    if (isSegmentPrefetch) keyUrl.searchParams.set('__cf_seg', '1');

    const cacheKeyHeaders = new Headers();
    if (isRsc) cacheKeyHeaders.set('rsc', '1');
    if (isPrefetch) {
      cacheKeyHeaders.set('next-router-prefetch', request.headers.get('next-router-prefetch') || '1');
    }
    if (isSegmentPrefetch) {
      cacheKeyHeaders.set('next-router-segment-prefetch', request.headers.get('next-router-segment-prefetch') || '1');
    }

    const cacheKey = new Request(keyUrl.toString(), {
      method: request.method,
      headers: cacheKeyHeaders,
    });

    // 4. Check Edge Cache
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        hitHeaders.set('X-Edge-Cache', 'HIT');
        return new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers: hitHeaders,
        });
      }
    } catch (cacheErr) {
      console.warn('[NewsGrab Cache] match warning:', cacheErr);
    }

    // 5. Cache Miss: Execute OpenNext Worker
    const response = await openNextWorker.fetch(request, env, ctx);

    // 6. Cache 200 OK (and short-TTL 404) GET responses without Set-Cookie
    if (
      (response.status === 200 || response.status === 404) &&
      !response.headers.get('set-cookie') &&
      request.method === 'GET'
    ) {
      let edgeTtl = 300; // 5 min default edge cache for pages and articles (matches 15m cron cadence)
      let swr = 900;
      const normalizedPath = pathname.replace(/^\/(si|ta)(?=\/|$)/, '') || '/';

      if (response.status === 404) {
        edgeTtl = 120;
        swr = 300;
      } else if (
        pathname.startsWith('/_next/static/') ||
        pathname.startsWith('/images/') ||
        pathname === '/favicon.ico' ||
        pathname === '/icon.svg' ||
        pathname === '/apple-icon.png'
      ) {
        edgeTtl = 86400 * 30;
        swr = 86400;
      } else if (
        pathname.startsWith('/api/rates') ||
        pathname === '/sitemap.xml' ||
        pathname === '/news-sitemap.xml' ||
        pathname === '/rss.xml' ||
        pathname === '/feed.xml' ||
        pathname === '/robots.txt'
      ) {
        edgeTtl = 900;
        swr = 1800;
      } else if (
        normalizedPath.startsWith('/guides') ||
        normalizedPath.startsWith('/calculators/') ||
        normalizedPath.startsWith('/about') ||
        normalizedPath.startsWith('/contact') ||
        normalizedPath.startsWith('/privacy') ||
        normalizedPath.startsWith('/terms')
      ) {
        edgeTtl = 3600;
        swr = 86400;
      } else if (
        normalizedPath.startsWith('/utility/') ||
        normalizedPath.startsWith('/markets/') ||
        normalizedPath.startsWith('/powercut')
      ) {
        edgeTtl = 600;
        swr = 1800;
      } else if (pathname.startsWith('/api/news') || pathname.startsWith('/api/metrics')) {
        edgeTtl = 120;
        swr = 300;
      } else if (pathname.startsWith('/api/reactions')) {
        edgeTtl = 60;
        swr = 180;
      }

      const cacheHeaders = new Headers(response.headers);
      // Avoid fragmenting public CDN HTML cache by next-router-state-tree across origin pages
      if (!isRsc && !isPrefetch && !isSegmentPrefetch) {
        cacheHeaders.set('Vary', 'rsc, next-router-prefetch, next-router-segment-prefetch');
      }
      cacheHeaders.set(
        'Cache-Control',
        `public, max-age=${Math.min(60, edgeTtl)}, s-maxage=${edgeTtl}, stale-while-revalidate=${swr}`
      );
      cacheHeaders.set('X-Edge-Cache', 'MISS');

      const responseToCache = new Response(response.clone().body, {
        status: response.status,
        statusText: response.statusText,
        headers: cacheHeaders,
      });

      ctx.waitUntil(
        cache.put(cacheKey, responseToCache).catch((err) => {
          console.warn('[NewsGrab Cache] put warning:', err);
        })
      );

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: cacheHeaders,
      });
    }

    return response;
  },

  async scheduled(event, env, ctx) {
    console.log(`[NewsGrab Cron] Scheduled scrape event triggered at ${new Date().toISOString()}`);
    ctx.waitUntil(
      (async () => {
        try {
          if (!env.CRON_SECRET) {
            console.error('[NewsGrab Cron] CRON_SECRET is not set. Run `wrangler secret put CRON_SECRET`.');
            return;
          }
          const cronUrl = 'https://newsgrab.internal/api/cron/scrape';
          const cronReq = new Request(cronUrl, {
            method: 'GET',
            headers: {
              authorization: `Bearer ${env.CRON_SECRET}`
            }
          });
          const res = await openNextWorker.fetch(cronReq, env, ctx);
          console.log(`[NewsGrab Cron] Auto-scrape response status: ${res.status}`);
        } catch (err) {
          console.error('[NewsGrab Cron] Auto-scrape failed:', err);
        }
      })()
    );
  }
};
