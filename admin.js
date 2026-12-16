const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ============================================================
   관리자 화면 비밀번호 잠금 (보조 장치)
   - 비밀번호 입력 후 바로 명단 조회/편집 및 JSON 다운로드 가능
   - GitHub 저장 / 신청 승인·반려 시에만 Personal Access Token 요청
   ============================================================ */
const ADMIN_PASSWORD_HASH = 'c9452dcec3d330f089036f5bdd23c12a421cee51c316169199a3a1596b52e4bb';
const ADMIN_SESSION_KEY = 'teamsplit_admin_unlocked';

async function sha256Hex(str){
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function isUnlocked(){
  return sessionStorage.getItem(ADMIN_SESSION_KEY) === '1';
}

function showLogin(){
  $('#loginPanel').classList.remove('hidden');
  $('#editorPanel').classList.add('hidden');
  setTimeout(() => $('#loginPassword').focus(), 0);
}

function showEditor(){
  $('#loginPanel').classList.add('hidden');
  $('#editorPanel').classList.remove('hidden');
}

$('#btnLogin').addEventListener('click', attemptLogin);
$('#loginPassword').addEventListener('keydown', (e) => {
  if(e.key === 'Enter') attemptLogin();
});

async function attemptLogin(){
  const errBox = $('#loginError');
  errBox.classList.add('hidden');
  const pw = $('#loginPassword').value;
  if(ADMIN_PASSWORD_HASH === 'REPLACE_WITH_YOUR_SHA256_HASH'){
    errBox.classList.remove('hidden');
    errBox.innerHTML = '<strong>설정 필요</strong><br>admin.js 상단의 ADMIN_PASSWORD_HASH가 아직 설정되지 않았습니다.';
    return;
  }
  const hash = await sha256Hex(pw);
  if(hash === ADMIN_PASSWORD_HASH){
    sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
    $('#loginPanel').classList.add('hidden');
    $('#loginPassword').value = '';
    init();
  }else{
    errBox.classList.remove('hidden');
    errBox.innerHTML = '<strong>비밀번호가 올바르지 않습니다.</strong>';
  }
}

const TIER_META = [
  { key: 'Iron',      ko: '아이언',   color: '#8C929C', divisions: [1, 2, 3] },
  { key: 'Bronze',    ko: '브론즈',   color: '#C28554', divisions: [1, 2, 3] },
  { key: 'Silver',    ko: '실버',     color: '#CBD2DC', divisions: [1, 2, 3] },
  { key: 'Gold',      ko: '골드',     color: '#EAB949', divisions: [1, 2, 3] },
  { key: 'Platinum',  ko: '플래티넘', color: '#39C6BA', divisions: [1, 2, 3] },
  { key: 'Diamond',   ko: '다이아',   color: '#A57CFF', divisions: [1, 2, 3] },
  { key: 'Ascendant', ko: '초월자',   color: '#34D37B', divisions: [1, 2, 3] },
  { key: 'Immortal',  ko: '불멸',     color: '#EC487F', divisions: [1, 2, 3] },
  { key: 'Radiant',   ko: '레디언트', color: '#FFE07D', divisions: [] }
];
const TIER_MAP = Object.fromEntries(TIER_META.map(t => [t.key, t]));
const ROMAN = { '1': 'I', '2': 'II', '3': 'III' };

let openTierIdx = null;
let currentSha = null;
let players = [];
let pendingAction = null;

function init(){
  showEditor();
  updateTokenBadge();
  loadPlayers();
  loadPendingRequests();
}

function boot(){
  if(isUnlocked()){
    init();
  }else{
    showLogin();
  }
}

/* ---------------- ON-DEMAND GITHUB TOKEN MODAL ---------------- */

function updateTokenBadge(){
  const badge = $('#ghTokenBadge');
  const connected = GitHubStore.hasToken();
  badge.textContent = connected ? 'GitHub 연결됨' : '토큰 미연결 · 읽기/편집';
  badge.classList.toggle('is-connected', connected);
  badge.classList.toggle('is-readonly', !connected);
}

function openTokenModal(reason, onReady){
  pendingAction = typeof onReady === 'function' ? onReady : null;
  const cfg = GitHubStore.getConfig();
  $('#cfgOwner').value = cfg.owner;
  $('#cfgRepo').value = cfg.repo;
  $('#cfgBranch').value = cfg.branch;
  $('#cfgPath').value = cfg.path;
  $('#cfgToken').value = '';
  $('#cfgToken').placeholder = cfg.token ? '새 토큰으로 교체 (비워두면 기존 유지)' : 'ghp_... 또는 github_pat_...';
  $('#tokenModalSub').textContent = reason || 'GitHub에 직접 저장하거나 신청을 승인·반려하려면 토큰이 필요합니다. 이 브라우저에만 저장됩니다.';
  $('#btnSaveTokenModal').textContent = pendingAction ? '연결하고 계속' : '저장';
  $('#btnClearToken').classList.toggle('hidden', !cfg.token);
  $('#tokenModalError').classList.add('hidden');
  $('#tokenModal').classList.remove('hidden');
  setTimeout(() => $('#cfgToken').focus(), 0);
}

function closeTokenModal(clearPending){
  $('#tokenModal').classList.add('hidden');
  if(clearPending !== false) pendingAction = null;
}

function ensureToken(reason, actionFn){
  if(GitHubStore.hasToken()){
    actionFn();
  }else{
    openTokenModal(reason, actionFn);
  }
}

$('#btnOpenTokenModal').addEventListener('click', () => {
  openTokenModal('GitHub Personal Access Token 또는 저장소 경로를 설정합니다. 토큰은 이 브라우저에만 저장됩니다.', null);
});

$('#btnCloseTokenModal').addEventListener('click', () => closeTokenModal(true));
$('#btnCancelTokenModal').addEventListener('click', () => closeTokenModal(true));

$('#tokenModal').addEventListener('click', (e) => {
  if(e.target === $('#tokenModal')) closeTokenModal(true);
});

document.addEventListener('keydown', (e) => {
  if(e.key === 'Escape' && !$('#tokenModal').classList.contains('hidden')){
    closeTokenModal(true);
  }
});

$('#cfgToken').addEventListener('keydown', (e) => {
  if(e.key === 'Enter') $('#btnSaveTokenModal').click();
});

$('#btnSaveTokenModal').addEventListener('click', () => {
  const errBox = $('#tokenModalError');
  errBox.classList.add('hidden');

  const existing = GitHubStore.getConfig();
  const inputToken = $('#cfgToken').value.trim();
  const nextToken = inputToken || existing.token;
  const nextOwner = $('#cfgOwner').value.trim();
  const nextRepo = $('#cfgRepo').value.trim();
  const nextBranch = $('#cfgBranch').value.trim() || 'main';
  const nextPath = $('#cfgPath').value.trim() || 'data/players.json';

  if(!nextOwner || !nextRepo){
    errBox.classList.remove('hidden');
    errBox.innerHTML = '<strong>저장소 정보 필요</strong><br>owner와 repo를 입력해주세요.';
    return;
  }
  if(pendingAction && !nextToken){
    errBox.classList.remove('hidden');
    errBox.innerHTML = '<strong>토큰 필요</strong><br>GitHub에 반영하려면 Personal Access Token을 입력해주세요.';
    return;
  }

  const repoChanged = (
    nextOwner !== existing.owner ||
    nextRepo !== existing.repo ||
    nextBranch !== existing.branch ||
    nextPath !== existing.path
  );

  GitHubStore.saveConfig({
    owner: nextOwner,
    repo: nextRepo,
    branch: nextBranch,
    path: nextPath,
    token: nextToken
  });

  updateTokenBadge();
  const nextFn = pendingAction;
  closeTokenModal(true);

  if(nextFn){
    nextFn();
  }else if(repoChanged || inputToken){
    loadPlayers();
    loadPendingRequests();
  }
});

$('#btnClearToken').addEventListener('click', () => {
  GitHubStore.clearToken();
  updateTokenBadge();
  closeTokenModal(true);
});

/* ---------------- ROSTER LOAD & RENDER ---------------- */

function normalizeTagKey(tag){
  return String(tag || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function dedupePlayers(list){
  const seen = new Map();
  const out = [];
  let removed = 0;
  (list || []).forEach(p => {
    const tag = String(p.tag || '').trim();
    if(!tag) return;
    const name = String(p.name || '').trim();
    const tier = String(p.tier || '').trim();
    const key = normalizeTagKey(tag);
    if(seen.has(key)){
      removed++;
      const existing = seen.get(key);
      if(name) existing.name = name;
      if(tier) existing.tier = tier;
      return;
    }
    const clean = { tag, name, tier };
    seen.set(key, clean);
    out.push(clean);
  });
  return { players: out, removed };
}

async function loadPlayers(){
  const status = $('#editorStatus');
  const errBox = $('#adminError');
  errBox.classList.add('hidden');
  status.textContent = '불러오는 중...';
  try{
    const cfg = GitHubStore.getConfig();
    const result = await GitHubStore.fetchFile(cfg);
    currentSha = result.sha;
    const deduped = dedupePlayers(result.players || []);
    players = deduped.players;
    const suffix = result.source === 'static' ? ' (정적 파일)' : '';
    const dupNote = deduped.removed > 0 ? ` · 중복 ${deduped.removed}건 자동 제거됨 (저장 시 반영)` : '';
    status.textContent = `${players.length}명 불러옴${suffix}${dupNote}`;
    renderRows();
  }catch(err){
    status.textContent = '';
    errBox.classList.remove('hidden');
    errBox.innerHTML = `<strong>불러오기 실패</strong><br>${escapeHtml(err.message)}`;
  }
}

function renderRows(){
  const wrap = $('#playerRows');
  wrap.innerHTML = '';
  players.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'admin-row';

    const { rank, num } = parseTier(p.tier);
    const hasTier = Boolean(rank);
    const accent = hasTier ? tierColor(rank) : '';
    const triggerLabel = hasTier ? (rank === 'Radiant' ? 'Radiant' : `${rank} ${num || ''}`.trim()) : '티어 선택';
    const koSub = rank && TIER_MAP[rank] ? TIER_MAP[rank].ko : '';
    const isOpen = openTierIdx === idx;

    row.innerHTML = `
      <input type="text" data-field="tag" data-idx="${idx}" value="${escapeAttr(p.tag)}" placeholder="닉네임#태그" />
      <input type="text" data-field="name" data-idx="${idx}" value="${escapeAttr(p.name)}" placeholder="실명" />
      <button type="button"
        class="tier-trigger ${hasTier ? 'has-value' : ''} ${isOpen ? 'is-open' : ''}"
        data-idx="${idx}"
        style="${hasTier ? `--tier-accent:${accent};` : ''}">
        <span class="tier-trigger-main">
          ${hasTier ? '<span class="tier-trigger-dot" aria-hidden="true"></span>' : ''}
          <span class="tier-trigger-text">${escapeHtml(triggerLabel)}</span>
          ${koSub ? `<span class="tier-trigger-ko">${escapeHtml(koSub)}</span>` : ''}
        </span>
        <span class="tier-trigger-caret" aria-hidden="true">▾</span>
      </button>
      <button class="row-delete" data-idx="${idx}" aria-label="삭제">✕</button>
      <div class="tier-panel ${isOpen ? 'open' : ''}" data-idx="${idx}">
        <div class="tier-panel-inner">${buildTierGridHtml(idx, p.tier)}</div>
      </div>
    `;
    wrap.appendChild(row);
  });

  wrap.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.idx);
      const field = inp.dataset.field;
      players[idx][field] = inp.value;
    });
  });
  wrap.querySelectorAll('.row-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      players.splice(idx, 1);
      if(openTierIdx === idx) openTierIdx = null;
      else if(openTierIdx !== null && openTierIdx > idx) openTierIdx -= 1;
      renderRows();
    });
  });
  wireTierPickers(wrap);
}

