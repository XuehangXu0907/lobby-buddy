// User-facing text in English, Simplified Chinese, Traditional Chinese and
// Korean. The language follows the League client's locale; English is the
// fallback for every other locale and for any missing key.

export const LANGUAGES = ['en', 'zh-Hans', 'zh-Hant', 'ko']

const en = {
  shuffle: 'Shuffle',
  shuffleLocked: 'Shuffle {n}s',
  toastShuffleLocked: 'Teams were just posted — shuffle again in {n}s',
  confirm: 'Confirm',
  remind: 'Remind',
  find: 'Search & invite',
  findPlaceholder: 'Paste Name#TAG & Invite',
  findHint: 'Paste a full Riot ID, e.g. Name#TAG',
  findNeedTag: 'Needs the full Name#TAG',
  findSearching: 'Searching…',
  findNotFound: 'No player with this Riot ID',
  findFailed: 'Search failed, try again',
  findGames: '{n} games',
  findLevel: 'Lv {n}',
  invite: 'Invite',
  findInLobby: 'In lobby',
  findInvited: 'Invited',
  toastInvited: 'Invited {name}',
  toastInviteFailed: 'Invite failed',
  previewAvg: 'avg {n}',
  previewNote: 'Avoided teammates from the last {n} custom games',
  previewDiscard: 'Discard',
  reminderLine: 'Please move: {moves}',
  reminderMove: '{name} → {team}',
  reminderSep: '、',
  wrongTeam: 'Wrong team',
  wrongTeamTitle: 'Should be on {team}',
  team1: 'Team 1',
  team2: 'Team 2',
  noRating: 'Unavailable',
  noGames: 'No games',
  fewGames: 'Few games',
  ratingLabel: 'Rating {n}',
  teamAvg: 'AVG',
  ratingShort: 'RATING',
  kdaLabel: 'KDA',
  kda: 'KDA {n}',
  cardGames: 'Last {n} games',
  cardAverage: '50 = average',
  cardKda: 'Avg KDA',
  cardFront: 'Frontline {n}%',
  cardRanged: 'Ranged {n}%',
  styleFront: 'Frontline',
  styleRanged: 'Ranged',
  styleMixed: 'Mixed',
  itemDamage: 'Damage',
  itemKp: 'KP',
  itemTaken: 'Tanked',
  itemCc: 'CC',
  itemProtect: 'Protect',
  itemWin: 'Wins',
  itemStructures: 'Towers',
  itemMinions: 'Minions',
  toastNoChat: 'Lobby chat not found',
  toastNoSignature: 'Cannot sign the teams yet, try again',
  toastIgnoredPost: 'Ignored a team message without a valid code (typed by hand?)',
  toastUpdate: 'Lobby Buddy {v} is available. Run install-update.cmd in the lobby-buddy folder (or download it from GitHub).',
  toastOldCopy: 'An old room-shuffle copy is still installed. Delete the room-shuffle folder in Pengu Loader\\plugins, or run install-update.cmd.',
  updateAvailable: '{v} available',
  toastSendFailed: 'Send failed: {reason}',
  toastSent: 'Sent to lobby chat',
  autoMovedBlue: 'Auto switch: moved to Team 1',
  autoMovedRed: 'Auto switch: moved to Team 2',
  autoWaiting: 'Auto switch: waiting for a seat',
  autoFailed: 'Auto switch: move failed',
  unknownPlayer: 'Unknown player',
  setShowRatings: 'Show ratings',
  setBalance: 'Balance by rating',
  setAutoSwitch: 'Auto switch sides',
  setAutoAccept: 'Auto accept',
  setDeclineAfterAccept: 'Decline after accept',
  setBenchNoCooldown: 'ARAM free bench swap',
  setLanguage: 'Language',
  langAuto: 'Auto (client)',
  settingsTitle: 'Lobby Buddy settings',
  chatTeam1: 'Team 1',
  chatTeam2: 'Team 2',
  chatLine: '[{team}] {names}'
}

