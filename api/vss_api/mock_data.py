"""Deterministic mock drafts. Every text is labelled [Mock] so a mock draft is
never mistaken for researched content. Representative words exercise each
registered model; other words receive a draft without mathematics."""
from __future__ import annotations

import re

TOPICS = {
    # word: (title, tex, description, model id, parameters, measurement)
    "ripple": ("Ripples as oscillation", "x(t) = A \\cos(2\\pi f t + \\varphi)", "A point on the water surface rises and falls periodically as a ripple passes.",
               "oscillation", {"frequency": 2, "amplitude": 0.5, "t": 0.1},
               ("Ripple frequency", "Frequency f = 1/T for the period T between crests at a fixed point.", "Film the surface beside a ruler and count crests per second.")),
    "decay": ("Exponential decay", "N(t) = N_0\\, e^{k t},\\ k<0", "An amount that decreases in proportion to itself follows exponential decay.",
              "exponential-change", {"k": -0.3, "t": 4},
              ("Half-life", "Time for an amount to halve; constant for exponential decay.", "Record the amount at regular intervals and fit ln N against t.")),
    "bloom": ("Exponential growth", "N(t) = N_0\\, e^{k t},\\ k>0", "Early growth of a population with ample resources can be approximately exponential.",
              "exponential-change", {"k": 0.25, "t": 6},
              ("Doubling time", "Time for the population to double while growth stays exponential.", "Count cells or measure optical density at regular intervals.")),
    "mirror": ("Reflection", "\\theta_r = \\theta_i", "Light leaving a flat mirror makes the same angle with the normal as the incoming ray.",
               "reflection", {"incidenceDeg": 30},
               ("Angle of reflection", "Equal to the angle of incidence for specular reflection.", "Trace a laser beam on paper with a protractor at the mirror.")),
    "slope": ("Linear relationship", "y = m x + b", "A constant slope means equal rises for equal runs.",
              "linear-relationship", {"m": 0.5, "b": 0, "x": 4},
              ("Gradient", "Rise over run along a straight path.", "Measure height gained over a measured horizontal distance.")),
    "orbit": ("Rotation", "\\theta(t) = \\omega t", "Circular motion can be described as rotation of a position vector about a centre.",
              "rotation", {"angleDeg": 60},
              ("Angular position", "Angle swept from a reference direction.", "Photograph a rotating marker at fixed time intervals.")),
    "chance": ("Normal distribution", "f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}", "Sums of many small independent effects tend toward a normal distribution.",
               "normal-distribution", {"x": 1, "sigma": 1.5},
               ("Spread of repeated outcomes", "Standard deviation of many repeated trials.", "Repeat a simple trial many times and tabulate outcomes.")),
    "lantern": ("Inverse-square light", "I = \\frac{P}{4\\pi r^2}", "Light from a small source spreads over a sphere, so intensity falls with distance squared.",
                "inverse-square", {"r": 3},
                ("Illuminance with distance", "Illuminance from a small lamp falls approximately as 1/r².", "Use a light meter at doubled distances in a dark room.")),
    "recipe": ("Ratio and proportion", "\\frac{a}{b} = \\frac{s\\,a}{s\\,b}", "Scaling every ingredient by the same factor keeps their proportions.",
               "ratio-scaling", {"a": 3, "b": 2, "scale": 1.5},
               ("Ingredient ratio", "Mass of one ingredient divided by another.", "Weigh ingredients before and after scaling.")),
    "glimmer": ("Detecting a glimmer", "\\sigma_{\\bar{x}}=\\frac{\\sigma}{\\sqrt{n}}", "Averaging n independent measurements reduces noise by √n.",
                "signal-detection", {"n": 25},
                ("Signal-to-noise ratio", "Improves with the square root of the number of averaged frames.", "Average repeated exposures of a faint source.")),
    "mock-unsupported": ("Unsupported model", "E = mc^2", "Mock entry proposing a model outside the registry.",
                         "mind-reader", {"telepathy": 11}, None),
}



def _composition(substance, formula, rel_note):
    tex = "\\mathrm{" + re.sub(r"(\d+)", r"_{\1}", formula) + "}"
    return {"title": f"Composition of {substance}", "tex": tex, "relationshipType": "composition",
            "description": f"[Mock] The formula records how many atoms of each element make up one molecule of {substance}.",
            "correspondence": f"[Mock] {rel_note}",
            "assumptions": ["[Mock] The formula is a written representation of composition."],
            "limitations": ["[Mock] Composition says nothing about shape or bonding."],
            "model": {"id": "molecular-composition", "version": "1.0.0", "parameters": {}, "inputs": {"formula": formula, "substance": substance}}}


