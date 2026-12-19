/**
 * Player-facing explanations for leaderboard submit outcomes. Optional helper for the App/UI:
 * `ui.toast(submitReasonText(res.reason), { kind: 'warn' })`. Resolve with tx() from src/i18n.ts.
 */
import type { Txt } from '../types';

const OFFLINE: Txt = {
  en: "Couldn't reach the leaderboard. Your time is still saved on this device.",
  ko: '리더보드에 연결하지 못했어요. 기록은 이 기기에 그대로 저장돼 있어요.',
};

const TEXTS: Readonly<Record<string, Txt>> = {
  disabled: {
    en: 'The leaderboard is switched off in this build.',
    ko: '이 버전에서는 리더보드가 꺼져 있어요.',
  },
  network: OFFLINE,
  timeout: OFFLINE,
  bad_response: OFFLINE,
  rate_limited: {
    en: 'Too many submissions. Take a coffee break and try again later.',
    ko: '제출이 너무 잦아요. 커피 한 잔 하고 나중에 다시 시도해 주세요.',
  },
  bad_name: {
    en: 'Names must be 1–16 characters.',
    ko: '이름은 1~16자로 입력해 주세요.',
  },
  bad_time: {
    en: 'Management flagged that time for review.',
    ko: '경영진이 이 기록을 검토 대상으로 분류했어요.',
  },
  unknown_level: {
    en: "This ticket isn't on the leaderboard yet.",
    ko: '이 티켓은 아직 리더보드에 등록되지 않았어요.',
  },
  bad_client: {
    en: 'Your anonymous player ID looks broken. Try reloading the page.',
    ko: '익명 플레이어 ID에 문제가 있어요. 페이지를 새로고침해 주세요.',
  },
};

const FALLBACK: Txt = {
  en: 'The leaderboard turned this run down.',
  ko: '리더보드가 이번 기록을 받아 주지 않았어요.',
};

/** Bilingual explanation for a submit `reason` (undefined/success-less reasons get a generic line). */
export function submitReasonText(reason: string | undefined): Txt {
  if (!reason) return FALLBACK;
  if (reason.startsWith('http_')) return OFFLINE;
  return TEXTS[reason] ?? FALLBACK;
}
