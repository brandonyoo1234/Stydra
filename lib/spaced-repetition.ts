import { localDateKey } from "@/lib/dates";

export type Ease = "easy" | "medium" | "hard";

export function getNextReviewDate(ease: Ease, reviewCount: number): string {
  const today = new Date();
  let daysUntilReview = 1;

  if (ease === "easy") {
    // Easy cards come back after longer intervals
    if (reviewCount === 0) daysUntilReview = 3;
    else if (reviewCount === 1) daysUntilReview = 7;
    else if (reviewCount === 2) daysUntilReview = 14;
    else daysUntilReview = 30;
  } else if (ease === "medium") {
    if (reviewCount === 0) daysUntilReview = 1;
    else if (reviewCount === 1) daysUntilReview = 3;
    else daysUntilReview = 7;
  } else {
    // Hard cards come back tomorrow
    daysUntilReview = 1;
  }

  today.setDate(today.getDate() + daysUntilReview);
  return localDateKey(today);
}

export function getDaysUntilExam(examDate: string): number {
  const today = new Date();
  const exam = new Date(examDate);
  const diff = exam.getTime() - today.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function getReadinessScore(
  totalCards: number,
  easyCards: number,
  mediumCards: number
): number {
  if (totalCards === 0) return 0;
  const score = ((easyCards * 100 + mediumCards * 50) / (totalCards * 100)) * 100;
  return Math.round(score);
}