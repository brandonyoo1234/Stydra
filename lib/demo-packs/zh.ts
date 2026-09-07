import type { StudyPack } from "@/lib/pack-shape";

const zh: StudyPack = {
  title: "光合作用（示例学习包）",
  study_guide: [
    { step: 1, heading: "光合作用做了什么", content: "光合作用把光能转变为储存在葡萄糖中的化学能。植物、藻类和部分细菌靠它以二氧化碳和水制造自己的食物，并释放氧气作为副产物。可以把它理解为动物呼气过程的逆过程。" },
    { step: 2, heading: "发生的场所", content: "它发生在叶绿体中，这种细胞器里充满了绿色色素叶绿素。叶绿素主要吸收红光和蓝光，把绿光反射出去，所以叶片看起来是绿色的。叶绿体内有两个关键结构：类囊体薄膜和基质。" },
    { step: 3, heading: "总反应式", content: "6CO₂ + 6H₂O + 光能 → C₆H₁₂O₆ + 6O₂。在光的驱动下，六分子二氧化碳和六分子水生成一分子葡萄糖和六分子氧气。注意：释放出的每一个氧原子都来自水，而不是来自二氧化碳。" },
    { step: 4, heading: "第一阶段——光反应", content: "在类囊体薄膜上，光把水分解（光解），释放出 O₂ 并使电子获得能量。这一过程产生两种能量载体：ATP 和 NADPH。这些反应确实离不开光——断了光，它们就停止。" },
    { step: 5, heading: "第二阶段——卡尔文循环", content: "在基质中，第一阶段产生的 ATP 和 NADPH 被消耗，用来把二氧化碳“固定”成葡萄糖。这些反应不直接需要光，但依赖光反应的产物，所以在黑暗中撑不了多久。" },
    { step: 6, heading: "两个阶段如何衔接", content: "光反应是发电厂，卡尔文循环是工厂。能量载体（ATP、NADPH）从类囊体流向基质。这一交接是考得最多的一点：光反应制造能量，卡尔文循环用它来合成糖。" },
    { step: 7, heading: "什么限制了速率", content: "三个因素都可能成为限制因子：光照强度、二氧化碳浓度和温度。哪一个最短缺，哪一个就决定速率的上限——在补足限制因子之前，提高其他因素都没有用。" },
  ],
  key_concepts: [
    { term: "叶绿体", definition: "进行光合作用的细胞器，内含叶绿素、类囊体和基质。" },
    { term: "叶绿素", definition: "吸收光（主要是红光和蓝光）以驱动光合作用的绿色色素。" },
    { term: "类囊体", definition: "叶绿体内由膜围成的腔室，光反应就在这里进行。" },
    { term: "基质", definition: "包围类囊体的液体，卡尔文循环（暗反应）在其中进行。" },
    { term: "光反应", definition: "类囊体薄膜上的反应，利用光分解水并产生 ATP 和 NADPH。" },
    { term: "卡尔文循环", definition: "基质中不直接需要光的反应，利用 ATP 和 NADPH 把 CO₂ 固定成葡萄糖。" },
    { term: "光解", definition: "由光驱动的水的分解，释放氧气并提供电子。" },
    { term: "ATP", definition: "在光反应中生成、在卡尔文循环中消耗的短期能量载体。" },
    { term: "NADPH", definition: "在光反应中生成、用于合成葡萄糖的电子与能量载体。" },
    { term: "限制因子", definition: "最短缺的那个因素（光、CO₂ 或温度），它决定光合作用速率的上限。" },
  ],
  flashcards: [
    { question: "用一句话说明光合作用完成了什么？", answer: "它把光能转变为储存在葡萄糖中的化学能，并释放氧气作为副产物。" },
    { question: "光合作用在细胞的什么部位进行？", answer: "在叶绿体中，具体是在类囊体薄膜和基质里。" },
    { question: "什么是光解？", answer: "由光驱动的水的分解，释放氧气并提供获得能量的电子。" },
    { question: "光反应产生哪两种能量载体？", answer: "ATP 和 NADPH。" },
    { question: "卡尔文循环被称为“暗反应”，为什么在黑暗中仍会停下来？", answer: "它不直接利用光，但依赖光反应生成的 ATP 和 NADPH，而光反应没有光就停止了。" },
    { question: "说出可能限制光合作用速率的三个因素。", answer: "光照强度、二氧化碳浓度和温度。" },
    { question: "叶片为什么呈绿色？", answer: "叶绿素主要吸收红光和蓝光，把绿光反射回我们的眼睛。" },
    { question: "写出光合作用的总反应式。", answer: "6CO₂ + 6H₂O + 光能 → C₆H₁₂O₆ + 6O₂。" },
    { question: "释放出的氧气来自哪种分子？", answer: "水——O₂ 来自 H₂O 的光解（分解），而不是来自 CO₂。" },
    { question: "光反应究竟在哪里进行？", answer: "在叶绿体的类囊体薄膜上。" },
    { question: "卡尔文循环在哪里进行？", answer: "在叶绿体的基质中。" },
    { question: "你会用什么比喻来描述两个阶段之间的关系？", answer: "光反应是发电厂（制造 ATP 和 NADPH）；卡尔文循环是工厂，消耗这些能量来合成葡萄糖。" },
    { question: "如果光照充足而 CO₂ 不足，再增加光照会怎样？", answer: "几乎没有变化——CO₂ 才是限制因子，不提高 CO₂，速率就不会上升。" },
    { question: "叶绿素起什么作用？", answer: "它吸收驱动光反应的光能（主要是红光和蓝光波段）。" },
    { question: "卡尔文循环的输入和输出分别是什么？", answer: "输入：CO₂ 以及 ATP 和 NADPH。输出：葡萄糖（以及再生的载体）。" },
    { question: "光合作用与呼吸作用大致是什么关系？", answer: "两者大致相反：光合作用合成葡萄糖并释放 O₂；呼吸作用分解葡萄糖并消耗 O₂。" },
  ],
};

export default zh;

/**
 * The notes /try pastes into the box for this locale, and the text the first
 * six flashcards above are written out of — the demo's whole claim is that the
 * product read what is on screen. See lib/demo-packs/sample-notes.ts.
 */
export const sampleNotes = `光合作用把光能转变成储存在葡萄糖中的化学能。它在叶绿体内分两个相连的阶段进行。

光反应发生在类囊体膜上。叶绿素吸收光子，光子激发电子并推动它们沿电子传递链移动。水被分解（光解），释放出氧气这一副产物，同时补上失去的电子。这些电子携带的能量把质子泵入类囊体腔，形成梯度。质子经 ATP 合酶流回时生成 ATP，这就是化学渗透。NADP+ 被还原为 NADPH。

卡尔文循环在基质中进行，不直接需要光。RuBisCO 酶把二氧化碳固定到五碳糖 RuBP 上。生成的分子利用光反应提供的 ATP 和 NADPH 被还原成 G3P，其中一部分变成葡萄糖，其余的重新生成 RuBP，使循环得以继续。

三个因素都可能成为限制因子：光照强度、二氧化碳浓度和温度。最缺乏的那个决定整体速率的上限——在解决限制因子之前，提高其他因素也没有用。`;
