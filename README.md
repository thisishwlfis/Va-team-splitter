# MatchSplit 실시간 발로란트 티어·태그 자동 동기화 설정

MatchSplit 사이트(`index.html`)가 로딩될 때 `data/players.json`의 참가자 티어와 라이엇 태그를 자동으로 최신화하려면, 무료 **Cloudflare Workers**에 `valorant-sync-worker.js`를 한 번만 배포해 연결하면 됩니다.

## 1. HenrikDev API 키 발급
1. HenrikDev Discord 또는 공식 포털(`docs.henrikdev.xyz`)에서 무료 발로란트 API 키를 발급받습니다.

## 2. Cloudflare Workers 배포 (무료)
1. [Cloudflare Dashboard](https://dash.cloudflare.com/) 로그인 → **Workers & Pages** → **Create** → **Create Worker**
2. 편집기에 `worker/valorant-sync-worker.js` 파일 내용을 그대로 붙여넣고 **Deploy** 클릭
3. 배포된 Worker의 **Settings → Variables and Secrets → Add** 클릭
   - **Type**: `Secret`
   - **Variable name**: `HENRIK_API_KEY`
   - **Value**: 발급받은 HenrikDev API 키
4. 저장 후 생성된 Worker 주소(예: `https://matchsplit-sync.계정명.workers.dev`)를 복사합니다.

## 3. MatchSplit에 주소 연결
저장소 루트의 `riot-sync.js` 상단에서 `workerUrl`만 채워 커밋하면 끝입니다.

```js
const RIOT_SYNC_CONFIG = {
  workerUrl: 'https://matchsplit-sync.계정명.workers.dev',
  region: 'kr',
  platform: 'pc',
  tierMode: 'peak', // 'peak'(역대 최고 티어) 또는 'current'(현재 시즌 티어)
  cacheMinutes: 30
};
```

## 동작 방식
- 사이트를 열면 먼저 `data/players.json`을 즉시 표시해 로딩 지연이 없습니다.
- 바로 백그라운드에서 Worker로 참가자 목록을 일괄 조회해 **최신 티어와 정확한 라이엇 태그**를 자동 반영합니다.
- Worker(30분 엣지 캐시)와 브라우저(`localStorage` 30분 캐시) 이중 캐시를 적용해 API 한도를 아끼고 빠르게 갱신합니다.
