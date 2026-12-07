#!/usr/bin/env python3
"""Build the food data from the Israeli national nutrition database (Tzameret).

Source: Israel Ministry of Health, "מאגר התזונה הלאומי הישראלי" (Tzameret), published on the
government open-data portal: https://data.gov.il/dataset/nutrition-database
  - foods (per 100 g):          resource c3cb0630-0650-46c1-a068-82d575c094b2
  - unit names:                 resource 98fb46fe-e8de-4067-94d2-b0a8ea4269da
  - unit weights per food:      resource 755d28c0-75f7-40e1-9c8c-ecdd106f9b2d

Usage:
  python3 tools/build_foods.py [cache_dir]
Downloads the three tables through the CKAN datastore API (cached in cache_dir if given),
then writes:
  site/data/foods.json   — every food (except FFQ questionnaire aggregates), with portion units
  site/js/core-foods.js  — ~120 hand-picked everyday foods with hand-checked diet/allergen tags,
                           used for "foods I like" and for suggestions.

Notes on the data (verified against USDA for the same foods):
  - "carbohydrates" is AVAILABLE carbohydrate (fiber excluded), as on Israeli/EU labels.
  - "vitamin_a_re" values equal USDA's RAE values (e.g. carrot 835 µg), so they compare to the RDA.
  - "folate_dfe" is empty for every food; total folate (µg) is used instead.
  - Missing values (null) mean "not measured", not zero.
"""
import json
import os
import re
import sys
import urllib.request

API = "https://data.gov.il/api/3/action/datastore_search?resource_id={rid}&limit=1000&offset={off}"
RES_FOODS = "c3cb0630-0650-46c1-a068-82d575c094b2"
RES_UNITS = "98fb46fe-e8de-4067-94d2-b0a8ea4269da"
RES_FOOD_UNITS = "755d28c0-75f7-40e1-9c8c-ecdd106f9b2d"

# our key -> Tzameret column
FIELDS = [
    ("kcal", "food_energy"), ("protein", "protein"), ("fat", "total_fat"), ("carbs", "carbohydrates"),
    ("fiber", "total_dietary_fiber"), ("sugar", "total_sugars"), ("satFat", "saturated_fat"),
    ("sodium", "sodium"), ("calcium", "calcium"), ("iron", "iron"), ("magnesium", "magnesium"),
    ("potassium", "potassium"), ("zinc", "zinc"), ("vitA", "vitamin_a_re"), ("vitC", "vitamin_c"),
    ("vitD", "vitamin_d"), ("vitE", "vitamin_e"), ("vitK", "vitamin_k"), ("b1", "thiamin"),
    ("b2", "riboflavin"), ("b3", "niacin"), ("b6", "vitamin_b6"), ("folate", "folate"),
    ("b12", "vitamin_b12"),
]

