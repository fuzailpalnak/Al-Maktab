"""References and passages, on lines as the books print them."""

from almaktab.extract.model import Annotation, Block, PageBox
from almaktab.extract.passages import build_passages
from almaktab.extract.pipeline import _link_footnotes, _promote_typed_footnotes
from almaktab.extract.references import find_references


def _blocks(*rows):
    """(kind, lang, text[, annotations[, page]])"""
    out = []
    for i, (kind, lang, text, *rest) in enumerate(rows):
        ann = rest[0] if rest else []
        page = rest[1] if len(rest) > 1 else 1
        out.append(Block(i, kind, text, lang, "rtl", [PageBox(page, 0, 0, 1, 1)], annotations=ann))
    return out


def _marker(text, label, block=None):
    start = text.index(f"({label})")
    data = {"label": label} | ({"block": block} if block is not None else {})
    return Annotation("footnote_ref", start, start + len(label) + 2, data)


def _one(text):
    refs = find_references(text)
    assert len(refs) == 1, refs
    return refs[0]


def test_reference_forms():
    r = _one("(حم ت) عن أنس [صحيح الجامع 7422] (صحيح)")
    assert (r.kind, r.grade, r.items) == ("book", "صحيح", [{"source": "صحيح الجامع", "number": "7422"}])
    r = _one("[مجموع الفتاوى (7/ 483)]")
    assert r.items == [{"source": "مجموع الفتاوى", "volume": "7", "page": "483"}]
    r = _one("[شرح أصول اعتقاد أهل السنة والجماعة للالكائي ج 4 ص 706 رقم 1149]")
    assert r.items == [{"source": "شرح أصول اعتقاد أهل السنة والجماعة للالكائي",
                        "volume": "4", "page": "706", "number": "1149"}]
    r = _one("[الملك 2]")
    assert (r.kind, r.items) == ("quran", [{"surah": 67, "ayah_from": 2, "ayah_to": 2}])


def test_hadith_sigla():
    r = _one("[خ: المساقاة 2366 - م: الأشربة 127 - (2030)] والسياق للبخاري")
    assert r.kind == "hadith"
    assert [(i["source"], i.get("detail"), i["number"]) for i in r.items] == [
        ("صحيح البخاري", "المساقاة", "2366"), ("صحيح مسلم", "الأشربة", "2030")]
    r = _one("[د بتحقيق الألباني 4901] (صحيح)")
    assert (r.items[0]["source"], r.items[0]["number"], r.grade) == ("سنن أبي داود", "4901", "صحيح")


def test_editorial_brackets_and_dates_are_not_references():
    for text in ("[يَا رَبِّ]", "قال سفيان الثوري [97 - 161 ه]:", "[مَالِكُ بْنُ أَنَسٍ]", "(000 - 38 ه)",
                 "[وَفِي رِوَايَة: قَالَ: «اللّٰهُمَّ اجْعَلْهُ مِنْهُمْ»]", "(ص559)", "(1)"):
        assert find_references(text) == [], text


def test_lines_join_with_their_reference_and_footnote():
    last = "وَتَكُونُ السَّاعَةُ كَالضَّرَمَةِ بِالنَّارِ.(1)"
    ps = build_passages(_blocks(
        ("heading", "ur", "قرب قیامت"),
        ("paragraph", "ar", "قال ﷺ:"),
        ("paragraph", "ar", "لَا تَقُومُ السَّاعَةُ حَتَّى يَتَقَارَبَ الزَّمَانُ"),
        ("paragraph", "ar", last, [_marker(last, "1", 4)]),
        ("footnote", "ar", "أَيْ كَالنَّهَارِ"),
        ("paragraph", "ar", "(حم ت) عن أنس [صحيح الجامع 7422] (صحيح)"),
        ("paragraph", "ur", "اللہ کے رسول ﷺ کا فرمان ہے:"),
    ))
    text, note = ps
    assert (text.kind, text.blocks, text.footnotes) == ("text", [1, 2, 3, 5], [4])
    assert "الزمان وتكون الساعه" in text.text_search  # words of neighbouring lines are adjacent
    assert "الجامع" not in text.text_search and "الجامع" in text.refs_search
    assert not any(c.isdigit() for c in text.text_search)  # no footnote marker among the words
    ref = text.references[0]
    assert text.text[ref.start:ref.end] == ref.raw == "[صحيح الجامع 7422] (صحيح)"
    assert (note.kind, note.anchor) == ("footnote", text.ordinal)


