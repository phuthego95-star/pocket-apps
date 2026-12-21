/* LabelLens — GMO / bioengineered assessment.
 *
 * This is inference from an ingredient list, not a laboratory test. The point
 * is to explain what the rules do and do not require in each market, so a
 * shopper can judge how much the absence of a GMO statement tells them.
 *
 * US: National Bioengineered Food Disclosure Standard (7 CFR part 66, in force
 *     since 2022). A disclosure ("bioengineered", the BE symbol, or a QR link)
 *     is required only when modified genetic material is present and
 *     detectable. Highly refined derivatives (oils, sugar, syrup, starch) are
 *     commonly exempt for that reason, and meat, dairy and eggs from animals
 *     fed GM feed are exempt outright.
 *
 * EU: Regulation (EC) 1829/2003. A "genetically modified" statement is
 *     required for food produced *from* a GMO — including refined oil — above
 *     a 0.9% adventitious-presence threshold. Feed-derived animal products are
 *     exempt. "GMO-free" claims are voluntary and not harmonised.
 */
window.LL = window.LL || {};

LL.GMO = {
  /* Wording that is itself a disclosure. */
  disclosure: [
    "bioengineered", "bio-engineered", "contains bioengineered",
    "genetically modified", "genetically engineered", "produced from genetically",
    "made with genetic engineering", "contains gmo", "with gmo"
  ],

  /* Voluntary "non-GMO" style claims. */
  certified: [
    "non gmo", "non-gmo", "no gmos", "gmo free", "gmo-free",
    "ohne gentechnik", "sans ogm", "sin ogm", "senza ogm"
  ],

  /* Ingredient families that usually come from a GM-capable crop.
   * strength:
   *   high      = the crop is predominantly GM where grown (US corn/soy/canola)
   *   ambiguous = may be from a GM crop, may not; the label does not say
   */
  derivatives: [
    { terms: ["corn syrup", "high fructose corn syrup", "hfcs", "corn starch", "cornstarch", "corn flour", "corn meal", "corn oil", "corn germ oil", "corn gluten", "corn dextrin"], crop: "corn", strength: "high" },
    { terms: ["dextrose", "maltodextrin", "glucose syrup", "glucose fructose syrup", "isoglucose", "fructose syrup"], crop: "corn", strength: "high" },
    { terms: ["soy lecithin", "soya lecithin", "soy protein", "soy protein isolate", "soy protein concentrate", "soybean oil", "soya oil", "soy flour", "textured vegetable protein", "textured soy protein", "soybean"], crop: "soy", strength: "high" },
    { terms: ["canola oil", "rapeseed oil", "canola lecithin"], crop: "canola", strength: "high" },
    { terms: ["cottonseed oil", "cotton seed oil"], crop: "cotton", strength: "high" },
    { terms: ["beet sugar", "sugar beet"], crop: "sugar beet", strength: "high" },
    { terms: ["papaya"], crop: "papaya", strength: "high" },
    { terms: ["salmon"], crop: "salmon", strength: "ambiguous" },
    { terms: ["sugar", "invert sugar", "glucose", "glucose syrup solids"], crop: "sugar", strength: "ambiguous" },
    { terms: ["vegetable oil", "vegetable fat", "vegetable oils"], crop: "vegetable oil", strength: "ambiguous" },
    { terms: ["lecithin", "lecithins"], crop: "lecithin", strength: "ambiguous" },
    { terms: ["mono and diglycerides", "monoglycerides", "diglycerides"], crop: "soy", strength: "ambiguous" },
    { terms: ["starch", "modified starch", "modified corn starch", "modified food starch"], crop: "starch", strength: "ambiguous" }
  ],

  /* Copy shown to the shopper, per market and level. */
  notes: {
    us: {
      rule: "US labels only have to say \u201cbioengineered\u201d when modified genetic material is still detectable in the food. Refined corn and soy ingredients \u2014 syrup, starch, oil, lecithin \u2014 often escape that test, and meat, dairy and eggs from GM-fed animals are exempt. So a missing BE label is not a non-GMO guarantee.",
      likely: "These ingredients are commonly made from GM corn, soy or canola in the US. Many would not have to carry a bioengineered disclosure even if they were.",
      possible: "The ingredient could come from a GM crop, but the label does not say which plant it came from.",
      declared: "The label itself discloses bioengineered content.",
      certified: "The product carries a voluntary non-GMO style claim.",
      none: "No ingredients from the crops most often grown GM in the US showed up.",
      undisclosed: ""
    },
    eu: {
      rule: "EU rules require a \u201cgenetically modified\u201d statement for any food produced from a GM crop \u2014 including refined oil \u2014 above a 0.9% accidental-presence threshold. The exception is meat, dairy and eggs from animals fed GM feed, which are never labelled.",
      likely: "These ingredients can come from GM crops, but EU labelling rules require a GM statement if they do. None appears on this label.",
      possible: "The ingredient could be plant-derived in more than one way; the label does not specify.",
      declared: "The label itself discloses genetically modified content, as EU law requires.",
      certified: "The product carries a voluntary GMO-free style claim.",
      none: "No ingredients from GM-capable crops showed up.",
      undisclosed: ""
    }
  }
};
