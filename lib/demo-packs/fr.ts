import type { StudyPack } from "@/lib/pack-shape";

const fr: StudyPack = {
  title: "La photosynthèse (paquet d’exemple)",
  study_guide: [
    { step: 1, heading: "Ce que fait la photosynthèse", content: "La photosynthèse convertit l’énergie lumineuse en énergie chimique stockée dans le glucose. Les plantes, les algues et certaines bactéries s’en servent pour fabriquer leur propre nourriture à partir de dioxyde de carbone et d’eau, en libérant de l’oxygène comme sous-produit. Voyez-la comme l’inverse de l’expiration des animaux." },
    { step: 2, heading: "Où elle se déroule", content: "Elle a lieu dans les chloroplastes, des organites remplis du pigment vert appelé chlorophylle. La chlorophylle absorbe surtout la lumière rouge et bleue et réfléchit le vert, d’où la couleur des feuilles. Dans le chloroplaste, deux structures comptent : les membranes des thylakoïdes et le stroma." },
    { step: 3, heading: "L’équation globale", content: "6CO₂ + 6H₂O + énergie lumineuse → C₆H₁₂O₆ + 6O₂. Six molécules de dioxyde de carbone et six d’eau, portées par la lumière, donnent une molécule de glucose et six d’oxygène. Remarquez que tout l’oxygène libéré vient de l’eau, et non du dioxyde de carbone." },
    { step: 4, heading: "Étape 1 — les réactions dépendantes de la lumière", content: "Dans les membranes des thylakoïdes, la lumière scinde l’eau (photolyse), ce qui libère de l’O₂ et excite des électrons. Deux transporteurs d’énergie sont ainsi produits : l’ATP et le NADPH. Ces réactions exigent littéralement de la lumière : coupez la lumière et elles s’arrêtent." },
    { step: 5, heading: "Étape 2 — le cycle de Calvin", content: "Dans le stroma, l’ATP et le NADPH de l’étape 1 sont dépensés pour « fixer » le dioxyde de carbone en glucose. Ces réactions n’utilisent pas directement la lumière, mais elles dépendent des produits des réactions lumineuses : elles ne peuvent donc pas tourner longtemps dans le noir." },
    { step: 6, heading: "Comment les deux étapes s’enchaînent", content: "Les réactions lumineuses sont la centrale électrique ; le cycle de Calvin est l’usine. Les transporteurs d’énergie (ATP, NADPH) passent des thylakoïdes au stroma. Ce relais est l’idée la plus souvent évaluée : les réactions lumineuses fabriquent l’énergie, le cycle de Calvin s’en sert pour fabriquer du sucre." },
    { step: 7, heading: "Ce qui limite la vitesse", content: "Trois facteurs peuvent chacun devenir le facteur limitant : l’intensité lumineuse, la concentration en dioxyde de carbone et la température. Celui qui manque le plus plafonne la vitesse — augmenter les autres ne sert à rien tant que le facteur limitant n’est pas corrigé." },
  ],
  key_concepts: [
    { term: "Chloroplaste", definition: "L’organite où se déroule la photosynthèse ; il contient la chlorophylle, les thylakoïdes et le stroma." },
    { term: "Chlorophylle", definition: "Le pigment vert qui absorbe la lumière (surtout rouge et bleue) pour alimenter la photosynthèse." },
    { term: "Thylakoïde", definition: "Compartiments délimités par une membrane, à l’intérieur du chloroplaste, où se déroulent les réactions dépendantes de la lumière." },
    { term: "Stroma", definition: "Le liquide qui entoure les thylakoïdes, où se déroule le cycle de Calvin (réactions indépendantes de la lumière)." },
    { term: "Réactions dépendantes de la lumière", definition: "Réactions de la membrane des thylakoïdes qui utilisent la lumière pour scinder l’eau et produire de l’ATP et du NADPH." },
    { term: "Cycle de Calvin", definition: "Réactions indépendantes de la lumière, dans le stroma, qui utilisent l’ATP et le NADPH pour fixer le CO₂ en glucose." },
    { term: "Photolyse", definition: "La scission de l’eau provoquée par la lumière, qui libère de l’oxygène et fournit des électrons." },
    { term: "ATP", definition: "Le transporteur d’énergie à court terme produit par les réactions lumineuses et dépensé dans le cycle de Calvin." },
    { term: "NADPH", definition: "Un transporteur d’électrons et d’énergie fabriqué par les réactions lumineuses et utilisé pour construire le glucose." },
    { term: "Facteur limitant", definition: "Le facteur le plus rare (lumière, CO₂ ou température) qui plafonne la vitesse de la photosynthèse." },
  ],
  flashcards: [
    { question: "En une phrase, que réalise la photosynthèse ?", answer: "Elle convertit l’énergie lumineuse en énergie chimique stockée dans le glucose, en libérant de l’oxygène comme sous-produit." },
    { question: "Dans quelle partie de la cellule la photosynthèse a-t-elle lieu ?", answer: "Dans les chloroplastes, plus précisément dans les membranes des thylakoïdes et dans le stroma." },
    { question: "Qu’est-ce que la photolyse ?", answer: "La scission de l’eau provoquée par la lumière, qui libère de l’oxygène et fournit des électrons excités." },
    { question: "Quels sont les deux transporteurs d’énergie produits par les réactions dépendantes de la lumière ?", answer: "L’ATP et le NADPH." },
    { question: "Pourquoi le cycle de Calvin est-il dit « indépendant de la lumière » alors qu’il s’arrête dans le noir ?", answer: "Il n’utilise pas la lumière directement, mais il dépend de l’ATP et du NADPH fabriqués par les réactions lumineuses, qui cessent sans lumière." },
    { question: "Citez les trois facteurs qui peuvent limiter la vitesse de la photosynthèse.", answer: "L’intensité lumineuse, la concentration en dioxyde de carbone et la température." },
    { question: "Pourquoi les feuilles paraissent-elles vertes ?", answer: "La chlorophylle absorbe surtout la lumière rouge et bleue, et renvoie le vert vers nos yeux." },
    { question: "Écrivez l’équation globale de la photosynthèse.", answer: "6CO₂ + 6H₂O + énergie lumineuse → C₆H₁₂O₆ + 6O₂." },
    { question: "Quelle molécule est la source de l’oxygène libéré ?", answer: "L’eau : l’O₂ provient de la photolyse (scission) de l’H₂O, et non du CO₂." },
    { question: "Où se déroulent exactement les réactions dépendantes de la lumière ?", answer: "Dans les membranes des thylakoïdes du chloroplaste." },
    { question: "Où se déroule le cycle de Calvin ?", answer: "Dans le stroma du chloroplaste." },
    { question: "Par quelle analogie décririez-vous le lien entre les deux étapes ?", answer: "Les réactions lumineuses sont la centrale électrique (elles fabriquent l’ATP et le NADPH) ; le cycle de Calvin est l’usine qui dépense cette énergie pour construire le glucose." },
    { question: "Si la lumière est abondante mais le CO₂ rare, que se passe-t-il si vous ajoutez de la lumière ?", answer: "Peu ou rien : le CO₂ est le facteur limitant, donc la vitesse n’augmentera pas tant que le CO₂ n’aura pas été augmenté." },
    { question: "Quel rôle joue la chlorophylle ?", answer: "Elle absorbe l’énergie lumineuse (surtout les longueurs d’onde rouge et bleue) qui alimente les réactions dépendantes de la lumière." },
    { question: "Quelles sont les entrées et les sorties du cycle de Calvin ?", answer: "Entrées : le CO₂ ainsi que l’ATP et le NADPH. Sorties : du glucose (et les transporteurs régénérés)." },
    { question: "Quel est, en gros, le rapport entre la photosynthèse et la respiration ?", answer: "L’une est en gros l’inverse de l’autre : la photosynthèse construit du glucose et libère de l’O₂ ; la respiration dégrade le glucose et consomme de l’O₂." },
  ],
};

