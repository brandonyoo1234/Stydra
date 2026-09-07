import type { StudyPack } from "@/lib/pack-shape";

const pt: StudyPack = {
  title: "Fotossíntese (pacote de exemplo)",
  study_guide: [
    { step: 1, heading: "O que a fotossíntese faz", content: "A fotossíntese converte energia luminosa em energia química armazenada na glicose. Plantas, algas e algumas bactérias a usam para fabricar o próprio alimento a partir de gás carbônico e água, liberando oxigênio como subproduto. Pense nela como o inverso da expiração dos animais." },
    { step: 2, heading: "Onde acontece", content: "Acontece nos cloroplastos, organelas cheias do pigmento verde chamado clorofila. A clorofila absorve principalmente a luz vermelha e a azul e reflete a verde, e é por isso que as folhas parecem verdes. Dentro do cloroplasto importam duas estruturas: as membranas dos tilacoides e o estroma." },
    { step: 3, heading: "A equação global", content: "6CO₂ + 6H₂O + energia luminosa → C₆H₁₂O₆ + 6O₂. Seis moléculas de gás carbônico e seis de água, movidas pela luz, geram uma de glicose e seis de oxigênio. Repare que todo o oxigênio liberado vem da água, e não do gás carbônico." },
    { step: 4, heading: "Etapa 1 — as reações dependentes de luz", content: "Nas membranas dos tilacoides, a luz quebra a água (fotólise), o que libera O₂ e energiza elétrons. Assim são produzidos dois transportadores de energia: ATP e NADPH. Essas reações exigem luz literalmente — corte a luz e elas param." },
    { step: 5, heading: "Etapa 2 — o ciclo de Calvin", content: "No estroma, o ATP e o NADPH da etapa 1 são gastos para “fixar” o gás carbônico em glicose. Essas reações não usam luz diretamente, mas dependem dos produtos das reações luminosas, então não conseguem funcionar por muito tempo no escuro." },
    { step: 6, heading: "Como as duas etapas se ligam", content: "As reações luminosas são a usina de energia; o ciclo de Calvin é a fábrica. Os transportadores de energia (ATP, NADPH) vão dos tilacoides para o estroma. Essa passagem de bastão é a ideia mais cobrada: as reações luminosas produzem energia e o ciclo de Calvin a usa para fabricar açúcar." },
    { step: 7, heading: "O que limita a velocidade", content: "Três fatores podem se tornar o fator limitante: a intensidade luminosa, a concentração de gás carbônico e a temperatura. O que estiver mais escasso impõe o teto da velocidade — aumentar os outros não adianta enquanto o fator limitante não for corrigido." },
  ],
  key_concepts: [
    { term: "Cloroplasto", definition: "A organela onde ocorre a fotossíntese; contém clorofila, tilacoides e estroma." },
    { term: "Clorofila", definition: "O pigmento verde que absorve luz (principalmente vermelha e azul) para alimentar a fotossíntese." },
    { term: "Tilacoide", definition: "Compartimentos delimitados por membrana dentro do cloroplasto, onde ocorrem as reações dependentes de luz." },
    { term: "Estroma", definition: "O fluido que envolve os tilacoides, onde acontece o ciclo de Calvin (reações independentes de luz)." },
    { term: "Reações dependentes de luz", definition: "Reações na membrana do tilacoide que usam luz para quebrar a água e produzir ATP e NADPH." },
    { term: "Ciclo de Calvin", definition: "Reações independentes de luz, no estroma, que usam ATP e NADPH para fixar o CO₂ em glicose." },
    { term: "Fotólise", definition: "A quebra da água provocada pela luz, que libera oxigênio e fornece elétrons." },
    { term: "ATP", definition: "O transportador de energia de curto prazo produzido nas reações luminosas e gasto no ciclo de Calvin." },
    { term: "NADPH", definition: "Um transportador de elétrons e energia formado nas reações luminosas e usado para construir glicose." },
    { term: "Fator limitante", definition: "O fator mais escasso (luz, CO₂ ou temperatura) que impõe o teto da velocidade da fotossíntese." },
  ],
  flashcards: [
    { question: "Em uma frase, o que a fotossíntese realiza?", answer: "Converte energia luminosa em energia química armazenada na glicose, liberando oxigênio como subproduto." },
    { question: "Em que parte da célula a fotossíntese acontece?", answer: "Nos cloroplastos, mais especificamente nas membranas dos tilacoides e no estroma." },
    { question: "O que é fotólise?", answer: "A quebra da água provocada pela luz, que libera oxigênio e fornece elétrons energizados." },
    { question: "Quais são os dois transportadores de energia produzidos pelas reações dependentes de luz?", answer: "ATP e NADPH." },
    { question: "Por que o ciclo de Calvin é chamado de “independente de luz” e mesmo assim para no escuro?", answer: "Ele não usa luz diretamente, mas depende do ATP e do NADPH fabricados pelas reações luminosas, que param sem luz." },
    { question: "Cite os três fatores que podem limitar a velocidade da fotossíntese.", answer: "A intensidade luminosa, a concentração de gás carbônico e a temperatura." },
    { question: "Por que as folhas parecem verdes?", answer: "A clorofila absorve principalmente a luz vermelha e a azul e reflete a verde de volta para os nossos olhos." },
    { question: "Escreva a equação global da fotossíntese.", answer: "6CO₂ + 6H₂O + energia luminosa → C₆H₁₂O₆ + 6O₂." },
    { question: "Qual molécula é a fonte do oxigênio liberado?", answer: "A água — o O₂ vem da fotólise (quebra) da H₂O, e não do CO₂." },
    { question: "Onde exatamente ocorrem as reações dependentes de luz?", answer: "Nas membranas dos tilacoides do cloroplasto." },
    { question: "Onde acontece o ciclo de Calvin?", answer: "No estroma do cloroplasto." },
    { question: "Que analogia você usaria para descrever a relação entre as duas etapas?", answer: "As reações luminosas são a usina de energia (produzem ATP e NADPH); o ciclo de Calvin é a fábrica que gasta essa energia para construir glicose." },
    { question: "Se há luz de sobra mas pouco CO₂, o que acontece se você aumentar a luz?", answer: "Pouco ou nada — o CO₂ é o fator limitante, então a velocidade não sobe enquanto o CO₂ não aumentar." },
    { question: "Qual é o papel da clorofila?", answer: "Ela absorve a energia luminosa (principalmente os comprimentos de onda vermelho e azul) que alimenta as reações dependentes de luz." },
    { question: "Quais são as entradas e as saídas do ciclo de Calvin?", answer: "Entradas: CO₂ mais ATP e NADPH. Saídas: glicose (e os transportadores regenerados)." },
    { question: "Em linhas gerais, qual é a relação entre fotossíntese e respiração?", answer: "Uma é basicamente o inverso da outra: a fotossíntese constrói glicose e libera O₂; a respiração degrada glicose e consome O₂." },
  ],
};

