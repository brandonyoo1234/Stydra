import type { StudyPack } from "@/lib/pack-shape";

const es: StudyPack = {
  title: "La fotosíntesis (paquete de ejemplo)",
  study_guide: [
    { step: 1, heading: "Qué hace la fotosíntesis", content: "La fotosíntesis convierte la energía luminosa en energía química almacenada en la glucosa. Las plantas, las algas y algunas bacterias la usan para fabricar su propio alimento a partir de dióxido de carbono y agua, liberando oxígeno como subproducto. Piénsalo como lo contrario de la espiración de los animales." },
    { step: 2, heading: "Dónde ocurre", content: "Ocurre en los cloroplastos, orgánulos repletos del pigmento verde llamado clorofila. La clorofila absorbe sobre todo la luz roja y azul y refleja la verde, y por eso las hojas se ven verdes. Dentro del cloroplasto importan dos estructuras: las membranas tilacoidales y el estroma." },
    { step: 3, heading: "La ecuación global", content: "6CO₂ + 6H₂O + energía luminosa → C₆H₁₂O₆ + 6O₂. Seis moléculas de dióxido de carbono y seis de agua, impulsadas por la luz, dan una de glucosa y seis de oxígeno. Fíjate en que todo el oxígeno liberado procede del agua, no del dióxido de carbono." },
    { step: 4, heading: "Fase 1 — las reacciones dependientes de la luz", content: "En las membranas tilacoidales la luz rompe el agua (fotólisis), lo que libera O₂ y energiza electrones. Así se producen dos transportadores de energía: ATP y NADPH. Estas reacciones necesitan luz literalmente: si se corta la luz, se detienen." },
    { step: 5, heading: "Fase 2 — el ciclo de Calvin", content: "En el estroma, el ATP y el NADPH de la fase 1 se gastan para «fijar» el dióxido de carbono y formar glucosa. Estas reacciones no usan la luz directamente, pero dependen de los productos de las reacciones luminosas, así que no pueden funcionar mucho tiempo a oscuras." },
    { step: 6, heading: "Cómo se conectan las dos fases", content: "Las reacciones luminosas son la central eléctrica; el ciclo de Calvin es la fábrica. Los transportadores de energía (ATP, NADPH) van de los tilacoides al estroma. Ese relevo es la idea que más se pregunta: las reacciones luminosas producen energía y el ciclo de Calvin la usa para fabricar azúcar." },
    { step: 7, heading: "Qué limita la velocidad", content: "Tres factores pueden convertirse en el factor limitante: la intensidad de la luz, la concentración de dióxido de carbono y la temperatura. El que esté más escaso pone el techo a la velocidad: aumentar los demás no sirve de nada hasta corregir el que limita." },
  ],
  key_concepts: [
    { term: "Cloroplasto", definition: "El orgánulo donde ocurre la fotosíntesis; contiene clorofila, tilacoides y estroma." },
    { term: "Clorofila", definition: "El pigmento verde que absorbe la luz (sobre todo roja y azul) para impulsar la fotosíntesis." },
    { term: "Tilacoide", definition: "Compartimentos rodeados de membrana dentro del cloroplasto donde ocurren las reacciones dependientes de la luz." },
    { term: "Estroma", definition: "El líquido que rodea a los tilacoides, donde se desarrolla el ciclo de Calvin (reacciones independientes de la luz)." },
    { term: "Reacciones dependientes de la luz", definition: "Reacciones de la membrana tilacoidal que usan la luz para romper el agua y producir ATP y NADPH." },
    { term: "Ciclo de Calvin", definition: "Reacciones independientes de la luz, en el estroma, que usan ATP y NADPH para fijar el CO₂ en glucosa." },
    { term: "Fotólisis", definition: "La ruptura del agua impulsada por la luz, que libera oxígeno y aporta electrones." },
    { term: "ATP", definition: "El transportador de energía a corto plazo que se produce en las reacciones luminosas y se gasta en el ciclo de Calvin." },
    { term: "NADPH", definition: "Un transportador de electrones y energía formado en las reacciones luminosas y usado para construir glucosa." },
    { term: "Factor limitante", definition: "El factor más escaso (luz, CO₂ o temperatura) que pone el techo a la velocidad de la fotosíntesis." },
  ],
  flashcards: [
    { question: "En una frase, ¿qué consigue la fotosíntesis?", answer: "Convierte la energía luminosa en energía química almacenada en la glucosa y libera oxígeno como subproducto." },
    { question: "¿En qué parte de la célula ocurre la fotosíntesis?", answer: "En los cloroplastos, concretamente en las membranas tilacoidales y en el estroma." },
    { question: "¿Qué es la fotólisis?", answer: "La ruptura del agua impulsada por la luz, que libera oxígeno y aporta electrones energizados." },
    { question: "¿Qué dos transportadores de energía producen las reacciones dependientes de la luz?", answer: "ATP y NADPH." },
    { question: "¿Por qué el ciclo de Calvin se llama «independiente de la luz» y aun así se detiene a oscuras?", answer: "No usa la luz directamente, pero depende del ATP y el NADPH que fabrican las reacciones luminosas, que se paran sin luz." },
    { question: "Nombra los tres factores que pueden limitar la velocidad de la fotosíntesis.", answer: "La intensidad de la luz, la concentración de dióxido de carbono y la temperatura." },
    { question: "¿Por qué las hojas se ven verdes?", answer: "La clorofila absorbe sobre todo la luz roja y azul, y refleja la verde hacia nuestros ojos." },
    { question: "Escribe la ecuación global de la fotosíntesis.", answer: "6CO₂ + 6H₂O + energía luminosa → C₆H₁₂O₆ + 6O₂." },
    { question: "¿Qué molécula es la fuente del oxígeno liberado?", answer: "El agua: el O₂ procede de la fotólisis (ruptura) del H₂O, no del CO₂." },
    { question: "¿Dónde ocurren exactamente las reacciones dependientes de la luz?", answer: "En las membranas tilacoidales del cloroplasto." },
    { question: "¿Dónde se desarrolla el ciclo de Calvin?", answer: "En el estroma del cloroplasto." },
    { question: "¿Con qué analogía describirías la relación entre las dos fases?", answer: "Las reacciones luminosas son la central eléctrica (fabrican ATP y NADPH); el ciclo de Calvin es la fábrica que gasta esa energía para construir glucosa." },
    { question: "Si sobra luz pero escasea el CO₂, ¿qué pasa si añades más luz?", answer: "Poco o nada: el CO₂ es el factor limitante, así que la velocidad no subirá hasta que se aumente el CO₂." },
    { question: "¿Qué papel desempeña la clorofila?", answer: "Absorbe la energía luminosa (sobre todo las longitudes de onda roja y azul) que impulsa las reacciones dependientes de la luz." },
    { question: "¿Cuáles son las entradas y las salidas del ciclo de Calvin?", answer: "Entradas: CO₂ más ATP y NADPH. Salidas: glucosa (y los transportadores regenerados)." },
    { question: "¿Cómo se relaciona a grandes rasgos la fotosíntesis con la respiración?", answer: "Son en líneas generales lo contrario: la fotosíntesis construye glucosa y libera O₂; la respiración descompone glucosa y consume O₂." },
  ],
};

