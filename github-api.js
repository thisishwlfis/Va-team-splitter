/* ============================================================
   github-api.js
   GitHub Contents / Issues API 도우미.
   - 공개 저장소 읽기(명단/신청 조회)는 토큰 없이도 동작합니다.
   - 저장/승인/반려 같은 쓰기 작업 시에만 Personal Access Token이 필요합니다.
   - 토큰/저장소 정보는 이 브라우저의 localStorage에만 저장됩니다.
   ============================================================ */

const GH_CONFIG_KEY = 'teamsplit_gh_config';

const DEFAULT_GH_CONFIG = {
  owner: 'thisishwlfis',
  repo: 'Va-team-splitter',
  branch: 'main',
  path: 'data/players.json',
  token: ''
};

const GitHubStore = {
  getDefaultConfig(){
    return { ...DEFAULT_GH_CONFIG };
  },
  getConfig(){
    try{
      const raw = localStorage.getItem(GH_CONFIG_KEY);
      const saved = raw ? JSON.parse(raw) : {};
      return {
        owner: (saved.owner || DEFAULT_GH_CONFIG.owner).trim(),
        repo: (saved.repo || DEFAULT_GH_CONFIG.repo).trim(),
        branch: (saved.branch || DEFAULT_GH_CONFIG.branch).trim(),
        path: (saved.path || DEFAULT_GH_CONFIG.path).trim(),
        token: (saved.token || '').trim()
      };
    }catch(e){
      return this.getDefaultConfig();
    }
  },
  saveConfig(cfg){
    const merged = {
      owner: (cfg.owner || DEFAULT_GH_CONFIG.owner).trim(),
      repo: (cfg.repo || DEFAULT_GH_CONFIG.repo).trim(),
      branch: (cfg.branch || DEFAULT_GH_CONFIG.branch).trim(),
      path: (cfg.path || DEFAULT_GH_CONFIG.path).trim(),
      token: (cfg.token || '').trim()
    };
    localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(merged));
    return merged;
  },
  clearToken(){
    const cur = this.getConfig();
    cur.token = '';
    localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(cur));
  },
  clearConfig(){
    localStorage.removeItem(GH_CONFIG_KEY);
  },
  hasToken(){
    const c = this.getConfig();
    return !!(c && c.token);
  },
  hasConfig(){
    const c = this.getConfig();
    return !!(c && c.owner && c.repo && c.branch && c.path && c.token);
  },

  authHeaders(cfg, extra){
    const headers = {
      'Accept': 'application/vnd.github+json',
      ...(extra || {})
    };
    if(cfg && cfg.token){
      headers['Authorization'] = `token ${cfg.token}`;
    }
    return headers;
  },

  apiUrl(cfg){
    return `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.path}?ref=${encodeURIComponent(cfg.branch)}`;
  },

  // UTF-8 safe base64 encode/decode
  b64encode(str){
    return btoa(unescape(encodeURIComponent(str)));
  },
  b64decode(b64){
    return decodeURIComponent(escape(atob(b64.replace(/\n/g, ''))));
  },

  async fetchFile(cfg){
    const res = await fetch(this.apiUrl(cfg), {
      headers: this.authHeaders(cfg)
    });
    if(res.status === 404){
      return { sha: null, players: [], source: 'github' };
    }
    if(!res.ok){
      // 토큰 없이 GitHub API 한도(403) 등에 걸린 경우 정적 JSON으로 폴백
      if(!cfg.token){
        try{
          const fallbackRes = await fetch(`${cfg.path}?t=${Date.now()}`, { cache: 'no-store' });
          if(fallbackRes.ok){
            const players = await fallbackRes.json();
            return { sha: null, players: Array.isArray(players) ? players : [], source: 'static' };
          }
        }catch(e){ /* ignore fallback error */ }
      }
      const body = await res.text();
      throw new Error(`GitHub 조회 실패 (${res.status}): ${this.explainError(res.status, body, !cfg.token)}`);
    }
    const json = await res.json();
    const text = this.b64decode(json.content);
    let players = [];
    try{ players = JSON.parse(text); }catch(e){ players = []; }
    return { sha: json.sha, players, source: 'github' };
  },

  async saveFile(cfg, players, sha){
    if(!cfg || !cfg.token){
      throw new Error('GitHub에 저장하려면 Personal Access Token이 필요합니다.');
    }
    let targetSha = sha;
    if(!targetSha){
      // 정적 폴백으로 불러온 경우 최신 SHA를 먼저 조회
      const latest = await this.fetchFile(cfg);
      targetSha = latest.sha;
    }

    const content = this.b64encode(JSON.stringify(players, null, 2) + '\n');
    const body = {
      message: `참가자 목록 업데이트 (웹 편집기)`,
      content,
      branch: cfg.branch
    };
    if(targetSha) body.sha = targetSha;

    const res = await fetch(this.apiUrl(cfg).split('?')[0], {
      method: 'PUT',
      headers: this.authHeaders(cfg, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });
    if(!res.ok){
      const errBody = await res.text();
      throw new Error(`저장 실패 (${res.status}): ${this.explainError(res.status, errBody, false)}`);
    }
    return await res.json();
  },

  explainError(status, body, isAnonymous){
    if(status === 401) return '토큰이 유효하지 않습니다. 토큰을 다시 확인해주세요.';
    if(status === 403){
      if(isAnonymous){
        return '비인증 GitHub API 요청 한도에 도달했습니다. 상단의 [GitHub 토큰 설정]에서 토큰을 연결하면 바로 조회됩니다.';
      }
      return '권한이 없습니다. 토큰에 Contents / Issues 읽기·쓰기 권한이 있는지 확인하세요.';
    }
    if(status === 404) return '저장소 또는 경로를 찾을 수 없습니다. owner/repo/branch/path를 확인하세요.';
    if(status === 409) return '충돌이 발생했습니다. 새로고침 후 다시 시도해주세요.';
    return (body || '').slice(0, 200);
  },

  /* ---------------- PENDING REGISTRATION REQUESTS (via GitHub Issues) ---------------- */

  REG_LABEL: 'registration-pending',

  issuesApiUrl(cfg, suffix){
    return `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/issues${suffix || ''}`;
  },

  parseRegBody(body){
    if(!body) return null;
    const m = body.match(/<!--\s*REG_DATA\s*([\s\S]*?)-->/);
    if(!m) return null;
    try{
      const data = JSON.parse(m[1]);
      return Array.isArray(data) ? data : null;
    }catch(e){ return null; }
  },

  async fetchPendingRequests(cfg){
    const url = this.issuesApiUrl(cfg, `?state=open&labels=${encodeURIComponent(this.REG_LABEL)}&per_page=100`);
    const res = await fetch(url, {
      headers: this.authHeaders(cfg)
    });
    if(!res.ok){
      const body = await res.text();
      throw new Error(`신청 목록 조회 실패 (${res.status}): ${this.explainError(res.status, body, !cfg.token)}`);
    }
    const issues = await res.json();
    return issues
      .filter(i => !i.pull_request)
      .map(i => ({
        number: i.number,
        title: i.title,
        url: i.html_url,
        createdAt: i.created_at,
        players: this.parseRegBody(i.body) || []
      }))
      .filter(i => i.players.length > 0);
  },

  async closeIssue(cfg, number, comment){
    if(!cfg || !cfg.token){
      throw new Error('신청을 처리하려면 Personal Access Token이 필요합니다.');
    }
    const headers = this.authHeaders(cfg, { 'Content-Type': 'application/json' });
    if(comment){
      const cRes = await fetch(this.issuesApiUrl(cfg, `/${number}/comments`), {
        method: 'POST', headers, body: JSON.stringify({ body: comment })
      });
      if(!cRes.ok){
        const b = await cRes.text();
        throw new Error(`코멘트 작성 실패 (${cRes.status}): ${this.explainError(cRes.status, b, false)}`);
      }
    }
    const res = await fetch(this.issuesApiUrl(cfg, `/${number}`), {
      method: 'PATCH', headers, body: JSON.stringify({ state: 'closed' })
    });
    if(!res.ok){
      const b = await res.text();
      throw new Error(`이슈 닫기 실패 (${res.status}): ${this.explainError(res.status, b, false)}`);
    }
    return await res.json();
  }
};
