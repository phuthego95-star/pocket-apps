/* Supplement Check — knowledge base.
 *
 * Hand-written, deliberately small and factual. There is no API behind this
 * app: every note below is editorial copy maintained in this file. It is a
 * label-reading aid, not a database of every ingredient, and absence from
 * this list means "not checked", never "safe".
 *
 * Entry fields
 *   name      canonical display name
 *   aliases   lowercase plain-text names; the parser normalises before matching
 *   group     stimulant | adulterant | nutrient | botanical | other
 *   concern   high | moderate | low   (editorial concern, not a verdict)
 *   evidence  short phrase describing the kind of evidence behind the note
 *   note      1-2 factual sentences shown verbatim next to the ingredient
 *   dv        optional US Daily Value (FDA, adults and children 4+, 2,000 kcal diet)
 *   ul        optional tolerable upper intake level for adults (dietary supplements
 *             unless noted); `who` says who/what the limit applies to
 *   iu        optional conversion for labels that state an amount in IU:
 *             { unit: "mcg" | "mg", factor: number of that unit per 1 IU }
 *
 * Units for dv / ul: mg or mcg. Values follow the FDA's 2016/2020 label rules
 * and the Institute of Medicine / NASEM reference values.
 */

window.SC = window.SC || {};

(function (SC) {
  "use strict";

  SC.GROUPS = {
    stimulant: "Stimulant / stimulant-adjacent",
    adulterant: "Adulterant / withdrawn",
    nutrient: "Vitamin or mineral",
    botanical: "Botanical",
    other: "Other common ingredient"
  };

  SC.KB = [
    /* ------------------------------------------------------------ stimulants */
    {
      name: "Caffeine", aliases: ["caffeine", "caffeine anhydrous", "caffeine citrate", "guaranine", "theine", "trimethylxanthine"],
      group: "stimulant", concern: "moderate",
      evidence: "FDA 400 mg/day statement; case reports at high doses",
      note: "The most common stimulant. FDA has said 400 mg a day is not generally associated with dangerous effects in healthy adults; larger single doses can cause jitteriness, a racing heart and insomnia."
    },
    {
      name: "Synephrine", aliases: ["synephrine", "p-synephrine", "bitter orange", "bitter orange extract", "citrus aurantium", "citrus aurantium extract"],
      group: "stimulant", concern: "high",
      evidence: "FDA warning letters; case reports",
      note: "A stimulant from bitter orange peel, sold for weight loss. It can raise blood pressure and heart rate, and FDA has warned firms against combining it with caffeine."
    },
    {
      name: "Yohimbine", aliases: ["yohimbine", "yohimbine hcl", "yohimbine hydrochloride", "yohimbe", "yohimbe bark", "yohimbe extract"],
      group: "stimulant", concern: "high",
      evidence: "case reports; adverse event reports",
      note: "An alpha-2 blocker from yohimbe bark, sold for fat loss and sexual function. It raises blood pressure and heart rate, can trigger anxiety or panic, and is banned in sport."
    },
    {
      name: "Higenamine", aliases: ["higenamine", "higenamine hcl", "higenamine hydrochloride", "demethylcoclaurine", "norcoclaurine"],
      group: "stimulant", concern: "moderate",
      evidence: "WADA prohibited list; little human safety data",
      note: "A beta-2 agonist found in plants such as Nandina and lotus seeds, sold in fat-loss and focus blends. It is prohibited in sport and has little human safety data."
    },
    {
      name: "Theacrine", aliases: ["theacrine", "teacrine", "kucha tea", "kucha"],
      group: "stimulant", concern: "moderate",
      evidence: "small short-term trials",
      note: "A caffeine-like compound from kucha tea, usually sold as a branded extract. Only small, short studies exist in people, and it may share caffeine's side effects."
    },
    {
      name: "Phenibut", aliases: ["phenibut", "phenibut hcl", "beta-phenyl-gaba", "beta phenyl gaba", "4-amino-3-phenylbutanoic acid", "phenyl-gaba"],
      group: "stimulant", concern: "high",
      evidence: "FDA warning letters; case reports",
      note: "Not a stimulant: a GABA-like drug sold in mood and sleep blends. It can cause dependence and severe withdrawal, and is not a legal dietary ingredient in the US."
    },
    {
      name: "Hordenine", aliases: ["hordenine", "hordenine hcl", "hordenine hydrochloride"],
      group: "stimulant", concern: "moderate",
      evidence: "almost no human safety data",
      note: "A plant alkaloid sold in pre-workouts as a stimulant and MAO inhibitor. There is almost no human safety data on it."
    },

    /* ------------------------------------------------------------ adulterants */
    {
      name: "DMAA (1,3-dimethylamylamine)", aliases: ["dmaa", "1,3-dmaa", "1,3 dimethylamylamine", "dimethylamylamine", "1,3-dimethylamylamine", "methylhexanamine", "methylhexamine", "2-amino-4-methylhexane", "geranamine", "geranium extract", "geranium oil"],
      group: "adulterant", concern: "high",
      evidence: "FDA warning letters; withdrawn products; case reports",
      note: "A synthetic stimulant that was pulled from the US market after reports of heart attacks, seizures and deaths. FDA has issued warning letters for products containing it, and it is not a legal dietary ingredient."
    },
    {
      name: "DMHA (octodrine)", aliases: ["dmha", "octodrine", "2-aminoisoheptane", "2-amino-6-methylheptane", "1,5-dimethylhexylamine", "2-amino-5-methylhexane"],
      group: "adulterant", concern: "high",
      evidence: "FDA warning letters",
      note: "A stimulant sold as a DMAA replacement under names like octodrine or 2-aminoisoheptane. Like DMAA, it is not a legal dietary ingredient, and FDA has issued warning letters for it."
    },
    {
      name: "DMBA (1,3-dimethylbutylamine)", aliases: ["dmba", "1,3-dimethylbutylamine", "1,3 dimethylbutylamine", "amp citrate", "amp-citrate"],
      group: "adulterant", concern: "high",
      evidence: "FDA warning letters",
      note: "A synthetic stimulant marketed as a DMAA alternative, sometimes as AMP citrate. FDA has issued warning letters and it is not a legal dietary ingredient."
    },
    {
      name: "Ephedra", aliases: ["ephedra", "ma huang", "ephedra sinica", "ephedrine alkaloids", "ephedrine", "pseudoephedrine"],
      group: "adulterant", concern: "high",
      evidence: "FDA ban (2004); case reports",
      note: "The original herbal stimulant, banned from dietary supplements by FDA in 2004 after serious cardiovascular harms. It still turns up in imported weight-loss products."
    },
    {
      name: "Sibutramine", aliases: ["sibutramine", "sibutramine hcl", "sibutramine hydrochloride", "meridia", "reductil"],
      group: "adulterant", concern: "high",
      evidence: "withdrawn drug; FDA tainted-products list",
      note: "A prescription weight-loss drug withdrawn in the US in 2010 because it raised the risk of heart attack and stroke. FDA has repeatedly found it undeclared in slimming supplements."
    },
    {
      name: "Sildenafil and analogues", aliases: ["sildenafil", "sildenafil citrate", "viagra", "tadalafil", "cialis", "vardenafil", "levitra", "dapoxetine", "priligy", "sildenafil analogues"],
      group: "adulterant", concern: "high",
      evidence: "FDA tainted-products list",
      note: "Prescription drugs for erectile dysfunction or premature ejaculation. FDA has found them undeclared in male-enhancement supplements; with nitrates they can cause a life-threatening drop in blood pressure."
    },
    {
      name: "Anabolic steroids", aliases: ["anabolic steroid", "anabolic steroids", "androstenedione", "trenbolone", "methasterone", "superdrol", "methylstenbolone", "dianabol", "stanozolol", "boldenone", "nandrolone", "testosterone", "testosterone booster blend"],
      group: "adulterant", concern: "high",
      evidence: "FDA tainted-products list; case reports",
      note: "Controlled prescription drugs and prohibited in sport. They are illegal in dietary supplements, and FDA has found them undeclared in bodybuilding products, linked to liver injury and hormonal harm."
    },

    /* --------------------------------------------------------------- nutrients */
    {
      name: "Vitamin A", aliases: ["vitamin a", "retinol", "retinyl palmitate", "retinyl acetate", "vitamin a palmitate", "beta-carotene", "beta carotene"],
      group: "nutrient", concern: "moderate",
      evidence: "UL 3,000 mcg preformed vitamin A; teratogenic at high doses",
      note: "Needed for vision and immunity. Preformed vitamin A (retinol, retinyl palmitate) is stored by the body and can harm a developing fetus at high doses; the adult upper limit is 3,000 mcg a day.",
      dv: { amount: 900, unit: "mcg" }, ul: { amount: 3000, unit: "mcg", who: "adults, preformed vitamin A" },
      iu: { unit: "mcg", factor: 0.3 }
    },
    {
      name: "Vitamin C", aliases: ["vitamin c", "ascorbic acid", "l-ascorbic acid", "ascorbate", "sodium ascorbate", "calcium ascorbate"],
      group: "nutrient", concern: "low",
      evidence: "UL 2,000 mg; gastrointestinal effects at high doses",
      note: "Water-soluble antioxidant. Doses above 2,000 mg a day are linked to stomach upset and diarrhoea, and people with kidney disease or iron overload are usually told to avoid megadoses.",
      dv: { amount: 90, unit: "mg" }, ul: { amount: 2000, unit: "mg", who: "adults" }
    },
    {
      name: "Vitamin D", aliases: ["vitamin d", "vitamin d2", "vitamin d3", "cholecalciferol", "ergocalciferol", "calciferol"],
      group: "nutrient", concern: "low",
      evidence: "UL 100 mcg (4,000 IU); case reports of toxicity at very high doses",
      note: "Helps the body absorb calcium. The adult upper limit is 100 mcg (4,000 IU) a day; sustained very high doses raise blood calcium and can damage the kidneys.",
      dv: { amount: 20, unit: "mcg" }, ul: { amount: 100, unit: "mcg", who: "adults" },
      iu: { unit: "mcg", factor: 0.025 }
    },
    {
      name: "Vitamin E", aliases: ["vitamin e", "alpha-tocopherol", "alpha tocopherol", "tocopherol", "tocopheryl acetate", "d-alpha-tocopherol", "mixed tocopherols", "vitamin e acetate"],
      group: "nutrient", concern: "low",
      evidence: "UL 1,000 mg; bleeding risk at high doses",
      note: "A fat-soluble antioxidant. The upper limit for supplemental vitamin E is 1,000 mg a day; high doses can increase bleeding risk, especially with blood thinners.",
      dv: { amount: 15, unit: "mg" }, ul: { amount: 1000, unit: "mg", who: "adults, supplemental vitamin E" },
      iu: { unit: "mg", factor: 0.67 }
    },
    {
      name: "Vitamin K", aliases: ["vitamin k", "vitamin k1", "phylloquinone", "vitamin k2", "menaquinone", "mk-7", "menaquinone-7", "mk-4"],
      group: "nutrient", concern: "low",
      evidence: "no established UL; interacts with warfarin",
      note: "Needed for blood clotting. If you take warfarin, day-to-day swings in vitamin K matter more than the total, so talk to your anticoagulation clinic before adding a supplement.",
      dv: { amount: 120, unit: "mcg" }
    },
    {
      name: "Thiamin (B1)", aliases: ["thiamin", "thiamine", "vitamin b1", "thiamine mononitrate", "thiamine hydrochloride", "thiamin hcl", "thiamine hcl"],
      group: "nutrient", concern: "low",
      evidence: "no established UL",
      note: "A B vitamin needed for turning food into energy. No upper limit is set because excess is passed in urine; deficiency is most common with heavy alcohol use.",
      dv: { amount: 1.2, unit: "mg" }
    },
    {
      name: "Riboflavin (B2)", aliases: ["riboflavin", "vitamin b2", "riboflavin 5-phosphate", "riboflavin-5-phosphate", "riboflavin sodium phosphate"],
      group: "nutrient", concern: "low",
      evidence: "no established UL",
      note: "A B vitamin used in energy metabolism. No upper limit is set; large doses turn urine bright yellow, which is harmless.",
      dv: { amount: 1.3, unit: "mg" }
    },
    {
      name: "Niacin (B3)", aliases: ["niacin", "niacinamide", "nicotinamide", "nicotinic acid", "niacinamide ascorbate", "inositol hexanicotinate", "vitamin b3", "niacin b3"],
      group: "nutrient", concern: "moderate",
      evidence: "UL 35 mg for supplemental niacin; flushing at higher doses",
      note: "Niacin at doses above 30-50 mg often causes flushing (warmth, redness, itching). The upper limit for supplemental niacin is 35 mg a day, and high-dose slow-release forms have been linked to liver injury.",
      dv: { amount: 16, unit: "mg" }, ul: { amount: 35, unit: "mg", who: "adults, supplemental niacin" }
    },
    {
      name: "Vitamin B6", aliases: ["vitamin b6", "pyridoxine", "pyridoxine hcl", "pyridoxine hydrochloride", "pyridoxal-5-phosphate", "pyridoxal 5-phosphate", "p5p", "pyridoxamine"],
      group: "nutrient", concern: "moderate",
      evidence: "UL 100 mg; long-term high doses linked to neuropathy",
      note: "Used in many energy and brain blends. The upper limit is 100 mg a day; long-term high doses (hundreds of mg) have caused nerve damage and numbness in the hands and feet.",
      dv: { amount: 1.7, unit: "mg" }, ul: { amount: 100, unit: "mg", who: "adults" }
    },
    {
      name: "Folate (B9)", aliases: ["folate", "folic acid", "folinic acid", "methylfolate", "l-methylfolate", "l-5-mthf", "5-methyltetrahydrofolate", "vitamin b9", "vitamin b9 folate"],
      group: "nutrient", concern: "low",
      evidence: "UL 1,000 mcg for synthetic folic acid",
      note: "Especially important before and during pregnancy, when it lowers the risk of neural tube defects. The 1,000 mcg upper limit applies to synthetic folic acid; too much can hide a vitamin B12 deficiency.",
      dv: { amount: 400, unit: "mcg" }, ul: { amount: 1000, unit: "mcg", who: "adults, synthetic folic acid" }
    },
    {
      name: "Vitamin B12", aliases: ["vitamin b12", "cobalamin", "cyanocobalamin", "methylcobalamin", "hydroxocobalamin", "adenosylcobalamin", "dibencozide"],
      group: "nutrient", concern: "low",
      evidence: "no established UL",
      note: "Needed for red blood cells and nerves. Deficiency is common in older adults, vegans and people on metformin or acid-blocking drugs; no upper limit is set.",
      dv: { amount: 2.4, unit: "mcg" }
    },
    {
      name: "Biotin (B7)", aliases: ["biotin", "vitamin b7", "d-biotin", "vitamin h"],
      group: "nutrient", concern: "low",
      evidence: "no established UL; FDA lab-test interference notices",
      note: "Sold for hair, skin and nails with mixed evidence. High doses can distort laboratory tests for thyroid hormones and heart markers (troponin), so tell your doctor if you take it.",
      dv: { amount: 30, unit: "mcg" }
    },
    {
      name: "Pantothenic acid (B5)", aliases: ["pantothenic acid", "vitamin b5", "calcium pantothenate", "d-calcium pantothenate", "pantethine", "dexpanthenol"],
      group: "nutrient", concern: "low",
      evidence: "no established UL",
      note: "A B vitamin found in almost every food. No upper limit is set; very large doses can cause stomach upset and diarrhoea.",
      dv: { amount: 5, unit: "mg" }
    },
    {
      name: "Choline", aliases: ["choline", "choline bitartrate", "choline chloride", "alpha-gpc", "alpha gpc", "citicoline", "phosphatidylcholine", "glycerophosphocholine"],
      group: "nutrient", concern: "low",
      evidence: "UL 3,500 mg; fishy body odour at high doses",
      note: "Needed for cell membranes and the neurotransmitter acetylcholine. The upper limit is 3,500 mg a day for adults; large doses can cause low blood pressure, sweating and fishy body odour.",
      dv: { amount: 550, unit: "mg" }, ul: { amount: 3500, unit: "mg", who: "adults" }
    },
    {
      name: "Calcium", aliases: ["calcium", "calcium carbonate", "calcium citrate", "calcium citrate malate", "calcium phosphate", "coral calcium", "calcium hydroxyapatite"],
      group: "nutrient", concern: "low",
      evidence: "UL 2,500 mg",
      note: "Important for bone. The upper limit is 2,500 mg a day from food and supplements combined; excess can cause constipation, kidney stones and, rarely, high blood calcium.",
      dv: { amount: 1300, unit: "mg" }, ul: { amount: 2500, unit: "mg", who: "adults" }
    },
    {
      name: "Iron", aliases: ["iron", "ferrous sulfate", "ferrous gluconate", "ferrous fumarate", "ferrous bisglycinate", "carbonyl iron", "iron bisglycinate", "iron glycinate", "iron chelate"],
      group: "nutrient", concern: "moderate",
      evidence: "UL 45 mg; leading cause of child poisoning",
      note: "Needed for red blood cells and the most common nutrient deficiency. The adult upper limit is 45 mg a day. Accidental iron overdose is a leading cause of poisoning deaths in children under 6, so keep bottles locked away.",
      dv: { amount: 18, unit: "mg" }, ul: { amount: 45, unit: "mg", who: "adults" }
    },
    {
      name: "Zinc", aliases: ["zinc", "zinc gluconate", "zinc picolinate", "zinc citrate", "zinc acetate", "zinc bisglycinate", "zinc glycinate", "zinc monomethionine", "zinc oxide"],
      group: "nutrient", concern: "low",
      evidence: "UL 40 mg; copper deficiency at high doses",
      note: "Used in immune and cold remedies. More than 40 mg a day for a long time can cause copper deficiency and anaemia; high doses also cause stomach upset.",
      dv: { amount: 11, unit: "mg" }, ul: { amount: 40, unit: "mg", who: "adults" }
    },
    {
      name: "Selenium", aliases: ["selenium", "selenomethionine", "l-selenomethionine", "sodium selenite", "selenium yeast", "selenocysteine"],
      group: "nutrient", concern: "moderate",
      evidence: "UL 400 mcg; case reports of selenosis",
      note: "A trace mineral used by antioxidant enzymes. The adult upper limit is 400 mcg a day; too much causes hair loss, brittle nails, garlic breath and nerve symptoms.",
      dv: { amount: 55, unit: "mcg" }, ul: { amount: 400, unit: "mcg", who: "adults" }
    },
    {
      name: "Magnesium", aliases: ["magnesium", "magnesium oxide", "magnesium citrate", "magnesium glycinate", "magnesium bisglycinate", "magnesium malate", "magnesium taurate", "magnesium chloride", "magnesium aspartate", "magnesium sorbate", "magnesium orotate", "magnesium threonate", "magnesium l-threonate"],
      group: "nutrient", concern: "low",
      evidence: "UL 350 mg for supplemental magnesium",
      note: "The 420 mg Daily Value includes food; supplements are usually smaller. Supplemental magnesium above 350 mg a day commonly causes diarrhoea, and people with kidney disease should not take it without a doctor's advice.",
      dv: { amount: 420, unit: "mg" }, ul: { amount: 350, unit: "mg", who: "adults, supplemental magnesium only" }
    },
    {
      name: "Potassium", aliases: ["potassium", "potassium citrate", "potassium chloride", "potassium aspartate", "potassium gluconate", "potassium bicarbonate"],
      group: "nutrient", concern: "low",
      evidence: "no UL; US supplement limits",
      note: "Most people get too little from food. US rules cap potassium in a supplement at 99 mg per serving; people with kidney disease or taking some blood-pressure drugs should not add potassium on their own.",
      dv: { amount: 4700, unit: "mg" }
    },
    {
      name: "Iodine", aliases: ["iodine", "sodium iodide", "potassium iodide", "iodide", "kelp extract", "iodine from kelp"],
      group: "nutrient", concern: "moderate",
      evidence: "UL 1,100 mcg; thyroid effects",
      note: "Needed for thyroid hormone. Too much iodine can cause or worsen thyroid problems, and kelp supplements have been found to contain highly variable, sometimes excessive amounts.",
      dv: { amount: 150, unit: "mcg" }, ul: { amount: 1100, unit: "mcg", who: "adults" }
    },
    {
      name: "Copper", aliases: ["copper", "copper gluconate", "copper bisglycinate", "copper sulfate", "copper citrate"],
      group: "nutrient", concern: "low",
      evidence: "UL 10 mg",
      note: "A trace mineral used in red blood cells and collagen. The adult upper limit is 10 mg a day; excess can cause nausea and liver damage.",
      dv: { amount: 0.9, unit: "mg" }, ul: { amount: 10, unit: "mg", who: "adults" }
    },
    {
      name: "Manganese", aliases: ["manganese", "manganese gluconate", "manganese sulfate", "manganese bisglycinate", "manganese citrate"],
      group: "nutrient", concern: "low",
      evidence: "UL 11 mg",
      note: "A trace mineral used in bone and metabolism. The adult upper limit is 11 mg a day; very high intakes have caused neurological effects, mostly in people with liver disease.",
      dv: { amount: 2.3, unit: "mg" }, ul: { amount: 11, unit: "mg", who: "adults" }
    },
    {
      name: "Chromium", aliases: ["chromium", "chromium picolinate", "chromium polynicotinate", "chromium nicotinate", "chromium chloride"],
      group: "nutrient", concern: "low",
      evidence: "case reports of kidney injury with chromium picolinate",
      note: "Marketed for blood sugar, with thin evidence in people without diabetes. The Daily Value is 35 mcg; case reports have linked high-dose chromium picolinate to kidney injury.",
      dv: { amount: 35, unit: "mcg" }
    },
    {
      name: "Molybdenum", aliases: ["molybdenum", "sodium molybdate", "molybdenum glycinate"],
      group: "nutrient", concern: "low",
      evidence: "UL 2 mg",
      note: "A trace mineral needed for certain enzymes. Deficiencies are practically unheard of outside hospital nutrition; the adult upper limit is 2 mg a day.",
      dv: { amount: 45, unit: "mcg" }, ul: { amount: 2000, unit: "mcg", who: "adults" }
    },
    {
      name: "Phosphorus", aliases: ["phosphorus", "phosphate", "dicalcium phosphate"],
      group: "nutrient", concern: "low",
      evidence: "UL 4,000 mg (adults 19-70); lower for older adults and kidney disease",
      note: "Present in most protein foods and often as a calcium-salt filler. The adult upper limit is 4,000 mg a day up to age 70, and lower for older adults and people with kidney disease.",
      dv: { amount: 1250, unit: "mg" }, ul: { amount: 4000, unit: "mg", who: "adults 19-70" }
    },
    {
      name: "Sodium", aliases: ["sodium", "sodium chloride", "sea salt", "himalayan salt", "sodium bicarbonate", "sodium citrate"],
      group: "nutrient", concern: "low",
      evidence: "Dietary guidelines: under 2,300 mg a day",
      note: "Often added to electrolyte and pre-workout powders. US dietary guidelines recommend under 2,300 mg a day for most adults; people with high blood pressure or heart failure are usually told less.",
      dv: { amount: 2300, unit: "mg" }
    },

    /* --------------------------------------------------------------- botanicals */
    {
      name: "Ashwagandha", aliases: ["ashwagandha", "withania somnifera", "ksm-66", "sensoril", "ashwagandha root extract"],
      group: "botanical", concern: "moderate",
      evidence: "small short-term trials; case reports of liver injury",
      note: "An adaptogen marketed for stress and sleep. Some short trials show modest benefits, while case reports describe liver injury and thyroid changes; safety beyond a few months is not established.",
      dv: null
    },
    {
      name: "Berberine", aliases: ["berberine", "berberine hcl", "berberine hydrochloride", "dihydroberberine"],
      group: "botanical", concern: "moderate",
      evidence: "small trials; drug interaction reports",
      note: "Popular for blood sugar and weight. It can interact with many prescription drugs and is not recommended during pregnancy; evidence for weight loss in people is limited.",
      dv: null
    },
    {
      name: "Turmeric / curcumin", aliases: ["turmeric", "curcumin", "curcuminoids", "curcuma longa", "turmeric root extract", "curcumin c3 complex", "curcumin phytosome"],
      group: "botanical", concern: "moderate",
      evidence: "case reports of liver injury with extracts; small trials",
      note: "A kitchen spice with some anti-inflammatory evidence at high doses. Concentrated extracts (especially with black pepper or piperine) have been linked to rare liver injury, and it may add to blood-thinning effects.",
      dv: null
    },
    {
      name: "Green tea extract", aliases: ["green tea extract", "green tea", "camellia sinensis", "egcg", "epigallocatechin gallate", "green tea polyphenols", "decaffeinated green tea extract", "green tea leaf extract"],
      group: "botanical", concern: "moderate",
      evidence: "case reports of liver injury; EFSA safety review",
      note: "The drink is safe for most people; concentrated extracts have been linked to rare liver injury, especially at high EGCG doses taken on an empty stomach. Decaffeinated extract still contains EGCG.",
      dv: null
    },
    {
      name: "St John's wort", aliases: ["st john's wort", "st. john's wort", "st johns wort", "hypericum perforatum", "hypericum"],
      group: "botanical", concern: "high",
      evidence: "interaction studies; FDA label warnings",
      note: "A herbal antidepressant that speeds up liver enzymes and can make many medicines fail, including birth control pills, some antidepressants, HIV drugs and transplant drugs.",
      dv: null
    },
    {
      name: "Ginkgo", aliases: ["ginkgo", "ginkgo biloba", "ginkgo extract", "egb 761", "ginkgo leaf extract"],
      group: "botanical", concern: "moderate",
      evidence: "case reports; mixed trials",
      note: "Used for memory and circulation with mixed trial results. It can increase bleeding risk, particularly with blood thinners or before surgery.",
      dv: null
    },
    {
      name: "Garlic", aliases: ["garlic", "garlic extract", "aged garlic extract", "allium sativum", "garlic bulb"],
      group: "botanical", concern: "low",
      evidence: "small trials; case reports of bleeding",
      note: "May modestly lower blood pressure and cholesterol. It can add to bleeding risk with blood thinners, and raw garlic on an empty stomach is hard on the gut.",
      dv: null
    },
    {
      name: "Saw palmetto", aliases: ["saw palmetto", "serenoa repens", "saw palmetto berry", "saw palmetto extract"],
      group: "botanical", concern: "low",
      evidence: "large trials found little benefit",
      note: "Used for urinary symptoms of an enlarged prostate; large trials found little benefit over placebo. Mild stomach upset is the usual complaint.",
      dv: null
    },
    {
      name: "Red yeast rice", aliases: ["red yeast rice", "red yeast rice extract", "monascus purpureus"],
      group: "botanical", concern: "high",
      evidence: "FDA warning letters; case reports",
      note: "A fermentation product that contains lovastatin, the same statin as Mevacor, in unpredictable amounts. It carries statin risks (muscle injury, liver effects), and FDA has warned firms to keep it out of supplements.",
      dv: null
    },
    {
      name: "Grapefruit", aliases: ["grapefruit", "grapefruit juice", "grapefruit seed extract"],
      group: "botanical", concern: "moderate",
      evidence: "interaction studies",
      note: "Grapefruit blocks a liver enzyme and raises blood levels of many medicines, including some statins, blood-pressure drugs and transplant drugs. Grapefruit seed extract is a different product, but it is included here because the two are so often confused.",
      dv: null
    },
    {
      name: "Valerian", aliases: ["valerian", "valeriana officinalis", "valerian root", "valerian root extract"],
      group: "botanical", concern: "low",
      evidence: "small trials; mixed evidence",
      note: "Sold for sleep. Trials are small and results are mixed; it is generally well tolerated, though some people report vivid dreams or grogginess.",
      dv: null
    },
    {
      name: "Milk thistle", aliases: ["milk thistle", "silybum marianum", "silymarin", "milk thistle extract"],
      group: "botanical", concern: "low",
      evidence: "trials in liver disease; mixed evidence",
      note: "Sold as a liver protectant. Trials in people with liver disease have mostly been disappointing; it is generally well tolerated and can cause mild digestive upset.",
      dv: null
    },
    {
      name: "Rhodiola", aliases: ["rhodiola", "rhodiola rosea", "rhodiola rosea extract", "rosavins", "salidroside"],
      group: "botanical", concern: "low",
      evidence: "small trials",
      note: "An adaptogen marketed for fatigue and stress. Some small trials show modest effects; it may cause jitteriness or insomnia if taken late in the day.",
      dv: null
    },
    {
      name: "Echinacea", aliases: ["echinacea", "echinacea purpurea", "echinacea angustifolia", "echinacea extract"],
      group: "botanical", concern: "low",
      evidence: "trials; mixed evidence",
      note: "Sold for colds with mixed trial results. It can cause allergic reactions in people allergic to ragweed or related plants.",
      dv: null
    },
    {
      name: "Maca", aliases: ["maca", "maca root", "lepidium meyenii", "maca root extract"],
      group: "botanical", concern: "low",
      evidence: "small trials",
      note: "A Peruvian root sold for energy and libido. Small short trials suggest possible effects on sexual function; safety beyond a few months is not established.",
      dv: null
    },

    /* ----------------------------------------------------------------- others */
    {
      name: "Creatine", aliases: ["creatine", "creatine monohydrate", "creatine hcl", "creatine hydrochloride", "kre-alkalyn", "buffered creatine", "creatine nitrate", "micronized creatine"],
      group: "other", concern: "low",
      evidence: "many randomized trials",
      note: "One of the best-studied sports supplements, with small gains in strength and lean mass. The usual dose is 3-5 g a day; kidney worries have not held up in healthy people, but anyone with kidney disease should ask a doctor first.",
      dv: null
    },
    {
      name: "Beta-alanine", aliases: ["beta-alanine", "beta alanine", "beta-alanine hcl", "carnosine beta-alanine"],
      group: "other", concern: "low",
      evidence: "randomized trials",
      note: "Supports endurance in efforts lasting roughly 1-4 minutes. The harmless tingling (paresthesia) is common at doses above 1.6 g, especially when taken at once.",
      dv: null
    },
    {
      name: "Citrulline", aliases: ["citrulline", "l-citrulline", "citrulline malate", "l-citrulline dl-malate", "citrulline malate 2:1", "citrulline nitrate"],
      group: "other", concern: "low",
      evidence: "small trials",
      note: "Marketed for blood flow and exercise performance; evidence is mixed and the studies that show an effect mostly use 6-8 g. At high doses it can upset the stomach.",
      dv: null
    },
    {
      name: "Fish oil / EPA-DHA", aliases: ["fish oil", "fish oil concentrate", "omega-3", "omega 3", "omega-3 fatty acids", "omega 3 fatty acids", "epa", "dha", "krill oil", "algae oil", "algal oil", "epa-dha"],
      group: "other", concern: "low",
      evidence: "large randomized trials; FDA label warnings",
      note: "Omega-3 fats. Large trials show little protection against heart attacks, and at gram doses they can thin the blood and have been linked to a higher risk of atrial fibrillation in some people.",
      dv: null
    },
    {
      name: "Probiotics", aliases: ["probiotics", "probiotic blend", "probiotic complex", "lactobacillus", "bifidobacterium", "lactobacillus acidophilus", "bifidobacterium lactis", "bacillus coagulans", "saccharomyces boulardii", "multi-strain probiotic", "probiotic"],
      group: "other", concern: "low",
      evidence: "strain-specific trials; case reports in hospital patients",
      note: "Live bacteria sold for gut and immune health. Strains and doses differ, most studies are small, and people who are very ill or immunocompromised should ask a doctor first.",
      dv: null
    },
    {
      name: "Melatonin", aliases: ["melatonin", "melatonin immediate release", "melatonin extended release", "melatonin time release"],
      group: "other", concern: "low",
      evidence: "trials for jet lag and shift work",
      note: "A hormone sold as a sleep supplement. Short-term use for jet lag and shift work has the best evidence; products from 0.5 mg to 10 mg are sold, and children's gummies have been linked to accidental overdoses.",
      dv: null
    },
    {
      name: "L-theanine", aliases: ["l-theanine", "theanine", "suntheanine", "l theanine"],
      group: "other", concern: "low",
      evidence: "small trials",
      note: "An amino acid from tea, sold for calm and focus. Small studies suggest it may take the edge off caffeine; it is generally well tolerated.",
      dv: null
    },
    {
      name: "Taurine", aliases: ["taurine", "l-taurine"],
      group: "other", concern: "low",
      evidence: "limited human performance data",
      note: "A non-essential amino acid added to energy drinks. Typical doses are well tolerated; evidence for exercise performance in people is limited.",
      dv: null
    },
    {
      name: "5-HTP", aliases: ["5-htp", "5-hydroxytryptophan", "5 hydroxytryptophan", "griffonia simplicifolia", "griffonia seed extract"],
      group: "other", concern: "high",
      evidence: "case reports; drug interaction risk",
      note: "A serotonin precursor sold for mood and sleep. It should not be combined with antidepressants or other serotonin drugs; case reports link it to serotonin syndrome.",
      dv: null
    },
    {
      name: "L-carnitine", aliases: ["l-carnitine", "carnitine", "acetyl-l-carnitine", "alcar", "propionyl-l-carnitine", "l-carnitine tartrate", "l-carnitine l-tartrate"],
      group: "other", concern: "low",
      evidence: "small trials",
      note: "Marketed for fat burning and recovery. Evidence for weight loss is weak; at multi-gram doses it can cause stomach upset and has been linked to gut bacteria that raise TMAO, a marker studied in heart disease.",
      dv: null
    },
    {
      name: "L-tyrosine", aliases: ["l-tyrosine", "tyrosine", "n-acetyl-l-tyrosine", "n-acetyl tyrosine", "acetyl-l-tyrosine"],
      group: "other", concern: "low",
      evidence: "small trials",
      note: "An amino acid sold for focus under stress. Small studies show mixed results; it can be unsafe with MAO inhibitor antidepressants or thyroid medication.",
      dv: null
    }
  ];

  /* Alias index is built by the engine. */
})(window.SC);