# Core foods: code -> (category, tags[, suggest]) — tags checked by hand.
# tags: meat, fish, shellfish, dairy, lactose, egg, peanut, treenut, soy, gluten, sesame, animal,
#       honey, and plant groups some diets avoid: allium (onion family), root (grows underground:
#       roots, tubers, bulbs), cruciferous (cabbage family), nightshade (tomato/pepper/eggplant/potato),
#       mushroom. Peanuts are not tagged root (Jain practice generally allows them).
# Homemade hummus salad (1640) is tagged allium on the assumption that it contains garlic, as usual recipes do.
# Refined soy oil is not tagged as soy (exempt from allergen labelling; FDA FALCPA).
# Oats are tagged gluten (cross-contamination; conservative). Aged hard cheese: dairy, not lactose.
E, M, FI, D, L = ["egg", "animal"], ["meat", "animal"], ["fish", "animal"], ["dairy", "animal"], ["dairy", "lactose", "animal"]
CORE = {
    1561: ("eggs", E), 1564: ("eggs", E), 1570: ("eggs", E),
    805: ("meat", M), 873: ("meat", M), 924: ("meat", M), 944: ("meat", M), 1478: ("meat", M),
    609: ("meat", M), 729: ("meat", M), 667: ("meat", M), 610: ("meat", M),
    1298: ("fish", FI), 1360: ("fish", FI), 1153: ("fish", FI), 1182: ("fish", FI), 9687: ("fish", FI),
    1316: ("fish", FI), 1373: ("fish", ["shellfish", "animal"]),
    10141: ("plant_protein", ["soy"]), 1704: ("plant_protein", ["soy"]), 9589: ("plant_protein", ["soy"]),
    9851: ("plant_protein", ["gluten"]), 8221: ("plant_protein", ["soy"]), 1749: ("plant_protein", ["soy"]),
    8547: ("plant_protein", []),
    1669: ("legumes", []), 1653: ("legumes", []), 1615: ("legumes", []), 1605: ("legumes", []),
    1661: ("legumes", []), 1640: ("legumes", ["sesame", "allium"]),
    2721: ("grains", []), 2727: ("grains", []), 8552: ("grains", ["gluten"]), 8553: ("grains", ["gluten"]),
    9550: ("grains", ["gluten"]), 2773: ("grains", []), 8199: ("grains", ["gluten"]), 2625: ("grains", ["gluten"]),
    8348: ("grains", ["gluten"]), 2062: ("grains", ["gluten"]), 1955: ("grains", ["gluten"]),
    1919: ("grains", ["gluten"]), 9682: ("grains", ["gluten"]), 8354: ("grains", ["gluten"]),
    10148: ("grains", ["gluten"]),  # oat drink: oats tagged gluten (cross-contamination; conservative)
    3459: ("grains", ["root", "nightshade"]), 3654: ("grains", ["root"]), 3961: ("vegetables", []), 2590: ("grains", []),
    3793: ("vegetables", []), 3663: ("vegetables", ["nightshade"]), 3839: ("vegetables", ["nightshade"]),
    3588: ("vegetables", []), 3590: ("vegetables", []), 3612: ("vegetables", ["cruciferous"]),
    3615: ("vegetables", ["cruciferous"]), 3776: ("vegetables", ["cruciferous"]), 3626: ("vegetables", ["root"]),
    3848: ("vegetables", []), 3794: ("vegetables", ["nightshade"]), 3982: ("vegetables", ["nightshade"]),
    3820: ("vegetables", ["allium", "root"]), 3812: ("vegetables", ["mushroom"]),
    3767: ("vegetables", ["cruciferous"]), 3756: ("vegetables", []), 3762: ("vegetables", ["root"]),
    # added so they can be excluded individually and so diets that avoid them have something to avoid
    3798: ("vegetables", ["allium", "root"], False), 3802: ("vegetables", ["allium"]),
    3819: ("vegetables", ["allium"], False), 3843: ("vegetables", ["root", "cruciferous"]),
    3852: ("vegetables", ["root", "cruciferous"]), 3774: ("vegetables", ["cruciferous"]),
    3766: ("vegetables", ["cruciferous"]),
    3223: ("fruits", []), 3225: ("fruits", []), 3201: ("fruits", []), 3120: ("fruits", []), 3127: ("fruits", []),
    3339: ("fruits", []), 3327: ("fruits", []), 3250: ("fruits", []), 3263: ("fruits", []), 3322: ("fruits", []),
    3228: ("fruits", []), 3308: ("fruits", []), 8213: ("fruits", []), 3283: ("fruits", []), 3276: ("fruits", []),
    3255: ("fruits", []), 3301: ("fruits", []),
    15: ("dairy", L), 25: ("dairy", L), 41: ("dairy", L), 94: ("dairy", L), 493: ("dairy", L), 500: ("dairy", L),
    494: ("dairy", L), 525: ("dairy", L), 522: ("dairy", L), 435: ("dairy", L), 447: ("dairy", L),
    423: ("dairy", L), 472: ("dairy", D), 8712: ("dairy", L),
    1858: ("nuts", ["peanut"]), 1843: ("nuts", ["peanut"]), 1815: ("nuts", ["treenut"]),
    1854: ("nuts", ["treenut"]), 1828: ("nuts", ["treenut"]), 1873: ("nuts", []), 9440: ("nuts", []),
    1899: ("nuts", []), 1898: ("nuts", ["sesame"]), 8549: ("nuts", ["treenut"]),
    4443: ("fats", []), 4282: ("fats", []),
    4385: ("fats", D, False), 4544: ("sweets", ["animal", "honey"], False), 4670: ("sweets", ["dairy"], False),
    2581: ("snacks", ["peanut"], False),
}

