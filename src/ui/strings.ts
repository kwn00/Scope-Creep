/**
 * Every player-facing UI string, bilingual. Resolve with `t(key)` (current language via src/i18n.ts)
 * or the small formatter helpers below for strings with parameters.
 */
import { curly, getLang, tx } from '../i18n';
import type { Txt } from '../types';

type Pair = { en: string; ko: string };

export const S = {
  // brand / title
  brand: { en: 'Parallax & Partners', ko: '패럴랙스 앤 파트너스' },
  tagline: { en: 'Every task looks small from far away.', ko: '멀리서 보면 모든 일이 작아 보인다.' },
  continue: { en: 'Continue', ko: '이어하기' },
  est: { en: 'Est. 1956', ko: '1956년 창립' },
  start: { en: 'Start', ko: '시작하기' },
  startSub: { en: 'Your first day', ko: '첫 출근' },
  newGame: { en: 'New game', ko: '처음부터' },
  levelSelect: { en: 'Departments', ko: '부서 안내도' },
  settings: { en: 'Settings', ko: '설정' },
  language: { en: 'Language', ko: '언어' },
  touchNotice: {
    en: 'Scope Creep is made for a desktop with mouse & keyboard. Touch controls are not supported.',
    ko: 'Scope Creep은 마우스와 키보드가 있는 데스크톱용 게임이에요. 터치 조작은 지원하지 않아요.',
  },

  // footer hints
  hSelect: { en: 'Select', ko: '선택' },
  hMove: { en: 'Move', ko: '이동' },
  hBack: { en: 'Back', ko: '뒤로' },
  hBrowse: { en: 'Browse', ko: '둘러보기' },

  // controls
  kMove: { en: 'Move', ko: '이동' },
  kLook: { en: 'Look', ko: '시점' },
  kGrab: { en: 'Grab & drop', ko: '집기 · 놓기' },
  kGrabShort: { en: 'Grab', ko: '집기' },
  kDrop: { en: 'Drop', ko: '놓기' },
  kRotate: { en: 'Rotate', ko: '회전' },
  kJump: { en: 'Jump', ko: '점프' },
  kRestart: { en: 'Restart', ko: '재시작' },
  kPause: { en: 'Pause', ko: '일시정지' },
  keyMouse: { en: 'Mouse', ko: '마우스' },
  keyClick: { en: 'Click', ko: '클릭' },
  keyWheel: { en: 'Wheel', ko: '휠' },
  keySpace: { en: 'Space', ko: 'Space' },

  // level select: the directory in the lobby
  directory: { en: 'Directory', ko: '층별 안내' },
  play: { en: 'Go to floor', ko: '이 층으로' },
  again: { en: 'Play again', ko: '다시 하기' },
  lockedSub: { en: 'Your badge does not open this door yet.', ko: '아직 출입증으로 열 수 없는 문이에요.' },
  status: { en: 'Status', ko: '상태' },
  noTime: { en: 'No time yet', ko: '기록 없음' },
  statusDone: { en: 'Closed', ko: '완료' },
  statusTodo: { en: 'Open', ko: '진행 가능' },
  statusLocked: { en: 'Blocked', ko: '대기' },
  best: { en: 'Best', ko: '최고 기록' },
  par: { en: 'Par', ko: '목표' },
  back: { en: 'Back', ko: '뒤로' },
  leaderboard: { en: 'Leaderboard', ko: '리더보드' },
  top10: { en: 'Top 10', ko: '상위 10' },
  close: { en: 'Close', ko: '닫기' },

  // leaderboard states
  lbLoading: { en: 'Fetching the rankings…', ko: '순위를 불러오는 중…' },
  lbOffline: { en: 'Leaderboard is offline', ko: '리더보드에 연결할 수 없어요' },
  lbOfflineSub: { en: 'Your times are still saved on this device.', ko: '기록은 이 기기에 그대로 저장돼요.' },
  lbEmpty: { en: 'No times yet. Be the first.', ko: '아직 기록이 없어요. 첫 주인공이 되어 보세요.' },
  you: { en: 'You', ko: '나' },

  // intro
  workOrder: { en: 'Work order', ko: '작업 지시서' },
  signature: { en: 'Approved by', ko: '승인' },
  signatureValue: { en: 'All of Management', ko: '경영진 전원' },
  assignee: { en: 'Assignee', ko: '담당자' },
  assigneeYou: { en: 'You (contractor)', ko: '나 (외주)' },
  estimate: { en: 'Estimate', ko: '예상 소요' },
  priority: { en: 'Priority', ko: '우선순위' },
  priorityValue: { en: 'Highest', ko: '최우선' },
  clickToStart: { en: 'Click to start', ko: '클릭해서 시작' },
  clickToStartSub: { en: 'Mouse is captured while you play · Esc to pause', ko: '플레이 중에는 마우스가 고정돼요 · Esc로 일시정지' },

  // pause
  paused: { en: 'Paused', ko: '일시정지' },
  pausedSub: { en: 'Out of office. Back in five.', ko: '잠시 자리 비움. 5분 뒤 복귀.' },
  elapsed: { en: 'On the clock', ko: '근무 시간' },
  resume: { en: 'Resume', ko: '계속하기' },
  restart: { en: 'Restart level', ko: '레벨 재시작' },
  quit: { en: 'Quit to title', ko: '타이틀로 나가기' },

  // complete
  resolved: { en: 'Ticket resolved', ko: '티켓 해결 완료' },
  time: { en: 'Time', ko: '기록' },
  prevBest: { en: 'Previous best', ko: '이전 최고 기록' },
  firstClear: { en: 'First clear', ko: '첫 클리어' },
  newBest: { en: 'New best', ko: '신기록' },
  underPar: { en: 'Under par', ko: '목표 달성' },
  nameLabel: { en: 'Your name on the leaderboard', ko: '리더보드에 올릴 이름' },
  namePlaceholder: { en: 'e.g. Intern #4', ko: '예: 4번 인턴' },
  submit: { en: 'Submit', ko: '등록' },
  sending: { en: 'Sending…', ko: '보내는 중…' },
  submitOffline: { en: 'Offline — your time is saved on this device.', ko: '오프라인 — 기록은 이 기기에 저장됐어요.' },
  submitRejected: { en: 'That name or time was rejected. Try another name.', ko: '이름이나 기록이 거부됐어요. 다른 이름으로 시도해 보세요.' },
  submitIdle: { en: 'Max 16 characters. Be nice, HR is watching.', ko: '최대 16자. 인사팀이 보고 있어요.' },
  next: { en: 'Next level', ko: '다음 레벨' },
  finish: { en: 'Wrap up', ko: '마무리하기' },
  retry: { en: 'Retry', ko: '다시 하기' },
  menu: { en: 'Menu', ko: '메뉴' },

  // ending
  delivered: { en: 'Scope delivered.', ko: '스코프 납품 완료.' },
  deliveredSub: {
    en: 'Every ticket closed. Management is thrilled and has already added more.',
    ko: '모든 티켓을 닫았습니다. 경영진은 무척 기뻐하며 벌써 티켓을 더 추가했어요.',
  },
  totalBest: { en: 'Total best time', ko: '최고 기록 합계' },
  ticketsClosed: { en: 'Tickets closed', ko: '닫은 티켓' },
  credits: { en: 'Credits', ko: '크레딧' },
  backToTitle: { en: 'Back to title', ko: '타이틀로' },
  thanks: { en: 'Thanks for playing.', ko: '플레이해 주셔서 고마워요.' },

  // activity feed (level complete)
  management: { en: 'Management', ko: '경영진' },

  // transitions
  goingTo: { en: 'Next stop', ko: '이번 층은' },

  // settings
  tabGraphics: { en: 'Graphics', ko: '그래픽' },
  tabControls: { en: 'Controls', ko: '조작' },
  tabAudio: { en: 'Audio', ko: '사운드' },
  tabGeneral: { en: 'General', ko: '일반' },
  renderScale: { en: 'Render scale', ko: '렌더링 배율' },
  renderScaleHint: { en: 'Lower is faster and softer. It also drops by itself when needed.', ko: '낮추면 빨라지고 조금 흐려져요. 필요하면 자동으로도 낮아져요.' },
  motionBlur: { en: 'Motion blur', ko: '모션 블러' },
  motionBlurHint: { en: 'Smears fast turns, like a film camera.', ko: '빠르게 돌아볼 때 영화처럼 번져 보여요.' },
  grain: { en: 'Film grain', ko: '필름 그레인' },
  volumetrics: { en: 'Light shafts and haze', ko: '빛줄기와 안개' },
  volumetricsHint: { en: 'Sunbeams, dusty air and glow around lamps. High and Ultra.', ko: '햇살, 공기 중 먼지, 조명 주변의 은은한 빛. 높음과 최고에서 적용돼요.' },
  fovHint: { en: 'Changes how much you see, and with it how large things look.', ko: '보이는 범위가 달라지고, 그만큼 물건의 크기도 다르게 보여요.' },
  needsPipeline: { en: 'Not available on Low.', ko: '낮음에서는 사용할 수 없어요.' },
  resetDefaults: { en: 'Restore defaults', ko: '기본값으로' },
  keys: { en: 'Keys', ko: '키 안내' },

  // settings (rows)
  settingsSub: { en: 'Changes apply instantly.', ko: '변경 사항은 바로 적용돼요.' },
  sensitivity: { en: 'Mouse sensitivity', ko: '마우스 감도' },
  invertY: { en: 'Invert Y axis', ko: '상하 반전' },
  fov: { en: 'Field of view', ko: '시야각' },
  quality: { en: 'Graphics quality', ko: '그래픽 품질' },
  qualityLow: { en: 'Low', ko: '낮음' },
  qualityMedium: { en: 'Medium', ko: '중간' },
  qualityHigh: { en: 'High', ko: '높음' },
  qualityUltra: { en: 'Ultra', ko: '최고' },
  qualityHint: {
    en: 'Low draws without effects. Medium suits laptops. High adds reflections and light shafts. Ultra is for strong graphics cards.',
    ko: '낮음은 효과 없이 그려요. 중간은 노트북에 알맞고, 높음은 반사와 빛줄기를 더해요. 최고는 고성능 그래픽카드용이에요.',
  },
  volume: { en: 'Master volume', ko: '전체 볼륨' },
  music: { en: 'Music', ko: '음악' },
  showTimer: { en: 'Show timer', ko: '타이머 표시' },
  on: { en: 'On', ko: '켬' },
  off: { en: 'Off', ko: '끔' },
  done: { en: 'Done', ko: '완료' },

  // loading
  loading: { en: 'Loading the office…', ko: '사무실 준비 중…' },
  setting: { en: 'Setting up the office', ko: '사무실을 여는 중' },

  // HUD
  memoFrom: { en: 'Memo · Management', ko: '메모 · 경영진' },
} satisfies Record<string, Pair>;