export default pt;

/**
 * The notes /try pastes into the box for this locale, and the text the first
 * six flashcards above are written out of — the demo's whole claim is that the
 * product read what is on screen. See lib/demo-packs/sample-notes.ts.
 */
export const sampleNotes = `A fotossíntese converte energia luminosa em energia química armazenada na glicose. Acontece em duas etapas ligadas, dentro do cloroplasto.

As reações dependentes de luz ocorrem nas membranas dos tilacoides. A clorofila absorve fótons, que excitam elétrons e os empurram ao longo da cadeia transportadora de elétrons. A água é quebrada (fotólise), liberando oxigênio como subproduto e repondo os elétrons perdidos. A energia carregada por esses elétrons bombeia prótons para o espaço tilacoidal e cria um gradiente. Quando os prótons voltam a sair pela ATP sintase, forma-se ATP — isso é a quimiosmose. O NADP+ é reduzido a NADPH.

O ciclo de Calvin acontece no estroma e não precisa de luz diretamente. A enzima RuBisCO fixa o gás carbônico em um açúcar de cinco carbonos, a RuBP. As moléculas resultantes são reduzidas com o ATP e o NADPH das reações luminosas para formar G3P; parte dele vira glicose e o restante regenera a RuBP para que o ciclo possa continuar.

Três fatores podem se tornar o fator limitante: a intensidade da luz, a concentração de gás carbônico e a temperatura. O que estiver em menor quantidade limita a velocidade geral — aumentar os outros não adianta enquanto o fator limitante não for resolvido.`;