export default es;

/**
 * The notes /try pastes into the box for this locale, and the text the first
 * six flashcards above are written out of — the demo's whole claim is that the
 * product read what is on screen. See lib/demo-packs/sample-notes.ts.
 */
export const sampleNotes = `La fotosíntesis convierte la energía luminosa en energía química almacenada en glucosa. Ocurre en dos etapas ligadas dentro del cloroplasto.

Las reacciones dependientes de la luz suceden en las membranas de los tilacoides. La clorofila absorbe fotones, que excitan electrones y los impulsan a lo largo de la cadena de transporte de electrones. El agua se rompe (fotólisis), lo que libera oxígeno como subproducto y repone los electrones perdidos. La energía que llevan esos electrones bombea protones hacia el espacio tilacoidal y crea un gradiente. Cuando los protones vuelven a salir a través de la ATP sintasa se forma ATP: esto es la quimiósmosis. El NADP+ se reduce a NADPH.

El ciclo de Calvin ocurre en el estroma y no necesita luz de forma directa. La enzima RuBisCO fija el dióxido de carbono sobre un azúcar de cinco carbonos, la RuBP. Las moléculas resultantes se reducen con el ATP y el NADPH de las reacciones luminosas para formar G3P; una parte se convierte en glucosa y el resto regenera la RuBP para que el ciclo pueda continuar.

Tres factores pueden convertirse en el factor limitante: la intensidad de la luz, la concentración de dióxido de carbono y la temperatura. El que esté en menor cantidad limita la velocidad global: aumentar los demás no servirá de nada hasta resolver el factor limitante.`;
