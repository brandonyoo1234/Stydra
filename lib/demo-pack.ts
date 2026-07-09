/**
 * A fully-formed, ready-to-study demo pack.
 *
 * Activation problem: ~half of signups never create a pack, so they never feel
 * the product. The old "sample" path still sent them to /upload to run (and
 * wait on, and possibly fail) an AI generation. This is the opposite: a
 * complete pack inserted instantly so a brand-new user is flipping real
 * flashcards within a second — the fastest possible path to the "aha", with
 * zero wait, zero API call, zero failure mode. Shape matches what
 * app/api/generate emits and app/pack/[id] renders.
 */

export type StudyStep = { step: number; heading: string; content: string };
export type KeyConcept = { term: string; definition: string };
export type Flashcard = { question: string; answer: string };

export const DEMO_PACK: {
  title: string;
  study_guide: StudyStep[];
  key_concepts: KeyConcept[];
  flashcards: Flashcard[];
} = {
  title: "Photosynthesis (sample pack)",
  study_guide: [
    { step: 1, heading: "What photosynthesis does", content: "Photosynthesis converts light energy into chemical energy stored in glucose. Plants, algae, and some bacteria use it to build their own food from carbon dioxide and water, releasing oxygen as a by-product. Think of it as the reverse of the breathing-out step animals do." },
    { step: 2, heading: "Where it happens", content: "It takes place in chloroplasts, organelles packed with the green pigment chlorophyll. Chlorophyll absorbs mostly red and blue light and reflects green, which is why leaves look green. Inside the chloroplast, two structures matter: the thylakoid membranes and the stroma." },
    { step: 3, heading: "The overall equation", content: "6CO₂ + 6H₂O + light energy → C₆H₁₂O₆ + 6O₂. Six carbon dioxide and six water molecules, powered by light, yield one glucose and six oxygen. Notice every oxygen atom released comes from water, not from carbon dioxide." },
    { step: 4, heading: "Stage 1 — the light-dependent reactions", content: "In the thylakoid membranes, light splits water (photolysis), releasing O₂ and energising electrons. This produces two energy carriers, ATP and NADPH. These reactions literally require light — stop the light and they stop." },
    { step: 5, heading: "Stage 2 — the Calvin cycle", content: "In the stroma, the ATP and NADPH from stage 1 are spent to 'fix' carbon dioxide into glucose. These reactions don't need light directly, but they depend on the products of the light reactions, so they can't run for long in the dark." },
    { step: 6, heading: "How the two stages connect", content: "The light reactions are the power plant; the Calvin cycle is the factory. Energy carriers (ATP, NADPH) flow from the thylakoids to the stroma. This hand-off is the single most tested idea: light reactions make energy, the Calvin cycle uses it to make sugar." },
    { step: 7, heading: "What limits the rate", content: "Three factors can each become the limiting factor: light intensity, carbon dioxide concentration, and temperature. Whichever is in shortest supply caps the rate — raising the others won't help until you fix the limiting one." },
  ],
  key_concepts: [
    { term: "Chloroplast", definition: "The organelle where photosynthesis occurs; contains chlorophyll, thylakoids, and stroma." },
    { term: "Chlorophyll", definition: "The green pigment that absorbs light (mainly red and blue) to power photosynthesis." },
    { term: "Thylakoid", definition: "Membrane-bound compartments inside the chloroplast where the light-dependent reactions happen." },
    { term: "Stroma", definition: "The fluid surrounding the thylakoids, where the Calvin cycle (light-independent reactions) takes place." },
    { term: "Light-dependent reactions", definition: "Reactions in the thylakoid membrane that use light to split water and produce ATP and NADPH." },
    { term: "Calvin cycle", definition: "Light-independent reactions in the stroma that use ATP and NADPH to fix CO₂ into glucose." },
    { term: "Photolysis", definition: "The light-driven splitting of water that releases oxygen and provides electrons." },
    { term: "ATP", definition: "The short-term energy carrier produced in the light reactions and spent in the Calvin cycle." },
    { term: "NADPH", definition: "An electron/energy carrier made in the light reactions and used to build glucose." },
    { term: "Limiting factor", definition: "The factor in shortest supply (light, CO₂, or temperature) that caps the rate of photosynthesis." },
  ],
  flashcards: [
    { question: "In one sentence, what does photosynthesis accomplish?", answer: "It converts light energy into chemical energy stored in glucose, releasing oxygen as a by-product." },
    { question: "Where in the cell does photosynthesis take place?", answer: "In the chloroplasts, specifically the thylakoid membranes and the stroma." },
    { question: "Why do leaves appear green?", answer: "Chlorophyll absorbs mostly red and blue light and reflects green light back to our eyes." },
    { question: "Write the overall equation for photosynthesis.", answer: "6CO₂ + 6H₂O + light energy → C₆H₁₂O₆ + 6O₂." },
    { question: "Which molecule is the source of the oxygen released?", answer: "Water — the O₂ comes from the photolysis (splitting) of H₂O, not from CO₂." },
    { question: "What two energy carriers do the light-dependent reactions produce?", answer: "ATP and NADPH." },
    { question: "Where exactly do the light-dependent reactions occur?", answer: "In the thylakoid membranes of the chloroplast." },
    { question: "Where does the Calvin cycle take place?", answer: "In the stroma of the chloroplast." },
    { question: "Why is the Calvin cycle called 'light-independent' yet still stops in the dark?", answer: "It doesn't use light directly, but it depends on the ATP and NADPH made by the light reactions, which stop without light." },
    { question: "What is photolysis?", answer: "The light-driven splitting of water that releases oxygen and supplies energised electrons." },
    { question: "How would you describe the relationship between the two stages using an analogy?", answer: "The light reactions are the power plant (making ATP/NADPH); the Calvin cycle is the factory that spends that energy to build glucose." },
    { question: "Name the three factors that can limit the rate of photosynthesis.", answer: "Light intensity, carbon dioxide concentration, and temperature." },
    { question: "If light is abundant but CO₂ is scarce, what happens when you add more light?", answer: "Little to nothing — CO₂ is the limiting factor, so the rate won't rise until CO₂ is increased." },
    { question: "What role does chlorophyll play?", answer: "It absorbs light energy (mainly red and blue wavelengths) that powers the light-dependent reactions." },
    { question: "What is the input and output of the Calvin cycle?", answer: "Input: CO₂ plus ATP and NADPH. Output: glucose (and regenerated carriers)." },
    { question: "How does photosynthesis roughly relate to respiration?", answer: "It's broadly the reverse: photosynthesis builds glucose and releases O₂; respiration breaks down glucose and consumes O₂." },
  ],
};
