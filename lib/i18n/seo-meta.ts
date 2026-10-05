/**
 * The search-result line for `/` and the nine translated landings: what each
 * one is called in a results page, and the sentence under it.
 *
 * These used to be the hero — "Stop re-reading. Start remembering.", "Deja de
 * releer…", "다시 읽지 마세요…" — which is a good headline and a title nobody
 * searches for. Not one of the ten named the thing the page offers, in any
 * language, while the English intent pages (app/pdf-to-flashcards/page.tsx)
 * did. The title is the strongest on-page signal a crawler reads and the line
 * a person decides to click on, so each one here names the product in the
 * words that language searches with ("flashcards" in es/pt alongside the
 * native word, "Karteikarten", "fiches de révision", "플래시카드", "暗記カード",
 * "闪卡") and the inputs it takes. The hero stays the page's `<h1>`.
 *
 * A table of its own rather than keys in the dictionaries: these strings are
 * read only by `generateMetadata` on the server, and `en.ts` is shipped to
 * every browser. `Record<Locale, …>` makes a language added to `LOCALES`
 * without its line here a type error, not an English title on a Korean page.
 *
 * Titles stay under ~60 characters before the root layout's ` · Stydra`
 * template; descriptions under ~155, which is what Google shows before it
 * truncates. tests/locale-pages.test.ts holds both, and the product term per
 * language. The zh, ja and ko lines are held shorter still, to about 70
 * full-width characters (tests/share-head.test.ts): a results page cuts by
 * drawn width, and a kana or hangul syllable is twice a Latin letter wide, so
 * 155 of them is two snippets' worth. Every claim is one the product keeps: a free plan exists, and the
 * inputs and outputs are the ones /upload offers. No numbers, no ratings.
 */
import type { Locale } from "./config";

export type SeoMeta = { title: string; description: string };

export const SEO_META: Record<Locale, SeoMeta> = {
  en: {
    title: "AI Flashcard Maker — Turn Notes & PDFs into Flashcards",
    description:
      "Paste notes or upload a PDF, slides or a YouTube lecture and get flashcards, quizzes and a study guide in seconds. Spaced repetition. Free plan.",
  },
  es: {
    title: "Crear flashcards con IA — tarjetas de tus apuntes y PDF",
    description:
      "Pega tus apuntes o sube un PDF, diapositivas o una clase de YouTube y obtén flashcards, tests y una guía de estudio en segundos. Plan gratis.",
  },
  fr: {
    title: "Créer des fiches de révision avec l’IA — notes et PDF",
    description:
      "Collez vos notes ou importez un PDF, des diapos ou un cours YouTube : fiches de révision, quiz et guide d’étude en quelques secondes. Offre gratuite.",
  },
  pt: {
    title: "Criar flashcards com IA — de anotações e PDFs",
    description:
      "Cole suas anotações ou envie um PDF, slides ou uma aula do YouTube e receba flashcards, quizzes e um guia de estudo em segundos. Plano grátis.",
  },
  de: {
    title: "Karteikarten mit KI erstellen — aus Notizen und PDFs",
    description:
      "Notizen einfügen oder PDF, Folien oder eine YouTube-Vorlesung hochladen: Karteikarten, Quiz und Lernzettel in Sekunden. Mit kostenlosem Plan.",
  },
  hi: {
    title: "AI फ़्लैशकार्ड मेकर — नोट्स और PDF से फ़्लैशकार्ड बनाएं",
    description:
      "नोट्स पेस्ट करें या PDF, स्लाइड या YouTube लेक्चर डालें और सेकंडों में फ़्लैशकार्ड, क्विज़ और स्टडी गाइड पाएं। स्पेस्ड रिपीटिशन के साथ। फ़्री प्लान उपलब्ध।",
  },
  zh: {
    title: "AI 闪卡生成器 — 用笔记和 PDF 一键制作记忆卡片",
    description:
      "粘贴笔记，或上传 PDF、幻灯片、YouTube 课程，几秒生成闪卡、测验和学习指南。间隔重复帮你记牢。提供免费版。",
  },
  ja: {
    title: "AI暗記カード作成 — ノートやPDFからフラッシュカード",
    description:
      "ノートを貼るか、PDF・スライド・YouTube講義を追加すると、フラッシュカード、クイズ、学習ガイドを数秒で作成。間隔反復で定着。無料プランあり。",
  },
  ko: {
    title: "AI 플래시카드 만들기 — 필기와 PDF로 암기카드 자동 생성",
    description:
      "필기를 붙여 넣거나 PDF, 슬라이드, YouTube 강의를 올리면 몇 초 만에 플래시카드, 퀴즈, 학습 가이드 완성. 간격 반복 복습. 무료 플랜 제공.",
  },
  si: {
    title: "AI ෆ්ලෑෂ්කාඩ් සාදන්න — සටහන් සහ PDF වලින් ෆ්ලෑෂ්කාඩ්",
    description:
      "සටහන් අලවන්න, නැතහොත් PDF, ස්ලයිඩ හෝ YouTube දේශනයක් දමන්න — තත්පර කිහිපයකින් ෆ්ලෑෂ්කාඩ්, ප්‍රශ්නාවලි සහ අධ්‍යයන මාර්ගෝපදේශයක්. නොමිලේ සැලැස්මක් ඇත.",
  },
};

/** The search-result title and description for one landing page. */
export function seoMeta(locale: Locale): SeoMeta {
  return SEO_META[locale];
}