const zhHans = {
  shuffle: '随机分队',
  shuffleLocked: '随机分队 {n}s',
  toastShuffleLocked: '刚发过分队，{n} 秒后才能再随机',
  confirm: '确认',
  remind: '提醒换边',
  find: '搜索&邀请',
  findPlaceholder: '粘贴 名字#tag & 邀请',
  findHint: '粘贴完整的 Riot ID，例如 名字#tag',
  findNeedTag: '需要完整的 名字#tag',
  findSearching: '查找中…',
  findNotFound: '找不到这个玩家',
  findFailed: '查找失败，请重试',
  findGames: '最近 {n} 把',
  findLevel: 'Lv {n}',
  invite: '邀请',
  findInLobby: '已在房间',
  findInvited: '已邀请',
  toastInvited: '已邀请 {name}',
  toastInviteFailed: '邀请失败',
  previewAvg: '均分 {n}',
  previewNote: '已避开最近 {n} 把自定义的队友',
  previewDiscard: '放弃',
  reminderLine: '请换边：{moves}',
  reminderMove: '{name} 去{team}',
  wrongTeam: '进错队',
  wrongTeamTitle: '应该去{team}',
  team1: '一队',
  team2: '二队',
  noRating: '查不到',
  noGames: '暂无战绩',
  fewGames: '场次太少',
  ratingLabel: '评分 {n}',
  teamAvg: '均分',
  ratingShort: '评分',
  kdaLabel: 'KDA',
  kda: 'KDA {n}',
  cardGames: '近 {n} 场',
  cardAverage: '50 为平均',
  cardKda: '场均 KDA',
  cardFront: '前排 {n}%',
  cardRanged: '远程 {n}%',
  styleFront: '前排',
  styleRanged: '远程',
  styleMixed: '混合',
  itemDamage: '输出',
  itemKp: '参团',
  itemTaken: '承伤',
  itemCc: '控制',
  itemProtect: '保护',
  itemWin: '胜负',
  itemStructures: '推塔',
  itemMinions: '补刀',
  toastNoChat: '找不到房间聊天',
  toastNoSignature: '暂时没法生成校验码，请再试一次',
  toastIgnoredPost: '忽略了一条校验不通过的分队消息（可能是手打的）',
  toastUpdate: '开黑助手有新版本 {v}：运行 lobby-buddy 文件夹里的 install-update.cmd，或到 GitHub 下载。',
  toastOldCopy: '旧版 room-shuffle 还装着，请删除 Pengu Loader\\plugins 里的 room-shuffle 文件夹，或运行 install-update.cmd。',
  updateAvailable: '有新版本 {v}',
  toastSendFailed: '发送失败：{reason}',
  toastSent: '已发到房间聊天',
  autoMovedBlue: '自动换边：已换到一队',
  autoMovedRed: '自动换边：已换到二队',
  autoWaiting: '自动换边：等位置空出来',
  autoFailed: '自动换边：没换成功',
  unknownPlayer: '未知玩家',
  setShowRatings: '显示评分',
  setBalance: '按评分平衡两队',
  setAutoSwitch: '自动换边',
  setAutoAccept: '自动接受对局',
  setDeclineAfterAccept: '接受后还能拒绝',
  setBenchNoCooldown: '大乱斗秒换英雄',
  setLanguage: 'Language',
  langAuto: '跟随客户端',
  settingsTitle: '开黑助手设置',
  chatTeam1: '一队',
  chatTeam2: '二队',
  chatLine: '【{team}】{names}'
}