/* ---------------- CUSTOM TIER PICKER (Modern 3x3 Tactical Grid) ---------------- */
function parseTier(value){
  if(!value) return { rank:null, num:null };
  if(value === 'Radiant') return { rank:'Radiant', num:null };
  const parts = value.split(' ');
  return { rank: parts[0], num: parts[1] || null };
}

function tierColor(rank){
  return (TIER_MAP[rank] && TIER_MAP[rank].color) || '#8A8F99';
}

function tierDisplayLabel(value){
  const { rank, num } = parseTier(value);
  if(!rank) return '';
  if(rank === 'Radiant') return 'Radiant';
  return `${rank} ${num || ''}`.trim();
}

function buildTierGridHtml(idx, currentValue){
  const { rank, num } = parseTier(currentValue);
  const selectedLabel = tierDisplayLabel(currentValue);
  const selectedColor = rank ? tierColor(rank) : '';

  const cardsHtml = TIER_META.map(t => {
    const isRankSelected = rank === t.key;
    if(t.key === 'Radiant'){
      return `
        <button type="button"
          class="tp-card tp-card-radiant ${isRankSelected ? 'is-selected' : ''}"
          style="--tier-accent:${t.color};"
          data-idx="${idx}" data-rank="Radiant" data-num="">
          <div class="tp-card-head">
            <span class="tp-emblem" aria-hidden="true"></span>
            <div class="tp-card-titles">
              <span class="tp-name">RADIANT</span>
              <span class="tp-ko">${t.ko}</span>
            </div>
          </div>
          <span class="tp-radiant-cta">${isRankSelected ? '선택됨' : '최상위 선택'}</span>
        </button>`;
    }

    const divsHtml = t.divisions.map(n => {
      const active = isRankSelected && String(num) === String(n);
      return `<button type="button"
        class="tp-div-btn ${active ? 'active' : ''}"
        data-idx="${idx}" data-rank="${t.key}" data-num="${n}"
        aria-label="${t.key} ${n}">${ROMAN[String(n)]}</button>`;
    }).join('');

    return `
      <div class="tp-card ${isRankSelected ? 'is-selected' : ''}" style="--tier-accent:${t.color};">
        <div class="tp-card-head">
          <span class="tp-emblem" aria-hidden="true"></span>
          <div class="tp-card-titles">
            <span class="tp-name">${t.key.toUpperCase()}</span>
            <span class="tp-ko">${t.ko}</span>
          </div>
        </div>
        <div class="tp-divs">${divsHtml}</div>
      </div>`;
  }).join('');

  return `
    <div class="tp-head">
      <div class="tp-head-left">
        <span class="tp-kicker">PEAK TIER</span>
        ${selectedLabel
          ? `<span class="tp-current-pill" style="--tier-accent:${selectedColor};"><span class="tp-dot"></span>${escapeHtml(selectedLabel)}</span>`
          : `<span class="tp-current-empty">티어와 세부 등급(I·II·III)을 선택하세요</span>`}
      </div>
      <div class="tp-head-right">
        ${selectedLabel ? `<button type="button" class="tp-clear-btn" data-idx="${idx}">초기화</button>` : ''}
        <button type="button" class="tp-close-btn" data-idx="${idx}" aria-label="티어 선택 닫기">닫기</button>
      </div>
    </div>
    <div class="tp-grid">${cardsHtml}</div>
  `;
}