# Largest single portion a suggestion may propose, for calorie-dense foods where the category cap
# (e.g. 250 g of "plant protein") would be unrealistic. My own serving judgement, not from Tzameret:
# powders ≈ one 30 g scoop; dates ≈ 2 medjool; oats ≈ one cup dry (80 g, Tzameret's cup weight).
PORTION_CAP = {8547: 30, 8712: 30, 8199: 80, 2590: 30, 8213: 50, 447: 60, 423: 60, 1640: 100}


def fetch(rid, cache_dir):
    path = os.path.join(cache_dir, rid + ".json") if cache_dir else None
    if path and os.path.exists(path):
        return json.load(open(path, encoding="utf-8"))
    out, off = [], 0
    while True:
        r = json.load(urllib.request.urlopen(API.format(rid=rid, off=off), timeout=120))["result"]
        out += r["records"]
        off += 1000
        if off >= r["total"]:
            break
    if path:
        json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False)
    return out


def num(v):
    if v in (None, ""):
        return None
    v = float(v)
    return round(v, 3) if abs(v) < 10 else round(v, 1)


def clean(s):
    s = re.sub(r"\s+", " ", (s or "")).strip()
    return re.sub(r"\s+,", ",", s)


def main():
    cache = sys.argv[1] if len(sys.argv) > 1 else None
    if cache:
        os.makedirs(cache, exist_ok=True)
    foods = fetch(RES_FOODS, cache)
    unit_names = {str(u["smlmida"]): clean(u["shmmida"]) for u in fetch(RES_UNITS, cache)}
    units = {}
    for r in fetch(RES_FOOD_UNITS, cache):
        name = unit_names.get(str(r["mida"]))
        grams = num(r["mishkal"])
        if not name or not grams or name in ("גרמים", "קילוגרם") or grams <= 1.5 and "יחידה" not in name:
            continue
        units.setdefault(int(r["mmitzrach"]), []).append([name, round(grams, 1)])

    out, by_code = [], {}
    for f in foods:
        name = clean(f["shmmitzrach"])
        if "FFQ" in name + (f.get("english_name") or "") or f["food_energy"] in (None, ""):
            continue
        vals = [num(f[col]) for _, col in FIELDS]
        code = int(f["Code"])
        u = sorted({(n, g) for n, g in units.get(code, [])}, key=lambda x: (x[1], x[0]))
        row = [code, name, vals, [list(x) for x in u]]
        out.append(row)
        by_code[code] = row

    missing = [c for c in CORE if c not in by_code]
    if missing:
        sys.exit(f"core codes not found: {missing}")

    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site")
    os.makedirs(os.path.join(root, "data"), exist_ok=True)
    payload = {
        "source": "Israel Ministry of Health, Tzameret national nutrition database (data.gov.il/dataset/nutrition-database)",
        "fields": [k for k, _ in FIELDS],
        "foods": out,
    }
    with open(os.path.join(root, "data", "foods.json"), "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))

    core = []
    for code, spec in CORE.items():
        cat, tags = spec[0], spec[1]
        suggest = spec[2] if len(spec) > 2 else True
        row = by_code[code]
        per = {k: v for (k, _), v in zip(FIELDS, row[2]) if v is not None}
        item = {"id": code, "he": row[1], "cat": cat, "tags": tags, "suggest": suggest, "units": row[3], "per100g": per}
        if code in PORTION_CAP:
            item["max"] = PORTION_CAP[code]
        core.append(item)
    with open(os.path.join(root, "js", "core-foods.js"), "w", encoding="utf-8") as fh:
        fh.write("// AUTO-GENERATED by tools/build_foods.py — do not edit by hand.\n")
        fh.write("// Source: Israel Ministry of Health, Tzameret. Values per 100 g. Tags checked by hand.\n")
        fh.write("export const CORE_FOODS = " + json.dumps(core, ensure_ascii=False) + ";\n")
    print(f"foods.json: {len(out)} foods; core-foods.js: {len(core)} foods")


if __name__ == "__main__":
    main()
