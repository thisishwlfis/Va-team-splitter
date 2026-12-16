/* ============================================================
   riot-sync.js
   사이트 로딩 시 참가자의 발로란트 티어와 라이엇 태그를
   Cloudflare Worker(HenrikDev API 프록시)를 통해 자동 갱신합니다.

   설정 방법:
   1. worker/valorant-sync-worker.js 를 Cloudflare Workers에 배포
   2. 아래 RIOT_SYNC_CONFIG.workerUrl 에 배포된 URL 입력
   ============================================================ */

const RIOT_SYNC_CONFIG = {
  // 예: 'https://matchsplit-riot-sync.yourname.workers.dev'
  // 비워두면 실시간 동기화를 건너뛰고 data/players.json 값만 사용합니다.
  workerUrl: 'https://valsplit.thisishwlfis.workers.dev',
  region: 'kr',
  platform: 'pc',
  // 'peak': 역대 최고 티어 기준 (권장) | 'current': 현재 시즌 티어 기준
  tierMode: 'peak',
  // 브라우저 캐시 유지 시간 (분)
  cacheMinutes: 30
};

const RIOT_SYNC_CACHE_KEY = 'teamsplit_riot_sync_cache_v1';

const RiotSync = {
  isEnabled(){
    return Boolean(RIOT_SYNC_CONFIG.workerUrl && RIOT_SYNC_CONFIG.workerUrl.trim());
  },

  getBaseUrl(){
    return RIOT_SYNC_CONFIG.workerUrl.trim().replace(/\/+$/, '');
  },

  readCache(){
    try{
      const raw = localStorage.getItem(RIOT_SYNC_CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === 'object') ? parsed : {};
    }catch(e){
      return {};
    }
  },

  writeCache(map){
    try{
      localStorage.setItem(RIOT_SYNC_CACHE_KEY, JSON.stringify(map));
    }catch(e){ /* ignore quota errors */ }
  },

  pickTier(entry, fallbackTier){
    if(!entry || !entry.ok) return fallbackTier;
    const primary = RIOT_SYNC_CONFIG.tierMode === 'current' ? entry.currentTier : entry.peakTier;
    const secondary = RIOT_SYNC_CONFIG.tierMode === 'current' ? entry.peakTier : entry.currentTier;
    return primary || secondary || fallbackTier;
  },

  /**
   * players 배열에 대해 캐시 적용 + 미캐시/만료 항목 일괄 실시간 조회
   * @param {Array<{tag:string, name:string, tier:string}>} players
   * @param {{ force?: boolean, onProgress?: Function }} opts
   * @returns {Promise<{ updatedCount: number, tagChanges: Object, totalChecked: number, fromCache: boolean }>}
   */
  async syncPlayers(players, opts = {}){
    if(!this.isEnabled() || !Array.isArray(players) || players.length === 0){
      return { updatedCount: 0, tagChanges: {}, totalChecked: 0, fromCache: false };
    }

    const force = Boolean(opts.force);
    const ttlMs = Math.max(1, Number(RIOT_SYNC_CONFIG.cacheMinutes || 30)) * 60 * 1000;
    const now = Date.now();
    const cache = this.readCache();

    const tagsToFetch = [];
    const tagChanges = {};
    let updatedCount = 0;

    // 1) 유효한 브라우저 캐시가 있으면 먼저 즉시 반영
    players.forEach(p => {
      if(!p || !p.tag || !p.tag.includes('#')) return;
      const key = p.tag.toLowerCase();
      const cached = cache[key];
      if(!force && cached && (now - cached.cachedAt) < ttlMs){
        const changed = this.applyEntryToPlayer(p, cached.data, tagChanges);
        if(changed) updatedCount++;
      }else{
        tagsToFetch.push(p.tag);
      }
    });

    if(tagsToFetch.length === 0){
      return { updatedCount, tagChanges, totalChecked: players.length, fromCache: true };
    }

    // 2) 만료되거나 캐시에 없는 참가자만 Worker로 일괄 조회
    const res = await fetch(`${this.getBaseUrl()}/batch-mmr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        region: RIOT_SYNC_CONFIG.region || 'kr',
        platform: RIOT_SYNC_CONFIG.platform || 'pc',
        force,
        tags: tagsToFetch
      })
    });

    if(!res.ok){
      throw new Error(`실시간 티어 조회 실패 (${res.status})`);
    }

    const payload = await res.json();
    const results = (payload && payload.results) ? payload.results : {};
    const fetchedAt = Date.now();

    players.forEach(p => {
      const origTag = p.tag;
      const entry = results[origTag];
      if(!entry || !entry.ok) return;

      cache[origTag.toLowerCase()] = { cachedAt: fetchedAt, data: entry };
      if(entry.tag && entry.tag.toLowerCase() !== origTag.toLowerCase()){
        cache[entry.tag.toLowerCase()] = { cachedAt: fetchedAt, data: entry };
      }
      const changed = this.applyEntryToPlayer(p, entry, tagChanges);
      if(changed) updatedCount++;
    });

    this.writeCache(cache);
    return { updatedCount, tagChanges, totalChecked: players.length, fromCache: false };
  },

  applyEntryToPlayer(player, entry, tagChanges){
    if(!entry || !entry.ok) return false;
    let changed = false;

    const nextTier = this.pickTier(entry, player.tier);
    if(nextTier && nextTier !== player.tier){
      player.tier = nextTier;
      changed = true;
    }

    if(entry.tag && entry.tag !== player.tag){
      tagChanges[player.tag] = entry.tag;
      player.tag = entry.tag;
      changed = true;
    }

    return changed;
  }
};