def test_a_reference_ends_the_passage_but_a_quoted_ayah_does_not():
    ps = build_passages(_blocks(
        ("paragraph", "ar", "ثُمَّ قَرَأْتُ هَذِهِ الْآيَةَ ﴿قُلْ مَنْ حَرَّمَ زِينَةَ اللهِ﴾ [الأعراف: 32]"),
        ("paragraph", "ar", "فَقَالُوا: مَا جَاءَ بِكَ؟ [جامع بيان العلم 1897]"),
        ("paragraph", "ar", "وَيَزِيدُ اللهُ الَّذِينَ اهْتَدَوْا هُدًى [مريم: 76]"),
        ("paragraph", "ar", "قال تعالى:"),
        ("paragraph", "ar", "وَالَّذِينَ اهْتَدَوْا زَادَهُمْ هُدًى"),
        ("paragraph", "ar", "[محمد: 17]"),
    ))
    assert [p.blocks for p in ps] == [[0, 1], [2], [3, 4, 5]]


def test_lone_reference_under_a_translation_is_not_a_passage():
    assert build_passages(_blocks(
        ("paragraph", "ur", "اللہ تعالیٰ نے فرمایا"), ("paragraph", "ar", "[سورۂ محمد: 17]"))) == []


def test_footnotes_filed_before_a_later_marker_are_linked():
    a, b = "قَالَ [يَا عَبْدِي](1)", "قَالَ [يَا رَبِّ](2)"
    blocks = _blocks(("paragraph", "ar", a, [_marker(a, "1")]), ("footnote", "ar", "[خ 1]"),
                     ("footnote", "ar", "[خ 2]"), ("paragraph", "ar", b, [_marker(b, "2")]))
    blocks[1].label, blocks[2].label = "1", "2"
    _link_footnotes(blocks)
    assert [blocks[0].annotations[0].data["block"], blocks[3].annotations[0].data["block"]] == [1, 2]


def test_typed_footnote_needs_its_marker_on_the_page():
    text, note = "ثَفِنُ(1) الْإِبِلِ", "1 هو ما يقع على الأرض"
    start = Annotation("footnote_ref", 0, 1, {"label": "1"})
    blocks = _blocks(("paragraph", "ar", text, [_marker(text, "1")]), ("paragraph", "ar", note, [start]),
                     ("paragraph", "ar", note, [Annotation("footnote_ref", 0, 1, {"label": "1"})], 2),
                     ("paragraph", "ar", "[لسان العرب]", [], 1))
    for i, b in enumerate(blocks):
        b.boxes[0].y0 = i
    assert _promote_typed_footnotes(blocks) == 1
    assert (blocks[1].kind, blocks[1].label, blocks[1].text) == ("footnote", "1", "هو ما يقع على الأرض")
    assert blocks[2].kind == "paragraph"  # page 2 has no marker: just a numbered line
    assert (blocks[3].kind, blocks[3].label) == ("footnote", None)  # printed below the note: its continuation


def test_quoted_titles_and_wrapped_references():
    r = _one("[«الزهد لأحمد بن حنبل» ص218]")
    assert r.items == [{"source": "الزهد لأحمد بن حنبل", "page": "218"}]
    assert find_references("[«يَا غُلاَمُ»]") == []
    ps = build_passages(_blocks(("paragraph", "ar", "قال الذهبي [سير أعلام النبلاء ط الرسالة"),
                                ("paragraph", "ar", "(7/ 385)]")))
    assert ps[0].references[0].items == [{"source": "سير أعلام النبلاء ط الرسالة", "volume": "7", "page": "385"}]
