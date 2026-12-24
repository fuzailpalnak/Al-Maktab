"""Ligature glyphs only their drawing can name.

Word 2019 strips a font's shaping tables. If the font bank has no complete copy either, nothing
in the PDF says which letters an unnamed ligature glyph draws, and ToUnicode keeps only the first
(كا is recorded as كَ, ين as ي). The table below was read off the drawn glyphs.

It is keyed by a hash of the glyph's outline (`fontbank.outline_hashes`), not by font name and
glyph number: an entry can only ever apply to exactly the drawing that was read. It also covers a
glyph whose name claims more than it draws: uniFDF2 (ﷲ) here has no alef.

A glyph that is missing here is not guessed: words that use it are counted as unverifiable. To add
one, draw it from the embedded font and read it, or put the complete font in the bank.
"""

from __future__ import annotations

OUTLINES: dict[str, str] = {
    # Alvi Nastaleeq: a second comma (glyph 268), without a character in any subset seen
    "38b5df105296": "،",
    # KFGQPC Uthman Taha Naskh Bold, 637 glyphs (the number is the glyph id in that build)
    "16b8a34bef4e": "لله",  # 175
    "ef88ae68042b": "تج",  # 289
    "8987cbdea40c": "نج",  # 292
    "aadd1b768684": "يج",  # 293
    "9c5c4c9548c9": "تح",  # 305
    "b08493a0152d": "يح",  # 309
    "282c041e6b6f": "تخ",  # 313
    "409134ebdee1": "نخ",  # 316
    "105070c2a347": "يخ",  # 317
    "3f72a2e5986e": "لج",  # 319
    "d66653cefa2f": "لح",  # 321
    "9779619ebb72": "لخ",  # 322
    "858248411fee": "مخ",  # 326
    "2297a4ffcbea": "حم",  # 329
    "cf39f28abf0e": "نى",  # 340
    "481712d14847": "تي",  # 344
    "f19011b19e5e": "ني",  # 346
    "13e28a29905e": "تى",  # 352
    "177a69c31c9c": "ثى",  # 354
    "087caaaaeaa6": "تي",  # 359
    "ba1affc25f19": "ني",  # 361
    "fe8c51d70b38": "يي",  # 362
    "5a2da50ad29e": "حى",  # 366
    "4945b1644d9c": "شي",  # 381
    "b3d827acc748": "سى",  # 382
    "4d698305ed55": "غى",  # 403
    "38576eed3c19": "عي",  # 404
    "760fc26908a6": "في",  # 407
    "3481fc06e2ab": "كي",  # 418
    "60d97cc97036": "لى",  # 420
    "2dd29e549700": "مى",  # 426
    "94e4b3c62249": "هي",  # 429
    "523c0ff76a22": "هى",  # 430
    "5e9fc63c2868": "بر",  # 433
    "66d3cdaaf3bc": "تر",  # 435
    "fba5b6ddd56b": "ير",  # 439
    "06e33dd78ea8": "تز",  # 451
    "3f655b379f1c": "نز",  # 454
    "aaf026d7ce15": "يز",  # 455
    "55216b0716e6": "بن",  # 458
    "1e3e95e8d152": "ين",  # 464
    "f5212aec5bc8": "كا",  # 467
    "e8e0f6c9c3e9": "كا",  # 468
    "7d0c1064775a": "كل",  # 471
    "0ed8d2df8100": "كل",  # 472
    "9d313e9a16fb": "كلا",  # 473
    "c17e38008e17": "كلي",  # 477
    "a5a8f154ab5e": "سر",  # 489
    "fb990fba196f": "شر",  # 490
    "ac307fa6c8a4": "سر",  # 493
    "50607f89cb06": "شر",  # 494
    "a57cf10236cf": "صر",  # 497
    "ce8464d99949": "ضر",  # 498
    "07f73fc6e05d": "صر",  # 501
    "e1cda62b82be": "ضر",  # 502
    "3ee06f99e876": "لب",  # 506
    "305a4bdf4b44": "لت",  # 507
    "540bb170d931": "لث",  # 508
    "65da131da0f9": "لن",  # 509
    "83c8c3a17a46": "لي",  # 510
    "bc065db76bf2": "لئ",  # 511
    "e4f4ee051604": "غا",  # 513
    "35bb50ad832f": "على",  # 514
    "0707c99d4950": "له",  # 516
    "ad9f6f9aa01a": "لد",  # 517
    "a6e55875960c": "لذ",  # 518
    "44dc5515e776": "لذ",  # 520
    "2209f1ba9d62": "تى",  # 525
    "3506f160dbb6": "فى",  # 536
    "781449300ed8": "في",  # 537
    "6aefb842f112": "لي",  # 543
    "7feb10efd6bd": "ك",  # 544
    "3b90e32c0156": "كا",  # 545
    "3a2f33ce989f": "كل",  # 546
    "654796adf549": "لله",  # 549
    "331e53273f97": "ب",  # 552
    "eda1c456d744": "ت",  # 553
    "75e3e5d6f49a": "ث",  # 554
    "2293f4383154": "ن",  # 555
    "42da1e3f208c": "ي",  # 556
    "27c044a075f1": "ع",  # 557
    "b931ff08995d": "غ",  # 558
    "6924f889f93f": "ف",  # 559
    "dcc4286f89d7": "ق",  # 560
    "d0d0929021a5": "ك",  # 561
    "185759eeaf0a": "ك",  # 562
    "158583063d34": "ب",  # 567
    "1e6bbb00532b": "ت",  # 568
    "309207a907f4": "ن",  # 570
    "afcbe610c634": "ي",  # 571
    "aa9a930c5039": "ئ",  # 575
    "e4b8d54a3239": "ب",  # 576
    "7029bd5b9b53": "ت",  # 577
    "340fbe550119": "ن",  # 579
    "6da022a55c1a": "ي",  # 580
    "f2e78d193ac5": "ك",  # 584
    "64cfbdd7baf7": "إ",  # 585
    "ba324e254c22": "ب",  # 586
    "773908e91e84": "ي",  # 587
    "45023d111bf8": "ل",  # 590
    "5d1b27850405": "م",  # 591
}
