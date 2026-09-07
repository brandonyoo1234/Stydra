import type { StudyPack } from "@/lib/pack-shape";

const de: StudyPack = {
  title: "Photosynthese (Beispielpaket)",
  study_guide: [
    { step: 1, heading: "Was die Photosynthese leistet", content: "Die Photosynthese wandelt Lichtenergie in chemische Energie um, die in Glucose gespeichert wird. Pflanzen, Algen und einige Bakterien bauen damit aus Kohlenstoffdioxid und Wasser ihre eigene Nahrung auf und geben Sauerstoff als Nebenprodukt ab. Man kann sie sich als Umkehrung des Ausatmens bei Tieren vorstellen." },
    { step: 2, heading: "Wo sie stattfindet", content: "Sie läuft in den Chloroplasten ab, Organellen voller grünem Farbstoff namens Chlorophyll. Chlorophyll absorbiert vor allem rotes und blaues Licht und reflektiert grünes — deshalb sehen Blätter grün aus. Im Chloroplasten sind zwei Strukturen entscheidend: die Thylakoidmembranen und das Stroma." },
    { step: 3, heading: "Die Gesamtgleichung", content: "6CO₂ + 6H₂O + Lichtenergie → C₆H₁₂O₆ + 6O₂. Sechs Kohlenstoffdioxid- und sechs Wassermoleküle ergeben, angetrieben vom Licht, ein Glucose- und sechs Sauerstoffmoleküle. Beachte: Jedes freigesetzte Sauerstoffatom stammt aus dem Wasser, nicht aus dem Kohlenstoffdioxid." },
    { step: 4, heading: "Phase 1 — die lichtabhängigen Reaktionen", content: "In den Thylakoidmembranen spaltet Licht das Wasser (Photolyse), wobei O₂ frei wird und Elektronen Energie aufnehmen. Dabei entstehen zwei Energieträger: ATP und NADPH. Diese Reaktionen brauchen buchstäblich Licht — nimm das Licht weg, und sie hören auf." },
    { step: 5, heading: "Phase 2 — der Calvin-Zyklus", content: "Im Stroma werden ATP und NADPH aus Phase 1 verbraucht, um Kohlenstoffdioxid zu Glucose zu „fixieren“. Diese Reaktionen benötigen kein Licht direkt, hängen aber von den Produkten der Lichtreaktionen ab und können deshalb im Dunkeln nicht lange weiterlaufen." },
    { step: 6, heading: "Wie die beiden Phasen zusammenhängen", content: "Die Lichtreaktionen sind das Kraftwerk, der Calvin-Zyklus ist die Fabrik. Die Energieträger (ATP, NADPH) wandern von den Thylakoiden ins Stroma. Diese Übergabe ist der am häufigsten geprüfte Gedanke: Die Lichtreaktionen erzeugen Energie, der Calvin-Zyklus verbraucht sie, um Zucker zu bauen." },
    { step: 7, heading: "Was die Geschwindigkeit begrenzt", content: "Drei Größen können jeweils zum begrenzenden Faktor werden: Lichtintensität, Kohlenstoffdioxidkonzentration und Temperatur. Was am knappsten ist, deckelt die Geschwindigkeit — die anderen zu erhöhen bringt nichts, solange der begrenzende Faktor nicht behoben ist." },
  ],
  key_concepts: [
    { term: "Chloroplast", definition: "Die Organelle, in der die Photosynthese abläuft; enthält Chlorophyll, Thylakoide und Stroma." },
    { term: "Chlorophyll", definition: "Der grüne Farbstoff, der Licht (vor allem rotes und blaues) absorbiert und die Photosynthese antreibt." },
    { term: "Thylakoid", definition: "Von Membranen umschlossene Räume im Chloroplasten, in denen die lichtabhängigen Reaktionen ablaufen." },
    { term: "Stroma", definition: "Die Flüssigkeit rund um die Thylakoide, in der der Calvin-Zyklus (die lichtunabhängigen Reaktionen) abläuft." },
    { term: "Lichtabhängige Reaktionen", definition: "Reaktionen in der Thylakoidmembran, die mit Licht Wasser spalten und ATP und NADPH erzeugen." },
    { term: "Calvin-Zyklus", definition: "Lichtunabhängige Reaktionen im Stroma, die ATP und NADPH nutzen, um CO₂ zu Glucose zu fixieren." },
    { term: "Photolyse", definition: "Die lichtgetriebene Spaltung von Wasser, die Sauerstoff freisetzt und Elektronen liefert." },
    { term: "ATP", definition: "Der kurzfristige Energieträger, der in den Lichtreaktionen entsteht und im Calvin-Zyklus verbraucht wird." },
    { term: "NADPH", definition: "Ein Elektronen- und Energieträger, der in den Lichtreaktionen entsteht und zum Aufbau von Glucose dient." },
    { term: "Begrenzender Faktor", definition: "Die knappste Größe (Licht, CO₂ oder Temperatur), die die Geschwindigkeit der Photosynthese deckelt." },
  ],
  flashcards: [
    { question: "Was leistet die Photosynthese, in einem Satz?", answer: "Sie wandelt Lichtenergie in chemische Energie um, die in Glucose gespeichert wird, und setzt dabei Sauerstoff als Nebenprodukt frei." },
    { question: "In welchem Teil der Zelle läuft die Photosynthese ab?", answer: "In den Chloroplasten, genauer in den Thylakoidmembranen und im Stroma." },
    { question: "Was ist Photolyse?", answer: "Die lichtgetriebene Spaltung von Wasser, die Sauerstoff freisetzt und energiereiche Elektronen liefert." },
    { question: "Welche zwei Energieträger liefern die lichtabhängigen Reaktionen?", answer: "ATP und NADPH." },
    { question: "Warum heißt der Calvin-Zyklus „lichtunabhängig“ und kommt im Dunkeln trotzdem zum Erliegen?", answer: "Er nutzt Licht nicht direkt, hängt aber von ATP und NADPH aus den Lichtreaktionen ab, und die hören ohne Licht auf." },
    { question: "Nenne die drei Faktoren, die die Geschwindigkeit der Photosynthese begrenzen können.", answer: "Lichtintensität, Kohlenstoffdioxidkonzentration und Temperatur." },
    { question: "Warum sehen Blätter grün aus?", answer: "Chlorophyll absorbiert vor allem rotes und blaues Licht und wirft grünes Licht zu unseren Augen zurück." },
    { question: "Schreibe die Gesamtgleichung der Photosynthese auf.", answer: "6CO₂ + 6H₂O + Lichtenergie → C₆H₁₂O₆ + 6O₂." },
    { question: "Welches Molekül ist die Quelle des freigesetzten Sauerstoffs?", answer: "Wasser — das O₂ stammt aus der Photolyse (Spaltung) von H₂O, nicht aus CO₂." },
    { question: "Wo genau laufen die lichtabhängigen Reaktionen ab?", answer: "In den Thylakoidmembranen des Chloroplasten." },
    { question: "Wo läuft der Calvin-Zyklus ab?", answer: "Im Stroma des Chloroplasten." },
    { question: "Mit welchem Vergleich würdest du das Verhältnis der beiden Phasen beschreiben?", answer: "Die Lichtreaktionen sind das Kraftwerk (sie erzeugen ATP und NADPH); der Calvin-Zyklus ist die Fabrik, die diese Energie verbraucht, um Glucose zu bauen." },
    { question: "Licht ist reichlich vorhanden, CO₂ ist knapp — was passiert, wenn du noch mehr Licht gibst?", answer: "Wenig bis nichts — CO₂ ist der begrenzende Faktor, die Geschwindigkeit steigt also erst, wenn das CO₂ erhöht wird." },
    { question: "Welche Rolle spielt das Chlorophyll?", answer: "Es absorbiert die Lichtenergie (vor allem rote und blaue Wellenlängen), die die lichtabhängigen Reaktionen antreibt." },
    { question: "Was geht in den Calvin-Zyklus hinein und was kommt heraus?", answer: "Hinein: CO₂ sowie ATP und NADPH. Heraus: Glucose (und die regenerierten Träger)." },
    { question: "Wie hängen Photosynthese und Zellatmung grob zusammen?", answer: "Im Groben sind sie Umkehrungen voneinander: Die Photosynthese baut Glucose auf und setzt O₂ frei, die Atmung baut Glucose ab und verbraucht O₂." },
  ],
};

