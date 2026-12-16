/**
 * MatchSplit - Valorant Live Tier & Tag Sync Worker (Cloudflare Workers)
 *
 * 배포 방법:
 * 1. Cloudflare Dashboard -> Workers & Pages -> Create Worker -> 이 파일 내용 붙여넣기
 * 2. Settings -> Variables and Secrets -> Secret 추가:
 *      Name : HENRIK_API_KEY
 *      Value: (HenrikDev에서 발급받은 API 키)
 * 3. 배포 후 생성된 Worker URL을 저장소의 riot-sync.js 내 `workerUrl`에 입력
 */

const CACHE_TTL_SECONDS = 1800; // 30분 엣지 캐시
const CONCURRENCY = 4;          // 동시 요청 수 제한 (레이트 리밋 보호)

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function normalizeTierName(name) {
  if (!name || typeof name !== 'string') return '';
  const trimmed = name.trim();
  if (!trimmed || /^unrated$/i.test(trimmed)) return '';
  return trimmed;
}

function splitRiotTag(fullTag) {
  const idx = String(fullTag || '').lastIndexOf('#');
  if (idx <= 0 || idx === fullTag.length - 1) return null;
  return {
    name: fullTag.slice(0, idx).trim(),
    tag: fullTag.slice(idx + 1).trim(),
  };
}

async function lookupOnePlayer(rawTag, region, platform, env, forceRefresh = false) {
  const parsed = splitRiotTag(rawTag);
  if (!parsed) {
    return { ok: false, error: 'invalid_tag' };
  }

  const cache = caches.default;
  const cacheKeyUrl = `https://matchsplit-cache.internal/mmr/v3/${encodeURIComponent(region)}/${encodeURIComponent(platform)}/${encodeURIComponent(parsed.name.toLowerCase())}/${encodeURIComponent(parsed.tag.toLowerCase())}`;
  const cacheKey = new Request(cacheKeyUrl, { method: 'GET' });

  if (!forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      try {
        return await cached.json();
      } catch (e) {
        // ignore corrupted cache
      }
    }
  }

  const endpoint = `https://api.henrikdev.xyz/valorant/v3/mmr/${encodeURIComponent(region)}/${encodeURIComponent(platform)}/${encodeURIComponent(parsed.name)}/${encodeURIComponent(parsed.tag)}`;
  const res = await fetch(endpoint, {
    headers: {
      'Authorization': env.HENRIK_API_KEY,
      'Accept': 'application/json',
    },
  });

  if (!res.ok) {
    return { ok: false, status: res.status };
  }

  const payload = await res.json();
  const d = payload && payload.data ? payload.data : null;
  if (!d) {
    return { ok: false, error: 'empty_data' };
  }

  const liveName = d.account && d.account.name ? d.account.name : parsed.name;
  const liveTag = d.account && d.account.tag ? d.account.tag : parsed.tag;
  const peakTier = normalizeTierName(d.peak && d.peak.tier ? d.peak.tier.name : '');
  const currentTier = normalizeTierName(d.current && d.current.tier ? d.current.tier.name : '');

  const result = {
    ok: true,
    tag: `${liveName}#${liveTag}`,
    peakTier,
    currentTier,
    rr: d.current && typeof d.current.rr === 'number' ? d.current.rr : null,
    updatedAt: new Date().toISOString(),
  };

  const cacheRes = new Response(JSON.stringify(result), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
    },
  });
  await cache.put(cacheKey, cacheRes);

  return result;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, configured: Boolean(env.HENRIK_API_KEY) });
    }

    if (!env.HENRIK_API_KEY) {
      return jsonResponse({ ok: false, error: 'HENRIK_API_KEY secret is not configured.' }, 500);
    }

    // 단건 조회: GET /mmr?tag=닉네임%23KR1&region=kr&platform=pc
    if (request.method === 'GET' && url.pathname === '/mmr') {
      const tag = url.searchParams.get('tag') || '';
      const region = url.searchParams.get('region') || 'kr';
      const platform = url.searchParams.get('platform') || 'pc';
      const force = url.searchParams.get('force') === '1';
      const result = await lookupOnePlayer(tag, region, platform, env, force);
      return jsonResponse(result, result.ok ? 200 : 404);
    }

    // 일괄 조회: POST /batch-mmr { region, platform, force, tags: ["닉네임#KR1", ...] }
    if (request.method === 'POST' && url.pathname === '/batch-mmr') {
      let body;
      try {
        body = await request.json();
      } catch (e) {
        return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
      }

      const region = String(body.region || 'kr').toLowerCase();
      const platform = String(body.platform || 'pc').toLowerCase();
      const force = Boolean(body.force);
      const rawTags = Array.isArray(body.tags) ? body.tags.slice(0, 60) : [];
      const results = {};

      for (let i = 0; i < rawTags.length; i += CONCURRENCY) {
        const chunk = rawTags.slice(i, i + CONCURRENCY);
        const settled = await Promise.all(
          chunk.map(async (t) => [t, await lookupOnePlayer(t, region, platform, env, force)])
        );
        for (const [origTag, info] of settled) {
          results[origTag] = info;
        }
      }

      return jsonResponse({ ok: true, results });
    }

    return jsonResponse({ ok: false, error: 'not_found' }, 404);
  },
};