function wireTierPickers(wrap){
  wrap.querySelectorAll('.tier-trigger').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      openTierIdx = (openTierIdx === idx) ? null : idx;
      renderRows();
    });
  });

  wrap.querySelectorAll('.tp-div-btn, .tp-card-radiant').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      const rank = btn.dataset.rank;
      const num = btn.dataset.num;
      players[idx].tier = rank === 'Radiant' ? 'Radiant' : `${rank} ${num}`;
      openTierIdx = null;
      renderRows();
    });
  });

  wrap.querySelectorAll('.tp-clear-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      players[idx].tier = '';
      renderRows();
    });
  });

  wrap.querySelectorAll('.tp-close-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openTierIdx = null;
      renderRows();
    });
  });
}

document.addEventListener('click', (e) => {
  if(openTierIdx !== null && !e.target.closest('.tier-panel') && !e.target.closest('.tier-trigger')){
    openTierIdx = null;
    renderRows();
  }
});

$('#btnAddRow').addEventListener('click', () => {
  players.push({ tag:'', name:'', tier:'' });
  renderRows();
  const inputs = $$('#playerRows .admin-row input[data-field="tag"]');
  if(inputs.length) inputs[inputs.length - 1].focus();
});

function getCleanedPlayers(){
  return dedupePlayers(players).players;
}

