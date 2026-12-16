/* ============================================================
   register.js
   일반 참가자용 "등록 신청" 폼.
   보안을 위해 이 페이지는 GitHub 쓰기 토큰을 전혀 사용하지 않습니다.
   대신 신청 내용을 GitHub "새 이슈 작성" 화면에 미리 채워 넣고,
   방문자가 직접 GitHub 계정으로 로그인해 "Submit new issue"를
   눌러 제출하는 방식입니다.
   ============================================================ */
const OWNER = 'thisishwlfis';
const REPO = 'Va-team-splitter';
const REG_LABEL = 'registration-pending';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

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

let players = [{ tag:'', name:'', tier:'' }];
let openTierIdx = null;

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
    const isRadiant = t.key === 'Radiant';

    if(isRadiant){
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

function updateCountBadge(){
  const filled = players.filter(p => (p.tag || '').trim() !== '').length;
  const badge = $('#regCountBadge');
  if(!badge) return;
  badge.textContent = filled > 0 ? `${filled}명 입력됨 · 총 ${players.length}칸` : `${players.length}명 작성 중`;
  badge.classList.toggle('is-connected', filled > 0);
}

function isValidTagFormat(tag){
  const t = (tag || '').trim();
  if(!t) return false;
  const parts = t.split('#');
  return parts.length === 2 && parts[0].trim().length > 0 && parts[1].trim().length > 0;
}

function renderRows(){
  const wrap = $('#playerRows');
  wrap.innerHTML = '';

  players.forEach((p, idx) => {
    const card = document.createElement('div');
    card.className = 'reg-card';

    const { rank, num } = parseTier(p.tier);
    const accent = rank ? tierColor(rank) : '';
    const hasTier = Boolean(rank);
    const triggerLabel = hasTier
      ? (rank === 'Radiant' ? 'Radiant' : `${rank} ${num || ''}`.trim())
      : '최고 티어 선택';
    const koSub = rank && TIER_MAP[rank] ? TIER_MAP[rank].ko : '';
    const isOpen = openTierIdx === idx;
    const tagTrim = (p.tag || '').trim();
    const tagValid = isValidTagFormat(tagTrim);
    const tagStateClass = !tagTrim ? '' : (tagValid ? 'is-valid' : 'is-warn');
    const tagStateText = !tagTrim ? '예: 닉네임#KR1' : (tagValid ? '형식 확인됨' : '#태그까지 입력해주세요');

    card.innerHTML = `
      <div class="reg-card-head">
        <div class="reg-card-num">PLAYER ${String(idx + 1).padStart(2, '0')}</div>
        ${players.length > 1
          ? `<button type="button" class="mini-btn reg-remove-btn" data-idx="${idx}">삭제</button>`
          : `<span class="reg-card-hint">필수 입력</span>`}
      </div>

      <div class="reg-fields">
        <label class="reg-field">
          <span class="reg-field-label">
            <span>라이엇 ID (닉네임#태그)</span>
            <em class="reg-tag-hint ${tagStateClass}" data-hint-idx="${idx}">${tagStateText}</em>
          </span>
          <input type="text" data-field="tag" data-idx="${idx}" value="${escapeAttr(p.tag)}" placeholder="닉네임#KR1" autocomplete="off" />
        </label>

        <label class="reg-field">
          <span class="reg-field-label"><span>실명</span></span>
          <input type="text" data-field="name" data-idx="${idx}" value="${escapeAttr(p.name)}" placeholder="홍길동" autocomplete="off" />
        </label>

        <div class="reg-field">
          <span class="reg-field-label"><span>최고 티어</span></span>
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
        </div>
      </div>

      <div class="tier-panel ${isOpen ? 'open' : ''}" data-idx="${idx}">
        <div class="tier-panel-inner">${buildTierGridHtml(idx, p.tier)}</div>
      </div>
    `;
    wrap.appendChild(card);
  });

  wrap.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.idx);
      const field = inp.dataset.field;
      players[idx][field] = inp.value;
      if(field === 'tag'){
        const hint = wrap.querySelector(`[data-hint-idx="${idx}"]`);
        if(hint){
          const v = inp.value.trim();
          const ok = isValidTagFormat(v);
          hint.className = 'reg-tag-hint ' + (!v ? '' : (ok ? 'is-valid' : 'is-warn'));
          hint.textContent = !v ? '예: 닉네임#KR1' : (ok ? '형식 확인됨' : '#태그까지 입력해주세요');
        }
        updateCountBadge();
      }
    });
  });

  wrap.querySelectorAll('.reg-remove-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      players.splice(idx, 1);
      if(openTierIdx === idx) openTierIdx = null;
      else if(openTierIdx !== null && openTierIdx > idx) openTierIdx -= 1;
      renderRows();
    });
  });

  wireTierPickers(wrap);
  updateCountBadge();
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
  openTierIdx = null;
  renderRows();
  const inputs = $$('#playerRows input[data-field="tag"]');
  if(inputs.length) inputs[inputs.length - 1].focus();
});

