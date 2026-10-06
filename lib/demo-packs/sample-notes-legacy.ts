import { type Locale } from "@/lib/i18n/config";

/**
 * Sample notes as they read before a wording fix, kept so a paste of the old
 * text is still recognised as the sample.
 *
 * The sample is on the landing page, in /try's box and in people's
 * clipboards, and a tab opened before a deploy keeps pasting the paragraphs it
 * was served. When a sample's punctuation or wording changes, its previous
 * text goes here and its previous fingerprint goes in
 * LEGACY_SAMPLE_FINGERPRINTS in lib/sample-match.ts; without both, that old
 * paste would stop matching and become a full model run of paragraphs we
 * wrote, for a pack we already hold.
 *
 * Nothing here is ever shown. It is read by `matchSampleNotes` on the server
 * only, through a dynamic import, to confirm a legacy fingerprint against the
 * real text, so none of it reaches a page bundle. The dashes in these strings
 * are the reason they were replaced (w45: the sample reads without em dashes);
 * do not tidy them, tests/sample-match.test.ts pins each text to its
 * fingerprint. es, ja and ko have no entry: their notes did not change.
 */
export const LEGACY_SAMPLE_NOTES: Partial<Record<Locale, readonly string[]>> = {
  en: [
    `Photosynthesis converts light energy into chemical energy stored in glucose. It happens in two linked stages inside the chloroplast.

The light-dependent reactions occur in the thylakoid membranes. Chlorophyll absorbs photons, which excite electrons and drive them along the electron transport chain. Water is split (photolysis), releasing oxygen as a by-product and replacing the lost electrons. The energy carried by those electrons pumps protons into the thylakoid space, creating a gradient. As protons flow back out through ATP synthase, ATP is made — this is chemiosmosis. NADP+ is reduced to NADPH.

The Calvin cycle takes place in the stroma and does not need light directly. The enzyme RuBisCO fixes carbon dioxide onto a five-carbon sugar, RuBP. The resulting molecules are reduced using the ATP and NADPH from the light reactions to form G3P, some of which becomes glucose while the rest regenerates RuBP so the cycle can continue.

Three factors can each become the limiting factor: light intensity, carbon dioxide concentration, and temperature. Whichever is in shortest supply caps the overall rate — increasing the others will not help until the limiting factor is addressed.`,
  ],
  fr: [
    `La photosynthèse convertit l’énergie lumineuse en énergie chimique stockée dans le glucose. Elle se déroule en deux étapes liées, à l’intérieur du chloroplaste.

Les réactions dépendantes de la lumière ont lieu dans les membranes des thylakoïdes. La chlorophylle absorbe des photons, qui excitent des électrons et les entraînent le long de la chaîne de transport d’électrons. L’eau est scindée (photolyse), ce qui libère de l’oxygène comme sous-produit et remplace les électrons perdus. L’énergie portée par ces électrons pompe des protons dans l’espace thylakoïdien et crée un gradient. Lorsque les protons ressortent par l’ATP synthase, de l’ATP est produit : c’est la chimiosmose. Le NADP+ est réduit en NADPH.

Le cycle de Calvin se déroule dans le stroma et n’a pas besoin de lumière directement. L’enzyme RuBisCO fixe le dioxyde de carbone sur un sucre à cinq carbones, le RuBP. Les molécules obtenues sont réduites grâce à l’ATP et au NADPH issus des réactions lumineuses pour former du G3P, dont une partie devient du glucose tandis que le reste régénère le RuBP afin que le cycle puisse continuer.

Trois facteurs peuvent chacun devenir le facteur limitant : l’intensité lumineuse, la concentration en dioxyde de carbone et la température. Celui qui est le plus rare plafonne la vitesse globale — augmenter les autres ne servira à rien tant que le facteur limitant n’est pas corrigé.`,
  ],
  pt: [
    `A fotossíntese converte energia luminosa em energia química armazenada na glicose. Acontece em duas etapas ligadas, dentro do cloroplasto.

As reações dependentes de luz ocorrem nas membranas dos tilacoides. A clorofila absorve fótons, que excitam elétrons e os empurram ao longo da cadeia transportadora de elétrons. A água é quebrada (fotólise), liberando oxigênio como subproduto e repondo os elétrons perdidos. A energia carregada por esses elétrons bombeia prótons para o espaço tilacoidal e cria um gradiente. Quando os prótons voltam a sair pela ATP sintase, forma-se ATP — isso é a quimiosmose. O NADP+ é reduzido a NADPH.

O ciclo de Calvin acontece no estroma e não precisa de luz diretamente. A enzima RuBisCO fixa o gás carbônico em um açúcar de cinco carbonos, a RuBP. As moléculas resultantes são reduzidas com o ATP e o NADPH das reações luminosas para formar G3P; parte dele vira glicose e o restante regenera a RuBP para que o ciclo possa continuar.

Três fatores podem se tornar o fator limitante: a intensidade da luz, a concentração de gás carbônico e a temperatura. O que estiver em menor quantidade limita a velocidade geral — aumentar os outros não adianta enquanto o fator limitante não for resolvido.`,
  ],
  de: [
    `Die Photosynthese wandelt Lichtenergie in chemische Energie um, die in Glucose gespeichert wird. Sie läuft in zwei miteinander verbundenen Schritten im Chloroplasten ab.

Die lichtabhängigen Reaktionen finden in den Thylakoidmembranen statt. Chlorophyll absorbiert Photonen, die Elektronen anregen und sie durch die Elektronentransportkette treiben. Wasser wird gespalten (Photolyse); dabei entsteht Sauerstoff als Nebenprodukt, und die verlorenen Elektronen werden ersetzt. Die Energie dieser Elektronen pumpt Protonen in den Thylakoidinnenraum und baut einen Gradienten auf. Wenn die Protonen durch die ATP-Synthase zurückströmen, entsteht ATP — das ist die Chemiosmose. NADP+ wird zu NADPH reduziert.

Der Calvin-Zyklus läuft im Stroma ab und braucht kein Licht direkt. Das Enzym RuBisCO bindet Kohlenstoffdioxid an einen Zucker mit fünf Kohlenstoffatomen, RuBP. Die entstehenden Moleküle werden mit dem ATP und dem NADPH aus den Lichtreaktionen zu G3P reduziert; ein Teil davon wird zu Glucose, der Rest regeneriert RuBP, damit der Zyklus weiterlaufen kann.

Drei Faktoren können jeweils zum begrenzenden Faktor werden: Lichtintensität, Kohlenstoffdioxidkonzentration und Temperatur. Was am knappsten ist, deckelt die Gesamtrate — die anderen zu erhöhen hilft nichts, solange der begrenzende Faktor nicht behoben ist.`,
  ],
  hi: [
    `प्रकाश संश्लेषण प्रकाश ऊर्जा को ग्लूकोज़ में संचित रासायनिक ऊर्जा में बदलता है। यह हरितलवक के भीतर दो जुड़े हुए चरणों में होता है।

प्रकाश-आश्रित अभिक्रियाएँ थाइलेकॉइड झिल्लियों में होती हैं। पर्णहरित फोटॉन अवशोषित करता है, जो इलेक्ट्रॉनों को उत्तेजित करके इलेक्ट्रॉन परिवहन शृंखला के साथ आगे बढ़ाते हैं। पानी टूटता है (प्रकाश-अपघटन), जिससे उपोत्पाद के रूप में ऑक्सीजन निकलती है और खोए हुए इलेक्ट्रॉनों की भरपाई हो जाती है। उन इलेक्ट्रॉनों की ऊर्जा प्रोटॉनों को थाइलेकॉइड स्थान में पंप करती है और एक प्रवणता बनाती है। जैसे ही प्रोटॉन ATP सिंथेज़ से होकर वापस बाहर बहते हैं, ATP बनता है — यही रसायन-परासरण है। NADP+ अपचयित होकर NADPH बनता है।

कैल्विन चक्र स्ट्रोमा में चलता है और इसे सीधे प्रकाश की ज़रूरत नहीं होती। एंज़ाइम RuBisCO कार्बन डाइऑक्साइड को पाँच कार्बन वाली शर्करा RuBP से जोड़ता है। बनने वाले अणु प्रकाश अभिक्रियाओं से मिले ATP और NADPH की मदद से अपचयित होकर G3P बनाते हैं; इसका कुछ भाग ग्लूकोज़ बन जाता है और बाकी RuBP को फिर से बना देता है ताकि चक्र चलता रहे।

तीन कारकों में से कोई भी सीमाकारी कारक बन सकता है: प्रकाश की तीव्रता, कार्बन डाइऑक्साइड की सांद्रता और तापमान। जो सबसे कम मात्रा में है वही कुल दर को सीमित करता है — जब तक सीमाकारी कारक ठीक न किया जाए, बाकी बढ़ाने से कोई लाभ नहीं होगा।`,
  ],
  zh: [
    `光合作用把光能转变成储存在葡萄糖中的化学能。它在叶绿体内分两个相连的阶段进行。

光反应发生在类囊体膜上。叶绿素吸收光子，光子激发电子并推动它们沿电子传递链移动。水被分解（光解），释放出氧气这一副产物，同时补上失去的电子。这些电子携带的能量把质子泵入类囊体腔，形成梯度。质子经 ATP 合酶流回时生成 ATP，这就是化学渗透。NADP+ 被还原为 NADPH。

卡尔文循环在基质中进行，不直接需要光。RuBisCO 酶把二氧化碳固定到五碳糖 RuBP 上。生成的分子利用光反应提供的 ATP 和 NADPH 被还原成 G3P，其中一部分变成葡萄糖，其余的重新生成 RuBP，使循环得以继续。

三个因素都可能成为限制因子：光照强度、二氧化碳浓度和温度。最缺乏的那个决定整体速率的上限——在解决限制因子之前，提高其他因素也没有用。`,
  ],
  si: [
    `ප්‍රභාසංශ්ලේෂණය මගින් ආලෝක ශක්තිය, ග්ලූකෝස් තුළ ගබඩා වන රසායනික ශක්තිය බවට පරිවර්තනය කරයි. එය හරිතලවය තුළ එකිනෙකට සම්බන්ධ අදියර දෙකකින් සිදු වේ.

ආලෝකය මත රඳා පවතින ප්‍රතික්‍රියා සිදු වන්නේ තයිලකොයිඩ පටලවලයි. හරිතකය ෆෝටෝන අවශෝෂණය කරන අතර, ඒවා ඉලෙක්ට්‍රෝන උත්තේජනය කර ඉලෙක්ට්‍රෝන ප්‍රවහන දාමය ඔස්සේ ගෙන යයි. ජලය බෙදී යාමෙන් (ප්‍රභා විච්ඡේදනය) අතුරු ඵලයක් ලෙස ඔක්සිජන් නිදහස් වන අතර, නැති වූ ඉලෙක්ට්‍රෝන ප්‍රතිස්ථාපනය වේ. එම ඉලෙක්ට්‍රෝන දරන ශක්තිය ප්‍රෝටෝන තයිලකොයිඩ අවකාශය තුළට පොම්ප කර ප්‍රවණතාවක් ඇති කරයි. ප්‍රෝටෝන නැවත ATP සින්තේස් හරහා ගලා යන විට ATP සෑදේ — මෙය රසායනික ආස්‍රැතියයි. NADP+ ඉලෙක්ට්‍රෝන ලබාගෙන NADPH බවට පත් වේ.

කැල්වින් චක්‍රය සිදු වන්නේ ස්ට්‍රෝමා තුළ වන අතර, එයට ආලෝකය සෘජුවම අවශ්‍ය නොවේ. RuBisCO එන්සයිමය කාබන් ඩයොක්සයිඩ්, කාබන් පහක සීනියක් වන RuBP සමඟ බැඳ තබයි. එසේ සෑදෙන අණු, ආලෝක ප්‍රතික්‍රියාවලින් ලැබෙන ATP සහ NADPH ආධාරයෙන් G3P බවට පත් වේ; ඉන් කොටසක් ග්ලූකෝස් බවට පත් වන අතර ඉතිරිය නැවත RuBP සාදා චක්‍රය දිගටම පවත්වා ගනී.

සාධක තුනෙන් ඕනෑම එකක් සීමාකාරී සාධකය විය හැකිය: ආලෝක තීව්‍රතාව, කාබන් ඩයොක්සයිඩ් සාන්ද්‍රණය සහ උෂ්ණත්වය. අඩුම ප්‍රමාණයෙන් ඇති සාධකය සමස්ත වේගය සීමා කරයි — සීමාකාරී සාධකය නිවැරදි කරන තුරු අනෙක් ඒවා වැඩි කිරීමෙන් ප්‍රයෝජනයක් නැත.`,
  ],
};