export type StringKey = keyof typeof S;

/** Resolve a UI string in the current language. */
export function t(key: StringKey): string {
  return tx(S[key]);
}

/** Loading quips, picked by progress. */
export const LOADING_QUIPS: readonly Pair[] = [
  { en: 'Unpacking moving boxes…', ko: '이삿짐 박스 푸는 중…' },
  { en: 'Calibrating perspective…', ko: '원근감 보정 중…' },
  { en: 'Inflating story points…', ko: '스토리 포인트 부풀리는 중…' },
  { en: 'Waking the physics intern…', ko: '물리 엔진 인턴 깨우는 중…' },
  { en: 'Scheduling a meeting about the meeting…', ko: '회의를 위한 회의 잡는 중…' },
];

/** Sticky-note quips from Management, one per level (by order). */
export const MEMO_QUIPS: readonly Pair[] = [
  { en: 'Don’t overthink it. Overscale it.', ko: '고민하지 말고, 키워 보세요.' },
  { en: 'Deadlines are closer than they appear.', ko: '마감은 보이는 것보다 가까이 있습니다.' },
  { en: 'Think outside the box. Then make the box bigger.', ko: '박스 밖에서 생각하세요. 그다음 박스를 키우세요.' },
  { en: 'If it doesn’t fit, you’re not far enough away.', ko: '안 맞는다면 아직 덜 멀어서 그래요.' },
  { en: 'Perspective is a resource. Use it.', ko: '관점도 자원입니다. 적극 활용하세요.' },
  { en: 'Synergy is two boxes on one plate.', ko: '시너지란 발판 하나에 박스 두 개입니다.' },
  { en: 'Small wins. Big boxes.', ko: '작은 성과, 큰 박스.' },
  { en: 'Please return all mugs to their original size.', ko: '모든 머그컵은 원래 크기로 반납해 주세요.' },
  { en: 'We value your growth. Literally.', ko: '우리는 당신의 성장을 중시합니다. 말 그대로요.' },
  { en: 'Remember: you are only as big as you look.', ko: '기억하세요. 보이는 만큼이 곧 당신의 크기입니다.' },
];