export default de;

/**
 * The notes /try pastes into the box for this locale, and the text the first
 * six flashcards above are written out of — the demo's whole claim is that the
 * product read what is on screen. See lib/demo-packs/sample-notes.ts.
 */
export const sampleNotes = `Die Photosynthese wandelt Lichtenergie in chemische Energie um, die in Glucose gespeichert wird. Sie läuft in zwei miteinander verbundenen Schritten im Chloroplasten ab.

Die lichtabhängigen Reaktionen finden in den Thylakoidmembranen statt. Chlorophyll absorbiert Photonen, die Elektronen anregen und sie durch die Elektronentransportkette treiben. Wasser wird gespalten (Photolyse); dabei entsteht Sauerstoff als Nebenprodukt, und die verlorenen Elektronen werden ersetzt. Die Energie dieser Elektronen pumpt Protonen in den Thylakoidinnenraum und baut einen Gradienten auf. Wenn die Protonen durch die ATP-Synthase zurückströmen, entsteht ATP — das ist die Chemiosmose. NADP+ wird zu NADPH reduziert.

Der Calvin-Zyklus läuft im Stroma ab und braucht kein Licht direkt. Das Enzym RuBisCO bindet Kohlenstoffdioxid an einen Zucker mit fünf Kohlenstoffatomen, RuBP. Die entstehenden Moleküle werden mit dem ATP und dem NADPH aus den Lichtreaktionen zu G3P reduziert; ein Teil davon wird zu Glucose, der Rest regeneriert RuBP, damit der Zyklus weiterlaufen kann.

Drei Faktoren können jeweils zum begrenzenden Faktor werden: Lichtintensität, Kohlenstoffdioxidkonzentration und Temperatur. Was am knappsten ist, deckelt die Gesamtrate — die anderen zu erhöhen hilft nichts, solange der begrenzende Faktor nicht behoben ist.`;