const zhHant = {
  ...zhHans,
  confirm: '確認',
  remind: '提醒換邊',
  find: '搜尋&邀請',
  findPlaceholder: '貼上 名字#tag & 邀請',
  findHint: '貼上完整的 Riot ID，例如 名字#tag',
  findNeedTag: '需要完整的 名字#tag',
  findSearching: '查找中…',
  findNotFound: '找不到這個玩家',
  findFailed: '查找失敗，請重試',
  findGames: '最近 {n} 把',
  findLevel: 'Lv {n}',
  invite: '邀請',
  findInLobby: '已在房間',
  findInvited: '已邀請',
  toastInvited: '已邀請 {name}',
  toastInviteFailed: '邀請失敗',
  previewNote: '已避開最近 {n} 把自訂的隊友',
  previewDiscard: '放棄',
  reminderLine: '請換邊：{moves}',
  reminderMove: '{name} 去{team}',
  wrongTeam: '進錯隊',
  wrongTeamTitle: '應該去{team}',
  shuffle: '隨機分隊',
  shuffleLocked: '隨機分隊 {n}s',
  toastShuffleLocked: '剛發過分隊，{n} 秒後才能再隨機',
  team1: '一隊',
  team2: '二隊',
  ratingShort: '評分',
  cardGames: '近 {n} 場',
  cardAverage: '50 為平均',
  cardKda: '場均 KDA',
  cardRanged: '遠程 {n}%',
  styleRanged: '遠程',
  noRating: '查不到',
  noGames: '暫無戰績',
  fewGames: '場次太少',
  itemDamage: '輸出',
  itemKp: '參團',
  itemTaken: '承傷',
  itemCc: '控制',
  itemProtect: '保護',
  itemWin: '勝負',
  itemStructures: '推塔',
  itemMinions: '補刀',
  toastNoChat: '找不到房間聊天',
  toastNoSignature: '暫時沒法產生校驗碼，請再試一次',
  toastIgnoredPost: '忽略了一條校驗不通過的分隊訊息（可能是手打的）',
  toastUpdate: '開黑助手有新版本 {v}：執行 lobby-buddy 資料夾裡的 install-update.cmd，或到 GitHub 下載。',
  toastOldCopy: '舊版 room-shuffle 還裝著，請刪除 Pengu Loader\\plugins 裡的 room-shuffle 資料夾，或執行 install-update.cmd。',
  updateAvailable: '有新版本 {v}',
  toastSendFailed: '發送失敗：{reason}',
  toastSent: '已發到房間聊天',
  autoMovedBlue: '自動換邊：已換到一隊',
  autoMovedRed: '自動換邊：已換到二隊',
  autoWaiting: '自動換邊：等位置空出來',
  autoFailed: '自動換邊：沒換成功',
  unknownPlayer: '未知玩家',
  setShowRatings: '顯示評分',
  setBalance: '按評分平衡兩隊',
  setAutoSwitch: '自動換邊',
  setAutoAccept: '自動接受對局',
  setDeclineAfterAccept: '接受後還能拒絕',
  setBenchNoCooldown: '大亂鬥秒換英雄',
  setLanguage: 'Language',
  langAuto: '跟隨客戶端',
  settingsTitle: '開黑助手設定',
  chatTeam1: '一隊',
  chatTeam2: '二隊'
}