export default fr;

/**
 * The notes /try pastes into the box for this locale, and the text the first
 * six flashcards above are written out of — the demo's whole claim is that the
 * product read what is on screen. See lib/demo-packs/sample-notes.ts.
 */
export const sampleNotes = `La photosynthèse convertit l’énergie lumineuse en énergie chimique stockée dans le glucose. Elle se déroule en deux étapes liées, à l’intérieur du chloroplaste.

Les réactions dépendantes de la lumière ont lieu dans les membranes des thylakoïdes. La chlorophylle absorbe des photons, qui excitent des électrons et les entraînent le long de la chaîne de transport d’électrons. L’eau est scindée (photolyse), ce qui libère de l’oxygène comme sous-produit et remplace les électrons perdus. L’énergie portée par ces électrons pompe des protons dans l’espace thylakoïdien et crée un gradient. Lorsque les protons ressortent par l’ATP synthase, de l’ATP est produit : c’est la chimiosmose. Le NADP+ est réduit en NADPH.

Le cycle de Calvin se déroule dans le stroma et n’a pas besoin de lumière directement. L’enzyme RuBisCO fixe le dioxyde de carbone sur un sucre à cinq carbones, le RuBP. Les molécules obtenues sont réduites grâce à l’ATP et au NADPH issus des réactions lumineuses pour former du G3P, dont une partie devient du glucose tandis que le reste régénère le RuBP afin que le cycle puisse continuer.

Trois facteurs peuvent chacun devenir le facteur limitant : l’intensité lumineuse, la concentration en dioxyde de carbone et la température. Celui qui est le plus rare plafonne la vitesse globale — augmenter les autres ne servira à rien tant que le facteur limitant n’est pas corrigé.`;
