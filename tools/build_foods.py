#!/usr/bin/env python3
"""Build site/js/foods-data.js from the official USDA FoodData Central dataset.

Source: USDA FoodData Central, SR Legacy (April 2018 release), CSV download:
  https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip

Usage:
  python3 tools/build_foods.py <path-to-extracted-csv-folder>

All values are per 100 g of the edible portion, exactly as published by USDA.
Nothing is estimated or rounded beyond what USDA publishes (we round to 2 decimals).
"""
import csv
import json
import os
import sys

# USDA nutrient id -> our key
NUTRIENTS = {
    1008: "kcal", 1003: "protein", 1004: "fat", 1005: "carbs", 1079: "fiber",
    2000: "sugar", 1258: "satFat", 1093: "sodium",
    1087: "calcium", 1089: "iron", 1090: "magnesium", 1092: "potassium", 1095: "zinc",
    1106: "vitA", 1162: "vitC", 1114: "vitD", 1109: "vitE", 1185: "vitK",
    1165: "b1", 1166: "b2", 1167: "b3", 1175: "b6", 1190: "folate", 1178: "b12",
}

# fdc_id: (Hebrew name, category, tags)
# tags: meat, fish, shellfish, dairy, lactose, egg, peanut, treenut, soy, gluten, sesame, animal
FOODS = {
    171287: ("ביצה (נא)", "eggs", ["egg", "animal"]),
    173424: ("ביצה קשה", "eggs", ["egg", "animal"]),
    172475: ("טופו קשה", "plant_protein", ["soy"]),
    172476: ("טופו רגיל", "plant_protein", ["soy"]),
    174272: ("טמפה", "plant_protein", ["soy"]),
    168147: ("סייטן / גלוטן חיטה", "plant_protein", ["gluten"]),
    168411: ("אדממה (מבושל)", "plant_protein", ["soy"]),
    171477: ("חזה עוף (צלוי)", "meat", ["meat", "animal"]),
    171077: ("חזה עוף (נא)", "meat", ["meat", "animal"]),
    172388: ("פרגית / ירך עוף (צלויה)", "meat", ["meat", "animal"]),
    174516: ("חזה הודו (צלוי)", "meat", ["meat", "animal"]),
    171799: ("בשר בקר טחון 20% שומן (מבושל)", "meat", ["meat", "animal"]),
    171794: ("בשר בקר טחון 10% שומן (מבושל)", "meat", ["meat", "animal"]),
    171796: ("בשר בקר טחון 15% שומן (נא)", "meat", ["meat", "animal"]),
    168634: ("סטייק סינטה רזה (צלוי)", "meat", ["meat", "animal"]),
    172544: ("בשר כבש טחון (צלוי)", "meat", ["meat", "animal"]),
    175168: ("סלמון מגודל (מבושל)", "fish", ["fish", "animal"]),
    171998: ("סלמון בר (מבושל)", "fish", ["fish", "animal"]),
    173709: ("טונה בהירה במים (מסוננת)", "fish", ["fish", "animal"]),
    175177: ("אמנון / טילאפיה (מבושל)", "fish", ["fish", "animal"]),
    171956: ("בקלה / קוד (מבושל)", "fish", ["fish", "animal"]),
    175139: ("סרדינים בשמן (מסוננים)", "fish", ["fish", "animal"]),
    175180: ("שרימפס (מבושל)", "fish", ["shellfish", "animal"]),
    168878: ("אורז לבן (מבושל)", "grains", []),
    169704: ("אורז מלא (מבושל)", "grains", []),
    169737: ("פסטה (מבושלת)", "grains", ["gluten"]),
    169700: ("קוסקוס (מבושל)", "grains", ["gluten"]),
    170287: ("בורגול (מבושל)", "grains", ["gluten"]),
    168917: ("קינואה (מבושלת)", "grains", []),
    173904: ("שיבולת שועל (יבשה)", "grains", ["gluten"]),
    172688: ("לחם מחיטה מלאה", "grains", ["gluten"]),
    174924: ("לחם לבן", "grains", ["gluten"]),
    174915: ("פיתה לבנה", "grains", ["gluten"]),
    170440: ("תפוח אדמה (מבושל)", "grains", []),
    168483: ("בטטה (אפויה)", "grains", []),
    169999: ("תירס (מבושל)", "vegetables", []),
    172421: ("עדשים (מבושלות)", "legumes", []),
    173757: ("חומוס גרגירים (מבושל)", "legumes", []),
    173735: ("שעועית שחורה (מבושלת)", "legumes", []),
    170017: ("אפונה ירוקה (מבושלת)", "legumes", []),
    174289: ("חומוס ממרח (מסחרי)", "legumes", ["sesame"]),
    170189: ("טחינה גולמית", "nuts", ["sesame"]),
    168409: ("מלפפון", "vegetables", []),
    170457: ("עגבנייה", "vegetables", []),
    170108: ("פלפל אדום", "vegetables", []),
    169247: ("חסה רומית", "vegetables", []),
    168462: ("תרד (טרי)", "vegetables", []),
    170379: ("ברוקולי (טרי)", "vegetables", []),
    169967: ("ברוקולי (מבושל)", "vegetables", []),
    170397: ("כרובית (מבושלת)", "vegetables", []),
    170393: ("גזר", "vegetables", []),
    169291: ("קישוא", "vegetables", []),
    170000: ("בצל", "vegetables", []),
    169251: ("פטריות שמפיניון", "vegetables", []),
    171705: ("אבוקדו", "fruits", []),
    173944: ("בננה", "fruits", []),
    171688: ("תפוח עץ (עם קליפה)", "fruits", []),
    169097: ("תפוז", "fruits", []),
    167762: ("תותים", "fruits", []),
    171711: ("אוכמניות", "fruits", []),
    174683: ("ענבים", "fruits", []),
    169910: ("מנגו", "fruits", []),
    167765: ("אבטיח", "fruits", []),
    169134: ("רימון", "fruits", []),
    168191: ("תמר מג'הול", "fruits", []),
    171267: ("חלב 2%", "dairy", ["dairy", "lactose", "animal"]),
    170872: ("חלב 1%", "dairy", ["dairy", "lactose", "animal"]),
    170894: ("יוגורט יווני 0%", "dairy", ["dairy", "lactose", "animal"]),
    171284: ("יוגורט טבעי (חלב מלא)", "dairy", ["dairy", "lactose", "animal"]),
    172182: ("קוטג' 2%", "dairy", ["dairy", "lactose", "animal"]),
    172179: ("קוטג' (שומן מלא)", "dairy", ["dairy", "lactose", "animal"]),
    171248: ("ריקוטה (חלב דל שומן)", "dairy", ["dairy", "lactose", "animal"]),
    170847: ("מוצרלה (חלב דל שומן)", "dairy", ["dairy", "lactose", "animal"]),
    173414: ("גבינה צהובה צ'דר", "dairy", ["dairy", "animal"]),
    173420: ("גבינת פטה", "dairy", ["dairy", "lactose", "animal"]),
    173418: ("גבינת שמנת", "dairy", ["dairy", "lactose", "animal"]),
    173430: ("חמאה (ללא מלח)", "fats", ["dairy", "animal"]),
    173177: ("אבקת חלבון מי גבינה (איזולט)", "dairy", ["dairy", "lactose", "animal"]),
    172456: ("משקה סויה (מועשר בסידן)", "plant_protein", ["soy"]),
    174832: ("משקה שקדים לא ממותק", "nuts", ["treenut"]),
    172470: ("חמאת בוטנים (ללא מלח)", "nuts", ["peanut"]),
    173806: ("בוטנים קלויים (ללא מלח)", "nuts", ["peanut"]),
    170567: ("שקדים", "nuts", ["treenut"]),
    170187: ("אגוזי מלך", "nuts", ["treenut"]),
    170562: ("גרעיני חמנייה (קלופים)", "nuts", []),
    170554: ("זרעי צ'יה", "nuts", []),
    171413: ("שמן זית", "fats", []),
    169640: ("דבש", "sweets", ["animal"]),
    169655: ("סוכר לבן", "sweets", []),
}