const ko = {
  shuffle: '팀 섞기',
  shuffleLocked: '팀 섞기 {n}s',
  toastShuffleLocked: '방금 팀이 올라왔어요. {n}초 뒤에 다시 섞을 수 있어요',
  confirm: '확인',
  remind: '이동 알림',
  find: '검색 & 초대',
  findPlaceholder: '이름#태그 붙여넣고 초대',
  findHint: 'Riot ID 전체를 붙여넣으세요 (예: 이름#태그)',
  findNeedTag: '이름#태그 전체가 필요해요',
  findSearching: '검색 중…',
  findNotFound: '이 Riot ID의 플레이어가 없어요',
  findFailed: '검색 실패, 다시 시도해 주세요',
  findGames: '최근 {n}판',
  findLevel: 'Lv {n}',
  invite: '초대',
  findInLobby: '이미 방에 있음',
  findInvited: '초대함',
  toastInvited: '{name} 초대함',
  toastInviteFailed: '초대 실패',
  previewAvg: '평균 {n}',
  previewNote: '최근 사용자 설정 게임 {n}판의 팀원은 피했어요',
  previewDiscard: '취소',
  reminderLine: '팀을 옮겨 주세요: {moves}',
  reminderMove: '{name} → {team}',
  reminderSep: ', ',
  wrongTeam: '잘못된 팀',
  wrongTeamTitle: '{team}으로 가야 해요',
  team1: '1팀',
  team2: '2팀',
  noRating: '정보 없음',
  noGames: '전적 없음',
  fewGames: '판수 적음',
  ratingLabel: '점수 {n}',
  teamAvg: '평균',
  ratingShort: '점수',
  kdaLabel: 'KDA',
  kda: 'KDA {n}',
  cardGames: '최근 {n}판',
  cardAverage: '50 = 평균',
  cardKda: '판당 평균 KDA',
  cardFront: '근접 {n}%',
  cardRanged: '원거리 {n}%',
  styleFront: '근접',
  styleRanged: '원거리',
  styleMixed: '혼합',
  itemDamage: '딜량',
  itemKp: '킬관여',
  itemTaken: '받은 피해',
  itemCc: 'CC',
  itemProtect: '보호',
  itemWin: '승패',
  itemStructures: '포탑',
  itemMinions: 'CS',
  toastNoChat: '방 채팅을 찾을 수 없어요',
  toastNoSignature: '아직 확인 코드를 만들 수 없어요. 다시 시도해 주세요',
  toastIgnoredPost: '확인 코드가 맞지 않는 팀 메시지를 무시했어요 (직접 입력한 것 같아요)',
  toastUpdate: 'Lobby Buddy {v} 버전이 나왔어요. lobby-buddy 폴더의 install-update.cmd를 실행하거나 GitHub에서 받으세요.',
  toastOldCopy: '예전 room-shuffle이 아직 설치되어 있어요. Pengu Loader\\plugins의 room-shuffle 폴더를 지우거나 install-update.cmd를 실행하세요.',
  updateAvailable: '{v} 업데이트 있음',
  toastSendFailed: '전송 실패: {reason}',
  toastSent: '방 채팅에 보냈어요',
  autoMovedBlue: '자동 이동: 1팀으로 옮겼어요',
  autoMovedRed: '자동 이동: 2팀으로 옮겼어요',
  autoWaiting: '자동 이동: 자리가 나기를 기다리는 중',
  autoFailed: '자동 이동: 옮기지 못했어요',
  unknownPlayer: '알 수 없는 플레이어',
  setShowRatings: '점수 표시',
  setBalance: '점수로 팀 밸런스 맞추기',
  setAutoSwitch: '자동 팀 이동',
  setAutoAccept: '자동 수락',
  setDeclineAfterAccept: '수락 후에도 거절 가능',
  setBenchNoCooldown: '칼바람 벤치 즉시 교체',
  setLanguage: 'Language',
  langAuto: '자동 (클라이언트)',
  settingsTitle: 'Lobby Buddy 설정',
  chatTeam1: '1팀',
  chatTeam2: '2팀',
  chatLine: '[{team}] {names}'
}

const TABLES = { en, 'zh-Hans': zhHans, 'zh-Hant': zhHant, ko }

// Maps a client locale (en_US, zh_TW, ko_KR, also a browser tag like zh-Hant)
// to one of LANGUAGES. Anything unknown is English.
export function pickLanguage(locale) {
  const text = String(locale == null ? '' : locale).trim().replace(/-/g, '_').toLowerCase()
  if (text === 'ko' || text.startsWith('ko_')) return 'ko'
  if (!text.startsWith('zh')) return 'en'
  if (text.includes('hant') || text === 'zh_tw' || text === 'zh_hk') return 'zh-Hant'
  return 'zh-Hans'
}

// The English keys a language has no text of its own for (they show in English).
export function missingKeys(language) {
  const table = TABLES[language] || {}
  return Object.keys(en).filter(key => !(key in table))
}

// The language to show for a stored choice: 'auto' (or anything unknown) is the client's.
export function resolveLanguage(choice, clientLanguage) {
  return LANGUAGES.includes(choice) ? choice : clientLanguage
}

let current = 'en'
const listeners = []

export function getLanguage() {
  return current
}

export function setLanguage(language) {
  const next = LANGUAGES.includes(language) ? language : 'en'
  if (next === current) return
  current = next
  for (const fn of listeners.slice()) {
    try {
      fn(current)
    } catch (e) {
      console.warn('[lobby-buddy] language listener failed', e)
    }
  }
}

// Calls fn(language) whenever the language really changes.
export function onLanguageChange(fn) {
  listeners.push(fn)
}

// Text for a key in the current language; {name} placeholders take params.
export function t(key, params) {
  const text = TABLES[current][key] ?? en[key] ?? key
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (all, name) => (name in params ? String(params[name]) : all))
}