COMPOSITION = {
    "testosterone": ("C19H28O2", "Each testosterone molecule contains 19 carbon, 28 hydrogen and 2 oxygen atoms; the formula records that composition, and the total 19 + 28 + 2 = 49 is arithmetic on the record."),
    "water": ("H2O", "Each water molecule has two hydrogen atoms for every oxygen atom."),
    "caffeine": ("C8H10N4O2", "Caffeine contains four nitrogen atoms, a feature of its purine-derived ring system."),
    "glucose": ("C6H12O6", "Glucose has the same 1:2:1 C:H:O ratio as formaldehyde, a reminder that formulas omit structure."),
    "mock-formula-mismatch": ("C19H30O2", "Mock entry whose formula differs from the database record."),
}
EXTRA_MATH = {
    "testosterone": [{"title": "Mass and molar concentration", "tex": "c = \\frac{\\rho}{M}", "relationshipType": "unit-conversion",
                      "description": "[Mock] Laboratory reports may give concentration as mass per volume (ng/dL) or amount per volume (nmol/L); the molar mass connects them.",
                      "correspondence": "[Mock] Converts between two unit conventions for the same quantity; values here are illustrative, not measurements.",
                      "assumptions": ["[Mock] The molar mass is that of the named substance."], "limitations": ["[Mock] No clinical interpretation."],
                      "model": {"id": "mass-molar-concentration", "version": "1.0.0", "parameters": {"massConcentration": 500, "molarMass": 300}, "inputs": {"substance": "testosterone"}}}],
}
FICTION = {
    "testosterone": ["[Mock] A chemist's notebook counted the molecule like a choir: nineteen low voices, twenty-eight bright ones, two that held the final note.",
                     "[Mock] The rings of the molecule were drawn on the page like four linked stepping stones.",
                     "[Mock] In the lab's quiet hour, a vial label read like a riddle in letters and subscripts."],
}


def mock_draft(word: str, language: str) -> dict:
    topic = TOPICS.get(word)
    doc = {
        "summary": f"[Mock] Development draft for “{word}”.",
        "pronunciation": None,
        "etymology": {"text": f"[Mock] Etymology of “{word}” is uncertain in this development draft; consult the suggested references.",
                      "references": [{"title": "Fabricated source (should be removed)", "url": "https://example.com/made-up"}]},
        "definitions": [{"partOfSpeech": "noun", "text": f"[Mock] A placeholder definition of “{word}”.", "references": []}],
        "usage": [{"text": f"[Mock] An example sentence using “{word}”.", "register": "literal"}],
        "readingPoints": [
            {"fiction": f"[Mock] The {word} remembered the morning.", "nonfiction": f"[Mock] A checkable observation related to “{word}”."},
            {"fiction": f"[Mock] A quiet {word} crossed the page.", "nonfiction": "[Mock] A second observation to investigate."},
            {"fiction": f"[Mock] Every {word} has a story.", "nonfiction": "[Mock] A third observation to investigate."},
        ],
        "mathematics": [],
        "mathematicsNote": None,
        "measurements": [],
        "observations": [{"text": "[Mock] A fabricated measurement (should be removed)."}],
        "assumptions": ["[Mock] Generated by the deterministic development provider."],
        "limitations": ["[Mock] Content is placeholder text for testing the generation path."],
    }
    if word in COMPOSITION:
        formula, note = COMPOSITION[word]
        substance = "testosterone" if word == "mock-formula-mismatch" else word
        doc["mathematics"] = [_composition(substance, formula, note)] + EXTRA_MATH.get(word, [])
        doc["mathematicsNote"] = None
        doc["measurements"] = [{"quantity": f"Amount of {substance}", "relationship": "Mass and amount are related by the molar mass.",
                                "method": "Weigh a sample and divide by the molar mass to estimate the amount in moles."}]
        if word in FICTION:
            for rp, text in zip(doc["readingPoints"], FICTION[word]):
                rp["fiction"] = text
        return doc
    if topic:
        title, tex, desc, model, params, meas = topic
        doc["mathematics"] = [{"title": title, "tex": tex, "description": f"[Mock] {desc}", "claimKind": "proved-relationship",
                               "assumptions": ["[Mock] Idealized conditions."], "limitations": ["[Mock] Illustrative only."],
                               "model": {"id": model, "version": "1.0.0", "parameters": params}}]
        if meas:
            doc["measurements"] = [{"quantity": meas[0], "relationship": meas[1], "method": meas[2]}]
    else:
        doc["mathematicsNote"] = f"[Mock] No meaningful mathematical relationship is proposed for “{word}”."
    return doc