def main(folder):
    foods = {}
    with open(os.path.join(folder, "food.csv"), newline="") as f:
        for row in csv.DictReader(f):
            fid = int(row["fdc_id"])
            if fid in FOODS:
                foods[fid] = row["description"]
    missing = set(FOODS) - set(foods)
    if missing:
        sys.exit(f"Missing FDC ids in dataset: {sorted(missing)}")

    values = {fid: {} for fid in FOODS}
    with open(os.path.join(folder, "food_nutrient.csv"), newline="") as f:
        for row in csv.DictReader(f):
            fid = int(row["fdc_id"])
            nid = int(row["nutrient_id"])
            if fid in values and nid in NUTRIENTS:
                values[fid][NUTRIENTS[nid]] = round(float(row["amount"]), 2)

    out = []
    for fid, (he, cat, tags) in FOODS.items():
        v = values[fid]
        for key in ("kcal", "protein", "fat", "carbs"):
            if key not in v:
                sys.exit(f"{fid} missing core nutrient {key}")
        out.append({"id": fid, "he": he, "en": foods[fid], "cat": cat, "tags": tags, "per100g": v})

    out.sort(key=lambda x: x["he"])
    js = (
        "// AUTO-GENERATED by tools/build_foods.py — do not edit by hand.\n"
        "// Source: USDA FoodData Central, SR Legacy (2018-04). Values per 100 g.\n"
        "// Each item's id is its FDC id: https://fdc.nal.usda.gov/food-details/<id>/nutrients\n"
        "window.FOODS = " + json.dumps(out, ensure_ascii=False, indent=0) + ";\n"
    )
    dest = os.path.join(os.path.dirname(__file__), "..", "site", "js", "foods-data.js")
    with open(dest, "w", encoding="utf-8") as f:
        f.write(js)
    print(f"Wrote {len(out)} foods to {os.path.normpath(dest)}")


if __name__ == "__main__":
    main(sys.argv[1])
