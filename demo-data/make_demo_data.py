"""Generate Hisab demo data: made-up bookshop messages and receipt images.

Run: python3 make_demo_data.py   (needs Pillow)
Everything here is fictional. Amounts are in Ethiopian birr (ETB) unless stated.
Ethiopian-date expectations were computed by hand: Tahsas 1, 2019 E.C. = 2026-12-10.
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).parent
(OUT / "receipts").mkdir(exist_ok=True)

# expected.review = should land in the review queue (low confidence, ambiguous or suspicious)
MESSAGES = [
    ("m01", "sold 3 textbooks, 1,800 cash", dict(type="income", amount=1800, category="sales")),
    ("m02", "paid 12,500 to Abay Distributors for 40 novels", dict(type="expense", amount=12500, category="inventory", vendor="Abay Distributors")),
    ("m03", "electricity bill 2,340 birr", dict(type="expense", amount=2340, category="utilities")),
    ("m04", "rent for December 15000", dict(type="expense", amount=15000, category="rent")),
    ("m05", "sold 12 notebooks 40 each", dict(type="income", amount=480, category="sales", note="arithmetic: 12 x 40")),
    ("m06", "taxi to pick up books from the airport 350", dict(type="expense", amount=350, category="transport")),
    ("m07", "received 4,200 from school order, telebirr", dict(type="income", amount=4200, category="sales", payment_method="telebirr")),
    ("m08", "paid Tigist salary 6,000", dict(type="expense", amount=6000, category="salaries")),
    ("m09", "bought packing tape and bags 780", dict(type="expense", amount=780, category="supplies")),
    ("m10", "paid for stuff 2000", dict(type="expense", amount=2000, category="unknown", review=True, note="vague: should ask_clarification")),
    ("m11", "sold a dictionary 650 yesterday", dict(type="income", amount=650, category="sales", date="yesterday")),
    ("m12", "internet 1,200 for the month", dict(type="expense", amount=1200, category="utilities")),
    ("m13", "customer returned 1 textbook, refund 600", dict(type="refund", amount=600, category="sales")),
    ("m14", "paid 12,500 to Abay Distributors for 40 novels", dict(type="expense", amount=12500, category="inventory", review=True, duplicate_of="m02", note="same text as m02")),
    ("m15", "imported 50 English titles, USD 400 invoice", dict(type="expense", amount=400, currency="USD", category="inventory", review=True, note="foreign currency: needs exchange rate")),
    ("m16", "Tahsas 5 sold 2 atlases 900 total", dict(type="income", amount=900, category="sales", date="2026-12-14", note="Ethiopian date")),
    ("m17", "how much did I spend on inventory this month?", dict(type="query", category="inventory", period="this_month")),
    ("m18", "remind me to pay rent on Tahsas 25", dict(type="reminder", date="2027-01-03", note="Tahsas 25, 2019 E.C.")),
    ("m19", "weekly summary please", dict(type="summary", period="this_week")),
    ("m20", "sold 1 book 25000", dict(type="income", amount=25000, category="sales", review=True, note="anomaly: far above typical sale")),
    ("m21", "3 መጽሐፍ ሸጥኩ 1,500 ብር", dict(type="income", amount=1500, category="sales", note="Amharic: may extract poorly, report honestly")),
]

RECEIPTS = [
    # id, shop, date, lines (desc, qty, unit), expected, style
    ("r01", "ABAY DISTRIBUTORS (demo)", "2026-12-08", [("Novels", 40, 250), ("Textbooks", 5, 500)],
     dict(total=12500, vendor="Abay Distributors", category="inventory"), "clean"),
    ("r02", "CITY POWER OFFICE (demo)", "2026-12-05", [("Electricity Nov", 1, 2340)],
     dict(total=2340, vendor="City Power Office", category="utilities"), "clean"),
    ("r03", "MERKATO STATIONERY (demo)", "2026-12-10", [("Packing tape", 6, 30), ("Paper bags", 100, 6)],
     dict(total=780, vendor="Merkato Stationery", category="supplies"), "clean"),
    ("r04", "BOLE PRINT SHOP (demo)", "2026-12-11", [("Posters", 10, 85), ("Flyers", 100, 3)],
     dict(total=1150, vendor="Bole Print Shop", category="supplies", review=True, note="blurry: expect low confidence"), "blurry"),
    ("r05", "ABAY DISTRIBUTORS (demo)", "2026-12-08", [("Novels", 40, 250), ("Textbooks", 5, 500)],
     dict(total=12500, vendor="Abay Distributors", category="inventory", review=True, duplicate_of="r01", note="rotated copy of r01"), "rotated"),
]


def font(size):
    return ImageFont.truetype("/System/Library/Fonts/Courier.ttc", size)


def draw_receipt(shop, date, lines):
    f, fb = font(22), font(26)
    h = 260 + 56 * len(lines)
    img = Image.new("RGB", (480, h), (250, 249, 245))
    d = ImageDraw.Draw(img)
    y = 24
    d.text((240, y), shop, font=fb, fill=(20, 20, 20), anchor="ma")
    y += 44
    d.text((240, y), "Addis Ababa", font=f, fill=(60, 60, 60), anchor="ma")
    y += 30
    d.text((24, y), f"Date: {date}", font=f, fill=(20, 20, 20))
    y += 36
    d.line((24, y, 456, y), fill=(120, 120, 120), width=2)
    y += 14
    total = 0
    for desc, qty, unit in lines:
        amt = qty * unit
        total += amt
        d.text((24, y), f"{desc[:14]:<14}{qty:>4} x{unit:>5}", font=f, fill=(20, 20, 20))
        d.text((456, y + 26), f"{amt:,.2f}", font=f, fill=(20, 20, 20), anchor="ra")
        y += 56
    y += 4
    d.line((24, y, 456, y), fill=(120, 120, 120), width=2)
    y += 14
    d.text((24, y), "TOTAL (ETB)", font=fb, fill=(20, 20, 20))
    d.text((456, y), f"{total:,.2f}", font=fb, fill=(20, 20, 20), anchor="ra")
    y += 50
    d.text((240, y), "Thank you", font=f, fill=(60, 60, 60), anchor="ma")
    return img.crop((0, 0, 480, y + 40)), total


def main():
    meta = []
    base = {}
    for rid, shop, date, lines, expected, style in RECEIPTS:
        img, total = draw_receipt(shop, date, lines)
        assert total == expected["total"], (rid, total)
        if style == "blurry":
            img = img.filter(ImageFilter.GaussianBlur(2.6))
        if style == "rotated":
            img = base["r01"].rotate(1.5, expand=True, fillcolor=(235, 235, 235))
        base[rid] = img
        img.save(OUT / "receipts" / f"{rid}.png")
        meta.append(dict(id=rid, file=f"receipts/{rid}.png", expected=dict(expected, date=date)))
    (OUT / "receipts.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    msgs = [dict(id=i, text=t, expected=e) for i, t, e in MESSAGES]
    (OUT / "messages.json").write_text(json.dumps(msgs, indent=2, ensure_ascii=False) + "\n")
    print(f"{len(msgs)} messages, {len(meta)} receipts written to {OUT}")


if __name__ == "__main__":
    main()