/** Management's comment on a resolved ticket, one per level (by order). */
export const DONE_COMMENTS: readonly Pair[] = [
  { en: 'Great work. Can it be bigger?', ko: '잘했어요. 조금 더 크게 될까요?' },
  { en: 'Love it. One tiny tweak: double the scope.', ko: '좋네요. 딱 하나만요. 범위를 두 배로.' },
  { en: 'Per my last memo, please stop resizing the furniture.', ko: '지난 메모에서도 말했지만, 가구 크기 좀 그만 바꾸세요.' },
  { en: 'Nice. Let’s circle back on this next sprint.', ko: '좋아요. 다음 스프린트에서 다시 얘기하죠.' },
  { en: 'This is exactly the kind of growth we like to see.', ko: '바로 이런 성장을 원했습니다.' },
  { en: 'Approved. Also, why is the mug the size of a car?', ko: '승인합니다. 그런데 머그컵이 왜 자동차만 하죠?' },
  { en: 'Ship it. Then ship more of it.', ko: '출시하세요. 그리고 더 출시하세요.' },
  { en: 'Good job! I added three more tickets to your backlog.', ko: '수고했어요! 백로그에 티켓 세 개 더 넣어 뒀어요.' },
  { en: 'Everybody agreed. We need a meeting about that.', ko: '모두가 동의했어요. 이 일로 회의를 잡아야겠네요.' },
  { en: 'Scope complete. Please do not touch anything on your way out.', ko: '범위 확정입니다. 나가는 길에 아무것도 건드리지 마세요.' },
];