$('#btnSubmit').addEventListener('click', () => {
  const msgBox = $('#submitMsg');
  msgBox.classList.add('hidden');
  msgBox.style.background = '';
  msgBox.style.borderColor = '';
  msgBox.style.color = '';

  const seenTags = new Set();
  const cleaned = players
    .map(p => ({ tag: (p.tag||'').trim(), name: (p.name||'').trim(), tier: (p.tier||'').trim() }))
    .filter(p => {
      if(p.tag === '') return false;
      const key = p.tag.replace(/\s+/g, ' ').toLowerCase();
      if(seenTags.has(key)) return false;
      seenTags.add(key);
      return true;
    });

  if(cleaned.length === 0){
    msgBox.classList.remove('hidden');
    msgBox.innerHTML = '<strong>닉네임#태그를 최소 1명 이상 입력해주세요.</strong>';
    return;
  }

  const invalidTag = cleaned.find(p => !isValidTagFormat(p.tag));
  if(invalidTag){
    msgBox.classList.remove('hidden');
    msgBox.innerHTML = `<strong>라이엇 ID 형식 확인</strong><br><code>${escapeHtml(invalidTag.tag)}</code>에 <b>#태그</b>를 포함해 입력해주세요. (예: 닉네임#KR1)`;
    return;
  }

  if(OWNER === 'YOUR_GITHUB_ID' || REPO === 'YOUR_REPO_NAME'){
    msgBox.classList.remove('hidden');
    msgBox.innerHTML = '<strong>사이트 설정 오류</strong><br>register.js 상단의 OWNER/REPO 값이 아직 설정되지 않았습니다. 관리자에게 문의하세요.';
    return;
  }

  const title = cleaned.length === 1
    ? `[등록신청] ${cleaned[0].tag}`
    : `[등록신청] ${cleaned[0].tag} 외 ${cleaned.length - 1}명`;

  const listText = cleaned.map(p =>
    `- **${p.tag}** / 실명: ${p.name || '-'} / 최고티어: ${p.tier || '-'}`
  ).join('\n');

  const body =
`### 참가자 등록 신청

${listText}

---
관리자는 참가자 관리 페이지의 "등록 신청 대기 목록"에서 이 신청을 승인/반려할 수 있습니다.

<!-- REG_DATA
${JSON.stringify(cleaned)}
-->`;

  const url = `https://github.com/${OWNER}/${REPO}/issues/new`
    + `?title=${encodeURIComponent(title)}`
    + `&body=${encodeURIComponent(body)}`
    + `&labels=${encodeURIComponent(REG_LABEL)}`;

  window.open(url, '_blank');

  msgBox.classList.remove('hidden');
  msgBox.style.background = 'var(--success-bg)';
  msgBox.style.borderColor = 'var(--success-line)';
  msgBox.style.color = 'var(--success)';
  msgBox.innerHTML = '<strong>새 탭이 열렸습니다.</strong> GitHub 화면에서 "Submit new issue" 버튼을 눌러야 신청이 최종 접수됩니다.';
});

function escapeHtml(str){
  return String(str).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}
function escapeAttr(str){ return escapeHtml(str); }

renderRows();