$('#btnDownloadJson').addEventListener('click', () => {
  const cleaned = getCleanedPlayers();
  const blob = new Blob([JSON.stringify(cleaned, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'players.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  const msgBox = $('#saveMsg');
  msgBox.classList.remove('hidden');
  msgBox.style.background = 'var(--success-bg)';
  msgBox.style.borderColor = 'var(--success-line)';
  msgBox.style.color = 'var(--success)';
  msgBox.innerHTML = '<strong>players.json 다운로드 완료.</strong> 저장소의 <code>data/players.json</code>에 업로드해 반영할 수 있습니다.';
});

async function executeSaveToGitHub(){
  const msgBox = $('#saveMsg');
  msgBox.classList.add('hidden');

  const cleaned = getCleanedPlayers();
  const btn = $('#btnSave');
  btn.disabled = true;
  btn.textContent = '저장 중...';

  try{
    const cfg = GitHubStore.getConfig();
    const result = await GitHubStore.saveFile(cfg, cleaned, currentSha);
    currentSha = result.content ? result.content.sha : currentSha;
    players = cleaned;
    renderRows();
    $('#editorStatus').textContent = `${players.length}명 · 마지막 저장: 방금`;
    msgBox.classList.remove('hidden');
    msgBox.style.background = 'var(--success-bg)';
    msgBox.style.borderColor = 'var(--success-line)';
    msgBox.style.color = 'var(--success)';
    msgBox.innerHTML = '<strong>저장 완료.</strong> GitHub Pages에 반영되기까지 약 30초~1분 정도 걸릴 수 있습니다.';
  }catch(err){
    msgBox.classList.remove('hidden');
    msgBox.style.background = '';
    msgBox.style.borderColor = '';
    msgBox.style.color = '';
    msgBox.innerHTML = `<strong>저장 실패</strong><br>${escapeHtml(err.message)}`;
  }finally{
    btn.disabled = false;
    btn.textContent = 'GitHub에 저장';
  }
}

$('#btnSave').addEventListener('click', () => {
  ensureToken('편집한 명단을 GitHub 저장소에 커밋하려면 토큰이 필요합니다.', executeSaveToGitHub);
});

function escapeHtml(str){
  return String(str).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}
function escapeAttr(str){ return escapeHtml(str); }

/* ---------------- PENDING REGISTRATION REQUESTS ---------------- */

async function loadPendingRequests(){
  const status = $('#pendingStatus');
  const list = $('#pendingList');
  status.textContent = '불러오는 중...';
  try{
    const cfg = GitHubStore.getConfig();
    const pending = await GitHubStore.fetchPendingRequests(cfg);
    status.textContent = `${pending.length}건 대기 중`;
    renderPendingList(pending);
  }catch(err){
    status.textContent = '';
    list.innerHTML = `<div class="load-error">${escapeHtml(err.message)}</div>`;
  }
}

function renderPendingList(pending){
  const list = $('#pendingList');
  list.innerHTML = '';
  if(pending.length === 0){
    list.innerHTML = '<div class="pending-empty">대기 중인 신청이 없습니다.</div>';
    return;
  }
  pending.forEach(issue => {
    const card = document.createElement('div');
    card.className = 'pending-card';
    const rowsHtml = issue.players.map(p => `
      <div class="pending-player-row">
        <span class="p-tag">${escapeHtml(p.tag || '')}</span>
        <span class="p-name">${escapeHtml(p.name || '-')}</span>
        <span class="p-tier">${escapeHtml(p.tier || '-')}</span>
      </div>
    `).join('');
    card.innerHTML = `
      <div class="pending-card-head">
        <span class="pending-card-title">${escapeHtml(issue.title)}</span>
        <span class="pending-card-time">${new Date(issue.createdAt).toLocaleString('ko-KR')}</span>
      </div>
      ${rowsHtml}
      <div class="pending-card-actions">
        <button class="btn-approve" data-issue="${issue.number}">승인 · 명단에 추가</button>
        <button class="btn-reject" data-issue="${issue.number}">반려</button>
        <a href="${issue.url}" target="_blank" class="mini-btn" style="text-decoration:none; align-self:center;">이슈 보기</a>
      </div>
    `;
    list.appendChild(card);

    card.querySelector('.btn-approve').addEventListener('click', () => {
      ensureToken('등록 신청을 승인하고 명단에 반영하려면 GitHub 토큰이 필요합니다.', () => approveRequest(issue));
    });
    card.querySelector('.btn-reject').addEventListener('click', () => {
      ensureToken('등록 신청 이슈를 반려(닫기)하려면 GitHub 토큰이 필요합니다.', () => rejectRequest(issue));
    });
  });
}

async function approveRequest(issue){
  const cfg = GitHubStore.getConfig();
  const buttons = $$(`.pending-card-actions button[data-issue="${issue.number}"]`);
  buttons.forEach(b => b.disabled = true);
  try{
    const additions = issue.players
      .map(p => ({ tag:(p.tag||'').trim(), name:(p.name||'').trim(), tier:(p.tier||'').trim() }))
      .filter(p => p.tag !== '');
    const merged = dedupePlayers(players.concat(additions)).players;
    const result = await GitHubStore.saveFile(cfg, merged, currentSha);
    currentSha = result.content ? result.content.sha : currentSha;
    players = merged;
    renderRows();
    $('#editorStatus').textContent = `${players.length}명 · 마지막 저장: 방금`;

    await GitHubStore.closeIssue(cfg, issue.number, '승인되어 참가자 명단에 반영되었습니다.');
    loadPendingRequests();
  }catch(err){
    alert(`승인 처리 실패: ${err.message}`);
    buttons.forEach(b => b.disabled = false);
  }
}

async function rejectRequest(issue){
  if(!confirm('이 신청을 반려하시겠습니까? (명단에는 추가되지 않고 이슈만 닫힙니다)')) return;
  const cfg = GitHubStore.getConfig();
  const buttons = $$(`.pending-card-actions button[data-issue="${issue.number}"]`);
  buttons.forEach(b => b.disabled = true);
  try{
    await GitHubStore.closeIssue(cfg, issue.number, '반려되어 명단에 반영되지 않았습니다.');
    loadPendingRequests();
  }catch(err){
    alert(`반려 처리 실패: ${err.message}`);
    buttons.forEach(b => b.disabled = false);
  }
}

$('#btnRefreshPending').addEventListener('click', loadPendingRequests);

boot();