export function pick(list: readonly Pair[], index: number): string {
  const n = list.length;
  return tx(list[((index % n) + n) % n]);
}

// ───────────────────────────── parameterised strings ─────────────────────────────

export function blockedBy(ticket: string): string {
  return getLang() === 'ko' ? `선행 티켓: ${ticket}` : `Blocked by ${ticket}`;
}

/** "4 of 10 closed" for the directory. */
export function closedOf(done: number, total: number): string {
  return getLang() === 'ko' ? `${total}개 중 ${done}개 완료` : `${done} of ${total} closed`;
}

export function rankLabel(rank: number): string {
  return getLang() === 'ko' ? `${rank}위` : `#${rank}`;
}

export function sentLabel(rank?: number): string {
  if (getLang() === 'ko') return rank ? `등록 완료 — 현재 ${rank}위` : '등록 완료';
  return rank ? `Submitted — you’re #${rank}` : 'Submitted';
}

export function estimateLabel(parSeconds: number | undefined): string {
  if (!parSeconds || parSeconds <= 0) return getLang() === 'ko' ? '미정' : 'TBD';
  const ko = getLang() === 'ko';
  if (parSeconds < 90) {
    const s = Math.round(parSeconds);
    return ko ? `약 ${s}초` : `~${s} s`;
  }
  const m = Math.round(parSeconds / 60);
  return ko ? `약 ${m}분` : `~${m} min`;
}

export function overParBy(text: string): string {
  return getLang() === 'ko' ? `목표보다 +${text}` : `+${text} over par`;
}

export function credits(): Array<[string, string]> {
  const ko = getLang() === 'ko';
  return ko
    ? [
        ['기획 · 감독', '패럴랙스 앤 파트너스 경영진'],
        ['원근법', '당신의 두 눈'],
        ['렌더링', 'three.js'],
        ['물리', 'Rapier'],
        ['범위 관리', '실패'],
        ['특별 감사', 'CEO의 머그컵'],
      ]
    : [
        ['Direction', 'Parallax & Partners Management'],
        ['Perspective', 'Your own two eyes'],
        ['Rendering', 'three.js'],
        ['Physics', 'Rapier'],
        ['Scope management', 'Unsuccessful'],
        ['Special thanks', 'The CEO’s mug'],
      ];
}

/** Resolve a level/engine-provided bilingual text. Re-exported for convenience. */
export function txt(v: Txt | undefined | null): string {
  // NEXT SPRINT is the name of the lift: never on two lines. Nor does a range (110–180 kg) break, or a Korean particle leave its bracket.
  return curly(tx(v)).replace(/NEXT SPRINT/g, 'NEXT\u00a0SPRINT').replace(/(\d)–(?=\d)/g, '$1\u2060–\u2060').replace(/\)(?=[\uac00-\ud7a3])/g, ')\u2060');
}
